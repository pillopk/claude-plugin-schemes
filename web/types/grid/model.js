// The "grid" scheme: an infinite grid of cells. Shared by the editor (browser) and the server (MCP
// edits, text description), so it uses no DOM.
//
// schema = {
//   description: "",
//   colors: [{ color: "#rrggbb", label, cells: [[x, y], ...] }],   cell backgrounds
//   icons:  [{ icon: "house",   label, cells: [[x, y], ...] }],   Bootstrap Icons, one per cell
//   rects:  [{ id: "rect-1", label, x, y, w, h, color }],         borders on the grid lines
//   lines:  [{ id: "line-1", label, x1, y1, x2, y2, color, dash? }], horizontal or vertical, on grid lines;
//           dash: "dashed" | "dotted" | "dashdot" (none = solid)
//   texts:  [{ id: "text-1", x, y, w, h, text, color, pointers }], a box of text: w fixed (≥ 3), h follows the text;
//           pointers: [{ corner: "nw"|"ne"|"sw"|"se", x, y }] lines from a corner of the box to the center of cell (x, y)
// }
// Cells are integer (x, y), x to the right, y down; cell (x, y) spans the grid lines x..x+1, y..y+1.
// Rects and lines use grid-line coordinates: a rect covers the cells x..x+w-1, y..y+h-1.
// A cell has at most one color and at most one icon.

import { dashOf, dashText, setDash } from "../../linestyle.js";

export const TYPE = "grid";
export const TITLE = "Grid scheme";
/** The lists whose items have a height `h` the editor measures (the server only estimates it): a new
 * measure alone is no change of the user's (the tab does not become unsaved). */
export const MEASURED = ["texts"];

/** Default colors: rectangles white, lines yellow. */
export const RECT_COLOR = "#ffffff";
export const LINE_COLOR = "#ffd43b";

const LIMIT = 100000; // coordinates beyond this are surely a mistake

export function empty() {
  return { description: "", colors: [], icons: [], rects: [], lines: [], texts: [] };
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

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

const text = (v, max = 2000) => (typeof v === "string" ? v.slice(0, max) : "");

export const key = (x, y) => `${x},${y}`;
export const unkey = (k) => k.split(",").map(Number);

function cellsOf(list, name) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const c of list) {
    const x = int(Array.isArray(c) ? c[0] : c?.x, `${name}: x`);
    const y = int(Array.isArray(c) ? c[1] : c?.y, `${name}: y`);
    const k = key(x, y);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([x, y]);
  }
  return sortCells(out);
}

export const sortCells = (cells) => cells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);

/** Validates and cleans a schema read from a file or sent by the editor (throws on what can't be fixed). */
export function normalize(raw) {
  const s = isObj(raw) ? raw : {};
  const out = empty();
  out.description = text(s.description, 100000);
  const colorSeen = new Set();
  for (const c of Array.isArray(s.colors) ? s.colors : []) {
    const color = hex(c?.color);
    if (!color) throw new Error(`colore non valido: ${JSON.stringify(c?.color)}`);
    if (colorSeen.has(color)) continue;
    colorSeen.add(color);
    out.colors.push({ color, label: typeof c.label === "string" ? text(c.label, 500) : color, cells: cellsOf(c.cells, color) });
  }
  const iconSeen = new Set();
  for (const i of Array.isArray(s.icons) ? s.icons : []) {
    const icon = typeof i?.icon === "string" ? i.icon.trim() : "";
    if (!/^[a-z0-9-]+$/.test(icon)) throw new Error(`nome di icona non valido: ${JSON.stringify(i?.icon)}`);
    if (iconSeen.has(icon)) continue;
    iconSeen.add(icon);
    out.icons.push({ icon, label: typeof i.label === "string" ? text(i.label, 500) : icon, cells: cellsOf(i.cells, icon) });
  }
  // a cell keeps only its last color / icon
  dedupe(out.colors);
  dedupe(out.icons);
  const ids = new Set();
  for (const r of Array.isArray(s.rects) ? s.rects : []) {
    const rect = rectOf(r, ids, "rect");
    out.rects.push(rect);
  }
  for (const l of Array.isArray(s.lines) ? s.lines : []) out.lines.push(lineOf(l, ids));
  for (const t of Array.isArray(s.texts) ? s.texts : []) out.texts.push(textOf(t, ids));
  return out;
}

function dedupe(entries) {
  const owner = new Map();
  entries.forEach((e, i) => e.cells.forEach((c) => owner.set(key(c[0], c[1]), i)));
  entries.forEach((e, i) => {
    e.cells = e.cells.filter((c) => owner.get(key(c[0], c[1])) === i);
  });
}

export const TEXT_MIN_W = 3;
export const TEXT_W = 4;

/**
 * Rows (cells) a text needs in a box `w` cells wide: an estimate by characters, for the server; the
 * editor measures the real text and writes `h` itself.
 */
export function estimateRows(text, w) {
  // the editor's text: 12 px font, 16 px lines, 6 px margins, measured at a 32 px cell
  const perLine = Math.max(4, Math.floor((w * 32 - 12) / 6.2));
  const lines = String(text ?? "").split(/\n/).reduce((n, p) => n + Math.max(1, Math.ceil(p.length / perLine)), 0);
  return Math.max(1, Math.ceil((lines * 16 + 8) / 32));
}

function textOf(t, ids) {
  if (!isObj(t)) throw new Error("testo non valido");
  const x = int(t.x, "text x");
  const y = int(t.y, "text y");
  const w = int(t.w ?? TEXT_W, "text w");
  if (w < TEXT_MIN_W) throw new Error(`un testo deve essere largo almeno ${TEXT_MIN_W} celle`);
  const body = text(typeof t.text === "string" ? t.text : "", 5000);
  const h = t.h !== undefined && Number.isInteger(Number(t.h)) && Number(t.h) >= 1 && Number(t.h) <= 1000 ? Number(t.h) : estimateRows(body, w);
  const id = idOf(t.id, ids, "text");
  const out = { id, x, y, w, h, text: body, color: hex(t.color) ?? "#e9edf0" };
  const pointers = pointersOf(t.pointers);
  if (pointers.length) out.pointers = pointers;
  return out;
}

export const CORNERS = ["nw", "ne", "sw", "se"];

/** A text's pointers: one per corner at most (the last wins), each to a cell. */
function pointersOf(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new Error("pointers deve essere una lista di {corner, x, y}");
  const byCorner = new Map();
  for (const p of list) {
    if (!CORNERS.includes(p?.corner)) throw new Error(`corner deve essere uno tra ${CORNERS.join(", ")}: ${JSON.stringify(p?.corner)}`);
    byCorner.set(p.corner, { corner: p.corner, x: int(p.x, "pointer x"), y: int(p.y, "pointer y") });
  }
  return CORNERS.filter((c) => byCorner.has(c)).map((c) => byCorner.get(c));
}

/** The point (grid lines) a corner of a box is at; `h` the box's height in cells. */
export function cornerPoint(t, corner, h = t.h) {
  return [corner.endsWith("w") ? t.x : t.x + t.w, corner.startsWith("n") ? t.y : t.y + h];
}

function freeId(ids, prefix) {
  let n = 1;
  while (ids.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

function idOf(v, ids, prefix) {
  let id = typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : freeId(ids, prefix);
  if (ids.has(id)) id = freeId(ids, prefix);
  ids.add(id);
  return id;
}

function rectOf(r, ids) {
  if (!isObj(r)) throw new Error("rettangolo non valido");
  let x = int(r.x, "rect x");
  let y = int(r.y, "rect y");
  let w = int(r.w, "rect w");
  let h = int(r.h, "rect h");
  if (w < 0) [x, w] = [x + w, -w];
  if (h < 0) [y, h] = [y + h, -h];
  if (w < 1 || h < 1) throw new Error("un rettangolo deve essere largo e alto almeno una cella");
  const id = idOf(r.id, ids, "rect");
  return { id, label: typeof r.label === "string" ? text(r.label, 500) : id, x, y, w, h, color: hex(r.color) ?? RECT_COLOR };
}

function lineOf(l, ids) {
  if (!isObj(l)) throw new Error("linea non valida");
  const x1 = int(l.x1, "line x1");
  const y1 = int(l.y1, "line y1");
  let x2 = int(l.x2, "line x2");
  let y2 = int(l.y2, "line y2");
  // only horizontal or vertical: keep the longer direction
  if (x1 !== x2 && y1 !== y2) {
    if (Math.abs(x2 - x1) >= Math.abs(y2 - y1)) y2 = y1;
    else x2 = x1;
  }
  if (x1 === x2 && y1 === y2) throw new Error("una linea deve essere lunga almeno una cella");
  const id = idOf(l.id, ids, "line");
  const out = { id, label: typeof l.label === "string" ? text(l.label, 500) : id, x1, y1, x2, y2, color: hex(l.color) ?? LINE_COLOR };
  if (dashOf(l.dash)) out.dash = dashOf(l.dash);
  return out;
}

// ------------------------------------------------------------------ cells

/** Cell → color and cell → icon, for drawing and painting. */
export function index(s) {
  const color = new Map();
  const icon = new Map();
  for (const c of s.colors) for (const [x, y] of c.cells) color.set(key(x, y), c.color);
  for (const i of s.icons) for (const [x, y] of i.cells) icon.set(key(x, y), i.icon);
  return { color, icon };
}

/** The cells of the rectangle between two cells (any order): all of them, or only the border. */
export function boxCells(ax, ay, bx, by, filled = true) {
  const x0 = Math.min(ax, bx);
  const x1 = Math.max(ax, bx);
  const y0 = Math.min(ay, by);
  const y1 = Math.max(ay, by);
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 250000) throw new Error("area troppo grande (più di 250000 celle)");
  const out = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (filled || x === x0 || x === x1 || y === y0 || y === y1) out.push([x, y]);
    }
  }
  return out;
}

/** The cells on the segment between two cells (no gaps, for a fast drag). */
export function segmentCells(ax, ay, bx, by) {
  const out = [];
  let x = ax;
  let y = ay;
  const dx = Math.abs(bx - ax);
  const dy = -Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1;
  const sy = ay < by ? 1 : -1;
  let err = dx + dy;
  for (let i = 0; i < 100000; i++) {
    out.push([x, y]);
    if (x === bx && y === by) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return out;
}

/**
 * Paints `cells` with a color (kind "color") or an icon (kind "icon"); value null erases that kind.
 * A new color / icon gets its legend entry (at the end of its list). Returns the cells that changed.
 */
export function paint(s, kind, value, cells) {
  const list = kind === "color" ? s.colors : s.icons;
  const prop = kind === "color" ? "color" : "icon";
  if (value !== null && value !== undefined) {
    if (kind === "color") {
      value = hex(value);
      if (!value) throw new Error("colore non valido");
    }
    if (!list.some((e) => e[prop] === value)) list.push({ [prop]: value, label: value, cells: [] });
  }
  const want = new Set(cells.map(([x, y]) => key(x, y)));
  let changed = 0;
  for (const e of list) {
    const before = e.cells.length;
    if (e[prop] === value) {
      const have = new Set(e.cells.map(([x, y]) => key(x, y)));
      for (const k of want) {
        if (!have.has(k)) {
          e.cells.push(unkey(k));
          changed++;
        }
      }
      sortCells(e.cells);
    } else {
      e.cells = e.cells.filter(([x, y]) => !want.has(key(x, y)));
      changed += before - e.cells.length;
    }
  }
  return changed;
}

/**
 * Adds to the legend the colors and icons of another scheme, with their descriptions (not their cells).
 * An entry already in the legend keeps its description, unless it is still the default one.
 */
export function importLegend(s, other) {
  const out = { colors: 0, icons: 0, described: 0 };
  for (const [kind, prop] of [["colors", "color"], ["icons", "icon"]]) {
    for (const e of other[kind] ?? []) {
      const mine = s[kind].find((x) => x[prop] === e[prop]);
      if (!mine) {
        s[kind].push({ [prop]: e[prop], label: e.label, cells: [] });
        out[kind]++;
      } else if (mine.label === mine[prop] && e.label && e.label !== e[prop]) {
        mine.label = e.label;
        out.described++;
      }
    }
  }
  return out;
}

/**
 * Moves an area of the grid (grid-line coordinates x, y, w, h) by (dx, dy) cells with its contents:
 * the colors and icons of its cells, and the rects, lines and texts wholly inside it. As when moving a
 * block of a spreadsheet, the moved cells replace the ones where they land (even empty ones).
 */
export function moveArea(s, { x, y, w, h }, dx, dy) {
  const inSrc = (cx, cy) => cx >= x && cx < x + w && cy >= y && cy < y + h;
  const inDst = (cx, cy) => inSrc(cx - dx, cy - dy);
  let cells = 0;
  for (const list of [s.colors, s.icons]) {
    const moved = list.map((e) => e.cells.filter(([cx, cy]) => inSrc(cx, cy)).map(([cx, cy]) => [cx + dx, cy + dy]));
    list.forEach((e, i) => {
      cells += moved[i].length;
      e.cells = sortCells([...e.cells.filter(([cx, cy]) => !inSrc(cx, cy) && !inDst(cx, cy)), ...moved[i]]);
    });
  }
  const inside = (ax, ay, bx, by) => ax >= x && ay >= y && bx <= x + w && by <= y + h;
  let items = 0;
  for (const r of s.rects) {
    if (!inside(r.x, r.y, r.x + r.w, r.y + r.h)) continue;
    r.x += dx;
    r.y += dy;
    items++;
  }
  for (const l of s.lines) {
    if (!inside(Math.min(l.x1, l.x2), Math.min(l.y1, l.y2), Math.max(l.x1, l.x2), Math.max(l.y1, l.y2))) continue;
    Object.assign(l, { x1: l.x1 + dx, y1: l.y1 + dy, x2: l.x2 + dx, y2: l.y2 + dy });
    items++;
  }
  for (const t of s.texts ?? []) {
    // the points of the arrows inside the area move with it, whatever their text does
    t.pointers = t.pointers?.map((p) => (inSrc(p.x, p.y) ? { ...p, x: p.x + dx, y: p.y + dy } : p));
    if (!t.pointers) delete t.pointers;
    if (!inside(t.x, t.y, t.x + t.w, t.y + t.h)) continue;
    t.x += dx;
    t.y += dy;
    items++;
  }
  return { cells, items };
}

/**
 * Whether an area (grid-line coordinates x, y, w, h) holds anything a move would take: a cell with a
 * color or an icon, or a rect, line or text wholly inside it.
 */
export function areaHolds(s, { x, y, w, h }) {
  const inSrc = ([cx, cy]) => cx >= x && cx < x + w && cy >= y && cy < y + h;
  const inside = (ax, ay, bx, by) => ax >= x && ay >= y && bx <= x + w && by <= y + h;
  return [...s.colors, ...s.icons].some((e) => e.cells.some(inSrc)) ||
    s.rects.some((r) => inside(r.x, r.y, r.x + r.w, r.y + r.h)) ||
    s.lines.some((l) => inside(Math.min(l.x1, l.x2), Math.min(l.y1, l.y2), Math.max(l.x1, l.x2), Math.max(l.y1, l.y2))) ||
    (s.texts ?? []).some((t) => inside(t.x, t.y, t.x + t.w, t.y + t.h));
}

/**
 * Deletes what is in an area (grid-line coordinates x, y, w, h): the colors and icons of its cells, and
 * the rects, lines and texts wholly inside it. Returns { cells, items }.
 */
export function deleteArea(s, { x, y, w, h }) {
  const inSrc = (cx, cy) => cx >= x && cx < x + w && cy >= y && cy < y + h;
  const emptied = new Set(); // a cell with a color and an icon counts once
  for (const list of [s.colors, s.icons]) {
    for (const e of list) {
      e.cells = e.cells.filter(([cx, cy]) => {
        if (!inSrc(cx, cy)) return true;
        emptied.add(`${cx},${cy}`);
        return false;
      });
    }
  }
  const cells = emptied.size;
  const inside = (ax, ay, bx, by) => ax >= x && ay >= y && bx <= x + w && by <= y + h;
  const n = s.rects.length + s.lines.length + (s.texts?.length ?? 0);
  s.rects = s.rects.filter((r) => !inside(r.x, r.y, r.x + r.w, r.y + r.h));
  s.lines = s.lines.filter((l) => !inside(Math.min(l.x1, l.x2), Math.min(l.y1, l.y2), Math.max(l.x1, l.x2), Math.max(l.y1, l.y2)));
  if (s.texts) s.texts = s.texts.filter((t) => !inside(t.x, t.y, t.x + t.w, t.y + t.h));
  return { cells, items: n - (s.rects.length + s.lines.length + (s.texts?.length ?? 0)) };
}

/**
 * Copies an area (grid-line coordinates x, y, w, h) by (dx, dy) cells: the colors and icons of its cells,
 * and the rects, lines and texts wholly inside it; the originals stay. As with a move, the cells copied
 * replace the ones where they land (even empty ones). The copies of rects, lines and texts get new ids;
 * the arrows of a copied text that point inside the area point at the same place in the copy, the others
 * where they pointed.
 */
export function copyArea(s, { x, y, w, h }, dx, dy) {
  const inSrc = (cx, cy) => cx >= x && cx < x + w && cy >= y && cy < y + h;
  const inDst = (cx, cy) => inSrc(cx - dx, cy - dy);
  let cells = 0;
  for (const list of [s.colors, s.icons]) {
    const copied = list.map((e) => e.cells.filter(([cx, cy]) => inSrc(cx, cy)).map(([cx, cy]) => [cx + dx, cy + dy]));
    list.forEach((e, i) => {
      cells += copied[i].length;
      e.cells = sortCells([...e.cells.filter(([cx, cy]) => !inDst(cx, cy)), ...copied[i]]);
    });
  }
  const inside = (ax, ay, bx, by) => ax >= x && ay >= y && bx <= x + w && by <= y + h;
  let items = 0;
  for (const r of [...s.rects]) {
    if (!inside(r.x, r.y, r.x + r.w, r.y + r.h)) continue;
    addRect(s, { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h, color: r.color, label: r.label });
    items++;
  }
  for (const l of [...s.lines]) {
    if (!inside(Math.min(l.x1, l.x2), Math.min(l.y1, l.y2), Math.max(l.x1, l.x2), Math.max(l.y1, l.y2))) continue;
    addLine(s, { x1: l.x1 + dx, y1: l.y1 + dy, x2: l.x2 + dx, y2: l.y2 + dy, color: l.color, label: l.label, dash: l.dash });
    items++;
  }
  for (const t of [...(s.texts ?? [])]) {
    if (!inside(t.x, t.y, t.x + t.w, t.y + t.h)) continue;
    const pointers = t.pointers?.map((p) => (inSrc(p.x, p.y) ? { ...p, x: p.x + dx, y: p.y + dy } : { ...p }));
    addText(s, { x: t.x + dx, y: t.y + dy, w: t.w, h: t.h, text: t.text, color: t.color, pointers });
    items++;
  }
  return { cells, items };
}

/**
 * Rects (or lines) grouped as the legend shows them: the same color and description (and, for lines,
 * dash) are one entry, in the order of their first appearance.
 */
export function groupItems(list) {
  const groups = new Map();
  for (const o of list) {
    const k = `${o.color}\u0000${o.label}\u0000${o.dash ?? ""}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
  }
  return [...groups.values()];
}

/** Removes a color or an icon from the legend, and its cells from the grid. */
export function removeEntry(s, kind, value) {
  const list = kind === "color" ? s.colors : s.icons;
  const prop = kind === "color" ? "color" : "icon";
  const v = kind === "color" ? hex(value) : value;
  const i = list.findIndex((e) => e[prop] === v);
  if (i < 0) throw new Error(`${kind === "color" ? "colore" : "icona"} non in legenda: ${value}`);
  return list.splice(i, 1)[0];
}

// ------------------------------------------------------------------ rects and lines

const allItems = (s) => [...s.rects, ...s.lines, ...(s.texts ?? [])];

export function nextId(s, prefix) {
  const ids = new Set(allItems(s).map((o) => o.id));
  let max = 0;
  for (const id of ids) {
    const m = new RegExp(`^${prefix}-(\\d+)$`).exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  let n = max + 1;
  while (ids.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}


export function addRect(s, { id, x, y, w, h, color, label } = {}) {
  const ids = new Set(allItems(s).map((o) => o.id));
  if (id && ids.has(id)) throw new Error(`id già usato: ${id}`);
  const r = rectOf({ id: id ?? nextId(s, "rect"), x, y, w, h, color: color ?? RECT_COLOR, label }, ids);
  s.rects.push(r);
  return r;
}

export function addLine(s, { id, x1, y1, x2, y2, color, label, dash } = {}) {
  const ids = new Set(allItems(s).map((o) => o.id));
  if (id && ids.has(id)) throw new Error(`id già usato: ${id}`);
  setDash({}, dash); // an unknown style is an error
  const l = lineOf({ id: id ?? nextId(s, "line"), x1, y1, x2, y2, color: color ?? LINE_COLOR, label, dash }, ids);
  s.lines.push(l);
  return l;
}

export function addText(s, { id, x, y, w = TEXT_W, h, text: body = "", color, pointers } = {}) {
  const ids = new Set(allItems(s).map((o) => o.id));
  if (id && ids.has(id)) throw new Error(`id già usato: ${id}`);
  const t = textOf({ id: id ?? nextId(s, "text"), x, y, w, h, text: body, color, pointers }, ids);
  (s.texts ??= []).push(t); // a schema from an older plugin has no texts yet
  return t;
}

export function find(s, id) {
  const r = s.rects.find((o) => o.id === id);
  if (r) return { kind: "rect", item: r, list: s.rects };
  const l = s.lines.find((o) => o.id === id);
  if (l) return { kind: "line", item: l, list: s.lines };
  const t = s.texts?.find((o) => o.id === id);
  if (t) return { kind: "text", item: t, list: s.texts };
  return undefined;
}

/** Changes a rect or a line (position, size, color, label); the result is validated. */
export function setItem(s, id, props) {
  const f = find(s, id);
  if (!f) throw new Error(`rettangolo, linea o testo inesistente: ${id}`);
  const ids = new Set(allItems(s).map((o) => o.id).filter((x) => x !== id));
  const merged = { ...f.item };
  const keys = { rect: ["x", "y", "w", "h"], line: ["x1", "y1", "x2", "y2"], text: ["x", "y", "w"] }[f.kind];
  for (const k of keys) if (props[k] !== undefined) merged[k] = props[k];
  if (f.kind === "text") {
    if (props.text !== undefined) merged.text = String(props.text);
    if (props.label !== undefined && props.text === undefined) merged.text = String(props.label);
    // the server can only estimate the height: the editor measures it
    if (props.text !== undefined || props.label !== undefined || props.w !== undefined) merged.h = props.h ?? estimateRows(merged.text, merged.w);
    if (props.color !== undefined) {
      merged.color = hex(props.color);
      if (!merged.color) throw new Error(`colore non valido: ${props.color}`);
    }
    if (props.pointers !== undefined) merged.pointers = props.pointers;
    const next = textOf(merged, ids);
    if (!next.pointers) delete f.item.pointers;
    Object.assign(f.item, next);
    return f.item;
  }
  if (props.color !== undefined) {
    merged.color = hex(props.color);
    if (!merged.color) throw new Error(`colore non valido: ${props.color}`);
  }
  if (props.label !== undefined) merged.label = text(String(props.label), 500);
  if (f.kind === "line") setDash(merged, props.dash);
  const next = f.kind === "rect" ? rectOf(merged, ids) : lineOf(merged, ids);
  if (f.kind === "line" && !next.dash) delete f.item.dash;
  Object.assign(f.item, next);
  return f.item;
}

export function deleteItem(s, id) {
  const f = find(s, id);
  if (!f) throw new Error(`rettangolo o linea inesistente: ${id}`);
  f.list.splice(f.list.indexOf(f.item), 1);
  return f.item;
}

// ------------------------------------------------------------------ MCP edits

function areaCells(op) {
  if (Array.isArray(op.cells)) return op.cells.map((c, i) => [int(Array.isArray(c) ? c[0] : c?.x, `cells[${i}] x`), int(Array.isArray(c) ? c[1] : c?.y, `cells[${i}] y`)]);
  if (isObj(op.area)) {
    const a = op.area;
    const x = int(a.x, "area.x");
    const y = int(a.y, "area.y");
    const w = int(a.w ?? 1, "area.w");
    const h = int(a.h ?? 1, "area.h");
    if (w < 1 || h < 1) throw new Error("area: w e h almeno 1");
    return boxCells(x, y, x + w - 1, y + h - 1, a.outline !== true);
  }
  if (op.x !== undefined && op.y !== undefined) return [[int(op.x, "x"), int(op.y, "y")]];
  throw new Error("indica le celle: cells:[[x,y],...] oppure area:{x,y,w,h,outline?}");
}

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

function applyOp(s, op, iconExists) {
  if (!isObj(op)) throw new Error("ogni op è un oggetto");
  switch (op.op) {
    case "paint": {
      const color = hex(op.color);
      if (!color) throw new Error(`colore non valido: ${op.color}`);
      const n = paint(s, "color", color, areaCells(op));
      if (typeof op.label === "string") s.colors.find((c) => c.color === color).label = text(op.label, 500);
      return `colore ${color}: ${n} celle cambiate`;
    }
    case "icon": {
      const icon = String(op.icon ?? "").trim();
      if (!iconExists(icon)) throw new Error(`icona inesistente: ${icon} (cerca con schemes_icons)`);
      const n = paint(s, "icon", icon, areaCells(op));
      if (typeof op.label === "string") s.icons.find((c) => c.icon === icon).label = text(op.label, 500);
      return `icona ${icon}: ${n} celle cambiate`;
    }
    case "erase": {
      const what = op.what ?? "all";
      if (!["color", "icon", "all"].includes(what)) throw new Error('what: "color", "icon" o "all"');
      const cells = areaCells(op);
      let n = 0;
      if (what !== "icon") n += paint(s, "color", null, cells);
      if (what !== "color") n += paint(s, "icon", null, cells);
      return `cancellate ${n} celle`;
    }
    case "rect": {
      const r = addRect(s, op);
      return `creato ${r.id} x=${r.x} y=${r.y} w=${r.w} h=${r.h} ${r.color}`;
    }
    case "line": {
      const l = addLine(s, op);
      return `creata ${l.id} (${l.x1},${l.y1})→(${l.x2},${l.y2}) ${l.color}`;
    }
    case "text": {
      const t = addText(s, { ...op, text: op.text ?? op.label ?? "" });
      return `creato ${t.id} x=${t.x} y=${t.y} largo ${t.w} (alto circa ${t.h})`;
    }
    case "set": {
      const o = setItem(s, String(op.id ?? ""), op);
      return `modificato ${o.id}`;
    }
    case "move_area": {
      const a = isObj(op.area) ? op.area : {};
      const area = { x: int(a.x, "area.x"), y: int(a.y, "area.y"), w: int(a.w, "area.w"), h: int(a.h, "area.h") };
      if (area.w < 1 || area.h < 1) throw new Error("area: w e h almeno 1");
      const r = moveArea(s, area, int(op.dx ?? 0, "dx"), int(op.dy ?? 0, "dy"));
      return `spostata l'area di (${op.dx ?? 0}, ${op.dy ?? 0}): ${r.cells} celle e ${r.items} elementi`;
    }
    case "delete_area": {
      const a = isObj(op.area) ? op.area : {};
      const area = { x: int(a.x, "area.x"), y: int(a.y, "area.y"), w: int(a.w, "area.w"), h: int(a.h, "area.h") };
      if (area.w < 1 || area.h < 1) throw new Error("area: w e h almeno 1");
      const r = deleteArea(s, area);
      return `eliminato il contenuto dell'area: ${r.cells} celle e ${r.items} elementi`;
    }
    case "move": {
      const f = find(s, String(op.id ?? ""));
      if (!f) throw new Error(`rettangolo o linea inesistente: ${op.id}`);
      const dx = int(op.dx ?? 0, "dx");
      const dy = int(op.dy ?? 0, "dy");
      const o = f.item;
      setItem(s, o.id, f.kind === "line" ? { x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy } : { x: o.x + dx, y: o.y + dy });
      return `spostato ${o.id} di (${dx}, ${dy})`;
    }
    case "delete": {
      const o = deleteItem(s, String(op.id ?? ""));
      return `eliminato ${o.id}`;
    }
    case "remove": {
      if (op.color !== undefined) {
        const e = removeEntry(s, "color", op.color);
        return `rimosso il colore ${e.color} (${e.cells.length} celle)`;
      }
      if (op.icon !== undefined) {
        const e = removeEntry(s, "icon", String(op.icon));
        return `rimossa l'icona ${e.icon} (${e.cells.length} celle)`;
      }
      throw new Error("remove vuole color oppure icon");
    }
    case "label": {
      const label = text(String(op.label ?? ""), 500);
      if (op.color !== undefined) {
        const c = s.colors.find((e) => e.color === hex(op.color));
        if (!c) throw new Error(`colore non in legenda: ${op.color}`);
        c.label = label;
      } else if (op.icon !== undefined) {
        const c = s.icons.find((e) => e.icon === op.icon);
        if (!c) throw new Error(`icona non in legenda: ${op.icon}`);
        c.label = label;
      } else if (op.id !== undefined) {
        setItem(s, String(op.id), { label });
      } else throw new Error("label vuole color, icon oppure id");
      return `descrizione: ${JSON.stringify(label)}`;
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

// ------------------------------------------------------------------ text for Claude

/** Bounds (in cells) of everything drawn, or null when empty. */
export function bounds(s) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (ax, ay, bx, by) => {
    x0 = Math.min(x0, ax);
    y0 = Math.min(y0, ay);
    x1 = Math.max(x1, bx);
    y1 = Math.max(y1, by);
  };
  for (const e of [...s.colors, ...s.icons]) for (const [x, y] of e.cells) add(x, y, x + 1, y + 1);
  for (const r of s.rects) add(r.x, r.y, r.x + r.w, r.y + r.h);
  for (const l of s.lines) add(Math.min(l.x1, l.x2), Math.min(l.y1, l.y2), Math.max(l.x1, l.x2), Math.max(l.y1, l.y2));
  for (const t of s.texts ?? []) {
    add(t.x, t.y, t.x + t.w, t.y + t.h);
    for (const p of t.pointers ?? []) add(p.x, p.y, p.x + 1, p.y + 1);
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// Map symbols: the first character of a cell is its color, the second its icon, so the two sets may
// share characters. "?" is kept for the entries beyond these (they are listed, but not on the map).
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const MARKS = "123456789@$%&*+=!~^<>#()[]{}/|;:,_-";
const NO_MARK = "?";
const MAX_RUNS = 40; // rows of cells listed per color / icon: the rest is in the JSON (json=true)

/** Runs of cells by row: "y=3: x 2-7, 9". */
function runs(cells) {
  const rows = new Map();
  for (const [x, y] of cells) {
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y).push(x);
  }
  const out = [];
  for (const [y, xs] of [...rows].sort((a, b) => a[0] - b[0])) {
    xs.sort((a, b) => a - b);
    const parts = [];
    let start = xs[0];
    let prev = xs[0];
    for (const x of [...xs.slice(1), Infinity]) {
      if (x === prev + 1) {
        prev = x;
        continue;
      }
      parts.push(start === prev ? `${start}` : `${start}..${prev}`);
      start = prev = x;
    }
    out.push(`y=${y}: x ${parts.join(", ")}`);
  }
  return out;
}

/** A readable description of the scheme: legend, map, rects, lines, description. */
export function describe(s, { map = true, maxMap = 120 } = {}) {
  const lines = [];
  const b = bounds(s);
  lines.push(b ? `Area usata: ${b.w}×${b.h} celle, dalla cella (${b.x}, ${b.y}) alla (${b.x + b.w - 1}, ${b.y + b.h - 1}).` : "Schema vuoto.");
  lines.push("Coordinate: x verso destra, y verso il basso. Le celle sono (x, y); rettangoli e linee stanno sulle linee della griglia (un rettangolo x,y,w,h copre le celle x..x+w-1, y..y+h-1).");
  // the rows of cells of an entry, at most MAX_RUNS, saying how many are left out
  const listRuns = (cells) => {
    const all = runs(cells);
    for (const r of all.slice(0, MAX_RUNS)) lines.push(`      ${r}`);
    if (all.length > MAX_RUNS) lines.push(`      … altre ${all.length - MAX_RUNS} righe non elencate (schemes_read con json=true le ha tutte)`);
  };
  if (s.colors.length) {
    lines.push("", "COLORI (sfondo delle celle):");
    s.colors.forEach((c, i) => {
      lines.push(`  ${LETTERS[i] ?? NO_MARK} ${c.color} "${c.label}" — ${c.cells.length} celle${i >= LETTERS.length ? " (nessuna lettera propria: nella mappa è '?')" : ""}`);
      listRuns(c.cells);
    });
  }
  if (s.icons.length) {
    lines.push("", "ICONE (Bootstrap Icons):");
    s.icons.forEach((c, i) => {
      lines.push(`  ${MARKS[i] ?? NO_MARK} ${c.icon} "${c.label}" — ${c.cells.length} celle${i >= MARKS.length ? " (nessun simbolo proprio: nella mappa è '?')" : ""}`);
      listRuns(c.cells);
    });
  }
  // rects and lines with the same color and description are one entry of the legend
  if (s.rects.length) {
    lines.push("", "RETTANGOLI (bordi sulle linee della griglia; stesso colore e descrizione = stessa voce della legenda):");
    for (const g of groupItems(s.rects)) {
      lines.push(`  "${g[0].label}" colore ${g[0].color}${g.length > 1 ? ` (${g.length} rettangoli)` : ""}:`);
      for (const r of g) lines.push(`    ${r.id}: x=${r.x} y=${r.y} w=${r.w} h=${r.h} (celle ${r.x}..${r.x + r.w - 1}, ${r.y}..${r.y + r.h - 1})`);
    }
  }
  if (s.lines.length) {
    lines.push("", "LINEE (sulle linee della griglia; stesso colore e descrizione = stessa voce della legenda):");
    for (const g of groupItems(s.lines)) {
      lines.push(`  "${g[0].label}" colore ${g[0].color}${dashText(g[0].dash)}${g.length > 1 ? ` (${g.length} linee)` : ""}:`);
      for (const l of g) {
        const dir = l.y1 === l.y2 ? "orizzontale" : "verticale";
        lines.push(`    ${l.id}: (${l.x1},${l.y1})→(${l.x2},${l.y2}) ${dir}, lunga ${Math.abs(l.x2 - l.x1) + Math.abs(l.y2 - l.y1)}`);
      }
    }
  }
  if (s.texts?.length) {
    lines.push("", "TESTI (riquadri di testo: larghezza fissa, altezza secondo il testo):");
    const CORNER = { nw: "in alto a sinistra", ne: "in alto a destra", sw: "in basso a sinistra", se: "in basso a destra" };
    for (const t of s.texts) {
      lines.push(`  ${t.id}: x=${t.x} y=${t.y} largo ${t.w} alto ${t.h} colore ${t.color}`, `      ${JSON.stringify(t.text)}`);
      for (const p of t.pointers ?? []) lines.push(`      → freccia dallo spigolo ${CORNER[p.corner]} alla cella (${p.x}, ${p.y})`);
    }
  }
  if (map && b && (s.colors.length || s.icons.length) && b.w <= maxMap && b.h <= maxMap) {
    const idx = index(s);
    const cLetter = new Map(s.colors.map((c, i) => [c.color, LETTERS[i] ?? NO_MARK]));
    const iMark = new Map(s.icons.map((c, i) => [c.icon, MARKS[i] ?? NO_MARK]));
    lines.push("", "MAPPA (2 caratteri per cella: lettera del colore o '.', simbolo dell'icona o ' '):");
    if (s.colors.length > LETTERS.length || s.icons.length > MARKS.length) {
      lines.push(`'?' = un colore oltre il ${LETTERS.length}° o un'icona oltre la ${MARKS.length}ª: quale sia lo dicono le righe di celle sopra.`);
    }
    const pad = String(Math.max(Math.abs(b.y), Math.abs(b.y + b.h))).length + 1;
    lines.push(`${" ".repeat(pad)} x=${b.x}..${b.x + b.w - 1}`);
    for (let y = b.y; y < b.y + b.h; y++) {
      let row = "";
      for (let x = b.x; x < b.x + b.w; x++) {
        const k = key(x, y);
        row += (cLetter.get(idx.color.get(k)) ?? ".") + (iMark.get(idx.icon.get(k)) ?? " ");
      }
      lines.push(`${String(y).padStart(pad)} ${row.trimEnd()}`);
    }
  }
  lines.push("", s.description.trim() ? `DESCRIZIONE:\n${s.description.trim()}` : "DESCRIZIONE: (vuota)");
  return lines.join("\n");
}
