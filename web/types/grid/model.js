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
//   layer:  { id: "layer-1", name: "Layer 1" },                   the name of the layer above (only when not the default)
//   layers: [{ id: "layer-2", name, colors, icons, rects, lines, texts }], the layers above it, bottom to top
// }
// Layers: the scheme's own lists are the bottom layer, so a scheme with one layer is the same file as
// before; `layers` holds the ones above it, each with the same five lists. Ids of rects, lines and
// texts are unique across the layers; the legend (labels of colors and icons) is the same in all of them.
// The functions that take `s` and work on lists (paint, moveArea, find…) work on one layer: the scheme
// itself is its bottom layer; layerList / findLayer give the others.
// Cells are integer (x, y), x to the right, y down; cell (x, y) spans the grid lines x..x+1, y..y+1.
// Rects and lines use grid-line coordinates: a rect covers the cells x..x+w-1, y..y+h-1.
// A cell has at most one color and at most one icon.

import { dashOf, dashText, setDash } from "../../linestyle.js";

export const TYPE = "grid";
export const TITLE = "Grid";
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
  const ids = new Set(); // rects, lines and texts: unique across the layers
  fillLayer(out, s, ids);
  const layerIds = new Set();
  const bottom = layerMeta(s.layer, 1, layerIds);
  const above = [];
  const list = Array.isArray(s.layers) ? s.layers : [];
  if (list.length >= LAYER_MAX) throw new Error(`al massimo ${LAYER_MAX} layer`);
  for (const l of list) {
    if (!isObj(l)) throw new Error("layer non valido");
    const layer = { ...layerMeta(l, above.length + 2, layerIds), colors: [], icons: [], rects: [], lines: [], texts: [] };
    fillLayer(layer, l, ids);
    above.push(layer);
  }
  if (above.length || bottom.id !== BOTTOM.id || bottom.name !== BOTTOM.name) out.layer = bottom;
  if (above.length) out.layers = above;
  syncLabels(out);
  return out;
}

/** The most layers a scheme has. */
export const LAYER_MAX = 50;
/** The bottom layer's id and name when the file says nothing (a scheme of one layer). */
export const BOTTOM = { id: "layer-1", name: "Layer 1" };
const LISTS = ["colors", "icons", "rects", "lines", "texts"];

function layerMeta(l, n, ids) {
  const name = (typeof l?.name === "string" ? text(l.name, 100).trim() : "") || `Layer ${n}`;
  return { id: idOf(l?.id, ids, "layer"), name };
}

/** The same description for a color (an icon) in every layer: the first one that is not the default. */
function syncLabels(s) {
  for (const [kind, prop] of [["colors", "color"], ["icons", "icon"]]) {
    const label = new Map();
    for (const l of layersOf(s)) for (const e of l[kind]) if (!label.has(e[prop]) || (label.get(e[prop]) === e[prop] && e.label !== e[prop])) label.set(e[prop], e.label);
    for (const l of layersOf(s)) for (const e of l[kind]) e.label = label.get(e[prop]);
  }
}

/** One layer's lists, validated: colors and icons (a cell keeps only its last one), rects, lines, texts. */
function fillLayer(out, s, ids) {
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
  for (const r of Array.isArray(s.rects) ? s.rects : []) out.rects.push(rectOf(r, ids));
  for (const l of Array.isArray(s.lines) ? s.lines : []) out.lines.push(lineOf(l, ids));
  for (const t of Array.isArray(s.texts) ? s.texts : []) out.texts.push(textOf(t, ids));
}

// ------------------------------------------------------------------ layers

/** The scheme's layers' lists, bottom to top: the scheme itself, then `layers`. */
export const layersOf = (s) => [s, ...(s.layers ?? [])];

/** The layers, bottom to top: { id, name, data } (data = the object holding its lists). */
export function layerList(s) {
  return [
    { id: s.layer?.id ?? BOTTOM.id, name: s.layer?.name ?? BOTTOM.name, data: s },
    ...(s.layers ?? []).map((l) => ({ id: l.id, name: l.name, data: l })),
  ];
}

/** A layer by id, by name (any case) or by number from the bottom (1 = the bottom one); undefined if none. */
export function findLayer(s, ref) {
  if (ref === undefined || ref === null || ref === "") return undefined;
  const r = String(ref).trim();
  const list = layerList(s);
  return list.find((l) => l.id === r) ?? list.find((l) => l.name.toLowerCase() === r.toLowerCase()) ?? (/^\d+$/.test(r) ? list[Number(r) - 1] : undefined);
}

/** The layer holding a rect, line or text. */
export const layerOfItem = (s, id) => layerList(s).find((l) => find(l.data, id));

/** Nothing on the layer: no cells, no rects, lines or texts. */
export const layerEmpty = (l) => LISTS.every((k) => (k === "colors" || k === "icons" ? l[k].every((e) => !e.cells.length) : !(l[k]?.length)));

/** What a layer holds, in words. */
export function layerContents(l) {
  const cells = new Set();
  for (const e of [...l.colors, ...l.icons]) for (const [x, y] of e.cells) cells.add(key(x, y));
  const items = l.rects.length + l.lines.length + (l.texts?.length ?? 0);
  return { cells: cells.size, items };
}

function layerArray(s) {
  return layerList(s).map(({ id, name, data }) => ({ id, name, colors: data.colors, icons: data.icons, rects: data.rects, lines: data.lines, texts: data.texts ?? [] }));
}

function setLayers(s, arr) {
  const [first, ...rest] = arr;
  for (const k of LISTS) s[k] = first[k];
  if (rest.length || first.id !== BOTTOM.id || first.name !== BOTTOM.name) s.layer = { id: first.id, name: first.name };
  else delete s.layer;
  if (rest.length) s.layers = rest;
  else delete s.layers;
}

function layerRef(s, ref) {
  const l = findLayer(s, ref);
  if (!l) throw new Error(`layer inesistente: ${JSON.stringify(ref)} (${layerList(s).map((x) => `${x.id} "${x.name}"`).join(", ")})`);
  return l;
}

/** A new empty layer, above `above` (a layer's id or name; default the top one). Returns { id, name }. */
export function addLayer(s, { name, above } = {}) {
  const arr = layerArray(s);
  if (arr.length >= LAYER_MAX) throw new Error(`al massimo ${LAYER_MAX} layer`);
  const at = above === undefined || above === null || above === "" ? arr.length - 1 : arr.findIndex((l) => l.id === layerRef(s, above).id);
  const id = freeId(new Set(arr.map((l) => l.id)), "layer");
  const names = new Set(arr.map((l) => l.name.toLowerCase()));
  let n = arr.length + 1;
  while (names.has(`layer ${n}`)) n++;
  const nm = (typeof name === "string" ? text(name, 100).trim() : "") || `Layer ${n}`;
  arr.splice(at + 1, 0, { id, name: nm, colors: [], icons: [], rects: [], lines: [], texts: [] });
  setLayers(s, arr);
  return { id, name: nm };
}

/** Deletes a layer with everything on it; the last one stays. Returns { id, name, cells, items }. */
export function deleteLayer(s, ref) {
  const arr = layerArray(s);
  if (arr.length === 1) throw new Error("l'ultimo layer non si può eliminare");
  const l = layerRef(s, ref);
  const gone = { id: l.id, name: l.name, ...layerContents(l.data) };
  setLayers(s, arr.filter((x) => x.id !== l.id));
  return gone;
}

export function renameLayer(s, ref, name) {
  const l = layerRef(s, ref);
  const nm = text(String(name ?? ""), 100).trim();
  if (!nm) throw new Error("il nome del layer non può essere vuoto");
  setLayers(s, layerArray(s).map((x) => (x.id === l.id ? { ...x, name: nm } : x)));
  return { id: l.id, name: nm };
}

/** Moves a layer: to "up", "down", "top", "bottom" or a position from the bottom (1 = bottom). Returns its new position (1 = bottom). */
export function moveLayer(s, ref, to) {
  const arr = layerArray(s);
  const l = layerRef(s, ref);
  const from = arr.findIndex((x) => x.id === l.id);
  const last = arr.length - 1;
  const t = to === "up" ? from + 1 : to === "down" ? from - 1 : to === "top" ? last : to === "bottom" ? 0 : Number.isInteger(Number(to)) ? Number(to) - 1 : NaN;
  if (Number.isNaN(t)) throw new Error('to: "up", "down", "top", "bottom" o una posizione (1 = in basso)');
  const at = clampInt(t, 0, last);
  const [moved] = arr.splice(from, 1);
  arr.splice(at, 0, moved);
  setLayers(s, arr);
  return at + 1;
}

const clampInt = (v, a, b) => Math.max(a, Math.min(b, v));

/** Every color (icon) of the legend, from all the layers in order: { color|icon, label, cells } with the number of cells. */
export function legendOf(s) {
  const out = { colors: [], icons: [] };
  for (const [kind, prop] of [["colors", "color"], ["icons", "icon"]]) {
    const by = new Map();
    for (const l of layersOf(s)) {
      for (const e of l[kind]) {
        if (!by.has(e[prop])) {
          by.set(e[prop], { [prop]: e[prop], label: e.label, cells: 0 });
          out[kind].push(by.get(e[prop]));
        }
        by.get(e[prop]).cells += e.cells.length;
      }
    }
  }
  return out;
}

/** The description of a color or an icon, in every layer. */
export function setEntryLabel(s, kind, value, label) {
  const [list, prop] = kind === "color" ? ["colors", "color"] : ["icons", "icon"];
  const v = kind === "color" ? hex(value) : value;
  let n = 0;
  for (const l of layersOf(s)) {
    for (const e of l[list]) {
      if (e[prop] !== v) continue;
      e.label = label;
      n++;
    }
  }
  if (!n) throw new Error(`${kind === "color" ? "colore" : "icona"} non in legenda: ${value}`);
}

/** Removes a color or an icon from the legend and its cells from every layer; the number of cells. */
export function removeEntryAll(s, kind, value) {
  let cells = 0;
  let found = false;
  for (const l of layersOf(s)) {
    try {
      cells += removeEntry(l, kind, value).cells.length;
      found = true;
    } catch {
      // not in this layer
    }
  }
  if (!found) throw new Error(`${kind === "color" ? "colore" : "icona"} non in legenda: ${value}`);
  return cells;
}

/** The legend label a new entry of a layer gets: the one it has in the other layers. */
function labelIn(s, kind, value) {
  const [list, prop] = kind === "color" ? ["colors", "color"] : ["icons", "icon"];
  for (const l of layersOf(s)) for (const e of l[list]) if (e[prop] === value) return e.label;
  return undefined;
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
 * A new color / icon gets its legend entry (at the end of its list; with the description it has in the
 * other layers of `root`). Returns the cells that changed.
 */
export function paint(s, kind, value, cells, root = s) {
  const list = kind === "color" ? s.colors : s.icons;
  const prop = kind === "color" ? "color" : "icon";
  if (value !== null && value !== undefined) {
    if (kind === "color") {
      value = hex(value);
      if (!value) throw new Error("colore non valido");
    }
    if (!list.some((e) => e[prop] === value)) list.push({ [prop]: value, label: labelIn(root, kind, value) ?? value, cells: [] });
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
  const theirs = legendOf({ colors: [], icons: [], ...other, layers: Array.isArray(other.layers) ? other.layers : [] });
  const mine = legendOf(s);
  for (const [kind, prop] of [["colors", "color"], ["icons", "icon"]]) {
    for (const e of theirs[kind]) {
      const have = mine[kind].find((x) => x[prop] === e[prop]);
      if (!have) {
        // a new entry goes in the bottom layer (the legend is the same for all)
        s[kind].push({ [prop]: e[prop], label: e.label, cells: [] });
        out[kind]++;
      } else if (have.label === have[prop] && e.label && e.label !== e[prop]) {
        setEntryLabel(s, prop, e[prop], e.label);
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
 * Moves what is in an area (grid-line coordinates) from one layer to another, in the same place: the
 * colors and icons of its cells, and the rects, lines and texts wholly inside it. A cell whose color (icon)
 * the other layer already has there keeps it in its layer: nothing is lost, and the scheme looks the same.
 * `from`, `to`: layer ids, names or numbers. Returns { cells, items } (the cells moved).
 */
export function moveAreaToLayer(s, area, from, to) {
  const a = layerRef(s, from);
  const b = layerRef(s, to);
  if (a.id === b.id) return { cells: 0, items: 0 };
  const { x, y, w, h } = area;
  const inSrc = ([cx, cy]) => cx >= x && cx < x + w && cy >= y && cy < y + h;
  const inside = (ax, ay, bx, by) => ax >= x && ay >= y && bx <= x + w && by <= y + h;
  const cells = new Set();
  for (const [list, kind, prop] of [["colors", "color", "color"], ["icons", "icon", "icon"]]) {
    const taken = new Set(b.data[list].flatMap((e) => e.cells.map(([cx, cy]) => key(cx, cy))));
    for (const e of a.data[list]) {
      const moving = e.cells.filter((c) => inSrc(c) && !taken.has(key(c[0], c[1])));
      if (!moving.length) continue;
      paint(b.data, kind, e[prop], moving, s);
      e.cells = e.cells.filter((c) => !moving.includes(c));
      for (const [cx, cy] of moving) cells.add(key(cx, cy));
    }
  }
  let items = 0;
  const take = (list, isIn) => {
    const go = (a.data[list] ?? []).filter(isIn);
    if (!go.length) return;
    a.data[list] = a.data[list].filter((o) => !go.includes(o));
    b.data[list] = [...(b.data[list] ?? []), ...go];
    items += go.length;
  };
  take("rects", (r) => inside(r.x, r.y, r.x + r.w, r.y + r.h));
  take("lines", (l) => inside(Math.min(l.x1, l.x2), Math.min(l.y1, l.y2), Math.max(l.x1, l.x2), Math.max(l.y1, l.y2)));
  take("texts", (t) => inside(t.x, t.y, t.x + t.w, t.y + t.h));
  return { cells: cells.size, items };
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
export function copyArea(s, { x, y, w, h }, dx, dy, root = s) {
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
    addRect(s, { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h, color: r.color, label: r.label }, root);
    items++;
  }
  for (const l of [...s.lines]) {
    if (!inside(Math.min(l.x1, l.x2), Math.min(l.y1, l.y2), Math.max(l.x1, l.x2), Math.max(l.y1, l.y2))) continue;
    addLine(s, { x1: l.x1 + dx, y1: l.y1 + dy, x2: l.x2 + dx, y2: l.y2 + dy, color: l.color, label: l.label, dash: l.dash }, root);
    items++;
  }
  for (const t of [...(s.texts ?? [])]) {
    if (!inside(t.x, t.y, t.x + t.w, t.y + t.h)) continue;
    const pointers = t.pointers?.map((p) => (inSrc(p.x, p.y) ? { ...p, x: p.x + dx, y: p.y + dy } : { ...p }));
    addText(s, { x: t.x + dx, y: t.y + dy, w: t.w, h: t.h, text: t.text, color: t.color, pointers }, root);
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

/** The rects, lines and texts of a scheme (all its layers) or of one layer. */
const allItems = (s) => layersOf(s).flatMap((l) => [...l.rects, ...l.lines, ...(l.texts ?? [])]);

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


// `root`: the scheme whose layers the new id must not repeat (default `s` itself)
export function addRect(s, { id, x, y, w, h, color, label } = {}, root = s) {
  const ids = new Set(allItems(root).map((o) => o.id));
  if (id && ids.has(id)) throw new Error(`id già usato: ${id}`);
  const r = rectOf({ id: id ?? nextId(root, "rect"), x, y, w, h, color: color ?? RECT_COLOR, label }, ids);
  s.rects.push(r);
  return r;
}

export function addLine(s, { id, x1, y1, x2, y2, color, label, dash } = {}, root = s) {
  const ids = new Set(allItems(root).map((o) => o.id));
  if (id && ids.has(id)) throw new Error(`id già usato: ${id}`);
  setDash({}, dash); // an unknown style is an error
  const l = lineOf({ id: id ?? nextId(root, "line"), x1, y1, x2, y2, color: color ?? LINE_COLOR, label, dash }, ids);
  s.lines.push(l);
  return l;
}

export function addText(s, { id, x, y, w = TEXT_W, h, text: body = "", color, pointers } = {}, root = s) {
  const ids = new Set(allItems(root).map((o) => o.id));
  if (id && ids.has(id)) throw new Error(`id già usato: ${id}`);
  const t = textOf({ id: id ?? nextId(root, "text"), x, y, w, h, text: body, color, pointers }, ids);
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
export function setItem(s, id, props, root = s) {
  const f = find(s, id);
  if (!f) throw new Error(`rettangolo, linea o testo inesistente: ${id}`);
  const ids = new Set(allItems(root).map((o) => o.id).filter((x) => x !== id));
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
 * Applies the MCP edits (all or none: works on a copy). `iconExists(name)` checks icon names; `layer` is
 * the layer the ops work on when they name none (the one selected in the editor; default the bottom
 * one). Returns { schema, results } with one line of result per op.
 */
export function applyOps(schema, ops, { iconExists = () => true, layer } = {}) {
  if (!Array.isArray(ops) || !ops.length) throw new Error("ops deve essere una lista non vuota");
  const s = structuredClone(schema);
  const results = [];
  // a layer created by an op is the one the next ops work on
  const ctx = { layer: findLayer(s, layer)?.id };
  ops.forEach((op, i) => {
    try {
      results.push(applyOp(s, op, iconExists, ctx));
    } catch (e) {
      throw new Error(`op ${i + 1} (${op?.op ?? "?"}): ${e.message}`);
    }
  });
  return { schema: normalize(s), results };
}

function applyOp(s, op, iconExists, ctx) {
  if (!isObj(op)) throw new Error("ogni op è un oggetto");
  // the layer of an op that draws: `layer` of the op, else the current one
  const target = () => {
    if (op.layer !== undefined) return layerRef(s, op.layer);
    return findLayer(s, ctx.layer) ?? layerList(s)[0];
  };
  const on = (l) => (s.layers?.length ? ` (layer "${l.name}")` : "");
  // an item by id, in whichever layer it is
  const itemLayer = (id) => {
    const l = layerOfItem(s, id);
    if (!l) throw new Error(`rettangolo, linea o testo inesistente: ${id}`);
    return l;
  };
  switch (op.op) {
    case "paint": {
      const color = hex(op.color);
      if (!color) throw new Error(`colore non valido: ${op.color}`);
      const l = target();
      const n = paint(l.data, "color", color, areaCells(op), s);
      if (typeof op.label === "string") setEntryLabel(s, "color", color, text(op.label, 500));
      return `colore ${color}: ${n} celle cambiate${on(l)}`;
    }
    case "icon": {
      const icon = String(op.icon ?? "").trim();
      if (!iconExists(icon)) throw new Error(`icona inesistente: ${icon} (cerca con schemes_icons)`);
      const l = target();
      const n = paint(l.data, "icon", icon, areaCells(op), s);
      if (typeof op.label === "string") setEntryLabel(s, "icon", icon, text(op.label, 500));
      return `icona ${icon}: ${n} celle cambiate${on(l)}`;
    }
    case "erase": {
      const what = op.what ?? "all";
      if (!["color", "icon", "all"].includes(what)) throw new Error('what: "color", "icon" o "all"');
      const cells = areaCells(op);
      const l = target();
      let n = 0;
      if (what !== "icon") n += paint(l.data, "color", null, cells);
      if (what !== "color") n += paint(l.data, "icon", null, cells);
      return `cancellate ${n} celle${on(l)}`;
    }
    case "rect": {
      const l = target();
      const r = addRect(l.data, op, s);
      return `creato ${r.id} x=${r.x} y=${r.y} w=${r.w} h=${r.h} ${r.color}${on(l)}`;
    }
    case "line": {
      const l = target();
      const ln = addLine(l.data, op, s);
      return `creata ${ln.id} (${ln.x1},${ln.y1})→(${ln.x2},${ln.y2}) ${ln.color}${on(l)}`;
    }
    case "text": {
      const l = target();
      const t = addText(l.data, { ...op, text: op.text ?? op.label ?? "" }, s);
      return `creato ${t.id} x=${t.x} y=${t.y} largo ${t.w} (alto circa ${t.h})${on(l)}`;
    }
    case "set": {
      const id = String(op.id ?? "");
      const o = setItem(itemLayer(id).data, id, op, s);
      return `modificato ${o.id}`;
    }
    case "move_area": {
      const a = isObj(op.area) ? op.area : {};
      const area = { x: int(a.x, "area.x"), y: int(a.y, "area.y"), w: int(a.w, "area.w"), h: int(a.h, "area.h") };
      if (area.w < 1 || area.h < 1) throw new Error("area: w e h almeno 1");
      const l = target();
      const dx = int(op.dx ?? 0, "dx");
      const dy = int(op.dy ?? 0, "dy");
      if (op.to_layer !== undefined) {
        // into another layer, then (dx, dy) there
        const to = layerRef(s, op.to_layer);
        const r = moveAreaToLayer(s, area, l.id, to.id);
        if (dx || dy) moveArea(to.data, area, dx, dy);
        return `spostato il contenuto dell'area dal layer "${l.name}" al layer "${to.name}"${dx || dy ? ` e di (${dx}, ${dy})` : ""}: ${r.cells} celle e ${r.items} elementi`;
      }
      const r = moveArea(l.data, area, dx, dy);
      return `spostata l'area di (${dx}, ${dy}): ${r.cells} celle e ${r.items} elementi${on(l)}`;
    }
    case "delete_area": {
      const a = isObj(op.area) ? op.area : {};
      const area = { x: int(a.x, "area.x"), y: int(a.y, "area.y"), w: int(a.w, "area.w"), h: int(a.h, "area.h") };
      if (area.w < 1 || area.h < 1) throw new Error("area: w e h almeno 1");
      const l = target();
      const r = deleteArea(l.data, area);
      return `eliminato il contenuto dell'area: ${r.cells} celle e ${r.items} elementi${on(l)}`;
    }
    case "move": {
      const id = String(op.id ?? "");
      const l = layerOfItem(s, id);
      if (!l) throw new Error(`rettangolo o linea inesistente: ${op.id}`);
      const f = find(l.data, id);
      const dx = int(op.dx ?? 0, "dx");
      const dy = int(op.dy ?? 0, "dy");
      const o = f.item;
      setItem(l.data, o.id, f.kind === "line" ? { x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy } : { x: o.x + dx, y: o.y + dy }, s);
      return `spostato ${o.id} di (${dx}, ${dy})`;
    }
    case "delete": {
      const id = String(op.id ?? "");
      const o = deleteItem(itemLayer(id).data, id);
      return `eliminato ${o.id}`;
    }
    case "remove": {
      if (op.color !== undefined) {
        const n = removeEntryAll(s, "color", op.color);
        return `rimosso il colore ${hex(op.color)} (${n} celle)`;
      }
      if (op.icon !== undefined) {
        const n = removeEntryAll(s, "icon", String(op.icon));
        return `rimossa l'icona ${op.icon} (${n} celle)`;
      }
      throw new Error("remove vuole color oppure icon");
    }
    case "label": {
      const label = text(String(op.label ?? ""), 500);
      if (op.color !== undefined) setEntryLabel(s, "color", op.color, label);
      else if (op.icon !== undefined) setEntryLabel(s, "icon", op.icon, label);
      else if (op.id !== undefined) setItem(itemLayer(String(op.id)).data, String(op.id), { label }, s);
      else throw new Error("label vuole color, icon oppure id");
      return `descrizione: ${JSON.stringify(label)}`;
    }
    case "description": {
      const t = text(String(op.text ?? ""), 100000);
      s.description = op.append && s.description ? `${s.description}\n${t}` : t;
      return "descrizione dello schema aggiornata";
    }
    case "clear": {
      if (op.layer !== undefined) {
        const l = target();
        Object.assign(l.data, { colors: [], icons: [], rects: [], lines: [], texts: [] });
        return `layer "${l.name}" svuotato`;
      }
      for (const l of layersOf(s)) Object.assign(l, { colors: [], icons: [], rects: [], lines: [], texts: [] });
      if (op.keep_description === false) s.description = "";
      return s.layers?.length ? "schema svuotato (i layer restano, vuoti)" : "schema svuotato";
    }
    case "layer": {
      const l = addLayer(s, { name: op.name, above: op.above });
      ctx.layer = l.id;
      return `creato il layer ${l.id} "${l.name}" (posizione ${layerList(s).findIndex((x) => x.id === l.id) + 1} dal basso): le op seguenti senza layer lavorano su questo`;
    }
    case "layer_delete": {
      const r = deleteLayer(s, op.layer);
      if (ctx.layer === r.id) ctx.layer = undefined;
      return `eliminato il layer ${r.id} "${r.name}" (${r.cells} celle e ${r.items} elementi)`;
    }
    case "layer_rename": {
      const r = renameLayer(s, op.layer, op.name);
      return `layer ${r.id} rinominato "${r.name}"`;
    }
    case "layer_move": {
      const id = layerRef(s, op.layer).id;
      const at = moveLayer(s, id, op.to);
      return `layer ${id} ora in posizione ${at} dal basso (di ${layerList(s).length})`;
    }
    default:
      throw new Error(`op sconosciuta: ${op.op}`);
  }
}

// ------------------------------------------------------------------ text for the AI chat

/** Bounds (in cells) of everything drawn (in every layer of a scheme, or in one layer), or null when empty. */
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
  for (const L of layersOf(s)) {
    for (const e of [...L.colors, ...L.icons]) for (const [x, y] of e.cells) add(x, y, x + 1, y + 1);
    for (const r of L.rects) add(r.x, r.y, r.x + r.w, r.y + r.h);
    for (const l of L.lines) add(Math.min(l.x1, l.x2), Math.min(l.y1, l.y2), Math.max(l.x1, l.x2), Math.max(l.y1, l.y2));
    for (const t of L.texts ?? []) {
      add(t.x, t.y, t.x + t.w, t.y + t.h);
      for (const p of t.pointers ?? []) add(p.x, p.y, p.x + 1, p.y + 1);
    }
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

/** A readable description of the scheme: legend, map, rects, lines, description (layer by layer when it has more than one). */
export function describe(s, { map = true, maxMap = 120 } = {}) {
  const lines = [];
  const b = bounds(s);
  lines.push(b ? `Area usata: ${b.w}×${b.h} celle, dalla cella (${b.x}, ${b.y}) alla (${b.x + b.w - 1}, ${b.y + b.h - 1}).` : "Schema vuoto.");
  lines.push("Coordinate: x verso destra, y verso il basso. Le celle sono (x, y); rettangoli e linee stanno sulle linee della griglia (un rettangolo x,y,w,h copre le celle x..x+w-1, y..y+h-1).");
  // the map's letters and marks: the same in every layer (the legend is one)
  const legend = legendOf(s);
  const marks = {
    color: new Map(legend.colors.map((c, i) => [c.color, LETTERS[i] ?? NO_MARK])),
    icon: new Map(legend.icons.map((c, i) => [c.icon, MARKS[i] ?? NO_MARK])),
    many: legend.colors.length > LETTERS.length || legend.icons.length > MARKS.length,
  };
  const list = layerList(s);
  if (list.length === 1) describeLayer(s, lines, marks, b, { map, maxMap, all: true });
  else {
    lines.push("", `LAYER (${list.length}, dal basso verso l'alto: quello più in alto copre quelli sotto; le op senza "layer" lavorano su quello selezionato nell'editor):`);
    list.forEach((l, i) => {
      const c = layerContents(l.data);
      lines.push(`  ${i + 1}. ${l.id} "${l.name}" — ${c.cells || c.items ? `${c.cells} celle, ${c.items} rettangoli/linee/testi` : "vuoto"}`);
    });
    if (legend.colors.length || legend.icons.length) {
      lines.push("", "LEGENDA (comune a tutti i layer; lettere e simboli delle mappe):");
      for (const c of legend.colors) lines.push(`  ${marks.color.get(c.color)} ${c.color} "${c.label}" — ${c.cells} celle in tutto`);
      for (const c of legend.icons) lines.push(`  ${marks.icon.get(c.icon)} icona ${c.icon} "${c.label}" — ${c.cells} celle in tutto`);
    }
    list.forEach((l, i) => {
      lines.push("", `===== LAYER ${i + 1} di ${list.length}: ${l.id} "${l.name}" =====`);
      if (layerEmpty(l.data)) lines.push("(vuoto)");
      else describeLayer(l.data, lines, marks, b, { map, maxMap, all: false });
    });
  }
  lines.push("", s.description.trim() ? `DESCRIZIONE:\n${s.description.trim()}` : "DESCRIZIONE: (vuota)");
  return lines.join("\n");
}

/** One layer's colors and icons (with their cells), rects, lines, texts and map; `all`: also the entries with no cells. */
function describeLayer(s, lines, marks, b, { map, maxMap, all }) {
  // the rows of cells of an entry, at most MAX_RUNS, saying how many are left out
  const listRuns = (cells) => {
    const all = runs(cells);
    for (const r of all.slice(0, MAX_RUNS)) lines.push(`      ${r}`);
    if (all.length > MAX_RUNS) lines.push(`      … altre ${all.length - MAX_RUNS} righe non elencate (schemes_read con json=true le ha tutte)`);
  };
  const colors = s.colors.filter((c) => all || c.cells.length);
  const icons = s.icons.filter((c) => all || c.cells.length);
  if (colors.length) {
    lines.push("", "COLORI (sfondo delle celle):");
    for (const c of colors) {
      const m = marks.color.get(c.color) ?? NO_MARK;
      lines.push(`  ${m} ${c.color} "${c.label}" — ${c.cells.length} celle${m === NO_MARK ? " (nessuna lettera propria: nella mappa è '?')" : ""}`);
      listRuns(c.cells);
    }
  }
  if (icons.length) {
    lines.push("", "ICONE (Bootstrap Icons):");
    for (const c of icons) {
      const m = marks.icon.get(c.icon) ?? NO_MARK;
      lines.push(`  ${m} ${c.icon} "${c.label}" — ${c.cells.length} celle${m === NO_MARK ? " (nessun simbolo proprio: nella mappa è '?')" : ""}`);
      listRuns(c.cells);
    }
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
  if (map && b && (colors.length || icons.length) && b.w <= maxMap && b.h <= maxMap) {
    const idx = index(s);
    lines.push("", "MAPPA (2 caratteri per cella: lettera del colore o '.', simbolo dell'icona o ' '):");
    if (marks.many) {
      lines.push(`'?' = un colore oltre il ${LETTERS.length}° o un'icona oltre la ${MARKS.length}ª: quale sia lo dicono le righe di celle sopra.`);
    }
    const pad = String(Math.max(Math.abs(b.y), Math.abs(b.y + b.h))).length + 1;
    lines.push(`${" ".repeat(pad)} x=${b.x}..${b.x + b.w - 1}`);
    for (let y = b.y; y < b.y + b.h; y++) {
      let row = "";
      for (let x = b.x; x < b.x + b.w; x++) {
        const k = key(x, y);
        row += (marks.color.get(idx.color.get(k)) ?? ".") + (marks.icon.get(idx.icon.get(k)) ?? " ");
      }
      lines.push(`${String(y).padStart(pad)} ${row.trimEnd()}`);
    }
  }
}
