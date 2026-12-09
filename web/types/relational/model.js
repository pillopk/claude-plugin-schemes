// The "relational" scheme: entities on a grid, each a box with a title and a list of properties.
// Shared by the editor (browser) and the server (MCP edits, text description), so it uses no DOM.
//
// schema = {
//   description: "",
//   props: [{ color: "#rrggbb", icon: "key" | null, label: "property-1", type? }],   the legend: a kind of
//          property is a color + an icon (or no icon); label is its description; type (optional) the
//          data type of its properties: the new ones get it, and set in the legend it goes to all of them
//   entities: [{ id: "entity-1", x, y, w, h, title, color, note?,
//                properties: [{ id: "prop-1", name, color, icon, type? }] }],
//          type (optional): its data type, a name between C# and T-SQL (see DATA_TYPES), with its size
//          when it has one and "?" when it can be null: "int", "string(100)?", "decimal(18,2)"…
//   links: [{ id: "link-1", from: { id, side }, to: { id, side }, label, start, end, color }]
//          a link joins two ends: the title of an entity (its id) or a property (its id), on the left
//          ("l") or right ("r") side; start / end: an arrow at that end; label: optional, shown on the canvas
//   groups: [{ id: "group-1", name, color, padding, members: [entity or group ids] }]
//          a rectangle with a name around entities (or other groups) that follows them when they move;
//          padding in cells; each entity or group is in one group at most
// }
// Cells are integer (x, y), x to the right, y down. An entity's box is snapped to the grid: its top
// left corner is the cell (x, y), it is w cells wide and h cells tall; h follows its contents (the
// editor measures it, the server estimates it). `note` is there only when the entity shows its note.

import { DASH_HELP, dashOf, dashText, setDash } from "../../linestyle.js";

export const TYPE = "relational";
export const TITLE = "Relational";
/** The lists whose items have a height `h` the editor measures (the server only estimates it): a new
 * measure alone is no change of the user's (the tab does not become unsaved). */
export const MEASURED = ["entities"];

export const ENTITY_COLOR = "#4472c4";
export const ENTITY_W = 8;
export const ENTITY_MIN_W = 4;
export const LINK_COLOR = "#c8cfd4"; // light grey
export const GROUP_COLOR = "#5b9bd5";
export const GROUP_PADDING = 1;
export const MAX_PADDING = 8;

const LIMIT = 100000;

// ------------------------------------------------------------------ text size

/** The size of the main text (px at the 32 px cell): the whole scheme's, `fontSize` in the file only when not the default. */
export const FONT_SIZE = 13;
export const MIN_FONT = 8;
export const MAX_FONT = 32;

/** A valid text size (whole px, MIN_FONT-MAX_FONT), or the default. */
export function fontSizeOf(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && v !== null && v !== "" ? Math.min(MAX_FONT, Math.max(MIN_FONT, n)) : FONT_SIZE;
}

/** How much the scheme's texts are scaled from the default size. */
export const fontScale = (s) => fontSizeOf(s?.fontSize) / FONT_SIZE;

/** Sets the scheme's text size (whole px, MIN_FONT-MAX_FONT) and estimates again the heights that follow the text. */
export function setFontSize(s, size) {
  const n = Number(size);
  if (!Number.isFinite(n)) throw new Error(`dimensione del carattere non valida: ${JSON.stringify(size)}`);
  const fs = fontSizeOf(n);
  if (fs === FONT_SIZE) delete s.fontSize;
  else s.fontSize = fs;
  for (const x of s.entities) x.h = estimateRows(x, fontScale(s));
  return fs;
}

export function empty() {
  return { description: "", props: [], entities: [], links: [], groups: [] };
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v, max = 2000) => (typeof v === "string" ? v.slice(0, max) : "");

export function hex(v) {
  if (typeof v !== "string") return undefined;
  let s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return /^#[0-9a-f]{6}$/.test(s) ? s : undefined;
}

function int(v, name) {
  const n = Number(v);
  if (!Number.isInteger(n) || Math.abs(n) > LIMIT) throw new Error(`${name} deve essere un intero (|n| ≤ ${LIMIT}): ${JSON.stringify(v)}`);
  return n;
}

/** An icon name (Bootstrap Icons) or null; throws on a malformed one. */
function iconOf(v) {
  if (v === undefined || v === null || v === "") return null;
  const icon = typeof v === "string" ? v.trim() : "";
  if (!/^[a-z0-9-]+$/.test(icon)) throw new Error(`nome di icona non valido: ${JSON.stringify(v)}`);
  return icon;
}

/**
 * The Stencil tab: the kinds of field used most, in groups. Each: label (its legend entry when it is
 * new there), data type, color, icon, and the name a new property of it is offered.
 */
export const STENCIL = [
  { name: "Keys", items: [
    { label: "ID", type: "int", color: "#ffc000", icon: "key-fill", field: "id" },
    { label: "ID (GUID)", type: "guid", color: "#ffc000", icon: "fingerprint", field: "id" },
    { label: "Foreign key", type: "int", color: "#5b9bd5", icon: "link-45deg", field: "parent_id" },
  ] },
  { name: "Text", items: [
    { label: "Text", type: "string(200)?", color: "#7f589d", icon: "fonts", field: "name" },
    { label: "Long text", type: "string?", color: "#7f589d", icon: "text-paragraph", field: "notes" },
    { label: "Code", type: "string(20)", color: "#a5a5a5", icon: "hash", field: "code" },
    { label: "Email", type: "string(254)?", color: "#00b0f0", icon: "envelope", field: "email" },
    { label: "Phone", type: "string(30)?", color: "#00b0f0", icon: "telephone", field: "phone" },
    { label: "URL", type: "string(500)?", color: "#00b0f0", icon: "globe", field: "url" },
  ] },
  { name: "Numbers", items: [
    { label: "Integer", type: "int?", color: "#70ad47", icon: "123", field: "quantity" },
    { label: "Amount", type: "decimal(18,2)?", color: "#70ad47", icon: "currency-euro", field: "amount" },
    { label: "Percentage", type: "float?", color: "#70ad47", icon: "percent", field: "rate" },
    { label: "Yes / No", type: "bool", color: "#7030a0", icon: "toggle-on", field: "active" },
  ] },
  { name: "Dates", items: [
    { label: "Date", type: "datetime?", color: "#ed7d31", icon: "calendar3", field: "date" },
    { label: "Date only", type: "date?", color: "#ed7d31", icon: "calendar-event", field: "birth_date" },
    { label: "Time", type: "time?", color: "#ed7d31", icon: "clock", field: "time" },
  ] },
  { name: "Other", items: [
    { label: "List of values", type: "int?", color: "#ff6b9a", icon: "list-ul", field: "status" },
    { label: "File", type: "binary?", color: "#a5a5a5", icon: "file-earmark-binary", field: "attachment" },
  ] },
];

/** The identity of a kind of property (a legend entry): its color and its icon. */
export const propKey = (color, icon) => `${color}|${icon ?? ""}`;

/** The legend entry of a color + icon, or undefined. */
export function entryOf(s, color, icon) {
  const k = propKey(color, icon ?? null);
  return s.props.find((p) => propKey(p.color, p.icon) === k);
}

/** The next free default description: property-N, after the highest N used. */
export function nextLabel(s) {
  let max = 0;
  for (const p of s.props) {
    const m = /^property-(\d+)$/.exec(p.label);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `property-${max + 1}`;
}

/** The legend entry of a color + icon, created (with the next property-N) when missing. */
export function ensureEntry(s, color, icon, label) {
  let e = entryOf(s, color, icon);
  if (!e) {
    e = { color, icon: icon ?? null, label: typeof label === "string" ? text(label, 500) : nextLabel(s) };
    s.props.push(e);
  } else if (typeof label === "string") e.label = text(label, 500);
  return e;
}

// ------------------------------------------------------------------ sizes

/**
 * Rows (cells) an entity needs: an estimate by characters, for the server and for files written by
 * hand, with the texts scaled by `f` (fontScale). The editor measures the real contents (at a 32 px
 * cell) and writes `h` itself.
 */
export function estimateRows(e, f = 1) {
  const width = e.w * 32;
  const lines = (str, perLine) => String(str ?? "").split(/\n/).reduce((n, p) => n + Math.max(1, Math.ceil(p.length / Math.max(4, perLine))), 0);
  let px = 2; // border
  px += lines(e.title, (width - 20) / (8.8 * f)) * 20 * f + 10; // title band
  for (const p of e.properties ?? []) px += Math.max(30 * f, lines(p.name, (width - 46 - 30 * f - (p.type ? (p.type.length * 6.6 + 8) * f : 0)) / (7.2 * f)) * 18 * f + 12 * f) + 1;
  if (typeof e.note === "string") px += lines(e.note, (width - 20) / (6.4 * f)) * 16 * f + 14;
  px += 30; // the buttons
  return Math.max(2, Math.ceil(px / 32));
}

// ------------------------------------------------------------------ data types

/**
 * The data types of a property: a name between C# and T-SQL, with what it is in each. `args`: what goes
 * in its parentheses ("length": a number of characters or bytes, or max; "precision": precision and
 * scale), `def` the size when none is written. A "?" at the end: it can be null.
 */
export const DATA_TYPES = [
  { name: "int", cs: "int", sql: "int", note: "whole number" },
  { name: "long", cs: "long", sql: "bigint", note: "big whole number" },
  { name: "short", cs: "short", sql: "smallint", note: "small whole number" },
  { name: "byte", cs: "byte", sql: "tinyint", note: "0-255, also for an enum" },
  { name: "bool", cs: "bool", sql: "bit", note: "yes / no" },
  { name: "decimal", cs: "decimal", sql: "decimal", args: "precision", def: "18,2", note: "exact number: amounts, percents" },
  { name: "float", cs: "float", sql: "real", note: "small floating point number: a ratio from 0 to 1" },
  { name: "double", cs: "double", sql: "float", note: "floating point number" },
  { name: "string", cs: "string", sql: "nvarchar", args: "length", def: "max", note: "text" },
  { name: "char", cs: "string", sql: "nchar", args: "length", def: "1", note: "text of a fixed length" },
  { name: "date", cs: "DateOnly", sql: "date", note: "a day" },
  { name: "time", cs: "TimeOnly", sql: "time", note: "a time of the day" },
  { name: "datetime", cs: "DateTime", sql: "datetime2", note: "a day and a time" },
  { name: "guid", cs: "Guid", sql: "uniqueidentifier", note: "a GUID" },
  { name: "binary", cs: "byte[]", sql: "varbinary", args: "length", def: "max", note: "bytes: a file, an image" },
];
const TYPE_BY_NAME = new Map(DATA_TYPES.map((t) => [t.name, t]));
/** The names of C# and T-SQL that mean one of the types (written as one of them, a type is stored by its name). */
const TYPE_ALIASES = {
  integer: "int", int32: "int", bigint: "long", int64: "long", smallint: "short", int16: "short", tinyint: "byte",
  bit: "bool", boolean: "bool", numeric: "decimal", money: "decimal", real: "float", single: "float",
  nvarchar: "string", varchar: "string", text: "string", ntext: "string", nchar: "char",
  dateonly: "date", timeonly: "time", datetime2: "datetime", smalldatetime: "datetime", datetimeoffset: "datetime",
  uniqueidentifier: "guid", varbinary: "binary", image: "binary", "byte[]": "binary",
};

/**
 * A data type as written (C#, T-SQL or between them, any case: "nvarchar(100) null", "decimal?",
 * "Guid") in its stored form ("string(100)?", "decimal(18,2)?", "guid"), or null for none. Throws on
 * what it can't read.
 */
export function dataType(v) {
  if (v === undefined || v === null || v === false) return null;
  let str = String(v).trim();
  if (!str) return null;
  let nullable = false;
  // "?" (C#) or "null" / "not null" (T-SQL) at the end
  const tail = /\s+(not\s+null|null)$/i.exec(str);
  if (tail) {
    nullable = !/^not/i.test(tail[1]);
    str = str.slice(0, tail.index).trim();
  }
  if (str.endsWith("?")) {
    nullable = true;
    str = str.slice(0, -1).trim();
  }
  const m = /^([a-z][a-z0-9]*(?:\[\])?)\s*(?:\(\s*([^)]*?)\s*\))?$/i.exec(str);
  if (!m) throw new Error(`tipo di dato non valido: ${JSON.stringify(v)} (es. int, string(100)?, decimal(18,2))`);
  const raw = m[1].toLowerCase();
  const name = TYPE_BY_NAME.has(raw) ? raw : TYPE_ALIASES[raw];
  const t = name && TYPE_BY_NAME.get(name);
  if (!t) throw new Error(`tipo di dato sconosciuto: ${m[1]} (tipi: ${DATA_TYPES.map((x) => x.name).join(", ")})`);
  let args = m[2] ?? (raw === "money" ? "19,4" : null);
  if (args !== null && !t.args) throw new Error(`${name} non ha una dimensione: ${JSON.stringify(v)}`);
  if (t.args === "length") {
    const a = (args ?? t.def).toLowerCase();
    if (a === "max") {
      if (name === "char") throw new Error("char vuole una lunghezza (1-4000)");
      args = "max";
    } else {
      const n = Number(a);
      if (!Number.isInteger(n) || n < 1 || n > (name === "binary" ? 8000 : 4000)) throw new Error(`lunghezza non valida: ${a} (1-${name === "binary" ? 8000 : 4000} o max)`);
      args = String(n);
    }
  } else if (t.args === "precision") {
    const parts = (args ?? t.def).split(",").map((x) => x.trim());
    const p = Number(parts[0]);
    const sc = parts[1] === undefined ? 0 : Number(parts[1]);
    if (parts.length > 2 || !Number.isInteger(p) || p < 1 || p > 38 || !Number.isInteger(sc) || sc < 0 || sc > p) throw new Error(`precisione non valida: ${args} (es. 18,2: precisione 1-38, scala 0-precisione)`);
    args = `${p},${sc}`;
  }
  // a string or bytes without a length: max, written without it
  const shown = args === null || ((name === "string" || name === "binary") && args === "max") ? "" : `(${args})`;
  return `${name}${shown}${nullable ? "?" : ""}`;
}

/** A stored data type ("string(100)?") read: { name, args, nullable, cs, sql } (cs and sql: what it is in C# and in T-SQL). */
export function typeInfo(type) {
  const m = /^([a-z]+)(?:\(([^)]*)\))?(\?)?$/.exec(type ?? "");
  const t = m && TYPE_BY_NAME.get(m[1]);
  if (!t) return null;
  const nullable = !!m[3];
  const args = m[2] ?? (t.args ? t.def : null);
  return { name: t.name, args, nullable, cs: `${t.cs}${nullable ? "?" : ""}`, sql: `${t.sql}${args ? `(${args})` : ""} ${nullable ? "NULL" : "NOT NULL"}` };
}

// ------------------------------------------------------------------ normalize

// Entities, properties and links share one space of ids: a link's end names an id, and `set` /
// `delete` find any of them by id, so no two of them may have the same one.

/** An id as written (trimmed, at most 60 characters), or "" when there is none. */
const cleanId = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : "");

/** The first prefix-N used neither in `ids` nor in `reserved` (the ids written further on in a file). */
function freeId(ids, prefix, reserved) {
  let n = 1;
  while (ids.has(`${prefix}-${n}`) || reserved?.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/**
 * The id of an element: its own when it has one not taken yet; otherwise (none, or a duplicate) a new
 * one that no other element of the file uses, so that links keep pointing where they pointed.
 */
function idOf(v, ids, prefix, reserved) {
  let id = cleanId(v);
  if (!id || ids.has(id)) id = freeId(ids, prefix, reserved);
  ids.add(id);
  return id;
}

/** Every id of the schema: entities, properties, links and groups. */
export function everyId(s) {
  return new Set([...s.entities.flatMap((e) => [e.id, ...e.properties.map((p) => p.id)]), ...(s.links ?? []).map((l) => l.id), ...(s.groups ?? []).map((g) => g.id)]);
}

function propertyOf(p, ids, entityColor, reserved) {
  if (!isObj(p)) throw new Error("proprietà non valida");
  const color = p.color === undefined || p.color === null ? entityColor : hex(p.color);
  if (!color) throw new Error(`colore non valido: ${JSON.stringify(p.color)}`);
  const out = { id: idOf(p.id, ids, "prop", reserved), name: text(typeof p.name === "string" ? p.name : "", 500), color, icon: iconOf(p.icon) };
  const type = dataType(p.type);
  if (type) out.type = type;
  return out;
}

function entityOf(e, ids, reserved, f = 1) {
  if (!isObj(e)) throw new Error("entity non valida");
  const id = idOf(e.id, ids, "entity", reserved);
  const x = int(e.x, "entity x");
  const y = int(e.y, "entity y");
  const w = int(e.w ?? ENTITY_W, "entity w");
  if (w < ENTITY_MIN_W) throw new Error(`un'entity deve essere larga almeno ${ENTITY_MIN_W} celle`);
  const color = e.color === undefined || e.color === null ? ENTITY_COLOR : hex(e.color);
  if (!color) throw new Error(`colore non valido: ${JSON.stringify(e.color)}`);
  const title = text(typeof e.title === "string" ? e.title : "", 500).trim() || id;
  const properties = (Array.isArray(e.properties) ? e.properties : []).map((p) => propertyOf(p, ids, color, reserved));
  const out = { id, x, y, w, h: 1, title, color, properties };
  if (typeof e.note === "string") out.note = text(e.note, 20000);
  const h = Number(e.h);
  out.h = Number.isInteger(h) && h >= 2 && h <= 1000 ? h : estimateRows(out, f);
  return out;
}

/** Validates and cleans a schema read from a file or sent by the editor (throws on what can't be fixed). */
export function normalize(raw) {
  const s = isObj(raw) ? raw : {};
  const out = empty();
  out.description = text(s.description, 100000);
  const fontSize = fontSizeOf(s.fontSize);
  if (fontSize !== FONT_SIZE) out.fontSize = fontSize;
  const seen = new Set();
  for (const p of Array.isArray(s.props) ? s.props : []) {
    if (!isObj(p)) throw new Error("voce di legenda non valida");
    const color = hex(p.color);
    if (!color) throw new Error(`colore non valido: ${JSON.stringify(p.color)}`);
    const icon = iconOf(p.icon);
    const k = propKey(color, icon);
    if (seen.has(k)) continue;
    seen.add(k);
    const entry = { color, icon, label: typeof p.label === "string" ? text(p.label, 500) : "" };
    const type = dataType(p.type);
    if (type) entry.type = type;
    out.props.push(entry);
  }
  // entries without a description get the next property-N
  for (const p of out.props) if (!p.label) p.label = nextLabel(out);
  // the ids written in the file: an element without one (or with a duplicate) never takes one of these
  const rawEntities = Array.isArray(s.entities) ? s.entities : [];
  const rawLinks = Array.isArray(s.links) ? s.links : [];
  const rawGroups = Array.isArray(s.groups) ? s.groups : [];
  const reserved = new Set([
    ...rawEntities.flatMap((e) => [cleanId(e?.id), ...(Array.isArray(e?.properties) ? e.properties : []).map((p) => cleanId(p?.id))]),
    ...rawLinks.flatMap((l) => [cleanId(l?.id), cleanId(l?.from?.id), cleanId(l?.to?.id)]), // a link to a missing id must not land on a new one
    ...rawGroups.flatMap((g) => [cleanId(g?.id), ...(Array.isArray(g?.members) ? g.members : []).map((m) => cleanId(String(m ?? "")))]),
  ].filter(Boolean));
  const ids = new Set();
  for (const e of rawEntities) out.entities.push(entityOf(e, ids, reserved, fontScale(out)));
  // every property has its legend entry
  for (const e of out.entities) for (const p of e.properties) ensureEntry(out, p.color, p.icon);
  // links: only between two existing ends (a link to something deleted goes with it)
  for (const l of rawLinks) {
    const link = linkOf(l, ids, out, reserved);
    if (link) out.links.push(link);
  }
  // groups: around entities or other groups (members that exist, one group each, no cycles, none empty)
  for (const g of rawGroups) {
    if (!isObj(g)) throw new Error("gruppo non valido");
    const color = g.color === undefined || g.color === null ? GROUP_COLOR : hex(g.color);
    if (!color) throw new Error(`colore non valido: ${JSON.stringify(g.color)}`);
    out.groups.push({
      id: idOf(g.id, ids, "group", reserved),
      name: text(typeof g.name === "string" && g.name.trim() ? g.name.trim() : "Group", 200),
      color,
      padding: paddingOf(g.padding),
      members: (Array.isArray(g.members) ? g.members : []).map((m) => cleanId(String(m ?? ""))).filter(Boolean),
    });
  }
  cleanGroups(out);
  return out;
}

// ------------------------------------------------------------------ links

const SIDES = ["l", "r"];

/** What an end of a link points at: "entity" (its title), "property", or undefined. */
export function endKind(s, id) {
  if (findEntity(s, id)) return "entity";
  if (findProperty(s, id)) return "property";
  return undefined;
}

/** A readable name for an end: the entity's title, or "entity › property". */
export function endName(s, id) {
  const e = findEntity(s, id);
  if (e) return e.title;
  const f = findProperty(s, id);
  return f ? `${f.entity.title} › ${f.prop.name}` : id;
}

function endOf(v, name) {
  if (!isObj(v)) throw new Error(`${name}: serve {id, side}`);
  const side = v.side ?? "r";
  if (!SIDES.includes(side)) throw new Error(`${name}.side deve essere "l" o "r": ${JSON.stringify(v.side)}`);
  return { id: cleanId(String(v.id ?? "")), side };
}

/** A clean link, or null when one of its ends does not exist (or both are the same). */
function linkOf(l, ids, s, reserved) {
  if (!isObj(l)) throw new Error("link non valido");
  const from = endOf(l.from, "from");
  const to = endOf(l.to, "to");
  if (!endKind(s, from.id) || !endKind(s, to.id) || from.id === to.id) return null;
  const color = l.color === undefined || l.color === null ? LINK_COLOR : hex(l.color);
  if (!color) throw new Error(`colore non valido: ${JSON.stringify(l.color)}`);
  const id = idOf(l.id, ids, "link", reserved);
  return {
    id, from, to,
    label: typeof l.label === "string" ? text(l.label.trim(), 500) : "",
    start: l.start === true,
    end: l.end !== false,
    color,
    ...(dashOf(l.dash) ? { dash: dashOf(l.dash) } : {}),
  };
}

export function findLink(s, id) {
  return (s.links ?? []).find((l) => l.id === id);
}

/** A new link between two ends ({id, side}); by default an arrow at its end and no label. */
export function addLink(s, { id, from, to, label, start, end, color, dash } = {}) {
  setDash({}, dash); // an unknown style is an error
  s.links ??= [];
  const ids = everyId(s);
  if (cleanId(id) && ids.has(cleanId(id))) throw new Error(`id già usato: ${cleanId(id)}`);
  const a = endOf(from, "from");
  const b = endOf(to, "to");
  if (!endKind(s, a.id)) throw new Error(`from: entity o proprietà inesistente: ${a.id}`);
  if (!endKind(s, b.id)) throw new Error(`to: entity o proprietà inesistente: ${b.id}`);
  if (a.id === b.id) throw new Error("un link collega due elementi diversi");
  const l = linkOf({ id: id ?? nextId(ids, "link"), from: a, to: b, label, start, end, color, dash }, ids, s);
  s.links.push(l);
  return l;
}

/** Changes a link: its ends, label, arrows, color. */
export function setLink(s, id, props) {
  const l = findLink(s, id);
  if (!l) throw new Error(`link inesistente: ${id}`);
  const next = { ...l, from: { ...l.from }, to: { ...l.to } };
  for (const end of ["from", "to"]) {
    if (props[end] !== undefined) next[end] = typeof props[end] === "string" ? { ...next[end], id: props[end] } : { ...next[end], ...props[end] };
    if (props[`${end}_side`] !== undefined) next[end].side = props[`${end}_side`];
  }
  for (const k of ["label", "start", "end", "color"]) if (props[k] !== undefined) next[k] = props[k];
  setDash(next, props.dash);
  const ids = everyId(s);
  ids.delete(id);
  if (!endKind(s, endOf(next.from, "from").id) || !endKind(s, endOf(next.to, "to").id)) throw new Error("un capo del link punta a qualcosa che non esiste");
  if (next.from.id === next.to.id) throw new Error("un link collega due elementi diversi");
  const out = linkOf(next, ids, s);
  if (!out.dash) delete l.dash;
  Object.assign(l, out);
  return l;
}

/** Removes the links whose ends no longer exist (after deleting an entity or a property). */
export function pruneLinks(s) {
  if (!s.links) return 0;
  const before = s.links.length;
  s.links = s.links.filter((l) => endKind(s, l.from.id) && endKind(s, l.to.id));
  return before - s.links.length;
}

// ------------------------------------------------------------------ groups

export const findGroup = (s, id) => (s.groups ?? []).find((g) => g.id === id);

/** The group an entity or a group is in, or undefined. */
export const parentOf = (s, id) => (s.groups ?? []).find((g) => g.members.includes(id));

/** How deep a group is (0: in no group). */
export function depthOf(s, id) {
  let d = 0;
  for (let p = parentOf(s, id); p && d < 50; p = parentOf(s, p.id)) d++;
  return d;
}

function paddingOf(v) {
  if (v === undefined || v === null) return GROUP_PADDING;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_PADDING) throw new Error(`padding deve essere un intero tra 0 e ${MAX_PADDING} (celle): ${JSON.stringify(v)}`);
  return n;
}

/** The box (cells) of an entity or of a group's rectangle. */
export function boxOf(s, id, seen) {
  const e = findEntity(s, id);
  if (e) return { x: e.x, y: e.y, w: e.w, h: e.h };
  return groupRect(s, id, seen ? new Set(seen) : undefined);
}

/** The rectangle of a group in cells { x, y, w, h }: the box around its members plus its padding (null when empty). */
export function groupRect(s, id, seen = new Set()) {
  const g = findGroup(s, id);
  if (!g || seen.has(id)) return null;
  seen.add(id);
  const boxes = g.members.map((m) => boxOf(s, m, seen)).filter(Boolean);
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x)) - g.padding;
  const y0 = Math.min(...boxes.map((b) => b.y)) - g.padding;
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + g.padding;
  const y1 = Math.max(...boxes.map((b) => b.y + b.h)) + g.padding;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Every entity and group inside a group, at any depth. */
export function descendants(s, id, out = new Set()) {
  for (const m of findGroup(s, id)?.members ?? []) {
    if (out.has(m)) continue;
    out.add(m);
    if (findGroup(s, m)) descendants(s, m, out);
  }
  return out;
}

/** Groups cleaned: members that exist, one group each, no cycles, no empty groups. */
function cleanGroups(s) {
  s.groups ??= [];
  const entities = new Set(s.entities.map((e) => e.id));
  for (;;) {
    const groups = new Set(s.groups.map((g) => g.id));
    const taken = new Set();
    for (const g of s.groups) {
      g.members = g.members.filter((m) => {
        if (m === g.id || taken.has(m) || (!entities.has(m) && !groups.has(m))) return false;
        if (groups.has(m) && descendants(s, m).has(g.id)) return false; // a group may not hold one it is inside of
        taken.add(m);
        return true;
      });
    }
    if (!s.groups.some((g) => !g.members.length)) return;
    s.groups = s.groups.filter((g) => g.members.length);
  }
}

/**
 * A group around `members` (entities or groups): each leaves the group it was in, which takes the new
 * group in its place when it held all of them.
 */
export function addGroup(s, { id, name, color, padding, members } = {}) {
  s.groups ??= [];
  const list = [...new Set((Array.isArray(members) ? members : []).map((m) => String(m)))];
  if (!list.length) throw new Error("un gruppo contiene almeno un'entity");
  for (const m of list) if (!findEntity(s, m) && !findGroup(s, m)) throw new Error(`entity o gruppo inesistente: ${m}`);
  const ids = everyId(s);
  if (cleanId(id) && ids.has(cleanId(id))) throw new Error(`id già usato: ${cleanId(id)}`);
  const c = color === undefined || color === null ? GROUP_COLOR : hex(color);
  if (!c) throw new Error(`colore non valido: ${color}`);
  const g = { id: cleanId(id) || nextId(ids, "group"), name: text(typeof name === "string" && name.trim() ? name.trim() : "Group", 200), color: c, padding: paddingOf(padding), members: [] };
  const parents = new Set(list.map((m) => parentOf(s, m)).filter(Boolean));
  const into = parents.size === 1 ? [...parents][0] : null;
  for (const p of parents) p.members = p.members.filter((m) => !list.includes(m));
  g.members = list;
  s.groups.push(g);
  if (into) into.members.push(g.id);
  cleanGroups(s);
  return g;
}

/** Changes a group: name, color, padding, members. */
export function setGroup(s, id, props) {
  const g = findGroup(s, id);
  if (!g) throw new Error(`gruppo inesistente: ${id}`);
  if (props.name !== undefined) g.name = text(String(props.name ?? ""), 200).trim() || g.name;
  if (props.padding !== undefined) g.padding = paddingOf(props.padding);
  if (props.color !== undefined) {
    const c = hex(props.color);
    if (!c) throw new Error(`colore non valido: ${props.color}`);
    g.color = c;
  }
  if (props.members !== undefined) {
    const list = [...new Set((Array.isArray(props.members) ? props.members : []).map(String))];
    if (!list.length) throw new Error("un gruppo contiene almeno un'entity");
    for (const m of list) {
      if (!findEntity(s, m) && !findGroup(s, m)) throw new Error(`entity o gruppo inesistente: ${m}`);
      if (m === g.id || (findGroup(s, m) && descendants(s, m).has(g.id))) throw new Error(`${m} contiene già il gruppo ${g.id}`);
    }
    for (const o of s.groups) if (o !== g) o.members = o.members.filter((m) => !list.includes(m));
    g.members = list;
    cleanGroups(s);
  }
  return g;
}

/** Is the box (cells) wholly inside the area? */
const within = (a, b) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

/**
 * The elements a group made on an area holds: the groups wholly inside it that are in no other group
 * inside it, and the entities wholly inside it that are in none of those groups.
 */
export function topLevelIn(s, area) {
  const groups = (s.groups ?? []).filter((g) => {
    const r = groupRect(s, g.id);
    return r && within(area, r);
  });
  const inner = new Set(groups.flatMap((g) => [...descendants(s, g.id)]));
  return [...groups.filter((g) => !inner.has(g.id)).map((g) => g.id), ...s.entities.filter((e) => within(area, e) && !inner.has(e.id)).map((e) => e.id)];
}

/** Moves an entity, or a group with everything in it (cells); the number of entities moved. */
export function moveItem(s, id, dx, dy) {
  const e = findEntity(s, id);
  const list = e ? [e] : findGroup(s, id) ? [...descendants(s, id)].map((m) => findEntity(s, m)).filter(Boolean) : null;
  if (!list) throw new Error(`entity o gruppo inesistente: ${id}`);
  for (const x of list) {
    x.x = int(x.x + dx, "x");
    x.y = int(x.y + dy, "y");
  }
  return list.length;
}

/**
 * Deletes every entity wholly inside an area (with their links); the groups left empty go with them.
 * Returns the number of entities deleted.
 */
export function deleteArea(s, area) {
  const gone = new Set(s.entities.filter((e) => within(area, e)).map((e) => e.id));
  if (!gone.size) return 0;
  s.entities = s.entities.filter((e) => !gone.has(e.id));
  pruneLinks(s);
  cleanGroups(s);
  return gone.size;
}

/**
 * Deletes a group with everything in it: its entities (with their links) and the groups inside it.
 * The number of entities gone.
 */
export function deleteGroupAll(s, id) {
  if (!findGroup(s, id)) throw new Error(`gruppo inesistente: ${id}`);
  const gone = descendants(s, id).add(id);
  const n = s.entities.filter((e) => gone.has(e.id)).length;
  s.entities = s.entities.filter((e) => !gone.has(e.id));
  s.groups = s.groups.filter((g) => !gone.has(g.id));
  for (const g of s.groups) g.members = g.members.filter((m) => !gone.has(m));
  pruneLinks(s);
  cleanGroups(s);
  return n;
}

// ------------------------------------------------------------------ finding and changing

export function findEntity(s, id) {
  return s.entities.find((e) => e.id === id);
}

/** A property by id: { entity, index, prop }, or undefined. */
export function findProperty(s, id) {
  for (const entity of s.entities) {
    const index = entity.properties.findIndex((p) => p.id === id);
    if (index >= 0) return { entity, index, prop: entity.properties[index] };
  }
  return undefined;
}


export function nextId(ids, prefix) {
  let max = 0;
  for (const id of ids) {
    const m = new RegExp(`^${prefix}-(\\d+)$`).exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  let n = max + 1;
  while (ids.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/** A new entity at the cell (x, y); the title is required. */
export function addEntity(s, { id, x, y, w = ENTITY_W, title, color, note } = {}) {
  const ids = everyId(s);
  if (cleanId(id) && ids.has(cleanId(id))) throw new Error(`id già usato: ${cleanId(id)}`);
  if (typeof title !== "string" || !title.trim()) throw new Error("un'entity vuole un titolo");
  const e = entityOf({ id: id ?? nextId(ids, "entity"), x, y, w, title: title.trim(), color, note, properties: [] }, ids, undefined, fontScale(s));
  s.entities.push(e);
  return e;
}

/**
 * A new property in an entity, at `index` (default the end). Its color defaults to the entity's;
 * its color + icon get a legend entry when new (`label` sets that entry's description).
 */
export function addProperty(s, entityId, { id, name, color, icon, index, label, type } = {}) {
  const e = findEntity(s, entityId);
  if (!e) throw new Error(`entity inesistente: ${entityId}`);
  if (typeof name !== "string" || !name.trim()) throw new Error("una proprietà vuole un nome");
  const pids = everyId(s);
  if (cleanId(id) && pids.has(cleanId(id))) throw new Error(`id già usato: ${cleanId(id)}`);
  // without a type of its own (undefined), the type of its kind in the legend
  const kind = type === undefined ? entryOf(s, hex(color) ?? e.color, iconOf(icon)) : null;
  const p = propertyOf({ id: id ?? nextId(pids, "prop"), name: name.trim(), color, icon, type: type === undefined ? kind?.type : type }, pids, e.color);
  const at = index === undefined || index === null ? e.properties.length : Math.max(0, Math.min(e.properties.length, int(index, "index")));
  e.properties.splice(at, 0, p);
  ensureEntry(s, p.color, p.icon, label);
  return p;
}

/** Moves a property to an entity (the same or another) at `index` of its list once removed (default the end). */
export function moveProperty(s, id, entityId, index) {
  const f = findProperty(s, id);
  if (!f) throw new Error(`proprietà inesistente: ${id}`);
  const to = findEntity(s, entityId);
  if (!to) throw new Error(`entity inesistente: ${entityId}`);
  f.entity.properties.splice(f.index, 1);
  const at = index === undefined || index === null ? to.properties.length : Math.max(0, Math.min(to.properties.length, int(index, "index")));
  to.properties.splice(at, 0, f.prop);
  return { prop: f.prop, from: f.entity, to, index: at };
}

/**
 * Deletes an entity, a property, a link (with an entity or a property go the links to it) or a group
 * (its members stay, in the group it was in).
 */
export function deleteItem(s, id) {
  const li = (s.links ?? []).findIndex((l) => l.id === id);
  if (li >= 0) return { kind: "link", item: s.links.splice(li, 1)[0] };
  const gi = (s.groups ?? []).findIndex((g) => g.id === id);
  if (gi >= 0) {
    const item = s.groups.splice(gi, 1)[0];
    const parent = parentOf(s, id);
    if (parent) parent.members.splice(parent.members.indexOf(id), 1, ...item.members);
    cleanGroups(s);
    return { kind: "group", item };
  }
  const i = s.entities.findIndex((e) => e.id === id);
  if (i >= 0) {
    const item = s.entities.splice(i, 1)[0];
    pruneLinks(s);
    cleanGroups(s);
    return { kind: "entity", item };
  }
  const f = findProperty(s, id);
  if (f) {
    f.entity.properties.splice(f.index, 1);
    pruneLinks(s);
    return { kind: "property", item: f.prop };
  }
  throw new Error(`entity, proprietà, link o gruppo inesistente: ${id}`);
}

/** The properties of a legend entry (color + icon), in every entity. */
export function usesOf(s, color, icon) {
  const k = propKey(color, icon ?? null);
  return s.entities.flatMap((e) => e.properties.filter((p) => propKey(p.color, p.icon) === k));
}

/** Removes a legend entry and every property of its kind. Returns the entry and how many properties went. */
export function removeEntry(s, color, icon) {
  const e = entryOf(s, color, icon);
  if (!e) throw new Error(`voce non in legenda: ${color}${icon ? ` ${icon}` : ""}`);
  const k = propKey(e.color, e.icon);
  let removed = 0;
  for (const ent of s.entities) {
    const before = ent.properties.length;
    ent.properties = ent.properties.filter((p) => propKey(p.color, p.icon) !== k);
    removed += before - ent.properties.length;
  }
  s.props.splice(s.props.indexOf(e), 1);
  pruneLinks(s);
  return { entry: e, removed };
}

/**
 * Changes a legend entry: its description, color and icon. Every property of that kind takes the new
 * color and icon. Refused when another entry already has the new color + icon. Returns how many changed.
 */
export function editEntry(s, color, icon, { color: nc, icon: ni, label, type } = {}) {
  const e = entryOf(s, color, icon);
  if (!e) throw new Error(`voce non in legenda: ${color}${icon ? ` ${icon}` : ""}`);
  const toColor = nc === undefined ? e.color : hex(nc);
  if (!toColor) throw new Error(`colore non valido: ${nc}`);
  const toIcon = ni === undefined ? e.icon : iconOf(ni);
  const other = entryOf(s, toColor, toIcon);
  if (other && other !== e) throw new Error(`un'altra voce ha già questo colore e questa icona: "${other.label}"`);
  const props = usesOf(s, e.color, e.icon);
  for (const p of props) {
    p.color = toColor;
    p.icon = toIcon;
  }
  e.color = toColor;
  e.icon = toIcon;
  if (typeof label === "string") e.label = text(label, 500);
  // a data type given (null: none): the entry's, and every property of the kind takes it
  if (type !== undefined) {
    const t = dataType(type);
    for (const x of [e, ...props]) {
      if (t) x.type = t;
      else delete x.type;
    }
  }
  return props.length;
}

/**
 * The data type of a kind of property as the legend shows it: the entry's own, or else the one all its
 * properties share (null when none, or when they differ: `mixed` says so).
 */
export function kindType(s, color, icon) {
  const e = entryOf(s, color, icon);
  if (e?.type) return { type: e.type, mixed: false };
  const types = new Set(usesOf(s, color, icon).map((p) => p.type ?? null));
  if (types.size === 1) return { type: [...types][0], mixed: false };
  return { type: null, mixed: types.size > 1 };
}

/** Adds to the legend the entries of another relational scheme (not its entities). */
export function importLegend(s, other) {
  const out = { colors: 0, icons: 0, described: 0 };
  for (const p of other.props ?? []) {
    const mine = entryOf(s, p.color, p.icon);
    if (!mine) {
      s.props.push({ color: p.color, icon: p.icon ?? null, label: p.label || nextLabel(s), ...(p.type ? { type: dataType(p.type) } : {}) });
      if (p.icon) out.icons++;
      else out.colors++;
    } else if (/^property-\d+$/.test(mine.label) && p.label && !/^property-\d+$/.test(p.label)) {
      mine.label = p.label;
      out.described++;
    }
  }
  return out;
}

/** Changes an entity (position, width, title, color, note) or a property (name, color, icon). */
export function setItem(s, id, props, { iconExists = () => true } = {}) {
  const e = findEntity(s, id);
  if (e) {
    const next = { ...e };
    for (const k of ["x", "y", "w"]) if (props[k] !== undefined) next[k] = props[k];
    if (props.title !== undefined) {
      if (!String(props.title).trim()) throw new Error("un'entity vuole un titolo");
      next.title = String(props.title);
    }
    if (props.color !== undefined) {
      next.color = hex(props.color);
      if (!next.color) throw new Error(`colore non valido: ${props.color}`);
    }
    if (props.note === null) delete next.note;
    else if (props.note !== undefined) next.note = String(props.note);
    const ids = everyId(s);
    ids.delete(id);
    for (const p of e.properties) ids.delete(p.id);
    // the height is estimated again only when what it depends on changes (the editor measures the real one)
    const sized = ["w", "title", "note"].some((k) => next[k] !== e[k]);
    const out = entityOf({ ...next, h: sized ? undefined : e.h }, ids, undefined, fontScale(s));
    for (const k of Object.keys(e)) delete e[k];
    Object.assign(e, out);
    return { kind: "entity", item: e };
  }
  const f = findProperty(s, id);
  if (!f) throw new Error(`entity o proprietà inesistente: ${id}`);
  const p = f.prop;
  if (props.name !== undefined) {
    if (!String(props.name).trim()) throw new Error("una proprietà vuole un nome");
    p.name = text(String(props.name).trim(), 500);
  }
  if (props.color !== undefined) {
    const c = hex(props.color);
    if (!c) throw new Error(`colore non valido: ${props.color}`);
    p.color = c;
  }
  if (props.icon !== undefined) {
    const icon = iconOf(props.icon);
    if (icon && !iconExists(icon)) throw new Error(`icona inesistente: ${icon} (cerca con schemes_icons)`);
    p.icon = icon;
  }
  // the data type: null or "" takes it away
  if (props.type !== undefined) {
    const type = dataType(props.type);
    if (type) p.type = type;
    else delete p.type;
  }
  ensureEntry(s, p.color, p.icon);
  f.entity.h = estimateRows(f.entity, fontScale(s));
  return { kind: "property", item: p };
}

// ------------------------------------------------------------------ MCP edits

export const OPS_HELP = `Schema relational (entity su griglia con proprietà). Coordinate intere: x verso destra, y verso il basso. Un'entity è un riquadro agganciato alla griglia: angolo in alto a sinistra sulla cella (x, y), largo w celle (default ${ENTITY_W}, minimo ${ENTITY_MIN_W}), alto quanto il contenuto (titolo, proprietà, nota). Ogni proprietà ha un nome, un colore (default quello dell'entity) e un'icona facoltativa: colore + icona sono il suo tipo, una voce della legenda con una descrizione (di default property-N).
- {op:"entity", x, y, title, w?, color?, note?, id?} crea un'entity (id automatico entity-N; title obbligatorio)
- {op:"property", entity, name, color?, icon?, type?, index?, label?, id?} aggiunge una proprietà all'entity (in fondo, o alla posizione index); label = descrizione della voce di legenda (id automatico prop-N); type = tipo di dato facoltativo, a metà tra C# e T-SQL: ${DATA_TYPES.map((t) => `${t.name}${t.args ? (t.args === "length" ? "(n)" : "(p,s)") : ""} = ${t.cs}/${t.sql}`).join(", ")}; "?" in fondo = può essere null (es. "string(100)?", "decimal(18,2)", "int"); si possono scrivere anche i nomi C# o T-SQL (nvarchar(100) null, bigint, Guid…)
- {op:"move_property", id, entity, index?} sposta una proprietà in un'entity (anche la stessa), alla posizione index (default in fondo)
- {op:"set", id, ...} per un'entity: x?, y?, w?, title?, color?, note? (stringa; null toglie la nota) · per una proprietà: name?, color?, icon? (null la toglie), type? (null lo toglie)
- {op:"move", id, dx, dy} sposta un'entity, o un gruppo con tutto quello che contiene · {op:"delete", id} elimina un'entity, una proprietà o un gruppo (le entity restano; con contents:true se ne vanno anche loro e i gruppi dentro)
- {op:"group", members:[id…] | area:{x,y,w,h}, name?, color?, padding?, id?} rettangolo con un nome intorno a entity (o altri gruppi) che le segue quando si spostano (id automatico group-N; area = le entity e i gruppi interamente dentro; padding in celle 0-${MAX_PADDING}, default ${GROUP_PADDING}; colore di default ${GROUP_COLOR}; un elemento sta in un solo gruppo); {op:"set", id:"group-N", name?, color?, padding?, members?} lo cambia
- {op:"delete_area", area:{x,y,w,h}} elimina tutte le entity interamente dentro l'area (con i loro link; i gruppi rimasti vuoti se ne vanno)
- {op:"label", color, icon?, label} descrizione di una voce della legenda · {op:"remove", color, icon?} toglie la voce e tutte le proprietà di quel tipo
- {op:"kind", color, icon?, new_color?, new_icon?, label?, type?} cambia una voce della legenda: colore, icona (null la toglie), descrizione e tipo di dato (null lo toglie); tutte le proprietà di quel tipo cambiano con lei; una proprietà nuova senza type prende quello della sua voce
- {op:"link", from, to, from_side?, to_side?, label?, start?, end?, color?, dash?, id?} collega due elementi: from e to sono id di un'entity (il suo titolo) o di una proprietà; il lato è "l" (sinistro) o "r" (destro), default from "r" e to "l"; end (default true) e start (default false) = freccia a quel capo; label facoltativa (default vuota), se c'è si vede sul canvas; colore default grigio chiaro; ${DASH_HELP} (id automatico link-N)
- {op:"set", id: "link-N", from?, to?, from_side?, to_side?, label?, start?, end?, color?, dash?} cambia un link · {op:"delete", id: "link-N"} lo elimina (eliminando un'entity o una proprietà se ne vanno anche i suoi link)
- {op:"font_size", size} dimensione del carattere di tutto lo schema in px (${MIN_FONT}-${MAX_FONT}, default ${FONT_SIZE}): il testo delle entity (nome delle proprietà; titolo, tipi e note in proporzione); le altezze seguono
- {op:"description", text, append?} testo della scheda Description · {op:"clear"} svuota lo schema (tiene la descrizione)`;

/**
 * Applies the MCP edits (all or none: works on a copy). `iconExists(name)` checks icon names.
 * Returns { schema, results } with one line of result per op.
 */
export function applyOps(schema, ops, { iconExists = () => true } = {}) {
  if (!Array.isArray(ops) || !ops.length) throw new Error("ops deve essere una lista non vuota");
  const s = structuredClone(schema);
  const results = [];
  ops.forEach((op, i) => {
    try {
      results.push(applyOp(s, op, iconExists));
    } catch (e) {
      throw new Error(`op ${i + 1} (${op?.op ?? "?"}): ${e.message}`);
    }
  });
  return { schema: normalize(s), results };
}

function checkIcon(icon, iconExists) {
  const i = iconOf(icon);
  if (i && !iconExists(i)) throw new Error(`icona inesistente: ${i} (cerca con schemes_icons)`);
  return i;
}

function applyOp(s, op, iconExists) {
  if (!isObj(op)) throw new Error("ogni op è un oggetto");
  switch (op.op) {
    case "entity": {
      const e = addEntity(s, op);
      return `creata ${e.id} "${e.title}" x=${e.x} y=${e.y} larga ${e.w} (alta circa ${e.h})`;
    }
    case "property": {
      const p = addProperty(s, String(op.entity ?? ""), { ...op, icon: checkIcon(op.icon, iconExists) });
      const f = findProperty(s, p.id);
      f.entity.h = estimateRows(f.entity, fontScale(s));
      return `creata ${p.id} "${p.name}"${p.type ? ` ${p.type}` : ""} in ${f.entity.id} (posizione ${f.index + 1}), ${p.color}${p.icon ? ` ${p.icon}` : ""} = "${entryOf(s, p.color, p.icon).label}"`;
    }
    case "move_property": {
      const r = moveProperty(s, String(op.id ?? ""), String(op.entity ?? ""), op.index);
      r.from.h = estimateRows(r.from, fontScale(s));
      r.to.h = estimateRows(r.to, fontScale(s));
      return `spostata ${r.prop.id} in ${r.to.id} (posizione ${r.index + 1})`;
    }
    case "link": {
      const l = addLink(s, { ...op, from: { id: op.from, side: op.from_side ?? "r" }, to: { id: op.to, side: op.to_side ?? "l" } });
      return `creato ${l.id} "${l.label}": ${endName(s, l.from.id)} → ${endName(s, l.to.id)}`;
    }
    case "group": {
      let members = op.members;
      if (op.area) {
        const a = { x: int(op.area.x, "area.x"), y: int(op.area.y, "area.y"), w: int(op.area.w, "area.w"), h: int(op.area.h, "area.h") };
        members = topLevelIn(s, a);
      }
      const g = addGroup(s, { ...op, members });
      const r = groupRect(s, g.id);
      return `creato ${g.id} "${g.name}" con ${g.members.join(", ")} — rettangolo x=${r.x} y=${r.y} ${r.w}×${r.h}`;
    }
    case "delete_area": {
      const a = op.area ?? {};
      const n = deleteArea(s, { x: int(a.x, "area.x"), y: int(a.y, "area.y"), w: int(a.w, "area.w"), h: int(a.h, "area.h") });
      return `eliminate ${n} entity`;
    }
    case "set": {
      if (findGroup(s, String(op.id ?? ""))) {
        setGroup(s, String(op.id), op);
        return `modificato ${op.id}`;
      }
      if (findLink(s, String(op.id ?? ""))) {
        const l = setLink(s, String(op.id), op);
        return `modificato ${l.id}`;
      }
      const r = setItem(s, String(op.id ?? ""), op, { iconExists });
      return `modificata ${r.item.id}`;
    }
    case "move": {
      const id = String(op.id ?? "");
      const dx = int(op.dx ?? 0, "dx");
      const dy = int(op.dy ?? 0, "dy");
      const n = moveItem(s, id, dx, dy);
      return findEntity(s, id) ? `spostata ${id} di (${dx}, ${dy})` : `spostato ${id} di (${dx}, ${dy}) (${n} entity)`;
    }
    case "delete": {
      if (op.contents === true && findGroup(s, String(op.id ?? ""))) return `eliminato ${op.id} con ${deleteGroupAll(s, String(op.id))} entity`;
      // only the entity that loses a property needs a new height estimate
      const owner = findProperty(s, String(op.id ?? ""))?.entity;
      const r = deleteItem(s, String(op.id ?? ""));
      if (r.kind === "property" && owner) owner.h = estimateRows(owner, fontScale(s));
      return `${r.kind === "group" || r.kind === "link" ? "eliminato" : "eliminata"} ${r.item.id}`;
    }
    case "label": {
      const color = hex(op.color);
      if (!color) throw new Error(`colore non valido: ${op.color}`);
      const e = entryOf(s, color, iconOf(op.icon));
      if (!e) throw new Error(`voce non in legenda: ${color}${op.icon ? ` ${op.icon}` : ""}`);
      e.label = text(String(op.label ?? ""), 500);
      return `descrizione: ${JSON.stringify(e.label)}`;
    }
    case "kind": {
      const color = hex(op.color);
      if (!color) throw new Error(`colore non valido: ${op.color}`);
      const ni = op.new_icon === undefined ? undefined : checkIcon(op.new_icon, iconExists);
      const n = editEntry(s, color, iconOf(op.icon), { color: op.new_color, icon: ni, label: op.label, type: op.type });
      return `voce modificata (${n} proprietà cambiate)`;
    }
    case "remove": {
      const color = hex(op.color);
      if (!color) throw new Error(`colore non valido: ${op.color}`);
      const k = propKey(color, iconOf(op.icon));
      const touched = s.entities.filter((e) => e.properties.some((p) => propKey(p.color, p.icon) === k));
      const r = removeEntry(s, color, iconOf(op.icon));
      for (const e of touched) e.h = estimateRows(e, fontScale(s));
      return `rimossa la voce "${r.entry.label}" (${r.removed} proprietà)`;
    }
    case "font_size": {
      const fs = setFontSize(s, op.size);
      return `carattere a ${fs} px${fs === FONT_SIZE ? " (default)" : ""}`;
    }
    case "description": {
      const t = text(String(op.text ?? ""), 100000);
      s.description = op.append && s.description ? `${s.description}\n${t}` : t;
      return "descrizione dello schema aggiornata";
    }
    case "clear": {
      Object.assign(s, { ...empty(), description: op.keep_description === false ? "" : s.description });
      return "schema svuotato";
    }
    default:
      throw new Error(`op sconosciuta: ${op.op}`);
  }
}

// ------------------------------------------------------------------ text for the AI chat

/** Bounds (in cells) of the entities, or null when there are none. */
export function bounds(s) {
  if (!s.entities.length) return null;
  // the entities and the groups' rectangles (their names above them)
  const rects = (s.groups ?? []).map((g) => groupRect(s, g.id)).filter(Boolean);
  const boxes = [...s.entities, ...rects];
  const x0 = Math.min(...boxes.map((e) => e.x));
  const y0 = Math.min(...boxes.map((e) => e.y)) - (rects.length ? 1 : 0);
  const x1 = Math.max(...boxes.map((e) => e.x + e.w));
  const y1 = Math.max(...boxes.map((e) => e.y + e.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** A readable description of the scheme: legend, entities with their properties, description. */
export function describe(s) {
  const lines = [];
  const b = bounds(s);
  lines.push(b ? `${s.entities.length} entity, area usata ${b.w}×${b.h} celle dalla cella (${b.x}, ${b.y}).` : "Nessuna entity.");
  lines.push("Coordinate: x verso destra, y verso il basso. Un'entity ha l'angolo in alto a sinistra sulla cella (x, y), è larga w celle e alta h (l'altezza segue il contenuto).");
  if (s.fontSize) lines.push(`Carattere a ${s.fontSize} px (default ${FONT_SIZE}).`);
  if (s.props.length) {
    lines.push("", "LEGENDA DELLE PROPRIETÀ (colore + icona = tipo di proprietà, con la descrizione dell'utente):");
    for (const p of s.props) {
      const n = usesOf(s, p.color, p.icon).length;
      const kt = kindType(s, p.color, p.icon);
      lines.push(`  ${p.color}${p.icon ? ` icona ${p.icon}` : " senza icona"} "${p.label}"${kt.type ? ` tipo ${kt.type}` : kt.mixed ? " tipi diversi" : ""} — ${n} proprietà`);
    }
  }
  if (s.entities.length) {
    lines.push("", "ENTITY (in ordine di posizione, dall'alto a sinistra):");
    const sorted = [...s.entities].sort((a, c) => a.y - c.y || a.x - c.x);
    for (const e of sorted) {
      lines.push(`  ${e.id} ${JSON.stringify(e.title)} colore ${e.color}, x=${e.x} y=${e.y} larga ${e.w} alta ${e.h}${e.properties.length ? "" : ", nessuna proprietà"}`);
      e.properties.forEach((p, i) => {
        const kind = entryOf(s, p.color, p.icon);
        const ti = p.type ? typeInfo(p.type) : null;
        lines.push(`    ${i + 1}. ${p.id} ${JSON.stringify(p.name)}${ti ? ` tipo ${p.type} (C# ${ti.cs}, T-SQL ${ti.sql})` : ""} [${p.color}${p.icon ? ` ${p.icon}` : ""}${kind ? `: "${kind.label}"` : ""}]`);
      });
      if (typeof e.note === "string") lines.push(`    nota: ${JSON.stringify(e.note)}`);
    }
  }
  if (s.links?.length) {
    lines.push("", "LINK (collegamenti tra titoli di entity e proprietà; il lato è quello del riquadro da cui esce o in cui entra):");
    const SIDE = { l: "sinistro", r: "destro" };
    for (const l of s.links) {
      const arrows = l.start && l.end ? "frecce a entrambi i capi" : l.start ? "freccia all'inizio" : l.end ? "freccia alla fine" : "senza frecce";
      lines.push(`  ${l.id}${l.label ? ` ${JSON.stringify(l.label)}` : " (senza nome)"}: ${JSON.stringify(endName(s, l.from.id))} [${l.from.id}, lato ${SIDE[l.from.side]}] → ${JSON.stringify(endName(s, l.to.id))} [${l.to.id}, lato ${SIDE[l.to.side]}], ${arrows}, colore ${l.color}${dashText(l.dash)}`);
    }
  }
  if (s.groups?.length) {
    lines.push("", "GRUPPI (rettangoli con un nome intorno alle entity, seguono le entity quando si spostano):");
    for (const g of [...s.groups].sort((a, c) => depthOf(s, a.id) - depthOf(s, c.id))) {
      const r = groupRect(s, g.id);
      const parent = parentOf(s, g.id);
      lines.push(`  ${g.id} ${JSON.stringify(g.name)} colore ${g.color} padding ${g.padding}${r ? `, rettangolo x=${r.x} y=${r.y} ${r.w}×${r.h}` : ""}${parent ? `, dentro ${parent.id}` : ""}: ${g.members.map((m) => (findGroup(s, m) ? m : `${m} (${findEntity(s, m)?.title ?? m})`)).join(", ")}`);
    }
  }
  lines.push("", s.description.trim() ? `DESCRIZIONE:\n${s.description.trim()}` : "DESCRIZIONE: (vuota)");
  return lines.join("\n");
}
