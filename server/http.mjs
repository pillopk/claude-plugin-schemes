// The editor's side: static files, a small JSON API and server-sent events, on 127.0.0.1 only.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TYPES } from "../web/schema.js";
import { info, tree } from "./files.mjs";
import { inside } from "./session.mjs";
import { VERSION } from "./version.mjs";

const TYPES_MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

const LOCAL_NAMES = new Set(["127.0.0.1", "localhost"]);

/**
 * On every response. The editor can't be shown inside another page (a site framing it, invisible,
 * could make the user click delete or save: clickjacking; the Host and Origin checks don't see that,
 * the requests come from the editor itself), no content is read as another type, and no other site
 * may embed what it serves.
 */
export const SECURITY_HEADERS = {
  "content-security-policy": "frame-ancestors 'none'",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
  "referrer-policy": "no-referrer",
};

export function webDir() {
  return join(dirname(dirname(fileURLToPath(import.meta.url))), "web");
}

async function body(req, limit = 32 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("body too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

function json(res, status, data) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Can a server listen on this port of 127.0.0.1 now? */
function portFree(port) {
  return new Promise((ok) => {
    const probe = createServer();
    probe.once("error", () => ok(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => ok(true)));
  });
}

/**
 * This chat's port held by this chat's previous server (Claude Code restarted, or reloaded the plugin,
 * and the old process stayed): it is asked to save and stop, and this one takes the port. Any other
 * listener (another chat, another program) is left alone. True when the port is free afterwards.
 */
export async function takeOver(port, chat, { wait = 3000 } = {}) {
  if (await portFree(port)) return true;
  let who;
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/whoami`, { signal: AbortSignal.timeout(1000) });
    who = await r.json();
  } catch {
    return false;
  }
  if (who?.app !== "schemes" || who.chat !== chat || who.pid === process.pid) return false;
  try {
    await fetch(`http://127.0.0.1:${port}/api/shutdown`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat }), signal: AbortSignal.timeout(1000),
    });
  } catch {
    // it may close before it answers
  }
  for (const end = Date.now() + wait; Date.now() < end; await sleep(100)) if (await portFree(port)) return true;
  return false;
}

const pngOf = (data) => (typeof data === "string" ? Buffer.from(data.replace(/^data:image\/png;base64,/, ""), "base64") : undefined);

export class WebServer {
  constructor(session) {
    this.session = session;
    this.clients = new Set();
    this.dir = webDir();
    this.port = 0;
    this.boot = randomUUID(); // this process: a page that reconnects tells a restart from a lost connection
    /** @type {null | (() => void)} stops this process (main.mjs): asked by this chat's next server */
    this.onShutdown = null;
    session.on("state", () => this.send("state", {}));
    session.on("doc", (info) => this.send("doc", info));
    session.on("focus", (tab) => this.send("focus", { tab }));
    session.on("render", (req) => this.send("render", req));
  }

  get url() {
    return `http://127.0.0.1:${this.port}/`;
  }

  /** Listens on `preferred`, else on the first free of `tries` ports from `first`, else on any port. */
  async start(preferred = 47931, tries = 10, first = preferred) {
    const server = createServer((req, res) => {
      this.handle(req, res).catch((e) => {
        if (!res.headersSent) json(res, 500, { error: String(e?.message ?? e) });
        else res.end();
      });
    });
    const listen = (port) =>
      new Promise((ok) => {
        server.once("error", () => ok(false));
        server.listen(port, "127.0.0.1", () => ok(true));
      });
    let bound = await listen(preferred);
    for (let i = 0; i < tries && !bound; i++) if (first + i !== preferred) bound = await listen(first + i);
    if (!bound) bound = await listen(0);
    if (!bound) throw new Error("nessuna porta libera per l'editor");
    this.server = server;
    this.port = server.address().port;
    this.pinger = setInterval(() => this.send("ping", {}), 25000);
    this.pinger.unref();
    return this.port;
  }

  stop() {
    clearInterval(this.pinger);
    for (const c of this.clients) c.end();
    if (!this.server) return Promise.resolve();
    return new Promise((ok) => {
      this.server.close(() => ok());
      this.server.closeAllConnections?.(); // the pages' kept-alive connections would hold it open
    });
  }

  send(event, data) {
    const text = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of this.clients) c.write(text);
  }

  ownHost(value) {
    if (!value) return false;
    try {
      const u = new URL(`http://${value}`);
      return LOCAL_NAMES.has(u.hostname) && Number(u.port) === this.port;
    } catch {
      return false;
    }
  }

  /** Refuses another Host (DNS rebinding), another site's Origin, a POST that is not JSON. */
  refused(req) {
    if (!this.ownHost(req.headers.host)) return { status: 403, error: "host non ammesso" };
    const origin = req.headers.origin;
    if (origin !== undefined) {
      let ok = false;
      try {
        const u = new URL(origin);
        ok = u.protocol === "http:" && this.ownHost(u.host);
      } catch {
        ok = false;
      }
      if (!ok) return { status: 403, error: "origine non ammessa" };
    }
    if (req.method === "POST" && !/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) {
      return { status: 415, error: "serve content-type application/json" };
    }
    return undefined;
  }

  state() {
    const s = this.session;
    return {
      identity: { label: s.name(), port: this.port, version: VERSION },
      root: s.root ? s.root.replace(/\\/g, "/") : null,
      tabs: s.tabs.map((t) => ({ id: t.id, name: t.doc.name, type: t.doc.type, file: t.file, path: t.file ? s.display(t.file) : null, dirty: t.dirty, stale: !!t.stale, example: !!t.example, version: t.version })),
      active: s.active ?? null,
      types: Object.values(TYPES).map((t) => ({ type: t.TYPE, title: t.TITLE })),
    };
  }

  async handle(req, res) {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    const no = this.refused(req);
    if (no) return json(res, no.status, { error: no.error });
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    const s = this.session;
    // the folder the page's links are relative to: the project folder, or the examples folder when the
    // request comes from an example's tab (the page names its active tab in this header)
    const base = s.baseOf(String(req.headers["x-schemes-tab"] ?? "")) ?? undefined;

    if (req.method === "GET" && path === "/api/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write("retry: 1000\n\n");
      this.clients.add(res);
      s.viewers = this.clients.size;
      req.on("close", () => {
        this.clients.delete(res);
        s.viewers = this.clients.size;
      });
      return;
    }
    if (req.method === "GET" && path === "/api/state") return json(res, 200, this.state());
    if (req.method === "GET" && path === "/api/files") {
      // the Open menu lists the files not open yet; with ?except=<tab> (import legend) all but that tab's
      const except = url.searchParams.get("except");
      const skip = except ? new Set(s.tabs.filter((t) => t.id === except).map((t) => t.file)) : new Set(s.tabs.map((t) => t.file).filter(Boolean));
      // with the type of each (as written in the file: only read, not checked; null when it can't be read)
      const typeOfFile = (f) => {
        try {
          const t = JSON.parse(readFileSync(f, "utf8")).type;
          return TYPES[t] ? t : null;
        } catch {
          return null;
        }
      };
      return json(res, 200, { root: s.root ? s.root.replace(/\\/g, "/") : null, files: s.files().filter((f) => !skip.has(f)).map((f) => ({ file: f, name: s.display(f), type: typeOfFile(f) })) });
    }
    // the Open dialog: folders and .schema files of the project folder, and the open tabs (with unsaved changes or not)
    if (req.method === "GET" && path === "/api/tree") {
      if (!s.root) return json(res, 409, { error: "nessuna cartella di progetto" });
      const root = s.root.replace(/\\/g, "/");
      const open = s.tabs.filter((t) => t.file && !t.example && inside(s.root, t.file)).map((t) => ({ tab: t.id, path: s.display(t.file), dirty: !!t.dirty, stale: !!t.stale }));
      return json(res, 200, { root, name: root.split("/").pop() || root, tree: tree(s.root), open });
    }
    // what a rename or a delete would touch, for the dialog's confirmation
    if (req.method === "GET" && path === "/api/fs/info") {
      if (!s.root) return json(res, 409, { error: "nessuna cartella di progetto" });
      try {
        return json(res, 200, info(s.root, String(url.searchParams.get("path") ?? "")));
      } catch (e) {
        return json(res, e.status ?? 400, { error: e.message });
      }
    }
    // a form linked to a relational scheme: the relational schemes of the project folder (open ones too)
    if (req.method === "GET" && path === "/api/relational") {
      const out = [];
      for (const f of s.files(undefined, base)) {
        try {
          if (s.readScheme(f).doc.type === "relational") out.push({ file: s.display(f, base), name: s.readScheme(f).doc.name });
        } catch {
          // not a scheme that can be read: not listed
        }
      }
      return json(res, 200, { files: out });
    }
    // the schemes of a type in the project folder (a body container's pages: ?type=interface)
    if (req.method === "GET" && path === "/api/schemes") {
      const type = String(url.searchParams.get("type") ?? "");
      const out = [];
      for (const f of s.files(undefined, base)) {
        try {
          const { doc } = s.readScheme(f);
          if (!type || doc.type === type) out.push({ file: s.display(f, base), name: doc.name, type: doc.type });
        } catch {
          // not a scheme that can be read: not listed
        }
      }
      return json(res, 200, { files: out });
    }
    // a scheme of the project folder as it is now (an open tab's live document, else the file): a page
    // previewed in a body container. 404 when it can't be reached.
    if (req.method === "GET" && path === "/api/scheme") {
      const file = String(url.searchParams.get("file") ?? "");
      try {
        if (!s.linked(file, base)) throw Object.assign(new Error(`file non raggiungibile: ${file}`), { status: 404 });
        const { file: abs, doc } = s.readScheme(file, base);
        return json(res, 200, { doc, file: s.display(abs, base) });
      } catch (e) {
        return json(res, e.status ?? 404, { error: e.message });
      }
    }
    // …and the entities of one of them: each property with its data type, and whether it points at
    // another entity (a link from it: a foreign key). 404 when the file can't be reached any more.
    if (req.method === "GET" && path === "/api/entities") {
      const file = String(url.searchParams.get("file") ?? "");
      try {
        if (!s.linked(file, base)) throw Object.assign(new Error(`file non raggiungibile: ${file}`), { status: 404 });
        const { doc } = s.readScheme(file, base);
        if (doc.type !== "relational") throw Object.assign(new Error(`${file} non è uno schema relational`), { status: 400 });
        const sc = doc.schema;
        const entityIds = new Set(sc.entities.map((e) => e.id));
        const fk = new Set((sc.links ?? []).filter((l) => entityIds.has(l.to.id) || entityIds.has(l.from.id)).flatMap((l) => [l.from.id, l.to.id]).filter((id) => !entityIds.has(id)));
        return json(res, 200, {
          name: doc.name,
          entities: sc.entities.map((e) => ({ id: e.id, title: e.title, properties: e.properties.map((q) => ({ id: q.id, name: q.name, type: q.type ?? null, fk: fk.has(q.id) })) })),
        });
      } catch (e) {
        return json(res, e.status ?? 404, { error: e.message });
      }
    }
    if (req.method === "GET" && path === "/api/doc") {
      try {
        const tab = s.pick(url.searchParams.get("tab"));
        return json(res, 200, { tab: tab.id, version: tab.version, dirty: tab.dirty, doc: tab.doc });
      } catch (e) {
        return json(res, e.status ?? 404, { error: e.message });
      }
    }
    if (req.method === "GET" && path === "/api/whoami") {
      return json(res, 200, { app: "schemes", label: s.name(), port: this.port, root: s.root ?? null, active: s.active ?? null, viewers: s.viewers, chat: s.chat, pid: process.pid, boot: this.boot });
    }
    if (req.method === "POST" && path.startsWith("/api/")) {
      const data = await body(req);
      try {
        switch (path) {
          case "/api/open": {
            // from the Open menu: only files inside the project folder
            const root = s.requireRoot();
            const abs = resolve(root, String(data.file ?? ""));
            if (!inside(root, abs)) throw new Error("il file deve stare nella cartella del progetto");
            const tab = s.open(abs);
            return json(res, 200, { ok: true, tab: tab.id });
          }
          case "/api/fs": {
            // the Open dialog's file operations, inside the project folder only
            if (data.op === "mkdir") return json(res, 200, { ok: true, path: s.makeDir(data.dir, data.name) });
            if (data.op === "rename") return json(res, 200, { ok: true, ...s.renamePath(data.path, data.name) });
            if (data.op === "delete") return json(res, 200, { ok: true, path: s.removePath(data.path) });
            throw Object.assign(new Error("op sconosciuta: mkdir, rename o delete"), { status: 400 });
          }
          case "/api/open-example": {
            // the Examples page of the Docs tab: a scheme of the plugin's examples folder, by name (never saved)
            const tab = s.openExample(String(data.name ?? ""));
            return json(res, 200, { ok: true, tab: tab.id });
          }
          case "/api/open-linked": {
            // a scheme linked from another (a flowchart's subprocess): relative to the project folder, or absolute
            // only a .schema file that is there, never a network path (see Session.linked)
            const file = s.linked(String(data.file ?? ""), base);
            if (!file) throw new Error(`schema non trovato: ${String(data.file ?? "")} (solo file .schema sul computer, non percorsi di rete)`);
            const tab = s.open(file);
            return json(res, 200, { ok: true, tab: tab.id });
          }
          case "/api/exists": {
            // which of these linked files can be reached (paths as written in the scheme)
            const files = Array.isArray(data.files) ? data.files.slice(0, 500).map(String) : [];
            const out = {};
            // only .schema files, never a network path (see Session.linked)
            for (const f of files) out[f] = !!s.linked(f, base);
            return json(res, 200, { ok: true, exists: out });
          }
          case "/api/new": {
            const tab = s.newTab(String(data.type ?? "grid"));
            return json(res, 200, { ok: true, tab: tab.id, name: tab.doc.name });
          }
          case "/api/close":
            s.closeTab(String(data.tab));
            return json(res, 200, { ok: true });
          case "/api/reload":
            // the file changed on disk under unsaved changes: the file wins
            s.reload(String(data.tab));
            return json(res, 200, { ok: true });
          case "/api/keep-mine":
            // …or the unsaved changes do (the next save overwrites the file)
            s.keepMine(String(data.tab));
            return json(res, 200, { ok: true });
          case "/api/activate":
            s.activate(String(data.tab));
            return json(res, 200, { ok: true });
          case "/api/doc": {
            const version = s.update(String(data.tab), data.doc, data.base, String(data.client ?? "viewer"));
            return json(res, 200, { ok: true, version });
          }
          case "/api/save": {
            const tab = s.save(String(data.tab), { name: data.name, overwrite: data.overwrite === true });
            return json(res, 200, { ok: true, version: tab.version, name: tab.doc.name, path: s.display(tab.file) });
          }
          case "/api/target": {
            // where a save with this name would go, and whether it would overwrite another file
            const tab = s.pick(String(data.tab));
            const t = s.target(tab, data.name);
            return json(res, 200, { ok: true, name: t.name, path: s.display(t.file), exists: t.file !== tab.file && existsSync(t.file) });
          }
          case "/api/import-legend": {
            const r = s.importLegend(String(data.tab), String(data.file ?? ""));
            return json(res, 200, { ok: true, colors: r.colors, icons: r.icons, described: r.described, from: s.display(r.from) });
          }
          case "/api/shutdown": {
            // this chat's next server takes the port: this one saves what it holds and stops
            if (String(data.chat ?? "") !== s.chat || !this.onShutdown) return json(res, 403, { error: "non è il server di questa chat" });
            json(res, 200, { ok: true });
            setImmediate(() => this.onShutdown());
            return;
          }
          case "/api/selection":
            s.setSelection(String(data.tab), data.selection);
            return json(res, 200, { ok: true });
          case "/api/rendered":
            s.renderDone(String(data.id), typeof data.svg === "string" ? data.svg : pngOf(data.png), data.error ? String(data.error) : undefined, data);
            return json(res, 200, { ok: true });
        }
      } catch (e) {
        return json(res, e.status ?? 400, { error: e.message, exists: e.exists === true || undefined, example: e.example === true || undefined });
      }
      return json(res, 404, { error: "unknown endpoint" });
    }
    if (req.method === "GET") {
      if (path === "/favicon.ico") {
        res.writeHead(302, { location: "/favicon.svg" });
        res.end();
        return;
      }
      const rel = path === "/" ? "index.html" : decodeURIComponent(path.slice(1));
      const file = resolve(this.dir, normalize(rel));
      if (!inside(this.dir, file) || !existsSync(file) || statSync(file).isDirectory()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const cache = rel.startsWith("vendor/") ? "max-age=86400" : "no-cache";
      res.writeHead(200, { "content-type": TYPES_MIME[extname(file)] ?? "application/octet-stream", "cache-control": cache });
      res.end(readFileSync(file));
      return;
    }
    res.writeHead(405);
    res.end();
  }
}
