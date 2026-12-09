// The Open dialog's file operations: the tree of the project folder (folders and .schema files) and
// create / rename / delete, never outside the project folder. Paths are relative to the project
// folder, with forward slashes.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { EXT, serializeFile, TYPES } from "../web/schema.js";
import { inside, isNetworkPath, slash, within } from "./session.mjs";

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const hidden = (name) => name.startsWith(".") || name === "node_modules";
const isScheme = (name) => name.toLowerCase().endsWith(EXT);
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
/** How deep the tree goes, and how many entries at most (a project folder that is a whole disk stays usable). */
const MAX_DEPTH = 8;
const MAX_ENTRIES = 5000;

/** A path from the editor, absolute, refused when it leaves the project folder (`strict`: the folder itself too). */
function locate(root, path, strict = true) {
  if (typeof path !== "string") throw fail("serve un percorso");
  const rel = path.trim();
  if (/[\u0000-\u001f]/.test(rel)) throw fail("percorso non valido");
  const full = resolve(root, rel || ".");
  if (full === resolve(root)) {
    if (strict) throw fail(`'${rel}' non è dentro la cartella del progetto`);
    return full;
  }
  if (!inside(root, full)) throw fail(`'${rel}' è fuori dalla cartella del progetto`);
  return full;
}

const rel = (root, full) => slash(relative(root, full));

/** A new name for a file or a folder: one segment, valid on Windows too, not hidden; `.schema` added to a file's. */
export function checkName(raw, type) {
  if (typeof raw !== "string") throw fail("serve un nome");
  let name = raw.trim();
  if (type === "file" && !isScheme(name)) name += EXT;
  const stem = type === "file" ? name.slice(0, -EXT.length) : name;
  if (!stem) throw fail("il nome è vuoto");
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(name)) throw fail(`'${name}': un nome non può contenere \\ / : * ? " < > |`);
  if (name.startsWith(".")) throw fail(`'${name}': un nome non può iniziare con un punto`);
  if (/[. ]$/.test(name)) throw fail(`'${name}': un nome non può finire con un punto o uno spazio`);
  if (RESERVED.test(name)) throw fail(`'${name}' è un nome riservato da Windows`);
  if (name.length > 120) throw fail("il nome è troppo lungo (al massimo 120 caratteri)");
  return name;
}

/** The kind of a .schema file as written in it (only read, not checked); null when it can't be read. */
function kindOf(file) {
  try {
    const t = JSON.parse(readFileSync(file, "utf8")).type;
    return TYPES[t] ? t : null;
  } catch {
    return null;
  }
}

/** The project folder as a tree: folders (empty ones too) and .schema files, folders first, by name. */
export function tree(root) {
  let count = 0;
  const walk = (dir, depth) => {
    const out = [];
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return out;
    }
    for (const e of entries) {
      if (hidden(e.name) || count >= MAX_ENTRIES) continue;
      const full = join(dir, e.name);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue; // gone meanwhile, or a broken link
      }
      if (st.isDirectory()) {
        count++;
        out.push({ name: e.name, path: rel(root, full), type: "dir", mtime: st.mtimeMs, children: depth < MAX_DEPTH ? walk(full, depth + 1) : [] });
      } else if (isScheme(e.name)) {
        count++;
        out.push({ name: e.name, path: rel(root, full), type: "file", mtime: st.mtimeMs, kind: kindOf(full) });
      }
    }
    return out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }) : a.type === "dir" ? -1 : 1));
  };
  return walk(root, 0);
}

/** Every .schema file of the project folder, absolute. */
function allSchemes(root) {
  const out = [];
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (hidden(e.name)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < MAX_DEPTH) walk(full, depth + 1);
      } else if (isScheme(e.name)) out.push(full);
    }
  };
  walk(root, 0);
  return out;
}

/** Every `file` written in a scheme (a subprocess, a page, a section row, a linked form, an Architecture link). */
function linksOf(value, out = []) {
  if (Array.isArray(value)) for (const v of value) linksOf(v, out);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "file" && typeof v === "string" && v.trim()) out.push(v.trim());
      else linksOf(v, out);
    }
  }
  return out;
}

/**
 * The .schema files outside `target` with a link that leads to it or into it. Links are relative to the
 * project folder, or absolute, with or without .schema; network paths are left alone.
 */
function linkersOf(root, target) {
  const same = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
  const hits = (to) => same(to, target) || within(target, to);
  const out = [];
  for (const file of allSchemes(root)) {
    if (same(file, target) || within(target, file)) continue;
    let doc;
    try {
      doc = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    const found = linksOf(doc?.schema).some((link) => {
      if (isNetworkPath(link)) return false;
      const to = resolve(root, link);
      return hits(to) || (extname(to).toLowerCase() !== EXT && hits(`${to}${EXT}`));
    });
    if (found) out.push(rel(root, file));
  }
  return out.sort();
}

/** What a rename or a delete would touch, for the dialog's confirmation. */
export function info(root, path) {
  const full = locate(root, path);
  if (!existsSync(full)) throw fail(`non esiste: ${path}`, 404);
  const dir = statSync(full).isDirectory();
  let schemes = 0;
  let others = 0;
  if (dir) {
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const f = join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (isScheme(e.name) && !hidden(e.name)) schemes++;
        else others++;
      }
    };
    walk(full);
  } else schemes = 1;
  return { path: rel(root, full), type: dir ? "dir" : "file", schemes, others, linkers: linkersOf(root, full) };
}

/** A new folder `name` in `dir` (the project folder itself when `dir` is empty). */
export function makeDir(root, dir, name) {
  const parent = locate(root, typeof dir === "string" ? dir : "", false);
  if (!existsSync(parent) || !statSync(parent).isDirectory()) throw fail(`non è una cartella: ${dir}`);
  const full = join(parent, checkName(name, "dir"));
  if (existsSync(full)) throw fail(`esiste già: ${rel(root, full)}`, 409);
  mkdirSync(full);
  return rel(root, full);
}

/**
 * Renames a .schema file or a folder in place. A file's scheme name (`name` in it) follows the file's,
 * so the tab and a save keep the new name. Gives the old and the new path (absolute), and the file's new text.
 */
export function renamePath(root, path, name) {
  const full = locate(root, path);
  if (!existsSync(full)) throw fail(`non esiste: ${path}`, 404);
  const type = lstatSync(full).isDirectory() ? "dir" : "file";
  if (type === "file" && !isScheme(full)) throw fail("si possono rinominare solo file .schema e cartelle");
  const target = join(dirname(full), checkName(name, type));
  if (target === full) return { from: full, to: full, type };
  // a change of case only is the same entry on Windows and macOS: let it through
  const caseOnly = target.toLowerCase() === full.toLowerCase();
  if (existsSync(target) && !caseOnly) throw fail(`esiste già: ${rel(root, target)}`, 409);
  renameSync(full, target);
  let text;
  if (type === "file") {
    try {
      const doc = JSON.parse(readFileSync(target, "utf8"));
      const stem = target.split(/[\\/]/).pop().slice(0, -EXT.length);
      if (doc && typeof doc === "object" && !Array.isArray(doc) && doc.name !== stem) {
        doc.name = stem;
        text = serializeFile(doc);
        writeFileSync(target, text);
      }
    } catch {
      // not a scheme that can be read: only the file's name changes
    }
  }
  return { from: full, to: target, type, text };
}

/** Deletes a .schema file, or a folder with everything in it. Not the project folder. */
export function removePath(root, path) {
  const full = locate(root, path);
  if (!existsSync(full)) throw fail(`non esiste: ${path}`, 404);
  const dir = lstatSync(full).isDirectory();
  if (!dir && !isScheme(full)) throw fail("si possono eliminare solo file .schema e cartelle");
  rmSync(full, { recursive: dir, force: false });
  return full;
}
