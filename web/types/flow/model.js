// The "flow" scheme: a flowchart of blocks on a grid, joined by arrows. Shared by the editor (browser)
// and the server (MCP edits, text description), so it uses no DOM.
//
// schema = {
//   description: "",
//   colors: [{ color: "#rrggbb", label }],   the legend: what the colors of the blocks mean
//   blocks: [{ id: "block-1", kind, x, y, w, h, text, color, fill, outputs?, file?, side?, pointers? }]
//          kind: "start" | "process" | "decision" | "loop" | "subprocess" | "end" | "note"
//          fill: the color fills the block (true) or is only its border (false)
//          outputs (decision only): [{ id: "out-1", label }]
//          file (subprocess, optional): the scheme it stands for (a path: relative to the project folder, or absolute)
//          side (loop): "r" | "l", the side of its "loop" output
//          pointers (note, optional): [{ side: "n" | "e" | "s" | "w", x, y }] arrows from the middle of a side to a cell
//   edges:  [{ id: "edge-1", from: "block-1", out?: "out-1", to: "block-2", label?, color?, dash? }]
//          label: a text in the middle of the arrow; color: none = EDGE_COLOR; dash: none = solid
//   groups: [{ id: "group-1", name, color, padding, members: [block or group ids] }]
//          a rectangle around some blocks (or other groups) that follows them: the box around its
//          members plus `padding` cells; a block or a group is in one group at most
// }
// The connectors: a start has one output, an end one input, a process and a subprocess one input and
// one output, a decision one input and one or more outputs (each with a label, "Yes" / "No" by default),
// a loop one input (top) and two outputs, "out" (bottom) and "loop" (a side); a note has none (it is a
// comment on the diagram, with arrows from the middles of its sides to cells). An output
// has at most one arrow; an input can receive many. A block's box is snapped to the grid (x, y, w in
// cells); its height h follows its text (the editor measures it, the server estimates it).

import { DASH_HELP, dashOf, dashText, setDash } from "../../linestyle.js";

export const TYPE = "flow";
export const TITLE = "Flowchart";
/** The lists whose items have a height `h` the editor measures (the server only estimates it): a new
 * measure alone is no change of the user's (the tab does not become unsaved). */
export const MEASURED = ["blocks"];

export const KINDS = ["start", "process", "decision", "loop", "subprocess", "end", "note"];
export const KIND_NAMES = { start: "Start", process: "Process", decision: "Decision", loop: "Loop", subprocess: "Subprocess", end: "End", note: "Note" };
const BLUE = "#4472c4";
export const KIND_COLORS = { start: BLUE, process: BLUE, decision: BLUE, loop: BLUE, subprocess: BLUE, end: BLUE, note: "#e9edf0" };
export const KIND_TEXT = { start: "Start", process: "Process", decision: "Condition?", loop: "For each item", subprocess: "Subprocess", end: "End", note: "" };
/** By default the color is only the border of a block (any kind). */
export const KIND_FILL = { start: false, process: false, decision: false, loop: false, subprocess: false, end: false, note: false };
export const KIND_W = { start: 4, process: 6, decision: 6, loop: 6, subprocess: 6, end: 4, note: 4 };
export const MIN_W = { start: 3, process: 3, decision: 4, loop: 4, subprocess: 4, end: 3, note: 3 };
export const MIN_H = { start: 2, process: 2, decision: 2, loop: 2, subprocess: 2, end: 2, note: 1 };
/** The two outputs of a loop: "loop" goes into its body (a side), "out" leaves it (the bottom). */
export const LOOP_OUTS = ["loop", "out"];
/** The sides of a note its arrows start from (the middle of each): top, right, bottom, left. */
export const SIDES = ["n", "e", "s", "w"];

export const GROUP_COLOR = "#5b9bd5";
export const EDGE_COLOR = "#c8cfd4"; // light grey
export const GROUP_PADDING = 1;
export const MAX_PADDING = 8;

const LIMIT = 100000;

export function empty() {
  return { description: "", colors: [], blocks: [], edges: [], groups: [] };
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

// Blocks and arrows share one space of ids (`set` / `delete` find either by id); outputs have their own.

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
 * one that no other element of the file uses or names, so that arrows keep pointing where they pointed.
 */
function idOf(v, ids, prefix, reserved) {
  let id = cleanId(v);
  if (!id || ids.has(id)) id = freeId(ids, prefix, reserved);
  ids.add(id);
  return id;
}

/** The ids of the blocks, of the arrows and of the groups. */
export function everyId(s) {
  return new Set([...s.blocks.map((b) => b.id), ...s.edges.map((e) => e.id), ...(s.groups ?? []).map((g) => g.id)]);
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
  for (const x of s.blocks) x.h = estimateRows(x, fontScale(s));
  return fs;
}

// ------------------------------------------------------------------ sizes

/**
 * Rows (cells) a block needs for its text: an estimate by characters, for the server and for files
 * written by hand, with the texts scaled by `f` (fontScale). The editor measures the real text (at a
 * 32 px cell) and writes `h` itself.
 */
export function estimateRows(b, f = 1) {
  const inner = b.kind === "loop" ? b.w * 32 * 0.64 : b.kind === "subprocess" ? b.w * 32 - 36 : b.w * 32 - 20;
  const perLine = Math.max(4, Math.floor(inner / ((b.kind === "note" ? 6.6 : 7.4) * f)));
  const lines = String(b.text ?? "").split(/\n/).reduce((n, p) => n + Math.max(1, Math.ceil(p.length / perLine)), 0);
  return rowsFor(b.kind, (lines * (b.kind === "note" ? 16 : 18) + (b.kind === "subprocess" && b.file ? 14 : 0)) * f);
}

/** Rows (cells) a block needs for its contents `th` px tall (at the 32 px cell): text, and a subprocess's file name. */
export function rowsFor(kind, th) {
  const px = kind === "note" ? th + 8 : kind === "loop" ? th + 24 : th + 16;
  return Math.max(MIN_H[kind], Math.ceil(px / 32));
}

/** The point (in cells) in the middle of a side of a box. */
export function sidePoint(b, side) {
  if (side === "n") return [b.x + b.w / 2, b.y];
  if (side === "s") return [b.x + b.w / 2, b.y + b.h];
  if (side === "w") return [b.x, b.y + b.h / 2];
  return [b.x + b.w, b.y + b.h / 2];
}

// ------------------------------------------------------------------ geometry (in cells)

/**
 * The connectors of a block, in cells: `in` (the top middle, or null for a start) and `outs`
 * ([{ id, x, y, dir }]: dir is the direction an arrow leaves in, down). A decision's outputs are spread
 * evenly on its bottom side, in their order from left to right.
 */
export function connectors(b) {
  const cx = b.x + b.w / 2;
  if (b.kind === "note") return { in: null, outs: [] };
  const input = b.kind === "start" ? null : { x: cx, y: b.y };
  if (b.kind === "end") return { in: input, outs: [] };
  if (b.kind === "loop") {
    const left = b.side === "l";
    return {
      in: input,
      outs: [
        { id: "loop", x: left ? b.x : b.x + b.w, y: b.y + b.h / 2, dir: [left ? -1 : 1, 0] },
        { id: "out", x: cx, y: b.y + b.h, dir: [0, 1] },
      ],
    };
  }
  if (b.kind !== "decision") return { in: input, outs: [{ id: null, x: cx, y: b.y + b.h, dir: [0, 1] }] };
  const outs = b.outputs ?? [];
  return { in: input, outs: outs.map((o, i) => ({ id: o.id, x: b.x + (b.w * (i + 1)) / (outs.length + 1), y: b.y + b.h, dir: [0, 1] })) };
}

/**
 * The path of an arrow from an output (point A leaving along dirA) to an input (B, entered from above),
 * in any unit (`unit` = one cell). Forward (B below A): a curve. Backward (a loop going up): around the
 * side of the two blocks (`boxA`, `boxB`: [x0, y0, x1, y1]), with rounded corners, so it never runs
 * behind them. Returns { d (SVG path), A, B, into (the point the arrow comes from), mid }.
 */
export function edgeCurve(A, dirA, B, unit, boxA, boxB) {
  if (boxA && boxB && B[1] < A[1] + 0.5 * unit) {
    // round on the side of the block the output is on (one in the middle goes round on the right)
    const right = A[0] >= (boxA[0] + boxA[2]) / 2 - 1e-6;
    const sx = right ? Math.max(boxA[2], boxB[2]) + 0.8 * unit : Math.min(boxA[0], boxB[0]) - 0.8 * unit;
    const a1 = [A[0] + dirA[0] * 0.6 * unit, A[1] + Math.max(dirA[1], 0.3) * 0.6 * unit];
    const top = B[1] - 0.8 * unit;
    const pts = [A, a1, [sx, a1[1]], [sx, top], [B[0], top], B];
    return { A, B, into: [B[0], top], mid: [sx, (a1[1] + top) / 2], d: roundedPath(pts, 0.4 * unit) };
  }
  const dist = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const d = Math.max(1.2 * unit, dist / 2.5);
  const c1 = [A[0] + dirA[0] * d, A[1] + dirA[1] * d];
  const c2 = [B[0], B[1] - d];
  const mid = [0.125 * A[0] + 0.375 * c1[0] + 0.375 * c2[0] + 0.125 * B[0], 0.125 * A[1] + 0.375 * c1[1] + 0.375 * c2[1] + 0.125 * B[1]];
  return { A, B, into: c2, mid, d: `M${A[0]},${A[1]} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${B[0]},${B[1]}` };
}

/** An SVG path through points, its corners rounded (radius r, less on short segments). */
function roundedPath(pts, r) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, q, n] = [pts[i - 1], pts[i], pts[i + 1]];
    const l1 = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const l2 = Math.hypot(n[0] - q[0], n[1] - q[1]);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const a = l1 ? [q[0] - ((q[0] - p[0]) / l1) * rr, q[1] - ((q[1] - p[1]) / l1) * rr] : q;
    const b = l2 ? [q[0] + ((n[0] - q[0]) / l2) * rr, q[1] + ((n[1] - q[1]) / l2) * rr] : q;
    d += ` L${a[0]},${a[1]} Q${q[0]},${q[1]} ${b[0]},${b[1]}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${last[0]},${last[1]}`;
}

// ------------------------------------------------------------------ normalize

function outputsOf(list, oids, reserved) {
  const src = Array.isArray(list) && list.length ? list : [{ label: "Yes" }, { label: "No" }];
  return src.map((o) => {
    const v = typeof o === "string" ? { label: o } : isObj(o) ? o : {};
    return { id: idOf(v.id, oids, "out", reserved), label: text(typeof v.label === "string" ? v.label : "", 200) };
  });
}

function blockOf(b, ids, oids, reserved, f = 1) {
  if (!isObj(b)) throw new Error("blocco non valido");
  const kind = b.kind ?? "process";
  if (!KINDS.includes(kind)) throw new Error(`kind deve essere uno tra ${KINDS.join(", ")}: ${JSON.stringify(b.kind)}`);
  const id = idOf(b.id, ids, "block", reserved);
  const x = int(b.x, "block x");
  const y = int(b.y, "block y");
  const w = int(b.w ?? KIND_W[kind], "block w");
  if (w < MIN_W[kind]) throw new Error(`un blocco ${kind} deve essere largo almeno ${MIN_W[kind]} celle`);
  const color = b.color === undefined || b.color === null ? KIND_COLORS[kind] : hex(b.color);
  if (!color) throw new Error(`colore non valido: ${JSON.stringify(b.color)}`);
  const out = { id, kind, x, y, w, h: 1, text: text(typeof b.text === "string" ? b.text : KIND_TEXT[kind], 2000), color, fill: typeof b.fill === "boolean" ? b.fill : KIND_FILL[kind] };
  if (kind === "decision") out.outputs = outputsOf(b.outputs, oids, reserved);
  if (kind === "subprocess" && typeof b.file === "string" && b.file.trim()) out.file = b.file.trim().slice(0, 1000);
  if (kind === "loop") out.side = b.side === "l" ? "l" : "r";
  if (kind === "note") {
    const pointers = pointersOf(b.pointers);
    if (pointers.length) out.pointers = pointers;
  }
  const h = Number(b.h);
  out.h = Number.isInteger(h) && h >= MIN_H[kind] && h <= 1000 ? h : estimateRows(out, f);
  return out;
}

/** A note's arrows: one per side at most (the last wins), each to a cell. A corner ("nw"…, older files) counts as its top or bottom side. */
function pointersOf(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new Error("pointers deve essere una lista di {side, x, y}");
  const bySide = new Map();
  for (const p of list) {
    const side = p?.side ?? (typeof p?.corner === "string" ? p.corner[0] : undefined);
    if (!SIDES.includes(side)) throw new Error(`side deve essere uno tra ${SIDES.join(", ")}: ${JSON.stringify(p?.side ?? p?.corner)}`);
    bySide.set(side, { side, x: int(p.x, "pointer x"), y: int(p.y, "pointer y") });
  }
  return SIDES.filter((c) => bySide.has(c)).map((c) => bySide.get(c));
}

/** Why an arrow can't go from (from, out) to `to`, or null when it can. */
export function edgeProblem(s, from, out, to) {
  const a = findBlock(s, from);
  const b = findBlock(s, to);
  if (!a) return `blocco inesistente: ${from}`;
  if (!b) return `blocco inesistente: ${to}`;
  if (a === b) return "una freccia collega due blocchi diversi";
  if (a.kind === "note" || b.kind === "note") return "una nota non ha connettori: è un commento fuori dal flusso";
  if (a.kind === "end") return "un blocco end non ha uscite";
  if (b.kind === "start") return "un blocco start non ha ingressi";
  const outsOk = a.kind === "decision" ? a.outputs.some((o) => o.id === out) : a.kind === "loop" ? LOOP_OUTS.includes(out) : !out;
  if (!outsOk) return `uscita inesistente: ${out}`;
  return null;
}

/** Validates and cleans a schema read from a file or sent by the editor (throws on what can't be fixed). */
export function normalize(raw) {
  const s = isObj(raw) ? raw : {};
  const out = empty();
  out.description = text(s.description, 100000);
  const fontSize = fontSizeOf(s.fontSize);
  if (fontSize !== FONT_SIZE) out.fontSize = fontSize;
  // the ids written in the file (and named by its arrows): an element without one, or with a duplicate,
  // never takes one of these
  const rawBlocks = Array.isArray(s.blocks) ? s.blocks : [];
  const rawEdges = Array.isArray(s.edges) ? s.edges : [];
  const rawGroups = Array.isArray(s.groups) ? s.groups : [];
  const reserved = new Set([
    ...rawBlocks.flatMap((b) => [cleanId(b?.id), ...(Array.isArray(b?.outputs) ? b.outputs : []).map((o) => cleanId(o?.id))]),
    ...rawEdges.flatMap((e) => [cleanId(e?.id), cleanId(e?.from), cleanId(e?.to), cleanId(e?.out)]),
    ...rawGroups.flatMap((g) => [cleanId(g?.id), ...(Array.isArray(g?.members) ? g.members : []).map((m) => cleanId(String(m ?? "")))]),
  ].filter(Boolean));
  const ids = new Set();
  const oids = new Set();
  for (const b of rawBlocks) out.blocks.push(blockOf(b, ids, oids, reserved, fontScale(out)));
  // arrows: only valid ones, one per output (the first wins)
  const used = new Set();
  for (const e of rawEdges) {
    if (!isObj(e)) throw new Error("freccia non valida");
    const from = cleanId(String(e.from ?? ""));
    const to = cleanId(String(e.to ?? ""));
    const o = e.out === undefined || e.out === null ? null : cleanId(String(e.out));
    if (edgeProblem(out, from, o, to)) continue;
    const k = `${from}|${o ?? ""}`;
    if (used.has(k)) continue;
    used.add(k);
    const edge = { id: idOf(e.id, ids, "edge", reserved), from, to };
    if (o) edge.out = o;
    edgeLook(edge, e);
    out.edges.push(edge);
  }
  // groups: around blocks or other groups (members that exist, one group each, no cycles, none empty)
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
  // the legend: one entry per color of a block, keeping the descriptions given
  const labels = new Map((Array.isArray(s.colors) ? s.colors : []).filter((c) => hex(c?.color)).map((c) => [hex(c.color), text(c.label, 500)]));
  for (const c of usedColors(out)) out.colors.push({ color: c, label: labels.get(c) || c });
  return out;
}

/** The colors of the blocks, first seen first. */
export function usedColors(s) {
  return [...new Set(s.blocks.map((b) => b.color))];
}

/** The legend follows the blocks: an entry for every color used (description: the hex), none for unused ones. */
export function syncColors(s) {
  const labels = new Map(s.colors.map((c) => [c.color, c.label]));
  s.colors = usedColors(s).map((c) => ({ color: c, label: labels.get(c) || c }));
}

// ------------------------------------------------------------------ finding and changing

export function findBlock(s, id) {
  return s.blocks.find((b) => b.id === id);
}

export function findEdge(s, id) {
  return s.edges.find((e) => e.id === id);
}

// ------------------------------------------------------------------ groups

export const findGroup = (s, id) => s.groups.find((g) => g.id === id);

/** The group a block or a group is in, or undefined. */
export const parentOf = (s, id) => s.groups.find((g) => g.members.includes(id));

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

/** The box (cells) of a block or of a group's rectangle. */
export function boxOf(s, id, seen) {
  const b = findBlock(s, id);
  if (b) return { x: b.x, y: b.y, w: b.w, h: b.h };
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

/** Every block and group inside a group, at any depth. */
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
  const blocks = new Set(s.blocks.map((b) => b.id));
  for (;;) {
    const groups = new Set(s.groups.map((g) => g.id));
    const taken = new Set();
    for (const g of s.groups) {
      g.members = g.members.filter((m) => {
        if (m === g.id || taken.has(m) || (!blocks.has(m) && !groups.has(m))) return false;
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
 * A group around `members` (blocks or groups): each leaves the group it was in, which takes the new
 * group in its place when it held all of them.
 */
export function addGroup(s, { id, name, color, padding, members } = {}) {
  const list = [...new Set((Array.isArray(members) ? members : []).map((m) => String(m)))];
  if (!list.length) throw new Error("un gruppo contiene almeno un blocco");
  for (const m of list) if (!findBlock(s, m) && !findGroup(s, m)) throw new Error(`blocco o gruppo inesistente: ${m}`);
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
    if (!list.length) throw new Error("un gruppo contiene almeno un blocco");
    for (const m of list) {
      if (!findBlock(s, m) && !findGroup(s, m)) throw new Error(`blocco o gruppo inesistente: ${m}`);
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
 * inside it, and the blocks wholly inside it that are in none of those groups.
 */
export function topLevelIn(s, area) {
  const groups = s.groups.filter((g) => {
    const r = groupRect(s, g.id);
    return r && within(area, r);
  });
  const inner = new Set(groups.flatMap((g) => [...descendants(s, g.id)]));
  return [...groups.filter((g) => !inner.has(g.id)).map((g) => g.id), ...s.blocks.filter((b) => within(area, b) && !inner.has(b.id)).map((b) => b.id)];
}

/**
 * Deletes every block wholly inside an area (with their arrows); the groups left empty go with them.
 * Returns the number of blocks deleted.
 */
export function deleteArea(s, area) {
  const gone = new Set(s.blocks.filter((b) => within(area, b)).map((b) => b.id));
  if (!gone.size) return 0;
  s.blocks = s.blocks.filter((b) => !gone.has(b.id));
  s.edges = s.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to));
  cleanGroups(s);
  syncColors(s);
  return gone.size;
}

/**
 * Deletes a group with everything in it: its blocks (with their arrows) and the groups inside it.
 * The number of blocks gone.
 */
export function deleteGroupAll(s, id) {
  if (!findGroup(s, id)) throw new Error(`gruppo inesistente: ${id}`);
  const gone = descendants(s, id).add(id);
  const n = s.blocks.filter((b) => gone.has(b.id)).length;
  s.blocks = s.blocks.filter((b) => !gone.has(b.id));
  s.edges = s.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to));
  s.groups = s.groups.filter((g) => !gone.has(g.id));
  for (const g of s.groups) g.members = g.members.filter((m) => !gone.has(m));
  cleanGroups(s);
  syncColors(s);
  return n;
}

/** Moves a block, or a group with everything in it (cells); the number of blocks moved. */
export function moveItem(s, id, dx, dy) {
  const b = findBlock(s, id);
  const list = b ? [b] : findGroup(s, id) ? [...descendants(s, id)].map((m) => findBlock(s, m)).filter(Boolean) : null;
  if (!list) throw new Error(`blocco o gruppo inesistente: ${id}`);
  for (const x of list) {
    x.x = int(x.x + dx, "x");
    x.y = int(x.y + dy, "y");
  }
  return list.length;
}

/** The arrow leaving an output (out: an output id for a decision, null otherwise). */
export function edgeFrom(s, from, out) {
  return s.edges.find((e) => e.from === from && (e.out ?? null) === (out ?? null));
}

/** A readable name for a block: its kind and its text. */
export function blockName(s, id) {
  const b = findBlock(s, id);
  if (!b) return id;
  const t = b.text.trim().replace(/\s+/g, " ");
  return t ? `${KIND_NAMES[b.kind]} “${t.length > 40 ? `${t.slice(0, 39)}…` : t}”` : KIND_NAMES[b.kind];
}

const allOids = (s) => new Set(s.blocks.flatMap((b) => (b.outputs ?? []).map((o) => o.id)));

/** A new block with its top left corner on the cell (x, y). */
export function addBlock(s, { id, kind = "process", x, y, w, text: t, color, fill, outputs, file, side, pointers } = {}) {
  const ids = everyId(s);
  if (cleanId(id) && ids.has(cleanId(id))) throw new Error(`id già usato: ${cleanId(id)}`);
  const b = blockOf({ id: id ?? nextId(ids, "block"), kind, x, y, w, text: t, color, fill, outputs, file, side, pointers }, ids, allOids(s), undefined, fontScale(s));
  s.blocks.push(b);
  syncColors(s);
  return b;
}

/** Deletes a block (with its arrows), an arrow, or a group (its members stay, in the group it was in). */
export function deleteItem(s, id) {
  const ei = s.edges.findIndex((e) => e.id === id);
  if (ei >= 0) return { kind: "edge", item: s.edges.splice(ei, 1)[0] };
  const gi = s.groups.findIndex((g) => g.id === id);
  if (gi >= 0) {
    const item = s.groups.splice(gi, 1)[0];
    const parent = parentOf(s, id);
    if (parent) parent.members.splice(parent.members.indexOf(id), 1, ...item.members);
    cleanGroups(s);
    return { kind: "group", item };
  }
  const bi = s.blocks.findIndex((b) => b.id === id);
  if (bi < 0) throw new Error(`blocco, freccia o gruppo inesistente: ${id}`);
  const item = s.blocks.splice(bi, 1)[0];
  s.edges = s.edges.filter((e) => e.from !== id && e.to !== id);
  cleanGroups(s);
  syncColors(s);
  return { kind: "block", item };
}

/**
 * An arrow from an output of `from` to `to` (out: an output id of a decision; for a decision it can
 * also be the label or the 1-based number of the output). An output already joined is moved.
 */
export function connect(s, { id, from, out, to, label, color, dash } = {}) {
  const a = findBlock(s, from);
  let o = out ?? null;
  if (a?.kind === "decision") {
    if (o === null) o = a.outputs.find((x) => !edgeFrom(s, a.id, x.id))?.id ?? a.outputs[0]?.id ?? null;
    else if (!a.outputs.some((x) => x.id === o)) {
      const byLabel = a.outputs.find((x) => x.label.toLowerCase() === String(o).toLowerCase());
      const byNumber = Number.isInteger(Number(o)) ? a.outputs[Number(o) - 1] : undefined;
      o = (byLabel ?? byNumber)?.id ?? o;
    }
  } else if (a?.kind === "loop") {
    if (o === null) o = LOOP_OUTS.find((x) => !edgeFrom(s, a.id, x)) ?? "loop";
    else o = String(o).toLowerCase();
  } else if (a) o = null;
  const problem = edgeProblem(s, from, o, to);
  if (problem) throw new Error(problem);
  const old = edgeFrom(s, from, o);
  if (old) {
    old.to = to;
    setEdge(s, old.id, { label, color, dash });
    return old;
  }
  const eids = everyId(s);
  if (cleanId(id) && eids.has(cleanId(id))) throw new Error(`id già usato: ${cleanId(id)}`);
  const edge = { id: id ?? nextId(eids, "edge"), from, to };
  if (o) edge.out = o;
  setEdge(s, edge, { label, color, dash });
  s.edges.push(edge);
  return edge;
}

/** The text, color and dash of an arrow read from a file (written only when not the defaults). */
function edgeLook(edge, e) {
  const label = typeof e.label === "string" ? text(e.label.trim(), 300) : "";
  if (label) edge.label = label;
  const color = hex(e.color);
  if (color && color !== EDGE_COLOR) edge.color = color;
  if (dashOf(e.dash)) edge.dash = dashOf(e.dash);
}

/** Changes the text (label: "" or null removes it), color (null = the default) and dash of an arrow (its id, or the arrow). */
export function setEdge(s, idOrEdge, { label, color, dash } = {}) {
  const e = typeof idOrEdge === "string" ? findEdge(s, idOrEdge) : idOrEdge;
  if (!e) throw new Error(`freccia inesistente: ${idOrEdge}`);
  if (label !== undefined) {
    const t = text(String(label ?? "").trim(), 300);
    if (t) e.label = t;
    else delete e.label;
  }
  if (color !== undefined) {
    const c = color === null ? EDGE_COLOR : hex(color);
    if (!c) throw new Error(`colore non valido: ${color}`);
    if (c === EDGE_COLOR) delete e.color;
    else e.color = c;
  }
  setDash(e, dash);
  return e;
}

/** What an arrow looks like, for schemes_read ("" for a plain one). */
function edgeExtra(e) {
  return `${e.label ? ` testo ${JSON.stringify(e.label)}` : ""}${e.color ? ` colore ${e.color}` : ""}${dashText(e.dash)}`;
}

/** The outputs of a decision from a list of labels (or {id?, label}); arrows of the outputs gone go too. */
export function setOutputs(s, blockId, list) {
  const b = findBlock(s, blockId);
  if (!b) throw new Error(`blocco inesistente: ${blockId}`);
  if (b.kind !== "decision") throw new Error("solo un blocco decision ha più uscite");
  if (!Array.isArray(list) || !list.length) throw new Error("un blocco decision ha almeno un'uscita");
  const others = allOids(s);
  for (const o of b.outputs) others.delete(o.id);
  const items = list.map((v) => {
    const o = typeof v === "string" ? { label: v } : isObj(v) ? v : {};
    const id = typeof o.id === "string" && o.id.trim() ? o.id.trim() : undefined;
    return { keep: id, byLabel: !id && o.new !== true, label: text(typeof o.label === "string" ? o.label : "", 200) };
  });
  // a label alone (no id) is the output with that label, and keeps its id and its arrow; failing that,
  // the output at the same place, if its own label is gone from the list (a rename)
  const claimed = new Set(items.filter((it) => it.keep).map((it) => it.keep));
  const newLabels = new Set(items.map((it) => it.label.trim()));
  for (const it of items) {
    if (!it.byLabel) continue;
    const same = b.outputs.find((o) => !claimed.has(o.id) && o.label.trim() === it.label.trim());
    if (same) {
      it.keep = same.id;
      claimed.add(same.id);
    }
  }
  items.forEach((it, i) => {
    if (!it.byLabel || it.keep) return;
    const at = b.outputs[i];
    if (at && !claimed.has(at.id) && !newLabels.has(at.label.trim())) {
      it.keep = at.id;
      claimed.add(at.id);
    }
  });
  // the ids kept first (an output moved keeps its id, and its arrow), then new ones for the others
  const taken = new Set(others);
  for (const it of items) {
    if (it.keep && !taken.has(it.keep)) taken.add(it.keep);
    else it.keep = undefined;
  }
  // a new output never gets the id of one that goes (its old arrow would come back to it)
  for (const o of b.outputs) taken.add(o.id);
  b.outputs = items.map((it) => {
    const id = it.keep ?? nextId(taken, "out");
    taken.add(id);
    return { id, label: it.label };
  });
  const live = new Set(b.outputs.map((o) => o.id));
  s.edges = s.edges.filter((e) => e.from !== b.id || live.has(e.out));
  return b;
}

/** Changes a block: position, width, text, color, fill, outputs (a decision). */
export function setBlock(s, id, props) {
  const b = findBlock(s, id);
  if (!b) throw new Error(`blocco inesistente: ${id}`);
  for (const k of ["x", "y"]) if (props[k] !== undefined) b[k] = int(props[k], k);
  if (props.w !== undefined) {
    const w = int(props.w, "w");
    if (w < MIN_W[b.kind]) throw new Error(`un blocco ${b.kind} deve essere largo almeno ${MIN_W[b.kind]} celle`);
    b.w = w;
  }
  if (props.text !== undefined) b.text = text(String(props.text), 2000);
  if (props.fill !== undefined) b.fill = props.fill === true;
  if (props.color !== undefined) {
    const c = hex(props.color);
    if (!c) throw new Error(`colore non valido: ${props.color}`);
    b.color = c;
  }
  if (props.outputs !== undefined) setOutputs(s, id, props.outputs);
  if (props.file !== undefined) {
    if (b.kind !== "subprocess") throw new Error("solo un sottoprocesso si collega a un file");
    if (typeof props.file === "string" && props.file.trim()) b.file = props.file.trim().slice(0, 1000);
    else delete b.file;
  }
  if (props.side !== undefined) {
    if (b.kind !== "loop") throw new Error("solo un ciclo ha il lato del loop");
    if (!["l", "r"].includes(props.side)) throw new Error('side deve essere "l" o "r"');
    b.side = props.side;
  }
  if (props.pointers !== undefined) {
    if (b.kind !== "note") throw new Error("solo una nota ha le frecce");
    const pointers = pointersOf(props.pointers);
    if (pointers.length) b.pointers = pointers;
    else delete b.pointers;
  }
  if (props.text !== undefined || props.w !== undefined || props.outputs !== undefined || props.file !== undefined) b.h = estimateRows(b, fontScale(s));
  syncColors(s);
  return b;
}

/** A color of the legend becomes another: every block of that color changes; the description follows. */
export function recolor(s, from, to) {
  const a = hex(from);
  const c = hex(to);
  if (!a || !c) throw new Error(`colore non valido: ${!a ? from : to}`);
  const entry = s.colors.find((x) => x.color === a);
  if (!entry) throw new Error(`colore non in legenda: ${a}`);
  const target = s.colors.find((x) => x.color === c);
  let n = 0;
  for (const b of s.blocks) {
    if (b.color === a) {
      b.color = c;
      n++;
    }
  }
  if (target && target !== entry) s.colors.splice(s.colors.indexOf(entry), 1);
  else entry.color = c;
  syncColors(s);
  return n;
}

/** Adds to the legend the descriptions of another flowchart's colors used here. */
export function importLegend(s, other) {
  const out = { colors: 0, icons: 0, described: 0 };
  for (const c of other.colors ?? []) {
    const mine = s.colors.find((x) => x.color === c.color);
    if (mine && mine.label === mine.color && c.label && c.label !== c.color) {
      mine.label = c.label;
      out.described++;
    }
  }
  return out;
}

// ------------------------------------------------------------------ MCP edits

export const OPS_HELP = `Schema flow (diagramma di flusso). Coordinate intere: x verso destra, y verso il basso. Un blocco è un riquadro agganciato alla griglia: angolo in alto a sinistra sulla cella (x, y), largo w celle, alto quanto il testo. Tipi (kind): "start" (solo un'uscita, in basso), "end" (solo un ingresso, in alto), "process" (un ingresso in alto e un'uscita in basso), "decision" (riquadro dagli spigoli smussati: un ingresso in alto e una o più uscite in basso, da sinistra a destra nel loro ordine, ognuna con un'etichetta, di default "Yes" e "No"), "loop" (esagono: ingresso in alto; uscite "loop" su un lato, il corpo del ciclo, e "out" in basso, la fine del ciclo), "subprocess" (un ingresso e un'uscita; file facoltativo = un altro schema che lo descrive), "note" (commento fuori dal flusso, senza connettori, con frecce facoltative dal centro dei lati a una cella). Ogni uscita ha al massimo una freccia; in un ingresso possono arrivarne molte.
- {op:"block", kind, x, y, text?, w?, color?, fill?, outputs?, file?, side?, pointers?, id?} crea un blocco (id automatico block-N; outputs = etichette delle uscite di un decision, es. ["Yes","No"]; file = schema collegato a un subprocess (percorso relativo alla cartella del progetto o assoluto); side = "r" (default) o "l", il lato dell'uscita loop di un loop; pointers = frecce di una nota [{side:"n"|"e"|"s"|"w", x, y}] dal centro di un lato (alto, destra, basso, sinistra) al centro della cella (x, y), una per lato; colore di default #4472c4 (#e9edf0 per le note); fill true = il colore riempie il blocco, false (default) = solo il bordo)
- {op:"connect", from, to, out?, label?, color?, dash?, id?} freccia da un'uscita di from all'ingresso di to; per un decision out è l'id dell'uscita (out-N), la sua etichetta o il suo numero (1, 2…), per un loop "loop" o "out"; di default la prima libera; un'uscita già collegata viene spostata (id automatico edge-N)
- {op:"set", id, x?, y?, w?, text?, color?, fill?, outputs?, file?, side?, pointers?} cambia un blocco (outputs: la nuova lista di etichette; ogni freccia resta con l'uscita della sua etichetta, un'etichetta nuova al posto di una tolta è una rinomina, le frecce delle uscite tolte se ne vanno; oppure [{id, label}]; file null scollega il sottoprocesso; pointers [] toglie le frecce della nota)
- {op:"set", id:"edge-N", label?, color?, dash?} cambia una freccia: label = testo al centro della freccia ("" o null lo toglie), colore (default ${EDGE_COLOR}, null torna al default), ${DASH_HELP}; label, color e dash vanno anche in connect
- {op:"group", members:[id…] | area:{x,y,w,h}, name?, color?, padding?, id?} rettangolo con un nome intorno a blocchi (o altri gruppi) che li segue quando si spostano (id automatico group-N; area = i blocchi e i gruppi interamente dentro; padding in celle 0-${MAX_PADDING}, default ${GROUP_PADDING}; colore di default ${GROUP_COLOR}; un elemento sta in un solo gruppo); {op:"set", id:"group-N", name?, color?, padding?, members?} lo cambia
- {op:"move", id, dx, dy} sposta un blocco, o un gruppo con tutto quello che contiene · {op:"delete", id} elimina un blocco (con le sue frecce), una freccia (edge-N) o un gruppo (i blocchi restano; con contents:true se ne vanno anche loro e i gruppi dentro)
- {op:"delete_area", area:{x,y,w,h}} elimina tutti i blocchi interamente dentro l'area (con le loro frecce; i gruppi rimasti vuoti se ne vanno)
- {op:"label", color, label} descrizione di un colore in legenda · {op:"recolor", color, to} cambia colore a tutti i blocchi di quel colore
- {op:"font_size", size} dimensione del carattere di tutto lo schema in px (${MIN_FONT}-${MAX_FONT}, default ${FONT_SIZE}): il testo dei blocchi (testo dei blocchi; note, file ed etichette in proporzione); le altezze seguono
- {op:"description", text, append?} testo della scheda Description · {op:"clear"} svuota lo schema (tiene la descrizione)`;

/**
 * Applies the MCP edits (all or none: works on a copy). Returns { schema, results } with one line of
 * result per op.
 */
export function applyOps(schema, ops) {
  if (!Array.isArray(ops) || !ops.length) throw new Error("ops deve essere una lista non vuota");
  const s = structuredClone(schema);
  const results = [];
  ops.forEach((op, i) => {
    try {
      results.push(applyOp(s, op));
    } catch (e) {
      throw new Error(`op ${i + 1} (${op?.op ?? "?"}): ${e.message}`);
    }
  });
  return { schema: normalize(s), results };
}

function applyOp(s, op) {
  if (!isObj(op)) throw new Error("ogni op è un oggetto");
  switch (op.op) {
    case "block": {
      const b = addBlock(s, op);
      return `creato ${b.id} (${b.kind}) x=${b.x} y=${b.y} largo ${b.w}${b.outputs ? `, uscite ${b.outputs.map((o) => `${o.id} "${o.label}"`).join(", ")}` : ""}`;
    }
    case "connect": {
      const e = connect(s, { id: op.id, from: String(op.from ?? ""), out: op.out, to: String(op.to ?? ""), label: op.label, color: op.color, dash: op.dash });
      return `${e.id}: ${blockName(s, e.from)}${e.out ? ` [${outputLabel(s, e)}]` : ""} → ${blockName(s, e.to)}`;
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
    case "set": {
      const id = String(op.id ?? "");
      if (findGroup(s, id)) {
        setGroup(s, id, op);
        return `modificato ${id}`;
      }
      if (findEdge(s, id)) {
        setEdge(s, id, op);
        return `modificata ${id}`;
      }
      const b = setBlock(s, id, op);
      return `modificato ${b.id}`;
    }
    case "move": {
      const id = String(op.id ?? "");
      const n = moveItem(s, id, int(op.dx ?? 0, "dx"), int(op.dy ?? 0, "dy"));
      const b = findBlock(s, id);
      return b ? `spostato ${b.id} in (${b.x}, ${b.y})` : `spostato ${id} (${n} blocchi)`;
    }
    case "delete": {
      const id = String(op.id ?? "");
      if (op.contents === true && findGroup(s, id)) return `eliminato ${id} con ${deleteGroupAll(s, id)} blocchi`;
      const r = deleteItem(s, id);
      return `eliminato ${r.item.id}`;
    }
    case "delete_area": {
      const a = isObj(op.area) ? op.area : {};
      const n = deleteArea(s, { x: int(a.x, "area.x"), y: int(a.y, "area.y"), w: int(a.w, "area.w"), h: int(a.h, "area.h") });
      return `eliminati ${n} blocchi`;
    }
    case "label": {
      const c = s.colors.find((x) => x.color === hex(op.color));
      if (!c) throw new Error(`colore non in legenda: ${op.color}`);
      c.label = text(String(op.label ?? ""), 500);
      return `descrizione: ${JSON.stringify(c.label)}`;
    }
    case "recolor": {
      const n = recolor(s, op.color, op.to);
      return `${n} blocchi cambiati di colore`;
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

function outputLabel(s, e) {
  const o = findBlock(s, e.from)?.outputs?.find((x) => x.id === e.out);
  return o ? o.label || o.id : e.out;
}

// ------------------------------------------------------------------ text for the AI chat

/** Bounds (in cells) of the blocks, or null when there are none. */
export function bounds(s) {
  if (!s.blocks.length) return null;
  // the blocks, the cells the notes' arrows point at, and the groups' rectangles (their names above them)
  const rects = (s.groups ?? []).map((g) => groupRect(s, g.id)).filter(Boolean);
  const boxes = [...s.blocks, ...s.blocks.flatMap((b) => (b.pointers ?? []).map((q) => ({ x: q.x, y: q.y, w: 1, h: 1 }))), ...rects];
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y)) - (rects.length ? 1 : 0);
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** A readable description: legend, blocks with where their arrows go, what is not joined, description. */
export function describe(s) {
  const lines = [];
  const b = bounds(s);
  lines.push(b ? `${s.blocks.length} blocchi e ${s.edges.length} frecce, area usata ${b.w}×${b.h} celle dalla cella (${b.x}, ${b.y}).` : "Nessun blocco.");
  lines.push("Coordinate: x verso destra, y verso il basso. Un blocco ha l'angolo in alto a sinistra sulla cella (x, y), è largo w celle e alto h. Le frecce escono dalle uscite (in basso; per un decision distribuite sul lato basso, da sinistra a destra) ed entrano nell'ingresso in alto.");
  if (s.fontSize) lines.push(`Carattere a ${s.fontSize} px (default ${FONT_SIZE}).`);
  if (s.colors.length) {
    lines.push("", "LEGENDA DEI COLORI:");
    for (const c of s.colors) lines.push(`  ${c.color} "${c.label}" — ${s.blocks.filter((x) => x.color === c.color).length} blocchi`);
  }
  if (s.blocks.length) {
    lines.push("", "BLOCCHI (in ordine di posizione, dall'alto a sinistra) e dove vanno le loro frecce:");
    const sorted = [...s.blocks].sort((a, c) => a.y - c.y || a.x - c.x);
    const SIDE = { l: "sinistro", r: "destro" };
    const SIDE_NAMES = { n: "in alto", e: "destro", s: "in basso", w: "sinistro" };
    for (const x of sorted.filter((b) => b.kind !== "note")) {
      lines.push(`  ${x.id} ${x.kind} ${JSON.stringify(x.text)} colore ${x.color} ${x.fill ? "pieno" : "solo bordo"}, x=${x.x} y=${x.y} largo ${x.w} alto ${x.h}`);
      if (x.kind === "subprocess") lines.push(`      ${x.file ? `rimanda allo schema ${JSON.stringify(x.file)} (aprilo con schemes_open per vederne il flusso)` : "non collegato a un file"}`);
      if (x.kind === "loop") {
        for (const o of LOOP_OUTS) {
          const e = edgeFrom(s, x.id, o);
          const what = o === "loop" ? `uscita loop (lato ${SIDE[x.side]}: il corpo del ciclo)` : "uscita out (in basso: alla fine del ciclo)";
          lines.push(`      ${what} → ${e ? `${e.to} (${blockName(s, e.to)})${edgeExtra(e)}` : "non collegata"}`);
        }
      } else if (x.kind === "decision") {
        for (const o of x.outputs) {
          const e = edgeFrom(s, x.id, o.id);
          lines.push(`      uscita ${o.id} ${JSON.stringify(o.label)} → ${e ? `${e.to} (${blockName(s, e.to)})${edgeExtra(e)}` : "non collegata"}`);
        }
      } else if (x.kind !== "end") {
        const e = edgeFrom(s, x.id, null);
        lines.push(`      → ${e ? `${e.to} (${blockName(s, e.to)})${edgeExtra(e)}` : "uscita non collegata"}`);
      }
      const incoming = s.edges.filter((e) => e.to === x.id);
      if (x.kind !== "start" && !incoming.length) lines.push("      (nessuna freccia in ingresso)");
    }
    const notes = sorted.filter((b) => b.kind === "note");
    if (notes.length) {
      lines.push("", "NOTE (commenti sul diagramma, fuori dal flusso):");
      for (const n of notes) {
        lines.push(`  ${n.id} x=${n.x} y=${n.y} largo ${n.w} alto ${n.h} colore ${n.color}: ${JSON.stringify(n.text)}`);
        for (const q of n.pointers ?? []) lines.push(`      → freccia dal lato ${SIDE_NAMES[q.side]} alla cella (${q.x}, ${q.y})`);
      }
    }
    if (s.groups.length) {
      lines.push("", "GRUPPI (rettangoli con un nome intorno ai blocchi, seguono i blocchi quando si spostano):");
      for (const g of [...s.groups].sort((a, c) => depthOf(s, a.id) - depthOf(s, c.id))) {
        const r = groupRect(s, g.id);
        const parent = parentOf(s, g.id);
        lines.push(`  ${g.id} ${JSON.stringify(g.name)} colore ${g.color} padding ${g.padding}${r ? `, rettangolo x=${r.x} y=${r.y} ${r.w}×${r.h}` : ""}${parent ? `, dentro ${parent.id}` : ""}: ${g.members.map((m) => (findGroup(s, m) ? m : `${m} (${blockName(s, m)})`)).join(", ")}`);
      }
    }
    const starts = s.blocks.filter((x) => x.kind === "start").length;
    const ends = s.blocks.filter((x) => x.kind === "end").length;
    if (!starts || !ends) lines.push("", `Nota: ${!starts ? "manca un blocco start" : ""}${!starts && !ends ? " e " : ""}${!ends ? "manca un blocco end" : ""}.`);
  }
  lines.push("", s.description.trim() ? `DESCRIZIONE:\n${s.description.trim()}` : "DESCRIZIONE: (vuota)");
  return lines.join("\n");
}
