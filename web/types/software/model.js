// The "software" scheme: the architecture of an application. Objects on a grid (services such as
// databases, queues, containers… and parts of the application such as APIs, web sites, business
// layers…), joined by links with optional arrows at both ends and a name in the middle; groups draw a
// rectangle around some objects (or other groups) that follows them. Shared by the editor (browser)
// and the server (MCP edits, text description), so it uses no DOM.
//
// schema = {
//   description: "",
//   legend: [{ label: "service-1", color, size, icon, shape, kind }]
//          an entry for each look of object: color + font size + icon + shape (the kind is only what
//          the creation tool of the entry makes); its objects change with it
//   nodes:  [{ id: "node-1", kind, shape, x, y, w, h, text, color, size, icon }]
//          icon: a Bootstrap icon name or null; size: the font size in px (at the 32 px cell)
//   links:  [{ id: "link-1", from, to, label, start, end, color, badge? }]
//          from / to: a node or a group; start / end: an arrow at that end; badge: the label inside a
//          badge of the link's color
//   groups: [{ id: "group-1", name, color, padding, members: [node or group ids] }]
//          padding in cells around the members; an object or a group is in one group at most
// }
// Objects, links and groups may have `docs`: [{ label, file }], links to other documents (schemes of
// the project folder, the path from it), listed in the right column; the key is left out when empty.
// A node's box is snapped to the grid (x, y, w in cells); its height h follows its text (the editor
// measures it, the server estimates it). A group's rectangle is computed: the box around its members
// plus the padding.

import { DASH_HELP, dashOf, dashText, setDash } from "../../linestyle.js";

export const TYPE = "software"; // the type written in the files (the scheme's old name)
export const TITLE = "Architecture";
export const NAME = "architecture"; // new ones: architecture-1, architecture-2…
/** The lists whose items have a height `h` the editor measures (a new measure alone is not a change). */
export const MEASURED = ["nodes"];

export const SHAPES = ["rect", "rounded", "pill", "ellipse", "cylinder", "pipe", "hexagon", "cloud", "document", "folder", "box", "component"];
export const SHAPE_NAMES = {
  rect: "Rectangle", rounded: "Rounded rectangle", pill: "Pill", ellipse: "Ellipse", cylinder: "Cylinder (database)", pipe: "Pipe (queue)",
  hexagon: "Hexagon", cloud: "Cloud", document: "Document", folder: "Folder", box: "Box (container)", component: "Component",
};

const SERVICE = "#ed7d31";
const APP = "#4472c4";
/** The kinds of object: [id, name, icon, shape, color], in two groups. */
const SERVICES = [
  ["database", "Database", "database", "cylinder"],
  ["storage", "Storage", "bucket", "rounded"],
  ["cache", "Cache", "lightning-charge", "cylinder"],
  ["queue", "Queue", "inboxes", "pipe"],
  ["bus", "Message bus", "arrow-left-right", "pipe"],
  ["server", "Server", "server", "rect"],
  ["vm", "Virtual machine", "pc-display", "rect"],
  ["container", "Container", "box-seam", "box"],
  ["kubernetes", "Kubernetes", "boxes", "hexagon"],
  ["function", "Function", "lightning", "hexagon"],
  ["balancer", "Load balancer", "signpost-split", "ellipse"],
  ["cdn", "CDN", "globe2", "cloud"],
  ["identity", "Identity", "shield-lock", "rounded"],
  ["external", "External service", "cloud", "cloud"],
];
const APPLICATION = [
  ["generic", "Generic", null, "rect"],
  ["website", "Web site", "globe", "rect"],
  ["webapp", "Web app", "window", "rect"],
  ["mobile", "Mobile app", "phone", "rounded"],
  ["desktop", "Desktop app", "display", "rect"],
  ["api", "API", "plug", "hexagon"],
  ["gateway", "API gateway", "door-open", "hexagon"],
  ["business", "Logical layer", "gear", "rect"],
  ["data", "Data layer", "layers", "rect"],
  ["worker", "Worker", "cpu", "rounded"],
  ["interface", "Interface", "puzzle", "component"],
  ["library", "Library", "book", "component"],
  ["file", "File", "file-earmark-text", "document"],
  ["user", "User", "person", "pill"],
];
export const KIND_GROUPS = [
  { name: "Services", kinds: SERVICES.map((k) => k[0]) },
  { name: "Application", kinds: APPLICATION.map((k) => k[0]) },
];
export const KINDS = [...SERVICES, ...APPLICATION].map((k) => k[0]);
export const KIND_NAMES = Object.fromEntries([...SERVICES, ...APPLICATION].map((k) => [k[0], k[1]]));
export const KIND_ICONS = Object.fromEntries([...SERVICES, ...APPLICATION].map((k) => [k[0], k[2]]));
export const KIND_SHAPES = Object.fromEntries([...SERVICES, ...APPLICATION].map((k) => [k[0], k[3]]));
export const KIND_COLORS = Object.fromEntries([...SERVICES.map((k) => [k[0], SERVICE]), ...APPLICATION.map((k) => [k[0], APP])]);

export const NODE_W = 6;
export const MIN_W = 3;
export const MIN_H = 2;
export const TEXT_SIZE = 14;
export const MIN_SIZE = 8;
export const MAX_SIZE = 48;
export const LINK_COLOR = "#c8cfd4"; // light grey
export const GROUP_COLOR = "#5b9bd5";
export const GROUP_PADDING = 1;
export const MAX_PADDING = 8;
export const REF = 32; // px per cell the boxes are laid out at
const LIMIT = 100000;

export function empty() {
  return { description: "", legend: [], nodes: [], links: [], groups: [] };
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

/** An icon name, or null for none (throws on a malformed name). */
export function iconOf(v) {
  if (v === undefined || v === null || v === "" || v === false) return null;
  const icon = String(v).trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(icon)) throw new Error(`nome di icona non valido: ${JSON.stringify(v)}`);
  return icon;
}

function sizeOf(v, fallback = TEXT_SIZE) {
  if (v === undefined || v === null) return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < MIN_SIZE || n > MAX_SIZE) throw new Error(`size deve essere un intero tra ${MIN_SIZE} e ${MAX_SIZE}: ${JSON.stringify(v)}`);
  return n;
}

function shapeOf(v, fallback) {
  if (v === undefined || v === null) return fallback;
  if (!SHAPES.includes(v)) throw new Error(`shape deve essere uno tra ${SHAPES.join(", ")}: ${JSON.stringify(v)}`);
  return v;
}

function kindOf(v) {
  const k = v ?? "generic";
  if (!KINDS.includes(k)) throw new Error(`kind deve essere uno tra ${KINDS.join(", ")}: ${JSON.stringify(v)}`);
  return k;
}

function paddingOf(v) {
  if (v === undefined || v === null) return GROUP_PADDING;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_PADDING) throw new Error(`padding deve essere un intero tra 0 e ${MAX_PADDING} (celle): ${JSON.stringify(v)}`);
  return n;
}

// ------------------------------------------------------------------ ids

/** An id as written (trimmed, at most 60 characters), or "" when there is none. */
const cleanId = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : "");

function freeId(ids, prefix, reserved) {
  let n = 1;
  while (ids.has(`${prefix}-${n}`) || reserved?.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

function idOf(v, ids, prefix, reserved) {
  let id = cleanId(v);
  if (!id || ids.has(id)) id = freeId(ids, prefix, reserved);
  ids.add(id);
  return id;
}

/** The ids of the nodes, links and groups (one space: `set` / `delete` find any of them). */
export function everyId(s) {
  return new Set([...s.nodes.map((n) => n.id), ...s.links.map((l) => l.id), ...s.groups.map((g) => g.id)]);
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

// ------------------------------------------------------------------ legend

/** The identity of a look (a legend entry): color, font size, icon and shape. */
export const lookKey = (x) => `${x.color}|${x.size}|${x.icon ?? ""}|${x.shape}`;
/** A label the editor gave (service-N, application-N; object-N in the first files): not one of the user's. */
const DEFAULT_LABEL = /^(service|application|object)-\d+$/;
/** The prefix of the default labels of a kind: service for the services, application for the parts of the application. */
export const labelPrefix = (kind) => (SERVICES.some((k) => k[0] === kind) ? "service" : "application");

export function entryOf(s, look) {
  const k = lookKey(look);
  return s.legend.find((e) => lookKey(e) === k);
}

/** The entry with this label (or this look key), or undefined. */
export function findEntry(s, ref) {
  const r = String(ref ?? "").trim();
  return s.legend.find((e) => e.label === r) ?? s.legend.find((e) => lookKey(e) === r) ?? s.legend.find((e) => e.label.toLowerCase() === r.toLowerCase());
}

/** The next default label for an entry of a kind: service-N or application-N, after the highest N of that prefix. */
export function nextLabel(s, kind) {
  const prefix = labelPrefix(kind);
  const re = new RegExp(`^${prefix}-(\\d+)$`);
  let max = 0;
  for (const e of s.legend) {
    const m = re.exec(e.label);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${max + 1}`;
}

/** The entry of a look, made (service-N or application-N, by the kind given) when there is none. */
export function ensureEntry(s, look, kind) {
  let e = entryOf(s, look);
  if (!e) {
    e = { label: nextLabel(s, kind), color: look.color, size: look.size, icon: look.icon ?? null, shape: look.shape, kind: kind ?? "generic" };
    s.legend.push(e);
  }
  return e;
}

/** The nodes with the look of an entry. */
export function usesOf(s, look) {
  const k = lookKey(look);
  return s.nodes.filter((n) => lookKey(n) === k);
}

/** An entry no node uses any more, with its default label: it goes (a look tried and left). */
function dropIfStale(s, look) {
  const e = entryOf(s, look);
  if (e && DEFAULT_LABEL.test(e.label) && !usesOf(s, e).length) s.legend.splice(s.legend.indexOf(e), 1);
}

/**
 * Changes an entry: its label, color, font size, icon and shape; every node with its look follows.
 * Refused when another entry already has the new look. Returns how many nodes changed.
 */
export function editEntry(s, ref, { label, color, size, icon, shape } = {}) {
  const e = typeof ref === "object" ? ref : findEntry(s, ref);
  if (!e || !s.legend.includes(e)) throw new Error(`voce non in legenda: ${typeof ref === "object" ? ref.label : ref}`);
  const to = {
    color: color === undefined ? e.color : hex(color),
    size: size === undefined ? e.size : sizeOf(size),
    icon: icon === undefined ? e.icon : iconOf(icon),
    shape: shape === undefined ? e.shape : shapeOf(shape, e.shape),
  };
  if (!to.color) throw new Error(`colore non valido: ${color}`);
  const other = entryOf(s, to);
  if (other && other !== e) throw new Error(`un'altra voce ha già questo aspetto: "${other.label}"`);
  const nodes = usesOf(s, e);
  for (const n of nodes) {
    Object.assign(n, to);
    n.h = estimateRows(n);
  }
  Object.assign(e, to);
  if (typeof label === "string" && label.trim()) e.label = text(label.trim(), 200);
  return nodes.length;
}

/** Removes an entry and every node with its look (and their links). Returns how many nodes went. */
export function removeEntry(s, ref) {
  const e = typeof ref === "object" ? ref : findEntry(s, ref);
  if (!e || !s.legend.includes(e)) throw new Error(`voce non in legenda: ${typeof ref === "object" ? ref.label : ref}`);
  const ids = usesOf(s, e).map((n) => n.id);
  for (const id of ids) deleteItem(s, id);
  s.legend.splice(s.legend.indexOf(e), 1);
  return ids.length;
}

/** Adds to the legend the entries of another software scheme (not its objects). */
export function importLegend(s, other) {
  const out = { colors: 0, icons: 0, described: 0 };
  for (const o of Array.isArray(other?.legend) ? other.legend : []) {
    let look;
    try {
      look = { color: hex(o.color), size: sizeOf(o.size), icon: iconOf(o.icon), shape: shapeOf(o.shape, "rect") };
    } catch {
      continue;
    }
    if (!look.color) continue;
    const mine = entryOf(s, look);
    if (!mine) {
      s.legend.push({ label: typeof o.label === "string" && o.label.trim() ? o.label.trim().slice(0, 200) : nextLabel(s, o.kind), ...look, kind: KINDS.includes(o.kind) ? o.kind : "generic" });
      if (look.icon) out.icons++;
      else out.colors++;
    } else if (DEFAULT_LABEL.test(mine.label) && o.label && !DEFAULT_LABEL.test(o.label)) {
      mine.label = String(o.label).slice(0, 200);
      out.described++;
    }
  }
  return out;
}

// ------------------------------------------------------------------ geometry

/** The size in px of a node's icon (at the 32 px cell) for a font size, and the gap after it. */
export const iconSize = (size) => Math.round(size * 1.6);
export const ICON_GAP = 8;
export const lineHeight = (size) => Math.round(size * 1.3);

/** The room (px at the 32 px cell) a shape keeps around its contents, for a box W px wide. */
export function padOf(shape, W) {
  switch (shape) {
    case "pill": return { t: 8, r: 20, b: 8, l: 20 };
    case "ellipse": return { t: 10, r: Math.round(W * 0.14) + 6, b: 10, l: Math.round(W * 0.14) + 6 };
    case "cylinder": return { t: 2 * CYL + 6, r: 12, b: CYL + 4, l: 12 };
    case "pipe": return { t: 8, r: 2 * CYL + 8, b: 8, l: CYL + 8 };
    case "hexagon": return { t: 8, r: 22, b: 8, l: 22 };
    case "cloud": return { t: 16, r: Math.round(W * 0.12) + 8, b: 12, l: Math.round(W * 0.12) + 8 };
    case "document": return { t: 8, r: 12, b: 16, l: 12 };
    case "folder": return { t: 16, r: 12, b: 8, l: 12 };
    case "box": return { t: BOX + 6, r: BOX + 10, b: 8, l: 12 };
    case "component": return { t: 8, r: 12, b: 8, l: 26 };
    default: return { t: 8, r: 12, b: 8, l: 12 };
  }
}
const CYL = 9; // the radius of a cylinder's ends
const BOX = 8; // the depth of a box

/**
 * Rows (cells) a node needs for its contents `ch` px tall (at the 32 px cell): the shape's room above
 * and below, and at least MIN_H.
 */
export function rowsFor(n, ch) {
  const p = padOf(n.shape, n.w * REF);
  return Math.max(MIN_H, Math.ceil((ch + p.t + p.b) / REF));
}

/** The width (px at the 32 px cell) the text of a node has. */
export function textWidth(n) {
  const p = padOf(n.shape, n.w * REF);
  return Math.max(16, n.w * REF - p.l - p.r - (n.icon ? iconSize(n.size) + ICON_GAP : 0));
}

/** Rows a node needs for its text: an estimate by characters (the editor measures the real text). */
export function estimateRows(n) {
  const perLine = Math.max(3, Math.floor(textWidth(n) / (n.size * 0.56)));
  const lines = String(n.text ?? "").split(/\n/).reduce((k, p) => k + Math.max(1, Math.ceil(p.length / perLine)), 0);
  return rowsFor(n, Math.max(lines * lineHeight(n.size), n.icon ? iconSize(n.size) : 0));
}

/**
 * The outline of a shape for a box W × H px, as SVG paths: `d` (filled and stroked), `lines` (only
 * stroked: the rim of a cylinder, the edges of a box…) and `extra` (filled and stroked over the rest:
 * the tabs of a component). The stroke is 2 px: the outline keeps 1 px inside the box.
 */
export function shapePaths(shape, W, H) {
  const r = (x) => Math.round(x * 100) / 100;
  const R = W - 1;
  const B = H - 1;
  const rect = (rad) => {
    const q = Math.min(rad, (W - 2) / 2, (H - 2) / 2);
    return `M${r(1 + q)},1 L${r(R - q)},1 Q${R},1 ${R},${r(1 + q)} L${R},${r(B - q)} Q${R},${B} ${r(R - q)},${B} L${r(1 + q)},${B} Q1,${B} 1,${r(B - q)} L1,${r(1 + q)} Q1,1 ${r(1 + q)},1 Z`;
  };
  switch (shape) {
    case "rounded": return { d: rect(12) };
    case "pill": return { d: `M${r(H / 2)},1 L${r(W - H / 2)},1 A${r(H / 2 - 1)},${r(H / 2 - 1)} 0 0 1 ${r(W - H / 2)},${B} L${r(H / 2)},${B} A${r(H / 2 - 1)},${r(H / 2 - 1)} 0 0 1 ${r(H / 2)},1 Z` };
    case "ellipse": return { d: `M1,${r(H / 2)} A${r(W / 2 - 1)},${r(H / 2 - 1)} 0 1 1 ${R},${r(H / 2)} A${r(W / 2 - 1)},${r(H / 2 - 1)} 0 1 1 1,${r(H / 2)} Z` };
    case "cylinder": {
      const rx = r(W / 2 - 1);
      return {
        d: `M1,${CYL + 1} A${rx},${CYL} 0 0 1 ${R},${CYL + 1} L${R},${B - CYL} A${rx},${CYL} 0 0 1 1,${B - CYL} Z`,
        lines: `M1,${CYL + 1} A${rx},${CYL} 0 0 0 ${R},${CYL + 1}`,
      };
    }
    case "pipe": {
      const ry = r(H / 2 - 1);
      return {
        d: `M${CYL + 1},1 L${R - CYL},1 A${CYL},${ry} 0 0 1 ${R - CYL},${B} L${CYL + 1},${B} A${CYL},${ry} 0 0 1 ${CYL + 1},1 Z`,
        lines: `M${R - CYL},1 A${CYL},${ry} 0 0 0 ${R - CYL},${B}`,
      };
    }
    case "hexagon": {
      const d = Math.min(16, H / 2);
      return { d: `M${r(1 + d)},1 L${r(R - d)},1 L${R},${r(H / 2)} L${r(R - d)},${B} L${r(1 + d)},${B} L1,${r(H / 2)} Z` };
    }
    case "cloud": {
      const P = (x, y) => `${r(1 + x * (W - 2))},${r(1 + y * (H - 2))}`;
      return {
        d: `M${P(0.24, 0.98)} C${P(0.06, 0.98)} ${P(0, 0.66)} ${P(0.12, 0.56)} C${P(0.04, 0.26)} ${P(0.3, 0.08)} ${P(0.44, 0.2)} `
          + `C${P(0.52, 0)} ${P(0.8, 0)} ${P(0.82, 0.26)} C${P(1, 0.26)} ${P(1, 0.58)} ${P(0.92, 0.66)} C${P(1, 0.86)} ${P(0.88, 1)} ${P(0.74, 0.98)} Z`,
      };
    }
    case "document": {
      const a = 6;
      return { d: `M1,1 L${R},1 L${R},${B - a} C${r(W * 0.72)},${B - a * 2.6} ${r(W * 0.34)},${B + a * 0.9} 1,${B - a} Z` };
    }
    case "folder": {
      const tw = r(Math.min(W * 0.36, 70));
      return { d: `M1,10 L1,${B} L${R},${B} L${R},10 L${r(tw + 8)},10 L${tw},2 L3,2 Q1,2 1,4 Z` };
    }
    case "box": return {
      d: `M1,${BOX + 1} L${BOX + 1},1 L${R},1 L${R},${B - BOX} L${R - BOX},${B} L1,${B} Z`,
      lines: `M1,${BOX + 1} L${R - BOX},${BOX + 1} L${R},1 M${R - BOX},${BOX + 1} L${R - BOX},${B}`,
    };
    case "component": {
      const t1 = r(H * 0.3 - 4);
      const t2 = r(H * 0.7 - 4);
      return {
        d: `M8,1 L${R},1 L${R},${B} L8,${B} Z`,
        extra: `M1,${t1} L16,${t1} L16,${r(t1 + 8)} L1,${r(t1 + 8)} Z M1,${t2} L16,${t2} L16,${r(t2 + 8)} L1,${r(t2 + 8)} Z`,
      };
    }
    default: return { d: rect(3) };
  }
}

/**
 * The path of a link between two boxes ([x0, y0, x1, y1] in any unit; `unit` = one cell): from the
 * middle of the side of A that faces B to the middle of the side of B that faces A (left / right when
 * they are further apart across than up and down, else top / bottom), a curve leaving and entering
 * square to the sides. Returns { d, A, B, c1, c2, mid } (mid: the middle of the curve).
 */
export function linkCurve(a, b, unit) {
  const ca = [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2];
  const cb = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const dx = cb[0] - ca[0];
  const dy = cb[1] - ca[1];
  const gapX = Math.abs(dx) - ((a[2] - a[0]) + (b[2] - b[0])) / 2;
  const gapY = Math.abs(dy) - ((a[3] - a[1]) + (b[3] - b[1])) / 2;
  let A;
  let B;
  let na;
  let nb;
  if (gapX > gapY) {
    const right = dx >= 0;
    A = [right ? a[2] : a[0], ca[1]];
    B = [right ? b[0] : b[2], cb[1]];
    na = [right ? 1 : -1, 0];
    nb = [right ? -1 : 1, 0];
  } else {
    const down = dy >= 0;
    A = [ca[0], down ? a[3] : a[1]];
    B = [cb[0], down ? b[1] : b[3]];
    na = [0, down ? 1 : -1];
    nb = [0, down ? -1 : 1];
  }
  const dist = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const k = Math.max(0.8 * unit, dist / 2.6);
  const c1 = [A[0] + na[0] * k, A[1] + na[1] * k];
  const c2 = [B[0] + nb[0] * k, B[1] + nb[1] * k];
  const mid = [0.125 * A[0] + 0.375 * c1[0] + 0.375 * c2[0] + 0.125 * B[0], 0.125 * A[1] + 0.375 * c1[1] + 0.375 * c2[1] + 0.125 * B[1]];
  return { A, B, c1, c2, mid, d: `M${A[0]},${A[1]} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${B[0]},${B[1]}` };
}

// ------------------------------------------------------------------ finding

export const findNode = (s, id) => s.nodes.find((n) => n.id === id);
export const findLink = (s, id) => s.links.find((l) => l.id === id);
export const findGroup = (s, id) => s.groups.find((g) => g.id === id);

/** The group an object or a group is in, or undefined. */
export const parentOf = (s, id) => s.groups.find((g) => g.members.includes(id));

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

/** The box (cells) of a node or of a group's rectangle. */
export function boxOf(s, id, seen) {
  const n = findNode(s, id);
  if (n) return { x: n.x, y: n.y, w: n.w, h: n.h };
  return groupRect(s, id, seen ? new Set(seen) : undefined);
}

/** A readable name for a node, a group or a link. */
export function itemName(s, id) {
  const n = findNode(s, id);
  if (n) {
    const t = n.text.trim().replace(/\s+/g, " ");
    return t ? `“${t.length > 40 ? `${t.slice(0, 39)}…` : t}”` : KIND_NAMES[n.kind];
  }
  const g = findGroup(s, id);
  if (g) return `group “${g.name}”`;
  const l = findLink(s, id);
  if (l) return l.label ? `link “${l.label}”` : "link";
  return id;
}

/** Every node and group inside a group, at any depth. */
export function descendants(s, id, out = new Set()) {
  for (const m of findGroup(s, id)?.members ?? []) {
    if (out.has(m)) continue;
    out.add(m);
    if (findGroup(s, m)) descendants(s, m, out);
  }
  return out;
}

// ------------------------------------------------------------------ normalize

export const MAX_DOCS = 100;

/** The name a document link gets when it has none: its file without the folder and the extension. */
export function docLabel(file) {
  return String(file ?? "").split(/[\\/]/).pop().replace(/\.schema$/i, "");
}

/** The links to other documents of an element, cleaned ([] when none or not a list). */
export function docsOf(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const d of v) {
    const file = typeof d === "string" ? d : isObj(d) && typeof d.file === "string" ? d.file : "";
    if (!file.trim()) continue;
    const f = file.trim().slice(0, 500);
    const label = isObj(d) && typeof d.label === "string" ? d.label.slice(0, 200) : docLabel(f);
    out.push({ label, file: f });
    if (out.length >= MAX_DOCS) break;
  }
  return out;
}

/** Sets (or, empty, removes) the document links of an object, a link or a group. */
function putDocs(item, v) {
  const docs = v === null ? [] : docsOf(v);
  if (v !== null && !Array.isArray(v)) throw new Error("docs è una lista di { label, file }");
  if (docs.length) item.docs = docs;
  else delete item.docs;
}

function nodeOf(n, ids, reserved) {
  if (!isObj(n)) throw new Error("oggetto non valido");
  const kind = kindOf(n.kind);
  const id = idOf(n.id, ids, "node", reserved);
  const w = int(n.w ?? NODE_W, "w");
  if (w < MIN_W) throw new Error(`un oggetto è largo almeno ${MIN_W} celle`);
  const color = n.color === undefined || n.color === null ? KIND_COLORS[kind] : hex(n.color);
  if (!color) throw new Error(`colore non valido: ${JSON.stringify(n.color)}`);
  const out = {
    id, kind, shape: shapeOf(n.shape, KIND_SHAPES[kind]), x: int(n.x, "x"), y: int(n.y, "y"), w, h: MIN_H,
    text: text(typeof n.text === "string" ? n.text : KIND_NAMES[kind], 2000), color, size: sizeOf(n.size),
    icon: n.icon === undefined ? KIND_ICONS[kind] : iconOf(n.icon),
  };
  const h = Number(n.h);
  out.h = Number.isInteger(h) && h >= MIN_H && h <= 1000 ? h : estimateRows(out);
  const docs = docsOf(n.docs);
  if (docs.length) out.docs = docs;
  return out;
}

function entryFrom(e) {
  if (!isObj(e)) return null;
  try {
    const look = { color: hex(e.color), size: sizeOf(e.size), icon: iconOf(e.icon), shape: shapeOf(e.shape, "rect") };
    if (!look.color) return null;
    return { label: typeof e.label === "string" && e.label.trim() ? e.label.trim().slice(0, 200) : "", ...look, kind: KINDS.includes(e.kind) ? e.kind : "generic" };
  } catch {
    return null;
  }
}

/** Groups cleaned: members that exist, one group each, no cycles, no empty groups. */
function cleanGroups(s) {
  const nodes = new Set(s.nodes.map((n) => n.id));
  for (;;) {
    const groups = new Set(s.groups.map((g) => g.id));
    const taken = new Set();
    for (const g of s.groups) {
      g.members = g.members.filter((m) => {
        if (m === g.id || taken.has(m) || (!nodes.has(m) && !groups.has(m))) return false;
        // a group may not hold a group it is inside of
        if (groups.has(m) && descendants(s, m).has(g.id)) return false;
        taken.add(m);
        return true;
      });
    }
    const emptyOnes = s.groups.filter((g) => !g.members.length);
    if (!emptyOnes.length) return;
    s.groups = s.groups.filter((g) => g.members.length);
  }
}

/** Why a link can't go from `from` to `to`, or null. */
export function linkProblem(s, from, to) {
  const exists = (id) => findNode(s, id) || findGroup(s, id);
  if (!exists(from)) return `oggetto o gruppo inesistente: ${from}`;
  if (!exists(to)) return `oggetto o gruppo inesistente: ${to}`;
  if (from === to) return "un link collega due elementi diversi";
  return null;
}

function linkOf(l, ids, reserved) {
  const color = l.color === undefined || l.color === null ? LINK_COLOR : hex(l.color);
  if (!color) throw new Error(`colore non valido: ${JSON.stringify(l.color)}`);
  return {
    id: idOf(l.id, ids, "link", reserved), from: cleanId(String(l.from ?? "")), to: cleanId(String(l.to ?? "")),
    label: text(typeof l.label === "string" ? l.label : "", 300).trim(), start: l.start === true, end: l.end === undefined ? true : l.end === true, color,
    ...(l.badge === true ? { badge: true } : {}),
    ...(dashOf(l.dash) ? { dash: dashOf(l.dash) } : {}),
    ...(docsOf(l.docs).length ? { docs: docsOf(l.docs) } : {}),
  };
}

/** Validates and cleans a schema read from a file or sent by the editor (throws on what can't be fixed). */
export function normalize(raw) {
  const s = isObj(raw) ? raw : {};
  const out = empty();
  out.description = text(s.description, 100000);
  const rawNodes = Array.isArray(s.nodes) ? s.nodes : [];
  const rawLinks = Array.isArray(s.links) ? s.links : [];
  const rawGroups = Array.isArray(s.groups) ? s.groups : [];
  const reserved = new Set([
    ...rawNodes.map((n) => cleanId(n?.id)),
    ...rawLinks.flatMap((l) => [cleanId(l?.id), cleanId(l?.from), cleanId(l?.to)]),
    ...rawGroups.flatMap((g) => [cleanId(g?.id), ...(Array.isArray(g?.members) ? g.members : []).map(cleanId)]),
  ].filter(Boolean));
  const ids = new Set();
  for (const n of rawNodes) out.nodes.push(nodeOf(n, ids, reserved));
  for (const g of rawGroups) {
    if (!isObj(g)) throw new Error("gruppo non valido");
    const color = g.color === undefined || g.color === null ? GROUP_COLOR : hex(g.color);
    if (!color) throw new Error(`colore non valido: ${JSON.stringify(g.color)}`);
    out.groups.push({
      id: idOf(g.id, ids, "group", reserved), name: text(typeof g.name === "string" ? g.name : "Group", 200), color, padding: paddingOf(g.padding),
      members: (Array.isArray(g.members) ? g.members : []).map((m) => cleanId(String(m ?? ""))).filter(Boolean),
      ...(docsOf(g.docs).length ? { docs: docsOf(g.docs) } : {}),
    });
  }
  cleanGroups(out);
  for (const l of rawLinks) {
    if (!isObj(l)) throw new Error("link non valido");
    const link = linkOf(l, ids, reserved);
    if (!linkProblem(out, link.from, link.to)) out.links.push(link);
  }
  // the legend: the entries written (one per look), then one for every look of a node still missing
  for (const e of Array.isArray(s.legend) ? s.legend : []) {
    const v = entryFrom(e);
    if (!v || entryOf(out, v)) continue;
    out.legend.push(v);
  }
  for (const e of out.legend) if (!e.label) e.label = nextLabel(out, e.kind);
  for (const n of out.nodes) ensureEntry(out, n, n.kind);
  return out;
}

// ------------------------------------------------------------------ changing

/** A new node with its top left corner on the cell (x, y); its look comes from `entry` (a legend entry) or the kind. */
export function addNode(s, { id, kind, x, y, w, text: t, color, size, icon, shape, entry, docs } = {}) {
  const ids = everyId(s);
  if (cleanId(id) && ids.has(cleanId(id))) throw new Error(`id già usato: ${cleanId(id)}`);
  const e = entry ? (typeof entry === "object" ? entry : findEntry(s, entry)) : null;
  if (entry && !e) throw new Error(`voce non in legenda: ${entry}`);
  const k = kind ?? e?.kind ?? "generic";
  const n = nodeOf({
    id: id ?? nextId(ids, "node"), kind: k, x, y, w, text: t,
    color: color ?? e?.color, size: size ?? e?.size, icon: icon !== undefined ? icon : e ? e.icon : undefined, shape: shape ?? e?.shape, docs,
  }, ids);
  s.nodes.push(n);
  ensureEntry(s, n, n.kind);
  return n;
}

/** Changes a node: position, width, text, kind, shape, color, font size, icon. Its legend entry follows its look. */
export function setNode(s, id, props) {
  const n = findNode(s, id);
  if (!n) throw new Error(`oggetto inesistente: ${id}`);
  const before = { color: n.color, size: n.size, icon: n.icon, shape: n.shape };
  for (const k of ["x", "y"]) if (props[k] !== undefined) n[k] = int(props[k], k);
  if (props.w !== undefined) {
    const w = int(props.w, "w");
    if (w < MIN_W) throw new Error(`un oggetto è largo almeno ${MIN_W} celle`);
    n.w = w;
  }
  if (props.text !== undefined) n.text = text(String(props.text), 2000);
  if (props.kind !== undefined) n.kind = kindOf(props.kind);
  if (props.shape !== undefined) n.shape = shapeOf(props.shape, n.shape);
  if (props.size !== undefined) n.size = sizeOf(props.size);
  if (props.icon !== undefined) n.icon = iconOf(props.icon);
  if (props.color !== undefined) {
    const c = hex(props.color);
    if (!c) throw new Error(`colore non valido: ${props.color}`);
    n.color = c;
  }
  if (props.docs !== undefined) putDocs(n, props.docs);
  if (["text", "w", "shape", "size", "icon"].some((k) => props[k] !== undefined)) n.h = estimateRows(n);
  if (lookKey(before) !== lookKey(n)) {
    // the only object of its entry takes the entry with it (same label) to a look no entry has yet;
    // otherwise it joins the entry of its new look (made when missing)
    const old = entryOf(s, before);
    if (old && !entryOf(s, n) && !usesOf(s, old).length) Object.assign(old, { color: n.color, size: n.size, icon: n.icon, shape: n.shape });
    else {
      ensureEntry(s, n, n.kind);
      dropIfStale(s, before);
    }
  }
  return n;
}

/** A link from `from` to `to` (nodes or groups). */
export function addLink(s, { id, from, to, label, start, end, color, badge, dash, docs } = {}) {
  setDash({}, dash); // an unknown style is an error
  const problem = linkProblem(s, from, to);
  if (problem) throw new Error(problem);
  const ids = everyId(s);
  if (cleanId(id) && ids.has(cleanId(id))) throw new Error(`id già usato: ${cleanId(id)}`);
  const l = linkOf({ id: id ?? nextId(ids, "link"), from, to, label, start, end, color, badge, dash, docs }, ids);
  s.links.push(l);
  return l;
}

export function setLink(s, id, props) {
  const l = findLink(s, id);
  if (!l) throw new Error(`link inesistente: ${id}`);
  const from = props.from !== undefined ? String(props.from) : l.from;
  const to = props.to !== undefined ? String(props.to) : l.to;
  const problem = linkProblem(s, from, to);
  if (problem) throw new Error(problem);
  Object.assign(l, { from, to });
  if (props.label !== undefined) l.label = text(String(props.label ?? ""), 300).trim();
  if (props.start !== undefined) l.start = props.start === true;
  if (props.end !== undefined) l.end = props.end === true;
  if (props.badge !== undefined) {
    if (props.badge === true) l.badge = true;
    else delete l.badge;
  }
  if (props.docs !== undefined) putDocs(l, props.docs);
  if (props.color !== undefined) {
    const c = hex(props.color);
    if (!c) throw new Error(`colore non valido: ${props.color}`);
    l.color = c;
  }
  setDash(l, props.dash);
  return l;
}

/**
 * A group around `members` (nodes or groups): each leaves the group it was in, which takes the new
 * group in its place when it held all of them.
 */
export function addGroup(s, { id, name, color, padding, members, docs } = {}) {
  const list = [...new Set((Array.isArray(members) ? members : []).map((m) => String(m)))];
  if (!list.length) throw new Error("un gruppo contiene almeno un oggetto");
  for (const m of list) if (!findNode(s, m) && !findGroup(s, m)) throw new Error(`oggetto o gruppo inesistente: ${m}`);
  const ids = everyId(s);
  if (cleanId(id) && ids.has(cleanId(id))) throw new Error(`id già usato: ${cleanId(id)}`);
  const c = color === undefined || color === null ? GROUP_COLOR : hex(color);
  if (!c) throw new Error(`colore non valido: ${color}`);
  const g = { id: cleanId(id) || nextId(ids, "group"), name: text(typeof name === "string" && name.trim() ? name.trim() : "Group", 200), color: c, padding: paddingOf(padding), members: [] };
  // the members' old groups: one that loses them all to the new group holds the new group instead
  const parents = new Set(list.map((m) => parentOf(s, m)).filter(Boolean));
  const into = parents.size === 1 ? [...parents][0] : null;
  for (const p of parents) p.members = p.members.filter((m) => !list.includes(m));
  g.members = list;
  if (docs !== undefined) putDocs(g, docs);
  s.groups.push(g);
  if (into) into.members.push(g.id);
  cleanGroups(s);
  return g;
}

export function setGroup(s, id, props) {
  const g = findGroup(s, id);
  if (!g) throw new Error(`gruppo inesistente: ${id}`);
  if (props.name !== undefined) g.name = text(String(props.name ?? ""), 200).trim() || g.name;
  if (props.docs !== undefined) putDocs(g, props.docs);
  if (props.padding !== undefined) g.padding = paddingOf(props.padding);
  if (props.color !== undefined) {
    const c = hex(props.color);
    if (!c) throw new Error(`colore non valido: ${props.color}`);
    g.color = c;
  }
  if (props.members !== undefined) {
    const list = [...new Set((Array.isArray(props.members) ? props.members : []).map(String))];
    if (!list.length) throw new Error("un gruppo contiene almeno un oggetto");
    for (const m of list) {
      if (!findNode(s, m) && !findGroup(s, m)) throw new Error(`oggetto o gruppo inesistente: ${m}`);
      if (m === g.id || (findGroup(s, m) && descendants(s, m).has(g.id))) throw new Error(`${m} contiene già il gruppo ${g.id}`);
    }
    for (const o of s.groups) if (o !== g) o.members = o.members.filter((m) => !list.includes(m));
    g.members = list;
    cleanGroups(s);
  }
  return g;
}

/** Deletes a node (with its links), a link, or a group (its members stay, in the group it was in). */
export function deleteItem(s, id) {
  const li = s.links.findIndex((l) => l.id === id);
  if (li >= 0) return { kind: "link", item: s.links.splice(li, 1)[0] };
  const ni = s.nodes.findIndex((n) => n.id === id);
  if (ni >= 0) {
    const item = s.nodes.splice(ni, 1)[0];
    s.links = s.links.filter((l) => l.from !== id && l.to !== id);
    for (const g of s.groups) g.members = g.members.filter((m) => m !== id);
    pruneGroups(s);
    return { kind: "node", item };
  }
  const gi = s.groups.findIndex((g) => g.id === id);
  if (gi < 0) throw new Error(`elemento inesistente: ${id}`);
  const item = s.groups.splice(gi, 1)[0];
  const parent = parentOf(s, id);
  if (parent) parent.members.splice(parent.members.indexOf(id), 1, ...item.members);
  s.links = s.links.filter((l) => l.from !== id && l.to !== id);
  return { kind: "group", item };
}

/**
 * Deletes a group with everything in it: its objects and the groups inside it, with their links.
 * The number of objects gone.
 */
export function deleteGroupAll(s, id) {
  if (!findGroup(s, id)) throw new Error(`gruppo inesistente: ${id}`);
  const gone = descendants(s, id).add(id);
  const n = s.nodes.filter((x) => gone.has(x.id)).length;
  s.nodes = s.nodes.filter((x) => !gone.has(x.id));
  s.groups = s.groups.filter((g) => !gone.has(g.id));
  s.links = s.links.filter((l) => !gone.has(l.from) && !gone.has(l.to));
  for (const g of s.groups) g.members = g.members.filter((m) => !gone.has(m));
  pruneGroups(s);
  return n;
}

/** Groups left empty go, with their links. */
function pruneGroups(s) {
  const before = new Set(s.groups.map((g) => g.id));
  cleanGroups(s);
  const now = new Set(s.groups.map((g) => g.id));
  const gone = [...before].filter((g) => !now.has(g));
  if (gone.length) s.links = s.links.filter((l) => !gone.includes(l.from) && !gone.includes(l.to));
}

/** Moves a node, or a group with everything in it (cells). */
export function moveItem(s, id, dx, dy) {
  const n = findNode(s, id);
  const list = n ? [n] : findGroup(s, id) ? [...descendants(s, id)].map((m) => findNode(s, m)).filter(Boolean) : null;
  if (!list) throw new Error(`oggetto o gruppo inesistente: ${id}`);
  for (const x of list) {
    x.x = int(x.x + dx, "x");
    x.y = int(x.y + dy, "y");
  }
  return list.length;
}

/** Is the box (cells) wholly inside the area? */
export const inside = (a, b) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

/** The nodes and groups wholly inside an area. */
export function itemsIn(s, area) {
  return {
    nodes: s.nodes.filter((n) => inside(area, n)),
    groups: s.groups.filter((g) => {
      const r = groupRect(s, g.id);
      return r && inside(area, r);
    }),
  };
}

/** The objects wholly inside an area move by (dx, dy) cells (their groups follow them). */
export function moveArea(s, area, dx, dy) {
  const { nodes } = itemsIn(s, area);
  for (const n of nodes) {
    n.x += dx;
    n.y += dy;
  }
  return nodes.length;
}

/**
 * Deletes the objects wholly inside an area (with their links); the groups left empty go with them
 * (and their links). Returns the number of objects deleted.
 */
export function deleteArea(s, area) {
  const gone = new Set(itemsIn(s, area).nodes.map((n) => n.id));
  if (!gone.size) return 0;
  s.nodes = s.nodes.filter((n) => !gone.has(n.id));
  s.links = s.links.filter((l) => !gone.has(l.from) && !gone.has(l.to));
  for (const g of s.groups) g.members = g.members.filter((m) => !gone.has(m));
  pruneGroups(s);
  return gone.size;
}

/**
 * A copy, (dx, dy) cells away, of the objects wholly inside an area, of the groups wholly inside it
 * and of the links between the elements copied. Returns the ids of the new elements.
 */
export function copyArea(s, area, dx, dy) {
  const { nodes, groups } = itemsIn(s, area);
  const ids = everyId(s);
  const map = new Map();
  const fresh = (old, prefix) => {
    const id = nextId(ids, prefix);
    ids.add(id);
    map.set(old, id);
    return id;
  };
  const made = [];
  for (const n of nodes) {
    const c = { ...structuredClone(n), id: fresh(n.id, "node"), x: n.x + dx, y: n.y + dy };
    s.nodes.push(c);
    made.push(c.id);
  }
  for (const g of groups) fresh(g.id, "group");
  for (const g of groups) {
    const members = g.members.map((m) => map.get(m)).filter(Boolean);
    if (!members.length) continue;
    s.groups.push({ ...structuredClone(g), id: map.get(g.id), members });
    made.push(map.get(g.id));
  }
  for (const l of [...s.links]) {
    if (!map.has(l.from) || !map.has(l.to)) continue;
    const c = { ...structuredClone(l), id: nextId(ids, "link"), from: map.get(l.from), to: map.get(l.to) };
    ids.add(c.id);
    s.links.push(c);
    made.push(c.id);
  }
  cleanGroups(s);
  return made;
}

// ------------------------------------------------------------------ MCP edits

export const OPS_HELP = `Schema architecture (nei file tipo software: architettura di un'applicazione). Coordinate intere: x verso destra, y verso il basso. Un oggetto (node) è un riquadro agganciato alla griglia: angolo in alto a sinistra sulla cella (x, y), largo w celle (default ${NODE_W}, minimo ${MIN_W}), alto quanto il testo; ha un'icona facoltativa a sinistra e il testo a destra.
Tipi (kind) — servizi: ${SERVICES.map((k) => `${k[0]} (${k[1]})`).join(", ")}; parti dell'applicativo: ${APPLICATION.map((k) => `${k[0]} (${k[1]})`).join(", ")}. Il tipo dà icona, forma e colore di default.
Forme (shape): ${SHAPES.map((x) => `${x} (${SHAPE_NAMES[x]})`).join(", ")}. size = dimensione del carattere in px (${MIN_SIZE}-${MAX_SIZE}, default ${TEXT_SIZE}). icon = nome di un'icona Bootstrap (schemes_icons) o null.
Legenda: ogni combinazione di colore + size + icona + forma è una voce (service-N per i servizi e application-N per le parti dell'applicativo di default, con descrizione modificabile); cambiando la voce cambiano tutti i suoi oggetti.
- {op:"node", kind?, x, y, text?, w?, shape?, color?, size?, icon?, entry?, id?} crea un oggetto (id automatico node-N; entry = etichetta di una voce di legenda da cui prendere l'aspetto)
- {op:"link", from, to, label?, start?, end?, color?, badge?, dash?, id?} collega due oggetti o gruppi (id automatico link-N); start/end = freccia a quel capo (default solo end); label = descrizione mostrata al centro del link; badge true = la descrizione dentro un badge del colore del link; ${DASH_HELP}; colore di default ${LINK_COLOR}
- {op:"group", members:[id…] | area:{x,y,w,h}, name?, color?, padding?, id?} rettangolo intorno a oggetti (o altri gruppi) che li segue quando si spostano (id automatico group-N; area = gli oggetti e i gruppi interamente dentro; padding in celle 0-${MAX_PADDING}, default ${GROUP_PADDING}; un elemento sta in un solo gruppo)
- {op:"set", id, …} cambia un oggetto (x, y, w, text, kind, shape, color, size, icon), un link (from, to, label, start, end, color, badge, dash) o un gruppo (name, color, padding, members)
- docs (in node, link, group e set): [{label?, file}] collegamenti ad altri documenti, schemi della cartella del progetto (percorso da lì; label di default = nome del file); la lista sostituisce quella che c'era, [] o null li toglie
- {op:"move", id, dx, dy} sposta un oggetto o un gruppo con tutto il contenuto · {op:"delete", id} elimina un oggetto (con i suoi link), un link o un gruppo (gli oggetti restano; con contents:true se ne vanno anche loro e i gruppi dentro)
- {op:"delete_area", area:{x,y,w,h}} elimina tutti gli oggetti interamente dentro l'area (con i loro link; i gruppi rimasti vuoti se ne vanno)
- {op:"entry", entry, label?, color?, size?, icon?, shape?} cambia una voce della legenda (entry = la sua etichetta, es. "service-2") e tutti i suoi oggetti · {op:"remove_entry", entry} elimina la voce e tutti i suoi oggetti
- {op:"description", text, append?} testo della scheda Description · {op:"clear"} svuota lo schema (tiene la descrizione)`;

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
  if (icon === undefined) return undefined;
  const i = iconOf(icon);
  if (i && !iconExists(i)) throw new Error(`icona inesistente: ${i} (cerca con schemes_icons)`);
  return i;
}

function applyOp(s, op, iconExists) {
  if (!isObj(op)) throw new Error("ogni op è un oggetto");
  switch (op.op) {
    case "node":
    case "object": {
      const n = addNode(s, { ...op, icon: checkIcon(op.icon, iconExists) });
      return `creato ${n.id} (${n.kind}, ${n.shape}) x=${n.x} y=${n.y} largo ${n.w} — voce ${entryOf(s, n).label}`;
    }
    case "link":
    case "connect": {
      const l = addLink(s, { ...op, from: String(op.from ?? ""), to: String(op.to ?? "") });
      return `${l.id}: ${itemName(s, l.from)} ${l.start ? "<" : ""}—${l.end ? ">" : ""} ${itemName(s, l.to)}${l.label ? ` "${l.label}"` : ""}`;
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
      if (findNode(s, id)) setNode(s, id, { ...op, icon: checkIcon(op.icon, iconExists) });
      else if (findLink(s, id)) setLink(s, id, op);
      else if (findGroup(s, id)) setGroup(s, id, op);
      else throw new Error(`elemento inesistente: ${id}`);
      return `modificato ${id}`;
    }
    case "move": {
      const n = moveItem(s, String(op.id ?? ""), int(op.dx ?? 0, "dx"), int(op.dy ?? 0, "dy"));
      return `spostato ${op.id} (${n} oggetti)`;
    }
    case "delete": {
      const id = String(op.id ?? "");
      if (op.contents === true && findGroup(s, id)) return `eliminato ${id} con ${deleteGroupAll(s, id)} oggetti`;
      const r = deleteItem(s, id);
      return `eliminato ${r.item.id}`;
    }
    case "delete_area": {
      const a = isObj(op.area) ? op.area : {};
      const n = deleteArea(s, { x: int(a.x, "area.x"), y: int(a.y, "area.y"), w: int(a.w, "area.w"), h: int(a.h, "area.h") });
      return `eliminati ${n} oggetti`;
    }
    case "entry": {
      const e = findEntry(s, op.entry);
      if (!e) throw new Error(`voce non in legenda: ${op.entry}`);
      const n = editEntry(s, e, { ...op, icon: checkIcon(op.icon, iconExists) });
      return `voce ${e.label} aggiornata (${n} oggetti)`;
    }
    case "remove_entry": {
      const n = removeEntry(s, String(op.entry ?? ""));
      return `voce eliminata con ${n} oggetti`;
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

/**
 * The elements a group made on an area holds: the groups wholly inside it that are in no other group
 * inside it, and the objects wholly inside it that are in none of those groups.
 */
export function topLevelIn(s, area) {
  const { nodes, groups } = itemsIn(s, area);
  const inner = new Set(groups.flatMap((g) => [...descendants(s, g.id)]));
  return [...groups.filter((g) => !inner.has(g.id)).map((g) => g.id), ...nodes.filter((n) => !inner.has(n.id)).map((n) => n.id)];
}

// ------------------------------------------------------------------ text for the AI chat

/** Bounds (in cells) of the nodes and groups, or null when there are none. */
export function bounds(s) {
  const boxes = [...s.nodes, ...s.groups.map((g) => groupRect(s, g.id)).filter(Boolean)];
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x));
  // a group's name sits above its rectangle
  const y0 = Math.min(...boxes.map((b) => b.y)) - (s.groups.length ? 1 : 0);
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const docsLine = (docs) => `      documenti collegati (aprili con schemes_open): ${docs.map((d) => `"${d.label}" ${d.file}`).join(", ")}`;

/** A readable description: legend, objects with their links, groups, description. */
export function describe(s) {
  const lines = [];
  const b = bounds(s);
  lines.push(b ? `${s.nodes.length} oggetti, ${s.links.length} link e ${s.groups.length} gruppi, area usata ${b.w}×${b.h} celle dalla cella (${b.x}, ${b.y}).` : "Nessun oggetto.");
  lines.push("Coordinate: x verso destra, y verso il basso. Un oggetto ha l'angolo in alto a sinistra sulla cella (x, y), è largo w celle e alto h; icona a sinistra, testo a destra.");
  if (s.legend.length) {
    lines.push("", "LEGENDA (aspetto degli oggetti: colore, carattere, icona, forma):");
    for (const e of s.legend) lines.push(`  "${e.label}" — ${e.color}, ${e.size}px, icona ${e.icon ?? "nessuna"}, forma ${e.shape} (${SHAPE_NAMES[e.shape]}) — ${usesOf(s, e).length} oggetti`);
  }
  if (s.nodes.length) {
    lines.push("", "OGGETTI (in ordine di posizione, dall'alto a sinistra):");
    for (const n of [...s.nodes].sort((a, c) => a.y - c.y || a.x - c.x)) {
      const g = parentOf(s, n.id);
      lines.push(`  ${n.id} ${n.kind} (${KIND_NAMES[n.kind]}) ${JSON.stringify(n.text)} — voce "${entryOf(s, n)?.label}", x=${n.x} y=${n.y} largo ${n.w} alto ${n.h}${g ? `, nel gruppo ${g.id} "${g.name}"` : ""}`);
      if (n.docs) lines.push(docsLine(n.docs));
      for (const l of s.links.filter((x) => x.from === n.id || x.to === n.id)) {
        const out = l.from === n.id;
        const other = out ? l.to : l.from;
        const arrow = out ? (l.end ? "→" : l.start ? "←" : "—") : (l.start ? "→" : l.end ? "←" : "—");
        lines.push(`      ${arrow} ${other} ${itemName(s, other)}${l.label ? ` "${l.label}"` : ""} (${l.id})`);
      }
    }
  }
  if (s.groups.length) {
    lines.push("", "GRUPPI (rettangoli intorno agli oggetti):");
    for (const g of s.groups) {
      const r = groupRect(s, g.id);
      const p = parentOf(s, g.id);
      lines.push(`  ${g.id} "${g.name}" colore ${g.color}, padding ${g.padding}, rettangolo x=${r.x} y=${r.y} ${r.w}×${r.h}${p ? `, dentro ${p.id} "${p.name}"` : ""}: ${g.members.map((m) => `${m} ${itemName(s, m)}`).join(", ")}`);
      if (g.docs) lines.push(docsLine(g.docs));
      for (const l of s.links.filter((x) => x.from === g.id || x.to === g.id)) {
        const other = l.from === g.id ? l.to : l.from;
        lines.push(`      link ${l.id} con ${other} ${itemName(s, other)}${l.label ? ` "${l.label}"` : ""}`);
      }
    }
  }
  if (s.links.length) {
    lines.push("", "LINK:");
    for (const l of s.links) {
      lines.push(`  ${l.id}: ${l.from} ${itemName(s, l.from)} ${l.start ? "<" : ""}—${l.end ? ">" : ""} ${l.to} ${itemName(s, l.to)}${l.label ? ` — "${l.label}"${l.badge ? " (in un badge)" : ""}` : ""}, colore ${l.color}${dashText(l.dash)}`);
      if (l.docs) lines.push(docsLine(l.docs));
    }
  }
  lines.push("", s.description.trim() ? `DESCRIZIONE:\n${s.description.trim()}` : "DESCRIZIONE: (vuota)");
  return lines.join("\n");
}
