// The .schema file: a JSON document with the data common to every kind of scheme (name, type,
// version, dates) and a "schema" object that depends on the type. Shared by editor and server.
import * as grid from "./types/grid/model.js";
import * as relational from "./types/relational/model.js";
import * as flow from "./types/flow/model.js";
import * as iface from "./types/interface/model.js";
import * as software from "./types/software/model.js";

export const FORMAT_VERSION = 1;
export const EXT = ".schema";
/**
 * The kinds of scheme, by type name, in the order of the New menu. Each one has: TYPE, TITLE, empty(),
 * normalize(), describe(), applyOps(), OPS_HELP; NAME (optional): the start of the names of new ones.
 */
export const TYPES = { [flow.TYPE]: flow, [software.TYPE]: software, [relational.TYPE]: relational, [iface.TYPE]: iface, [grid.TYPE]: grid };
/** Other names of a type: the Interface scheme is called Wireframe (its files keep the type "interface"). */
export const TYPE_ALIASES = { wireframe: iface.TYPE, architecture: software.TYPE };

export function typeOf(name) {
  const t = TYPES[TYPE_ALIASES[name] ?? name];
  if (!t) throw new Error(`tipo di schema sconosciuto: ${name} (tipi: ${Object.keys(TYPES).join(", ")}; wireframe = interface, architecture = software)`);
  return t;
}

/** A new, empty scheme file. */
export function newFile(type = "grid", name = "untitled") {
  const now = new Date().toISOString();
  return { name, type: typeOf(type).TYPE, version: FORMAT_VERSION, created: now, modified: now, schema: typeOf(type).empty() };
}

/** Validates and cleans a scheme file (object or JSON text). Throws a readable error. */
export function normalizeFile(raw) {
  let f = raw;
  if (typeof raw === "string") {
    try {
      f = JSON.parse(raw);
    } catch (e) {
      throw new Error(`JSON non valido: ${e.message}`);
    }
  }
  if (!f || typeof f !== "object" || Array.isArray(f)) throw new Error("il file non contiene un oggetto JSON");
  const t = typeOf(f.type ?? "grid");
  const version = Number(f.version ?? FORMAT_VERSION);
  if (!Number.isInteger(version) || version < 1) throw new Error(`versione non valida: ${f.version}`);
  if (version > FORMAT_VERSION) throw new Error(`file della versione ${version}, questo plugin legge fino alla ${FORMAT_VERSION}: aggiornalo`);
  const date = (v) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : new Date().toISOString());
  const out = {
    name: typeof f.name === "string" && f.name.trim() ? f.name.trim().slice(0, 120) : "untitled",
    type: t.TYPE,
    version: FORMAT_VERSION,
    created: date(f.created),
    modified: date(f.modified ?? f.created),
  };
  // the AI notes: a text for the AI models only (written by the AI chat through MCP, read-only in the editor)
  const ai = aiText(f.ai);
  if (ai) out.ai = ai;
  out.schema = t.normalize(f.schema);
  // the links of the whole scheme to other files (the Description tab), the same in every type
  const docs = schemeDocs(f.schema?.docs);
  if (docs.length) out.schema.docs = docs;
  return out;
}

/** The links of a scheme to other files ({ label, file }; cleaned, [] when none). */
export function schemeDocs(v) {
  return software.docsOf(v).slice(0, software.MAX_DOCS);
}

/**
 * The AI chat's edit of the scheme's links to other files (an op of every type): { op: "docs", docs } sets
 * the list (null or [] removes it), { op: "doc", file, label? } adds one, { op: "undoc", file } removes one.
 * Returns the line of result, or null when the op is not one of these.
 */
export function applyDocsOp(schema, op) {
  if (!op || !["docs", "doc", "undoc"].includes(op.op)) return null;
  let list = schemeDocs(schema.docs);
  if (op.op === "docs") {
    if (op.docs !== null && op.docs !== undefined && !Array.isArray(op.docs)) throw new Error("docs è una lista di { label, file }");
    list = schemeDocs(op.docs ?? []);
  } else {
    const file = typeof op.file === "string" ? op.file.trim() : "";
    if (!file) throw new Error("file mancante");
    if (op.op === "doc") list = schemeDocs([...list.filter((d) => d.file !== file), { file, label: typeof op.label === "string" && op.label.trim() ? op.label.trim() : software.docLabel(file) }]);
    else list = list.filter((d) => d.file !== file);
  }
  if (list.length) schema.docs = list;
  else delete schema.docs;
  return `documenti collegati allo schema: ${list.length ? list.map((d) => `${d.label} (${d.file})`).join(", ") : "nessuno"}`;
}

export const DOCS_HELP = `Per tutti i tipi, i collegamenti dello schema ad altri file (scheda Description dell'editor, sotto la descrizione):
- {op:"docs", docs:[{label?, file}…]} sostituisce la lista (null o [] la svuota) · {op:"doc", file, label?} ne aggiunge uno (label di default: il nome del file) · {op:"undoc", file} ne toglie uno; file = percorso relativo alla cartella del progetto o assoluto`;

export const AI_MAX = 200000;
/** The AI notes of a file, cleaned ("" when there are none). */
export function aiText(v) {
  return typeof v === "string" ? v.slice(0, AI_MAX) : "";
}

/** Pretty JSON, with every list of cells on one line ([[x, y], ...]) so the file stays readable. */
export function serializeFile(f) {
  const pairs = JSON.stringify(f, null, 2).replace(/\[\s+(-?\d+),\s+(-?\d+)\s+\]/g, "[$1, $2]");
  const lists = pairs.replace(/\[(\s*\[-?\d+, -?\d+\](?:,\s*\[-?\d+, -?\d+\])*)\s*\]/g, (_, body) => `[${body.trim().split(/,\s+/).join(", ")}]`);
  return `${lists}\n`;
}

/**
 * Are two schemas of a type the same but for the heights the editor measures (`MEASURED` of the type)?
 * Then the editor only corrected an estimate (a file written by hand or by the AI chat): nothing to save.
 */
export function sameButMeasured(type, a, b) {
  const lists = typeOf(type).MEASURED ?? [];
  const strip = (s) => {
    const c = structuredClone(s);
    // the lists of the scheme and of its layers (a Grid's layers above the bottom one)
    for (const holder of [c, ...(Array.isArray(c?.layers) ? c.layers : [])]) {
      for (const k of lists) for (const it of Array.isArray(holder?.[k]) ? holder[k] : []) delete it.h;
    }
    return JSON.stringify(c);
  };
  return strip(a) === strip(b);
}

/** A file name is a plain name, without folders or characters Windows refuses. */
export function validName(name) {
  const n = String(name ?? "").trim().replace(/\.schema$/i, "");
  if (!n || n.length > 120 || /[\\/:*?"<>|]/.test(n) || n.startsWith(".") || /[. ]$/.test(n)) return undefined;
  return n;
}
