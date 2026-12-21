// The chat's state: the project folder, the open schemes (one tab each, saved or not), the file
// watcher, the editor's selection and the render requests sent to the editor (screenshots).
// The server holds the live document of every tab: the editor and the AI chat both change it there,
// and "save" writes it to its .schema file.
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, unwatchFile, watchFile, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { aiText, EXT, newFile, normalizeFile, sameButMeasured, serializeFile, TYPES, typeOf, validName } from "../web/schema.js";
import { fileURLToPath } from "node:url";
import { appChatTitle } from "./chatname.mjs";
import { makeDir, removePath, renamePath } from "./files.mjs";

export const slash = (p) => p.replace(/\\/g, "/");

/** True when `file` is strictly inside `dir` (relative path, not a string prefix). */
export function within(dir, file) {
  const r = relative(dir, file);
  return !!r && !r.startsWith("..") && !isAbsolute(r);
}

/** A Windows device name (CON, NUL, COM1…, with any extension) or a name with a colon (a stream). */
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

/**
 * True when `file` is inside `dir` for real: the links on the way (symlinks, junctions) followed, so a
 * link in the folder can't lead out of it, and no part of the path is a device name or has a colon.
 * A file not there yet counts by its nearest folder that is.
 */
export function inside(dir, file) {
  if (!within(dir, file)) return false;
  if (relative(dir, file).split(/[\\/]/).some((part) => DEVICE.test(part.trim()) || part.includes(":"))) return false;
  try {
    const real = realpathSync.native(dir);
    let at = file;
    while (!existsSync(at)) {
      const up = dirname(at);
      if (up === at) return false;
      at = up;
    }
    const r = realpathSync.native(at);
    return r === real || within(real, r);
  } catch {
    return false;
  }
}

/** A network path (UNC: \\host\share, //host/share, \\?\UNC\…): never touched for a link found in a file. */
export function isNetworkPath(p) {
  return /^[\\/]{2}/.test(String(p ?? ""));
}

export function dataDir() {
  return process.env.CLAUDE_PLUGIN_DATA || join(homedir(), ".claude", "schemes-plugin");
}

export function chatId() {
  return process.env.CLAUDE_CODE_SESSION_ID || "default";
}

export function defaultLabel() {
  const id = process.env.CLAUDE_CODE_SESSION_ID;
  return id ? `chat ${id.slice(0, 4)}` : "chat";
}

const fail = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });

/** The plugin's sample schemes (`examples/`): opened where they are, changed freely, never saved (the Examples page of the Docs tab). */
export const EXAMPLES_DIR = join(dirname(dirname(fileURLToPath(import.meta.url))), "examples");
const notSaved = (tab) => fail(`${tab.doc.name} è un esempio del plugin: si può modificare ma non salvare`, 403, { example: true });


/** What the plugin remembers: the last project folder, and per chat its folder and tabs (drafts included). */
export class MemoryStore {
  constructor(dir = dataDir()) {
    this.file = join(dir, "memory.json");
  }
  read() {
    try {
      return JSON.parse(readFileSync(this.file, "utf8"));
    } catch {
      return { chats: {} };
    }
  }
  write(data) {
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file, JSON.stringify(data, null, 1));
    } catch {
      // memory is a convenience: never fail a tool for it
    }
  }
  chat(id) {
    return this.read().chats?.[id];
  }
  lastRoot() {
    return this.read().lastRoot;
  }
  save(id, state) {
    const data = this.read();
    data.chats = data.chats ?? {};
    data.chats[id] = { ...state, at: new Date().toISOString() };
    if (state.root) data.lastRoot = state.root;
    const keys = Object.keys(data.chats).sort((a, b) => String(data.chats[b].at).localeCompare(String(data.chats[a].at)));
    for (const k of keys.slice(30)) delete data.chats[k];
    this.write(data);
  }
}

export class Session extends EventEmitter {
  constructor({ memory = new MemoryStore(), chat = chatId(), titleOf = appChatTitle, restore = true, poll = 400, examples = EXAMPLES_DIR } = {}) {
    super();
    this.examples = examples;
    this.memory = memory;
    this.chat = chat;
    this.titleOf = titleOf;
    this.poll = poll;
    /** @type {string|undefined} the project folder, asked to the user at the start */
    this.root = undefined;
    /** @type {{id:string, file:string|null, doc:object, version:number, dirty:boolean, stale?:boolean, text?:string, selection?:object}[]} */
    this.tabs = [];
    this.active = undefined;
    this.viewers = 0;
    this.label = undefined;
    /** @type {number|undefined} the editor's port: remembered, so this chat finds it again next time */
    this.port = undefined;
    this.appTitle = undefined;
    this.pending = new Map();
    this.counter = 0;
    this.tabCounter = 0;
    this.rememberTimer = null;
    this.refreshTitle();
    this.titleTimer = setInterval(() => this.refreshTitle(), 4000);
    this.titleTimer.unref();
    if (restore) this.restore();
  }

  restore() {
    const saved = this.memory.chat(this.chat);
    if (!saved?.root || !existsSync(saved.root)) return;
    this.root = saved.root;
    this.label = saved.label;
    let activeId;
    for (const t of saved.tabs ?? []) {
      try {
        let tab;
        if (t.draft) {
          tab = this.addTab(t.file && existsSync(t.file) ? t.file : null, normalizeFile(t.draft), { dirty: true });
          if (tab.file) tab.text = readFileSync(tab.file, "utf8");
        } else if (t.file && existsSync(t.file)) {
          tab = this.addTab(t.file, normalizeFile(readFileSync(t.file, "utf8")));
        }
        if (tab && t.active) activeId = tab.id;
      } catch {
        // unreadable: skip
      }
    }
    this.active = activeId ?? this.tabs[0]?.id;
  }

  name() {
    return this.appTitle ?? this.label ?? defaultLabel();
  }

  refreshTitle() {
    const title = this.titleOf();
    if (title !== this.appTitle) {
      this.appTitle = title;
      this.emit("state");
    }
  }

  close() {
    clearInterval(this.titleTimer);
    if (this.rememberTimer) {
      clearTimeout(this.rememberTimer);
      this.rememberNow();
    }
    for (const t of this.tabs) if (t.file) unwatchFile(t.file);
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error("plugin chiuso"));
    }
    this.pending.clear();
  }

  // ------------------------------------------------------------ project folder

  /** Any path of the computer: absolute, relative to the project folder (or the cwd), or starting with ~. */
  resolve(file, base = this.root ?? process.cwd()) {
    if (typeof file !== "string" || !file.trim()) throw fail("serve un percorso");
    let f = file.trim().replace(/^["']|["']$/g, "");
    if (f === "~" || /^~[\\/]/.test(f)) f = join(homedir(), f.slice(1));
    return slash(resolve(base, f));
  }

  /**
   * A scheme linked from another (a flowchart's subprocess: relative to the project folder, or absolute,
   * with or without .schema): the path of that .schema file, or undefined when it isn't there.
   * Network paths (\\host\share, //host/share) are refused without touching them: a file received from
   * someone else could otherwise make Windows contact a server of theirs (and send it the login hash).
   */
  linked(file, base = this.root ?? process.cwd()) {
    let abs;
    try {
      abs = this.resolve(file, base);
    } catch {
      return undefined;
    }
    if (isNetworkPath(abs) || isNetworkPath(String(file).trim())) return undefined;
    if (extname(abs).toLowerCase() !== EXT) abs = `${abs}${EXT}`;
    try {
      return existsSync(abs) && !statSync(abs).isDirectory() ? abs : undefined;
    } catch {
      return undefined;
    }
  }

  setProject(folder, { create = false } = {}) {
    const abs = this.resolve(folder, process.env.CLAUDE_PROJECT_DIR || process.cwd());
    if (!existsSync(abs)) {
      if (!create) throw fail(`la cartella non esiste: ${abs}. Chiedi all'utente se crearla, poi richiama schemes_project con create=true.`);
      mkdirSync(abs, { recursive: true });
    } else if (!statSync(abs).isDirectory()) {
      throw fail(`non è una cartella: ${abs}`);
    }
    this.root = abs;
    this.remember();
    this.emit("state");
    return abs;
  }

  requireRoot() {
    if (!this.root) throw fail("nessuna cartella di progetto: chiedi all'utente quale usare (di solito una cartella 'schemes') e chiama schemes_project", 409);
    return this.root;
  }

  /** How a file is shown: relative to the project folder when inside it. */
  display(file, base = this.root) {
    if (!file) return "(non salvato)";
    const abs = resolve(file);
    return base && within(base, abs) ? slash(relative(base, abs)) : slash(abs);
  }

  /**
   * The folder a tab's links are relative to: the project folder; for an example of the plugin, the
   * examples folder (so its links open the other examples, never a file of the project with that name).
   */
  baseOf(ref) {
    const tab = ref && typeof ref === "object" ? ref : this.tabs.find((t) => t.id === ref);
    return tab?.example ? slash(this.examples) : this.root;
  }

  /** The .schema files of the project folder (and its subfolders), for the editor's Open menu. */
  files(limit = 2000, root = this.root) {
    if (!root) return [];
    const out = [];
    const walk = (dir, depth) => {
      if (out.length >= limit || depth > 6) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (out.length >= limit) return;
        if (e.isDirectory()) {
          if (!e.name.startsWith(".") && e.name !== "node_modules") walk(join(dir, e.name), depth + 1);
        } else if (e.name.toLowerCase().endsWith(EXT)) out.push(slash(join(dir, e.name)));
      }
    };
    walk(root, 0);
    return out;
  }

  // ------------------------------------------------------------ tabs

  addTab(file, doc, { dirty = false, example = false } = {}) {
    const tab = { id: `t${++this.tabCounter}`, file: file ? slash(file) : null, doc, version: 1, dirty };
    if (file && !dirty) tab.text = serializeFile(doc);
    if (example) tab.example = true;
    this.tabs.push(tab);
    if (tab.file && !example) this.watch(tab);
    return tab;
  }

  /** True for a file of the plugin's examples folder (changed freely, never saved). */
  isExample(file) {
    return !!this.examples && extname(String(file)).toLowerCase() === EXT && inside(this.examples, file);
  }

  /** Opens one of the plugin's examples by its name (`order-flow` or `order-flow.schema`), without a project folder: it can be changed, not saved. */
  openExample(name, opts) {
    const n = String(name ?? "").trim().replace(/\.schema$/i, "");
    if (!/^[\w-]+$/.test(n)) throw fail(`esempio inesistente: ${name}`, 404);
    const file = join(this.examples, `${n}${EXT}`);
    if (!existsSync(file)) throw fail(`esempio inesistente: ${name}`, 404);
    return this.open(slash(file), opts);
  }

  /** The names of the plugin's examples. */
  exampleNames() {
    try {
      return readdirSync(this.examples).filter((f) => f.endsWith(EXT)).map((f) => f.slice(0, -EXT.length)).sort();
    } catch {
      return [];
    }
  }

  watch(tab) {
    watchFile(tab.file, { interval: this.poll }, () => this.onDisk(tab));
  }

  /** The file changed on disk (not by a save of ours): a clean tab reloads it. */
  onDisk(tab) {
    if (!this.tabs.includes(tab) || !tab.file) return;
    let text;
    try {
      text = readFileSync(tab.file, "utf8");
    } catch {
      return;
    }
    if (text === tab.text) return;
    tab.text = text;
    // the user's unsaved changes stay, but the tab says the file changed: reload it, or keep them
    // (the next save overwrites it)
    if (tab.dirty) {
      if (!tab.stale) {
        tab.stale = true;
        this.emit("state");
      }
      return;
    }
    try {
      tab.doc = normalizeFile(text);
    } catch {
      return; // half-written or invalid: wait for the next change
    }
    tab.version++;
    this.emit("doc", { tab: tab.id, version: tab.version, origin: "disk" });
    this.emit("state");
  }

  /** The file of a tab again, its unsaved changes dropped (after it changed on disk under them). */
  reload(ref) {
    const tab = this.pick(ref);
    if (!tab.file) throw fail("lo schema non è mai stato salvato: non c'è un file da ricaricare");
    const text = readFileSync(tab.file, "utf8");
    tab.doc = normalizeFile(text);
    tab.text = text;
    tab.dirty = false;
    tab.dirtyShown = false;
    tab.stale = false;
    tab.version++;
    this.emit("doc", { tab: tab.id, version: tab.version, origin: "disk" });
    this.remember();
    this.emit("state");
    return tab;
  }

  /** The unsaved changes of a tab stay over the file changed on disk: the warning goes, the next save overwrites it. */
  keepMine(ref) {
    const tab = this.pick(ref);
    if (!tab.stale) return tab;
    tab.stale = false;
    this.emit("state");
    return tab;
  }

  /** A tab by id, file path or scheme name; without `ref` the active one. */
  pick(ref) {
    if (ref === undefined || ref === null || ref === "") {
      const t = this.tabs.find((x) => x.id === this.active);
      if (!t) throw fail("nessuno schema aperto nell'editor", 404);
      return t;
    }
    const r = String(ref);
    let t = this.tabs.find((x) => x.id === r);
    if (!t) {
      let abs;
      try {
        abs = this.resolve(r);
      } catch {
        abs = undefined;
      }
      t = this.tabs.find((x) => x.file && (x.file === abs || x.file === `${abs}${EXT}`));
    }
    if (!t) t = this.tabs.find((x) => x.doc.name === r.replace(/\.schema$/i, ""));
    if (!t) throw fail(`schema non aperto: ${r}`, 404);
    return t;
  }

  /** A name not used by an open tab nor by a file of the project folder: <prefix>-1, <prefix>-2… */
  /**
   * The name of a new scheme: `prefix-N`, N one more than the highest number of the names + New
   * makes (any type: relational-1, architecture-2, wireframe-3…) among the open tabs and the files of
   * the project folder, so the number grows and is never shared by two new schemes.
   */
  freeName(prefix = "untitled") {
    const made = new RegExp(`^(?:${[...new Set(Object.values(TYPES).map((t) => t.NAME ?? t.TYPE))].join("|")})-(\\d+)$`, "i");
    const names = this.tabs.map((t) => t.doc.name);
    if (this.root) {
      try {
        for (const f of readdirSync(this.root)) if (f.toLowerCase().endsWith(EXT)) names.push(f.slice(0, -EXT.length));
      } catch {}
    }
    let top = 0;
    for (const name of names) {
      const m = made.exec(String(name ?? ""));
      if (m) top = Math.max(top, Number(m[1]));
    }
    return `${prefix}-${top + 1}`;
  }

  /** A new, unsaved scheme ("+ New"): named after its type and a number (relational-1, architecture-2…) until it is saved. */
  newTab(type = "grid", name, { activate = true } = {}) {
    this.requireRoot();
    const t = typeOf(type);
    const n = name === undefined ? this.freeName(t.NAME ?? t.TYPE) : validName(name);
    if (!n) throw fail(`nome non valido: ${name}`);
    const tab = this.addTab(null, newFile(type, n), { dirty: true });
    if (activate || !this.active) this.active = tab.id;
    this.remember();
    this.emit("state");
    if (activate) this.emit("focus", tab.id);
    return tab;
  }

  /** Opens a .schema file (any path; relative paths start from the project folder). */
  open(file, { activate = true } = {}) {
    let abs = this.resolve(file);
    if (!existsSync(abs) && extname(abs).toLowerCase() !== EXT && existsSync(`${abs}${EXT}`)) abs = `${abs}${EXT}`;
    const example = this.isExample(abs);
    if (!example) this.requireRoot();
    if (!existsSync(abs)) throw fail(`file inesistente: ${this.display(abs)}`, 404);
    if (statSync(abs).isDirectory()) throw fail(`è una cartella: ${file}`);
    let tab = this.tabs.find((t) => t.file === abs);
    if (!tab) {
      const text = readFileSync(abs, "utf8");
      let doc;
      try {
        doc = normalizeFile(text);
      } catch (e) {
        throw fail(`${this.display(abs)} non è uno schema valido: ${e.message}`);
      }
      tab = this.addTab(abs, doc, { example });
      tab.text = text;
    }
    if (activate || !this.active) this.active = tab.id;
    this.remember();
    this.emit("state");
    if (activate) this.emit("focus", tab.id);
    return tab;
  }

  closeTab(ref) {
    const tab = this.pick(ref);
    if (tab.file) unwatchFile(tab.file);
    this.tabs = this.tabs.filter((t) => t !== tab);
    if (this.active === tab.id) this.active = this.tabs[0]?.id;
    this.remember();
    this.emit("state");
    return tab;
  }

  // ------------------------------------------------------------ files (the Open dialog)

  /** A new folder in the project folder (`dir` empty) or in one of its folders. */
  makeDir(dir, name) {
    const path = makeDir(this.requireRoot(), dir, name);
    this.emit("state");
    return path;
  }

  /**
   * Renames a .schema file or a folder of the project; the open tabs in it follow, with their unsaved
   * changes. A renamed file's scheme takes the new name (in the file and in its tab).
   */
  renamePath(path, name) {
    const root = this.requireRoot();
    const { from, to, type, text } = renamePath(root, path, name);
    const f = slash(from);
    const t = slash(to);
    if (f !== t) {
      for (const tab of this.tabs) {
        if (!tab.file || tab.example || !(tab.file === f || tab.file.startsWith(`${f}/`))) continue;
        unwatchFile(tab.file);
        tab.file = tab.file === f ? t : `${t}${tab.file.slice(f.length)}`;
        if (type === "file") {
          tab.doc = { ...tab.doc, name: t.split("/").pop().slice(0, -EXT.length) };
          if (text !== undefined) tab.text = text;
        }
        this.watch(tab);
      }
      this.remember();
    }
    this.emit("state");
    return { from: slash(relative(root, from)), to: slash(relative(root, to)) };
  }

  /** Deletes a .schema file or a folder of the project with what is in it; the tabs in it close. */
  removePath(path) {
    const root = this.requireRoot();
    const gone = slash(removePath(root, path));
    for (const tab of this.tabs.filter((x) => x.file && !x.example && (x.file === gone || x.file.startsWith(`${gone}/`)))) {
      unwatchFile(tab.file);
      this.tabs = this.tabs.filter((x) => x !== tab);
      if (this.active === tab.id) this.active = this.tabs[0]?.id;
    }
    this.remember();
    this.emit("state");
    return slash(relative(root, gone));
  }

  activate(ref) {
    const tab = this.pick(ref);
    this.active = tab.id;
    this.remember();
    this.emit("state");
    return tab;
  }

  /** The editor sends the whole document: refused when it started from an older version. */
  update(ref, doc, base, origin = "viewer") {
    const tab = this.pick(ref);
    if (base !== undefined && Number(base) !== tab.version) throw fail("lo schema è cambiato nel frattempo: ricaricalo", 409);
    const next = normalizeFile(doc);
    next.name = tab.doc.name; // renaming happens only when saving
    next.created = tab.doc.created;
    // the AI notes are written by the AI chat only: whatever the editor sends, they stay
    delete next.ai;
    if (tab.doc.ai) next.ai = tab.doc.ai;
    if (JSON.stringify(next.schema) === JSON.stringify(tab.doc.schema)) return tab.version;
    // only the heights the editor measures changed (an estimate corrected, e.g. just after opening a file):
    // the document follows, but it is no change of the user's (no "unsaved", same modified date)
    const measured = sameButMeasured(next.type, next.schema, tab.doc.schema);
    next.modified = measured ? tab.doc.modified : new Date().toISOString();
    tab.doc = next;
    tab.version++;
    if (!measured) tab.dirty = true;
    this.emit("doc", { tab: tab.id, version: tab.version, origin });
    this.remember();
    this.emitDirty(tab);
    return tab.version;
  }

  /** The AI chat's edits: `fn(schema)` returns the new schema; the editor reloads it. */
  change(ref, fn) {
    const tab = this.pick(ref);
    const schema = fn(structuredClone(tab.doc.schema), tab);
    tab.doc = normalizeFile({ ...tab.doc, schema, modified: new Date().toISOString() });
    tab.version++;
    tab.dirty = true;
    this.emit("doc", { tab: tab.id, version: tab.version, origin: "claude" });
    this.remember();
    this.emitDirty(tab);
    return tab;
  }

  /** The AI notes of a tab (the AI chat only): `text` replaces them, or is added at the end with `append`. */
  setAi(ref, text, { append = false } = {}) {
    const tab = this.pick(ref);
    const t = String(text ?? "");
    const ai = aiText(append && tab.doc.ai ? `${tab.doc.ai}\n${t}` : t);
    if (ai === (tab.doc.ai ?? "")) return tab;
    const doc = { ...tab.doc, modified: new Date().toISOString() };
    if (ai) doc.ai = ai;
    else delete doc.ai;
    tab.doc = doc;
    tab.version++;
    tab.dirty = true;
    this.emit("doc", { tab: tab.id, version: tab.version, origin: "claude" });
    this.remember();
    this.emitDirty(tab);
    return tab;
  }

  emitDirty(tab) {
    if (tab.dirtyShown !== tab.dirty) {
      tab.dirtyShown = tab.dirty;
      this.emit("state");
    }
  }

  /** Where a save with this name goes: next to the tab's file, or in the project folder. */
  target(tab, name, ext = EXT) {
    const n = validName(String(name ?? tab.doc.name).replace(/\.(png|svg)$/i, ""));
    if (!n) throw fail(`nome non valido: ${name}`);
    // an example's image goes into the project folder, never into the plugin's
    const dir = tab.file && !tab.example ? dirname(tab.file) : this.requireRoot();
    return { name: n, file: slash(join(dir, `${n}${ext}`)) };
  }

  /**
   * Writes the image of a tab as `<name>.png` (a PNG Buffer) or `<name>.svg` (the SVG text) next to its
   * file (or in the project folder). Another existing file is replaced only with `overwrite` (otherwise
   * status 409 and `exists`).
   */
  writeExport(ref, name, image, { overwrite = false } = {}) {
    const tab = this.pick(ref);
    const svg = typeof image === "string";
    if (svg && !/^<svg[\s>]/.test(image)) throw fail("SVG non valido");
    if (!svg && (!Buffer.isBuffer(image) || image.length < 8 || image.readUInt32BE(0) !== 0x89504e47)) throw fail("PNG non valido");
    const { file } = this.target(tab, name, svg ? ".svg" : ".png");
    if (existsSync(file)) {
      if (statSync(file).isDirectory()) throw fail(`è una cartella: ${this.display(file)}`);
      if (!overwrite) throw fail(`esiste già: ${this.display(file)}`, 409, { exists: true, file });
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, image);
    return file;
  }

  /** The scheme of another file (its live, maybe unsaved, version when it is open in a tab). */
  readScheme(file, base = this.root ?? process.cwd()) {
    let abs = this.resolve(file, base);
    if (!existsSync(abs) && extname(abs).toLowerCase() !== EXT && existsSync(`${abs}${EXT}`)) abs = `${abs}${EXT}`;
    const open = this.tabs.find((t) => t.file === abs);
    if (open) return { file: abs, doc: open.doc };
    if (!existsSync(abs) || statSync(abs).isDirectory()) throw fail(`file inesistente: ${this.display(abs)}`, 404);
    try {
      return { file: abs, doc: normalizeFile(readFileSync(abs, "utf8")) };
    } catch (e) {
      throw fail(`${this.display(abs)} non è uno schema valido: ${e.message}`);
    }
  }

  /** Adds the colors and icons of another scheme (with their descriptions) to a tab's legend. */
  importLegend(ref, from) {
    const tab = this.pick(ref);
    const src = this.readScheme(from);
    if (src.doc.type !== tab.doc.type) throw fail(`${this.display(src.file)} è uno schema ${src.doc.type}, non ${tab.doc.type}`);
    const type = typeOf(tab.doc.type);
    if (!type.importLegend) throw fail(`gli schemi ${tab.doc.type} non hanno una legenda da importare`);
    let result;
    this.change(tab.id, (schema) => {
      result = type.importLegend(schema, src.doc.schema);
      return schema;
    });
    return { ...result, from: src.file, tab };
  }

  /**
   * Saves a tab as `name` (default its own name). A different existing file is overwritten only
   * with `overwrite` (otherwise status 409 and `exists`).
   */
  save(ref, { name, overwrite = false } = {}) {
    const tab = this.pick(ref);
    if (tab.example) throw notSaved(tab);
    const { name: n, file } = this.target(tab, name);
    const other = file !== tab.file && existsSync(file);
    if (other && statSync(file).isDirectory()) throw fail(`è una cartella: ${this.display(file)}`);
    if (other && !overwrite) throw fail(`esiste già: ${this.display(file)}`, 409, { exists: true, file });
    const doc = { ...tab.doc, name: n, modified: new Date().toISOString() };
    const text = serializeFile(doc);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    // another tab on the overwritten file is closed: this one replaces it (also as the active tab)
    for (const t of this.tabs.filter((x) => x !== tab && x.file === file)) {
      unwatchFile(t.file);
      this.tabs = this.tabs.filter((x) => x !== t);
      if (this.active === t.id) this.active = tab.id;
    }
    if (tab.file !== file) {
      if (tab.file) unwatchFile(tab.file);
      tab.file = file;
      this.watch(tab);
    }
    tab.doc = doc;
    tab.text = text;
    tab.dirty = false;
    tab.dirtyShown = false;
    tab.stale = false;
    tab.version++;
    this.emit("doc", { tab: tab.id, version: tab.version, origin: "save" });
    this.remember();
    this.emit("state");
    return tab;
  }

  setSelection(ref, selection) {
    try {
      const tab = this.pick(ref);
      tab.selection = selection && typeof selection === "object" ? { ...selection, at: Date.now() } : undefined;
    } catch {
      // a tab closed meanwhile
    }
  }

  // ------------------------------------------------------------ memory

  remember() {
    clearTimeout(this.rememberTimer);
    this.rememberTimer = setTimeout(() => this.rememberNow(), 500);
    this.rememberTimer.unref?.();
  }

  rememberNow() {
    this.rememberTimer = null;
    this.memory.save(this.chat, {
      ...(this.port ? { port: this.port } : {}),
      root: this.root,
      label: this.label,
      tabs: this.tabs.filter((t) => !t.example).map((t) => ({ file: t.file, active: t.id === this.active, ...(t.dirty ? { draft: t.doc } : {}) })),
    });
  }

  // ------------------------------------------------------------ rendering (in the browser)

  /** Asks the editor to draw a tab to PNG. Resolves with { png: Buffer, width, height }. */
  /** `cell`: the size in px of a cell in the image (export); without it, an image for the AI chat to look at. */
  render(ref, { timeout = 20000, cell, names, format, background, layer } = {}) {
    const tab = this.pick(ref);
    if (this.viewers === 0) return Promise.reject(new Error("nessun editor aperto nel browser: l'immagine la disegna l'editor. Apri l'indirizzo (schemes_tabs) e riprova."));
    const id = `r${++this.counter}`;
    return new Promise((ok, ko) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        ko(new Error("l'editor non ha risposto in tempo (la pagina è aperta?)"));
      }, timeout);
      this.pending.set(id, { resolve: ok, reject: ko, timer });
      this.emit("render", { id, tab: tab.id, doc: tab.doc, cell, names, format, background, layer: layer === undefined || layer === null ? undefined : String(layer) });
    });
  }

  /** The image drawn by the editor: a PNG (Buffer) or an SVG (text). */
  renderDone(id, image, error, meta = {}) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    if (error || !image) p.reject(new Error(error || "rendering fallito"));
    else p.resolve({ [typeof image === "string" ? "svg" : "png"]: image, width: Number(meta.width) || 0, height: Number(meta.height) || 0 });
  }
}

