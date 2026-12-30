// The grid scheme's canvas: infinite grid, zoom 8-128 px per cell, the tools (color, icon,
// rectangle, line, text), editing with handles, and the image for the AI chat.
import { fitCells, percentZoom } from "../../fitview.js";
import { bi, iconCursor, iconImage, iconsReady, onIconLoaded } from "../../icons.js";
import { inkOn, newImage } from "../../image.js";
import { deleteHandle } from "../../select.js";
import { dashPattern } from "../../linestyle.js";
import { colorField, lineStyleField } from "../../pickers.js";
import { el, fill, mod, toast } from "../../util.js";
import { addLayer, addLine, addRect, addText, areaHolds, bounds, boxCells, copyArea, deleteArea, deleteItem, deleteLayer, find, findLayer, index, layerContents, layerEmpty, layerList, layerOfItem, moveAreaToLayer, moveLayer, renameLayer, setItem, key, LINE_COLOR, moveArea, paint, cornerPoint, CORNERS, RECT_COLOR, segmentCells, TEXT_MIN_W, TEXT_W } from "./model.js";

export const MIN_CELL = 8;
export const MAX_CELL = 128;
const BG = "#15191c";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Black or white, whichever reads better on `hex`. */
export function contrast(hex) {
  if (!hex) return "#e9edf0";
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#14181b" : "#f4f6f7";
}

const lineWidth = (cell) => clamp(Math.round(cell / 14), 2, 5);

// text boxes: sizes in px at a 32 px cell; the text scales with the zoom like everything else, so a
// box keeps its size in cells (the h of the file) at any zoom
const T_FONT = 12;
const T_LINE = 16;
const T_PADX = 6;
const T_PADY = 4;
const T_FAMILY = 'system-ui, "Segoe UI", sans-serif';
const T_INK = "#ffffff"; // the text is always white: the color of a text box is for its border and its arrows
const REF = 32;

let measurer;
const measured = new Map();
/** The lines a text wraps into in a box `w` cells wide, and the rows (cells) the box needs: the same at any zoom. */
export function measureText(text, w, cell = REF) {
  const k = `${w}|${cell}|${text}`;
  let m = measured.get(k);
  if (m) return m;
  if (!measurer) {
    measurer = el("textarea", { class: "text-measure", rows: "1", tabindex: "-1", "aria-hidden": "true" });
    Object.assign(measurer.style, { fontSize: `${T_FONT}px`, lineHeight: `${T_LINE}px`, fontFamily: T_FAMILY });
    document.body.append(measurer);
  }
  measurer.style.width = `${Math.max(10, w * cell - 2 * T_PADX)}px`;
  measurer.value = text || " ";
  const lines = Math.max(1, Math.round(measurer.scrollHeight / T_LINE));
  m = { lines, rows: Math.max(1, Math.ceil((lines * T_LINE + 2 * T_PADY) / cell)) };
  if (measured.size > 2000) measured.clear();
  measured.set(k, m);
  return m;
}

/** The rows a text needs at the 32 px reference cell: the `h` written in the file, for the AI chat. */
export const measureRows = (text, w) => measureText(text, w, REF).rows;

/** The text of a box wrapped like the textarea does, for images drawn on a canvas. */
function wrapText(ctx, text, width) {
  const out = [];
  for (const para of String(text ?? "").split("\n")) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (line && ctx.measureText(next).width > width) {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else line = next;
    }
    out.push(line);
  }
  return out;
}
const sizeText = (o) => (o.w !== undefined ? `${o.w}×${o.h}` : `${Math.abs(o.x2 - o.x1) + Math.abs(o.y2 - o.y1)}`);

/**
 * Draws the scheme. view = { ox, oy, cell } (screen = cell coordinate × cell + offset).
 * opts: labels (names and sizes on the canvas, for images), preview, highlight, editing, hoverCell, tool;
 * clear (an exported image: no background, no grid lines), ink(color) (the colors drawn on the page).
 * layers: the layers to draw, bottom to top, [{ data, idx, faded?, texts? }] (default `schema` alone with
 * `idx`): a faded one (and all those above it) is drawn at 50% through `offscreen` (a canvas as large
 * as the page's), texts: its texts drawn on the canvas (the editor's own are text boxes on the page).
 */
export function drawScene(ctx, schema, idx, view, W, H, opts = {}) {
  const { ox, oy, cell } = view;
  const ink = opts.ink ?? ((c) => c);
  const layers = opts.layers ?? [{ data: schema, idx }];
  if (!opts.clear) {
    ctx.fillStyle = opts.background ?? BG;
    ctx.fillRect(0, 0, W, H);
  }
  const cx0 = Math.floor(-ox / cell) - 1;
  const cy0 = Math.floor(-oy / cell) - 1;
  const cx1 = Math.ceil((W - ox) / cell) + 1;
  const cy1 = Math.ceil((H - oy) / cell) + 1;
  const visible = (x, y) => x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1;

  // grid lines (never in an exported image); over the colored cells of every layer too
  const gridLines = (c) => {
    if (opts.clear) return;
    c.lineWidth = 1;
    for (let x = cx0; x <= cx1; x++) {
      c.strokeStyle = x === 0 ? "rgba(255,255,255,.28)" : x % 10 === 0 ? "rgba(255,255,255,.14)" : "rgba(255,255,255,.07)";
      const sx = Math.round(x * cell + ox) + 0.5;
      c.beginPath();
      c.moveTo(sx, 0);
      c.lineTo(sx, H);
      c.stroke();
    }
    for (let y = cy0; y <= cy1; y++) {
      c.strokeStyle = y === 0 ? "rgba(255,255,255,.28)" : y % 10 === 0 ? "rgba(255,255,255,.14)" : "rgba(255,255,255,.07)";
      const sy = Math.round(y * cell + oy) + 0.5;
      c.beginPath();
      c.moveTo(0, sy);
      c.lineTo(W, sy);
      c.stroke();
    }
  };
  gridLines(ctx);

  const isz = Math.round(cell * 0.62);
  // the color under a cell of layer `i`: its own, or the one of the nearest layer below (for the icon's ink)
  const colorUnder = (i, k) => {
    for (let j = i; j >= 0; j--) {
      const c = layers[j].idx.color.get(k);
      if (c) return c;
    }
    return undefined;
  };
  const drawIcon = (c, name, x, y, alpha = 1, under = idx?.color.get(key(x, y))) => {
    const img = iconImage(name, contrast(under));
    if (!img) return;
    const a = c.globalAlpha;
    c.globalAlpha = a * alpha;
    c.drawImage(img, x * cell + ox + (cell - isz) / 2, y * cell + oy + (cell - isz) / 2, isz, isz);
    c.globalAlpha = a;
  };

  const lw = lineWidth(cell);
  const strokeItem = (c, o, kind, emphasis) => {
    c.strokeStyle = ink(o.color);
    c.lineWidth = emphasis ? lw + 2 : lw;
    // a dashed line: its dashes in proportion to the line, without the square ends that would fill them
    c.lineCap = o.dash ? "butt" : "square";
    c.setLineDash(dashPattern(o.dash, lw));
    if (emphasis) {
      c.shadowColor = o.color;
      c.shadowBlur = 10;
    }
    c.beginPath();
    if (kind === "rect") c.rect(o.x * cell + ox, o.y * cell + oy, o.w * cell, o.h * cell);
    else {
      c.moveTo(o.x1 * cell + ox, o.y1 * cell + oy);
      c.lineTo(o.x2 * cell + ox, o.y2 * cell + oy);
    }
    c.stroke();
    c.setLineDash([]);
    c.shadowBlur = 0;
  };
  // highlight: one id, or a Set of ids (a legend entry that groups several rects / lines)
  const hl = (id) => (opts.highlight instanceof Set ? opts.highlight.has(id) : opts.highlight === id) || opts.editing === id;
  // the height of a text box at this zoom
  const th = (t) => measureText(t.text, t.w).rows;
  const k = cell / REF; // text sizes follow the zoom

  /** One layer: its cells (with the grid over them), the arrows of its texts, icons, rects, lines and texts. */
  const drawLayer = (c, i) => {
    const L = layers[i];
    const s = L.data;
    const colored = [];
    for (const [kk, color] of L.idx.color) {
      const [x, y] = kk.split(",").map(Number);
      if (!visible(x, y)) continue;
      c.fillStyle = color;
      c.fillRect(x * cell + ox, y * cell + oy, cell, cell);
      colored.push([x, y]);
    }
    // a layer above the first covers the grid with its cells: it comes back over them
    if (i > 0 && colored.length && !opts.clear) {
      c.save();
      c.beginPath();
      for (const [x, y] of colored) c.rect(x * cell + ox, y * cell + oy, cell, cell);
      c.clip();
      gridLines(c);
      c.restore();
    }
    // the arrows of the texts, over the cell colors and under the icons: from a corner of the box to
    // the center of a cell, ending in a dot
    for (const t of s.texts ?? []) {
      for (const ptr of t.pointers ?? []) {
        const [ax, ay] = cornerPoint(t, ptr.corner, th(t));
        const bx = (ptr.x + 0.5) * cell + ox;
        const by = (ptr.y + 0.5) * cell + oy;
        c.strokeStyle = ink(t.color);
        c.lineWidth = Math.max(1.5, lineWidth(cell) * 0.6);
        c.beginPath();
        c.moveTo(ax * cell + ox, ay * cell + oy);
        c.lineTo(bx, by);
        c.stroke();
        c.fillStyle = ink(t.color);
        c.beginPath();
        c.arc(bx, by, Math.max(3, cell * 0.12), 0, Math.PI * 2);
        c.fill();
      }
    }
    for (const [kk, name] of L.idx.icon) {
      const [x, y] = kk.split(",").map(Number);
      if (visible(x, y)) drawIcon(c, name, x, y, 1, colorUnder(i, kk));
    }
    for (const r of s.rects) strokeItem(c, r, "rect", hl(r.id));
    for (const l of s.lines) strokeItem(c, l, "line", hl(l.id));
    for (const t of s.texts ?? []) {
      // a text box hides the grid under it, so the text reads well (an export: black text on white)
      c.fillStyle = opts.print ? "#ffffff" : opts.background ?? BG;
      c.fillRect(t.x * cell + ox, t.y * cell + oy, t.w * cell, th(t) * cell);
      strokeItem(c, { ...t, h: th(t) }, "rect", hl(t.id));
    }
    // texts drawn on the canvas: in images, and in the editor those of the other layers
    if (opts.labels || L.texts) {
      for (const t of s.texts ?? []) {
        c.font = `${T_FONT * k}px ${T_FAMILY}`;
        c.textAlign = "left";
        c.textBaseline = "middle";
        c.fillStyle = opts.print ? "#000000" : T_INK;
        const rows = wrapText(c, t.text, t.w * cell - 2 * T_PADX * k);
        rows.forEach((row, n) => c.fillText(row, t.x * cell + ox + T_PADX * k, t.y * cell + oy + (T_PADY + T_LINE * (n + 0.5)) * k));
      }
    }
  };
  const fadeAt = layers.findIndex((l) => l.faded);
  const solid = fadeAt < 0 ? layers.length : fadeAt;
  for (let i = 0; i < solid; i++) drawLayer(ctx, i);
  if (fadeAt >= 0) {
    // the layers above the selected one, together at 50% (one over the other as in the scheme)
    const oc = opts.offscreen;
    if (oc) {
      const o = oc.getContext("2d");
      o.setTransform(1, 0, 0, 1, 0, 0);
      o.clearRect(0, 0, oc.width, oc.height);
      o.setTransform(ctx.getTransform());
      for (let i = fadeAt; i < layers.length; i++) drawLayer(o, i);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 0.5;
      ctx.drawImage(oc, 0, 0);
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalAlpha = 0.5;
      for (let i = fadeAt; i < layers.length; i++) drawLayer(ctx, i);
      ctx.restore();
    }
  }

  // with a tool, the row and the column of the cell under the pointer are a bit lighter (to align things)
  if (opts.crossCell) {
    const [x, y] = opts.crossCell;
    ctx.fillStyle = "rgba(255,255,255,.06)";
    ctx.fillRect(x * cell + ox, 0, cell, H);
    ctx.fillRect(0, y * cell + oy, W, cell);
  }

  // preview of a shape being painted (ctrl / shift)
  const p = opts.preview;
  if (p?.cells) {
    for (const [x, y] of p.cells) {
      if (!visible(x, y)) continue;
      if (p.erase) {
        ctx.fillStyle = "rgba(217,72,59,.45)";
        ctx.fillRect(x * cell + ox, y * cell + oy, cell, cell);
      } else if (p.kind === "color") {
        ctx.globalAlpha = 0.65;
        ctx.fillStyle = p.value;
        ctx.fillRect(x * cell + ox, y * cell + oy, cell, cell);
        ctx.globalAlpha = 1;
      } else drawIcon(ctx, p.value, x, y, 0.6);
    }
  }
  if (opts.hoverBox) {
    const b = opts.hoverBox;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(b.x * cell + ox, b.y * cell + oy, b.w * cell, b.h * cell);
    ctx.restore();
  }
  if (p?.rect) strokeItem(ctx, p.rect, "rect", false);
  // the select tool's area: white, dashed
  const area = p?.sel ?? opts.selection;
  if (area) {
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.strokeRect(area.x * cell + ox, area.y * cell + oy, area.w * cell, area.h * cell);
    ctx.restore();
  }
  if (p?.line) strokeItem(ctx, p.line, "line", false);
  if (opts.editing) {
    const f = find(schema, opts.editing);
    if (f) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      const h = f.kind === "text" ? th(f.item) : f.item.h;
      if (f.kind !== "line") ctx.strokeRect(f.item.x * cell + ox - lw - 2, f.item.y * cell + oy - lw - 2, f.item.w * cell + 2 * lw + 4, h * cell + 2 * lw + 4);
      ctx.restore();
    }
  }

  // hover: the cell under the pointer, or the grid crossing a rect / line starts from
  if (opts.hoverCell && !p) {
    const [x, y] = opts.hoverCell;
    ctx.strokeStyle = opts.eraser ? "#ff5a4e" : opts.tool === "color" ? opts.toolValue : "#ffffff";
    ctx.lineWidth = 2;
    ctx.strokeRect(x * cell + ox + 1, y * cell + oy + 1, cell - 2, cell - 2);
  }
  if (opts.hoverPoint) {
    const [x, y] = opts.hoverPoint;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x * cell + ox, y * cell + oy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // names and sizes of rects and lines drawn on the canvas (images; an export can leave them out)
  if (opts.labels && opts.names !== false) {
    ctx.font = `600 ${clamp(Math.round(cell * 0.32), 10, 14)}px system-ui, "Segoe UI", sans-serif`;
    ctx.textBaseline = "bottom";
    const label = (text, x, y, color, align = "left") => {
      ctx.textAlign = align;
      ctx.fillStyle = "rgba(0,0,0,.65)";
      const w = ctx.measureText(text).width;
      const bx = align === "left" ? x : align === "center" ? x - w / 2 : x - w;
      ctx.fillRect(bx - 3, y - 15, w + 6, 15);
      ctx.fillStyle = ink(color);
      ctx.fillText(text, x, y - 2);
    };
    for (const { data: s } of layers) {
      for (const r of s.rects) {
        label(r.label || r.id, r.x * cell + ox, r.y * cell + oy - lw, r.color);
        if (opts.sizes !== false) label(sizeText(r), (r.x + r.w / 2) * cell + ox, r.y * cell + oy - lw - 17, "#ffffff", "center");
      }
      for (const l of s.lines) {
        const mx = ((l.x1 + l.x2) / 2) * cell + ox;
        const my = ((l.y1 + l.y2) / 2) * cell + oy;
        label(opts.sizes !== false ? `${l.label || l.id} · ${sizeText(l)}` : l.label || l.id, mx, my - lw, l.color, "center");
      }
    }
  }
}

/**
 * The layers an image or the editor draws: all, only `layer` (mode "selected"), or (mode "topdown") those above it faded.
 * hidden: ids of the layers left out (mode "selected" shows its layer all the same).
 */
export function sceneLayers(schema, { layer, mode = "all", hidden, idxOf = index } = {}) {
  const list = layerList(schema);
  const at = Math.max(0, list.findIndex((l) => l.id === layer));
  const shown = mode === "selected" ? [list[at]] : list.filter((l) => !hidden?.has(l.id));
  return shown.map((l) => ({ id: l.id, data: l.data, idx: idxOf(l.data), faded: mode === "topdown" && list.indexOf(l) > at }));
}

/**
 * The text of the icon seen in a cell: its description in the legend, or its name when it has none; null
 * with no icon in sight. layers: those drawn (sceneLayers); a color or a text box of a layer hides the
 * icons below it, unless the layer is faded.
 */
export function iconTextAt(layers, x, y) {
  const k = key(x, y);
  for (const { data, idx, faded } of [...layers].reverse()) {
    const boxed = !faded && (data.texts ?? []).some((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h);
    if (boxed) return null;
    const name = idx.icon.get(k);
    if (name) return data.icons.find((e) => e.icon === name)?.label.trim() || name;
    if (!faded && idx.color.has(k)) return null;
  }
  return null;
}

/**
 * The scheme as an image, with one cell of margin. For the AI chat (no `cell`): a PNG on the editor's dark
 * grid, the cell size fitting the image, with coordinates on the edges and the sizes of rects and lines.
 * Export (`cell` px per cell): PNG or SVG (`format`) on a transparent, white or black `background`,
 * without the grid: just the scheme and its texts, with the names of rects and lines only if `names`.
 * `layer`: only that layer (id, name or number from the bottom); default all of them, one over the other.
 */
export async function renderImage(schema, { cell: fixed, names = false, format = "png", background = "transparent", layer } = {}) {
  let layers = sceneLayers(schema);
  if (layer !== undefined && layer !== null && layer !== "") {
    const l = findLayer(schema, layer);
    if (!l) throw new Error(`layer inesistente: ${layer}`);
    layers = sceneLayers(schema, { layer: l.id, mode: "selected" });
  }
  const pairs = [];
  layers.forEach((L, i) => {
    for (const [k, name] of L.idx.icon) {
      let under;
      for (let j = i; j >= 0 && !under; j--) under = layers[j].idx.color.get(k);
      pairs.push([name, contrast(under)]);
    }
  });
  await iconsReady(pairs);
  const shown = layers.length === 1 ? layers[0].data : schema;
  const b = bounds(shown) ?? { x: 0, y: 0, w: 8, h: 6 };
  const margin = 1;
  const cols = b.w + 2 * margin;
  let rows = b.h + 2 * margin;
  const cell = fixed ?? clamp(Math.floor(2000 / Math.max(cols, rows)), 12, 48);
  // text boxes are as tall as their text needs at this cell size: make room for them
  for (const { data } of layers) {
    for (const t of data.texts ?? []) {
      const bottom = t.y + measureText(t.text, t.w).rows;
      if (bottom > b.y + b.h) b.h = bottom - b.y;
    }
  }
  rows = b.h + 2 * margin;
  const ruler = fixed ? 0 : 22;
  const head = fixed ? 0 : 18;
  const W = cols * cell + ruler;
  const H = rows * cell + ruler + head;
  const img = newImage(W, H, fixed ? { format, background } : { background: BG });
  const ctx = img.ctx;
  const view = { ox: ruler + (margin - b.x) * cell, oy: ruler + head + (margin - b.y) * cell, cell };
  drawScene(ctx, shown, layers[0].idx, view, W, H, fixed
    ? { labels: true, sizes: false, names, print: true, clear: true, ink: (c) => inkOn(c, background), layers }
    : { labels: true, sizes: true, names: true, layers });
  if (fixed) return img.done();
  // rulers with the cell numbers
  ctx.fillStyle = "#0b0f12";
  ctx.fillRect(0, 0, W, ruler + 18);
  ctx.fillRect(0, 0, ruler, H);
  ctx.fillStyle = "#a3adb0";
  ctx.font = "10px ui-monospace, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const step = cell < 18 ? 5 : cell < 26 ? 2 : 1;
  for (let x = b.x - margin; x < b.x + b.w + margin; x++) if (x % step === 0) ctx.fillText(String(x), view.ox + (x + 0.5) * cell, ruler + 9);
  for (let y = b.y - margin; y < b.y + b.h + margin; y++) if (y % step === 0) ctx.fillText(String(y), ruler / 2, view.oy + (y + 0.5) * cell);
  ctx.textAlign = "left";
  ctx.fillText("x →   y ↓", 4, 9);
  return img.done();
}

const RECT_HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export class GridEditor {
  /**
   * stage: the element that holds the canvas. hooks: onCommit(ds) after each finished change,
   * onLive(ds) during a change (legend refresh), onTool() when tool/color/icon change,
   * onSelection(info) for the AI chat, pickColor()/pickIcon() to open the pickers.
   */
  constructor(stage, hooks) {
    this.stage = stage;
    this.hooks = hooks;
    this.canvas = el("canvas", { class: "grid-canvas" });
    this.overlay = el("div", { class: "overlay" });
    this.textLayer = el("div", { class: "texts" });
    this.coords = el("div", { class: "coords" });
    // the layers: buttons (new, delete, how they are shown) over the list, at the bottom left of the canvas
    this.layerPanel = el("div", { class: "layer-panel" });
    this.layerPanel.addEventListener("keydown", (e) => e.stopPropagation());
    this.layerPanel.addEventListener("contextmenu", (e) => e.preventDefault());
    this.upper = document.createElement("canvas"); // the layers above the selected one, faded together (TOP/DOWN)
    this.idxCache = new WeakMap(); // the cells of the layers that are not selected
    this.wheelSum = 0;
    this.iconTip = el("div", { class: "icon-tip", role: "tooltip", hidden: "" }); // the text of the icon under the pointer
    stage.append(this.canvas, this.textLayer, this.overlay, this.iconTip, this.coords, this.layerPanel);
    /** @type {Map<string, {box: HTMLElement, ta: HTMLTextAreaElement, grip: HTMLElement}>} the text boxes on the canvas */
    this.textEls = new Map();
    this.focusText = null; // a text box to focus once it is on the canvas
    this.ctx = this.canvas.getContext("2d");
    this.ds = null;
    this.idx = { color: new Map(), icon: new Map() };
    this.tool = null;
    this.color = "#4da3ff";
    this.icon = "house";
    this.editing = null; // { id, orig }
    this.template = null; // { color, label } of the rect / line the tool draws "like"
    this.selection = null; // the area of the select tool { x, y, w, h } (grid lines), moved with its contents
    this.drag = null;
    this.hover = null; // id of the rect / line under the pointer
    this.highlight = null; // id hovered in the legend
    this.pointer = null; // [sx, sy] in the stage
    this.onCanvas = false; // is the pointer on the grid itself, not on a button or a panel over it?
    this.frame = 0;
    onIconLoaded(() => this.render());
    new ResizeObserver(() => this.render()).observe(stage);
    stage.addEventListener("pointerdown", (e) => this.onDown(e));
    stage.addEventListener("pointermove", (e) => this.onMove(e));
    stage.addEventListener("pointerleave", () => {
      if (!this.drag) {
        this.pointer = null;
        this.hover = null;
        this.render();
        this.reportSelection(); // the pointer left the grid: no cell under the cursor any more
      }
    });
    window.addEventListener("pointermove", (e) => this.drag && this.onDragMove(e));
    window.addEventListener("pointerup", (e) => this.drag && this.onUp(e));
    stage.addEventListener("contextmenu", (e) => e.preventDefault());
    stage.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    // Ctrl (Cmd on a Mac) with no tool: an eraser that clears the cells clicked or dragged over
    this.ctrl = false;
    const ctrlKey = (e) => {
      if (e.key === "Control" || e.key === "Meta") this.setCtrl(mod(e));
    };
    window.addEventListener("keydown", ctrlKey);
    window.addEventListener("keyup", ctrlKey);
    window.addEventListener("blur", () => this.setCtrl(false));
  }

  /** The whole scheme, with all its layers. */
  get root() {
    return this.ds?.doc.schema;
  }

  /** The selected layer { id, name, data }: there is always one (the bottom one when the one chosen is gone). */
  get layer() {
    const root = this.root;
    if (!root) return null;
    const l = findLayer(root, this.ds.layer) ?? layerList(root)[0];
    this.ds.layer = l.id;
    return l;
  }

  /** The selected layer's lists, where the tools draw and what the legend and the AI chat call the schema's. */
  get schema() {
    return this.layer?.data;
  }

  /** How the layers are shown: "all", "selected" or "topdown" (kept per tab in the page, not in the file). */
  get layerMode() {
    return this.ds?.layerMode ?? "all";
  }

  /** The ids of the layers hidden with their eye (kept per tab in the page, not in the file). */
  get hiddenLayers() {
    return (this.ds.hiddenLayers ??= new Set());
  }

  /** Is the selected layer out of sight? (hidden with its eye; SELECTED shows it all the same) Then the tools don't touch it. */
  get layerHidden() {
    return !!this.ds && this.layerMode !== "selected" && this.hiddenLayers.has(this.layer.id);
  }

  /** Shown or hidden: the stage holds one editor per kind of scheme, only one visible. */
  setVisible(on) {
    // the attribute, not the property: an <svg> has no `hidden` property (it would stay on screen)
    for (const e of [this.canvas, this.textLayer, this.overlay, this.coords, this.layerPanel]) e.toggleAttribute("hidden", !on);
    this.iconTip.hidden = true; // the next frame shows it, if the pointer is on an icon
    if (on) {
      this.stage.dataset.tool = this.tool ?? "";
      this.updateCursor();
      this.render();
    }
  }

  setDoc(ds) {
    if (this.drag) this.drag = null;
    // another document: its text boxes are other elements (ids can repeat between documents)
    for (const e of this.textEls.values()) e.box.remove();
    this.textEls.clear();
    this.editing = null;
    this.hover = null;
    this.ds = ds;
    if (ds && !ds.view) {
      const r = this.stage.getBoundingClientRect();
      const b = bounds(ds.doc.schema);
      ds.view = { ox: 64, oy: 96, cell: 32 };
      if (b) this.fit(b, r);
    }
    this.changed();
  }

  /** The document changed from outside (undo, the AI chat, legend). */
  changed() {
    this.idxCache = new WeakMap();
    if (this.ds) {
      this.idx = index(this.schema);
      // texts from the AI chat or from the file carry an estimated height: measure the real one
      let fixed = false;
      for (const l of layerList(this.root)) {
        for (const t of l.data.texts ?? []) {
          const h = measureRows(t.text, t.w);
          if (h !== t.h) {
            t.h = h;
            fixed = true;
          }
        }
      }
      if (fixed) this.hooks.onLive?.(this.ds);
      if (this.editing && !find(this.schema, this.editing.id)) this.editing = null;
    }
    this.renderLayers();
    this.render();
    this.reportSelection();
  }

  // ------------------------------------------------------------ layers

  /**
   * Selects a layer: the tools draw on it from now on. With an area of the select tool holding something,
   * it asks first whether to move what is inside to that layer (`ask` false: it doesn't); either way the
   * area is dropped.
   */
  async selectLayer(id, { ask = true } = {}) {
    if (!this.ds || this.asking || this.drag || id === this.layer.id || !findLayer(this.root, id)) return;
    const ds = this.ds;
    const from = this.layer;
    if (this.editing) this.finishEdit(true);
    if (this.textLayer.contains(document.activeElement)) document.activeElement.blur();
    let moved = false;
    const sel = this.selection;
    if (sel && ask && areaHolds(from.data, sel)) {
      const to = findLayer(this.root, id);
      this.asking = true;
      let ok;
      try {
        ok = await this.hooks.modal({
          title: `Move the selection to “${to.name}”?`,
          body: [el("p", {}, `What is inside the area leaves “${from.name}” for “${to.name}”, in the same place. Either way the selection is dropped.`)],
          ok: "Move",
          cancel: "Don't move",
        });
      } finally {
        this.asking = false;
      }
      if (this.ds !== ds || !findLayer(this.root, id) || !findLayer(this.root, from.id)) return;
      if (ok) moved = !!moveAreaToLayer(this.root, sel, from.id, id);
    }
    // the area goes (and the select tool, when the drag from the background turned it on)
    this.selection = null;
    if (this.autoTool && this.tool === "select") this.setTool(null);
    ds.layer = id;
    this.hover = null;
    this.idx = index(this.schema);
    if (moved) this.commit();
    else this.renderLayers();
    this.render();
    this.hooks.onTool?.();
    this.reportSelection();
  }

  /** The layer above (+1) or below (-1) the selected one (Ctrl + wheel). */
  stepLayer(step) {
    const list = layerList(this.root);
    const at = list.findIndex((l) => l.id === this.layer.id);
    const next = list[clamp(at + step, 0, list.length - 1)];
    if (next) this.selectLayer(next.id);
  }

  setLayerMode(mode) {
    if (!this.ds) return;
    this.ds.layerMode = mode;
    this.dropHidden();
    this.renderLayers();
    this.render();
  }

  /** Shows a hidden layer or hides a shown one (the eye on its row). */
  toggleLayer(id) {
    if (!this.ds || this.drag) return;
    const hidden = this.hiddenLayers;
    if (!hidden.delete(id)) hidden.add(id);
    this.dropHidden();
    this.renderLayers();
    this.render();
  }

  /** The selected layer went out of sight: the edit in progress ends (its changes stay), the area goes. */
  dropHidden() {
    if (!this.layerHidden) return;
    if (this.editing) this.finishEdit(true);
    if (this.textLayer.contains(document.activeElement)) document.activeElement.blur();
    this.selection = null;
    if (this.autoTool && this.tool === "select") this.setTool(null);
    this.hover = null;
    this.hooks.onTool?.();
  }

  /** A new empty layer above the selected one, then selected (as any other: a selection may move to it). */
  async newLayer() {
    if (!this.ds || this.asking || this.drag) return;
    if (this.editing) this.finishEdit(true);
    let l;
    try {
      l = addLayer(this.root, { above: this.layer.id });
    } catch (e) {
      return toast(e.message, true);
    }
    this.commit();
    await this.selectLayer(l.id);
  }

  /** Deletes the selected layer (never the last one), after a confirmation when something is on it. */
  async removeLayer() {
    const ds = this.ds;
    if (!ds || layerList(this.root).length < 2) return;
    const l = this.layer;
    if (!layerEmpty(l.data)) {
      const c = layerContents(l.data);
      const what = [c.cells ? (c.cells === 1 ? "1 cell" : `${c.cells} cells`) : "", c.items ? (c.items === 1 ? "1 rectangle, line or text" : `${c.items} rectangles, lines or texts`) : ""].filter(Boolean).join(" and ");
      const ok = await this.hooks.confirm(`Delete the layer “${l.name}”?`, `${what[0].toUpperCase()}${what.slice(1)} on it ${c.cells + c.items === 1 ? "goes" : "go"} with it.`, "Delete");
      if (!ok || this.ds !== ds || !findLayer(this.root, l.id)) return;
    }
    const list = layerList(this.root);
    const at = list.findIndex((x) => x.id === l.id);
    if (this.editing) this.editing = null;
    this.selection = null;
    if (this.autoTool && this.tool === "select") this.setTool(null);
    deleteLayer(this.root, l.id);
    // the one below is selected (the one above, when it was the bottom one)
    ds.layer = (list[at - 1] ?? list[at + 1]).id;
    this.hover = null;
    this.idx = index(this.schema);
    this.commit();
    this.reportSelection();
  }

  renameLayer(id, name) {
    if (!this.ds || !name.trim() || findLayer(this.root, id)?.name === name.trim()) return this.renderLayers();
    renameLayer(this.root, id, name);
    this.commit();
  }

  moveLayer(id, to) {
    if (!this.ds) return;
    moveLayer(this.root, id, to);
    this.commit();
  }

  /** The layer panel: new, delete and the way they are shown (ALL, SELECTED, TOP/DOWN), over the list (top layer first). */
  renderLayers() {
    const p = this.layerPanel;
    if (!this.ds) {
      fill(p);
      this.coords.style.bottom = "";
      return;
    }
    if (p.querySelector("input:focus")) return; // a name being typed
    const list = layerList(this.root);
    const sel = this.layer.id;
    const mode = this.layerMode;
    const hidden = this.hiddenLayers;
    for (const id of hidden) if (!list.some((l) => l.id === id)) hidden.delete(id); // deleted: a new layer may take its id
    this.updateCursor();
    const MODES = [["all", "ALL", "All the layers, each one covering those below"], ["selected", "SELECTED", "Only the selected layer"], ["topdown", "TOP/DOWN", "The selected layer over those below; the layers above it at 50%"]];
    const [, label, hint] = MODES.find((m) => m[0] === mode);
    const next = MODES[(MODES.findIndex((m) => m[0] === mode) + 1) % MODES.length][0];
    const rename = (row, l) => {
      const input = el("input", { type: "text", class: "lp-name-input", value: l.name, spellcheck: "false", autocomplete: "off", maxlength: "100" });
      let done = false;
      const end = (keep) => {
        if (done) return;
        done = true;
        input.blur(); // the panel is drawn again only with no name being typed
        if (keep) this.renameLayer(l.id, input.value);
        else this.renderLayers();
      };
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") end(true);
        if (e.key === "Escape") end(false);
      });
      input.addEventListener("blur", () => end(true));
      row.querySelector(".lp-name").replaceWith(input);
      input.focus();
      input.select();
    };
    const rows = [...list].reverse().map((l, i) => {
      const pos = list.length - i; // 1 = the bottom one
      const row = el("div", {
        class: `lp-row${l.id === sel ? " on" : ""}${layerEmpty(l.data) ? " empty" : ""}${hidden.has(l.id) ? " off" : ""}`,
        title: "Click: select · double click: rename · Ctrl + wheel on the grid: the layer above / below",
        onclick: (e) => !e.target.closest("button, input") && this.selectLayer(l.id),
        ondblclick: (e) => !e.target.closest("button, input") && rename(row, l),
      },
      el("span", { class: "lp-name" }, l.name),
      list.length > 1 ? el("span", { class: "lp-move" },
        el("button", { type: "button", title: "Move up", disabled: pos === list.length, onclick: () => this.moveLayer(l.id, "up") }, bi("chevron-up", 11)),
        el("button", { type: "button", title: "Move down", disabled: pos === 1, onclick: () => this.moveLayer(l.id, "down") }, bi("chevron-down", 11))) : null,
      el("button", { type: "button", class: "lp-eye", title: hidden.has(l.id) ? "Show the layer" : "Hide the layer", onclick: () => this.toggleLayer(l.id) }, bi(hidden.has(l.id) ? "eye-slash" : "eye", 12)));
      return row;
    });
    fill(p,
      el("div", { class: "lp-bar" },
        el("button", { type: "button", class: "lp-btn", title: "New layer, above the selected one", onclick: () => this.newLayer() }, bi("plus-lg", 13)),
        el("button", { type: "button", class: "lp-btn danger", title: list.length < 2 ? "The last layer can't be deleted" : "Delete the selected layer", disabled: list.length < 2, onclick: () => this.removeLayer() }, bi("trash3", 13)),
        el("button", { type: "button", class: `lp-mode mode-${mode}`, title: `${hint} · click: ${MODES.find((m) => m[0] === next)[1]}`, onclick: () => this.setLayerMode(next) }, bi("layers", 13), label)),
      el("div", { class: "lp-list" }, rows));
    p.querySelector(".lp-row.on")?.scrollIntoView({ block: "nearest" });
    // the coordinates of the cell under the pointer: above the panel
    this.coords.style.bottom = `${p.offsetHeight + 20}px`;
  }

  // ------------------------------------------------------------ view

  /** The whole scheme in view; `axis` "x" or "y": only its width or only its height (`fitCells`). */
  fit(b = this.root && bounds(this.root), rect = this.stage.getBoundingClientRect(), axis = null) {
    if (!this.ds) return;
    Object.assign(this.ds.view, fitCells(this.ds.view, b, rect, { axis, min: MIN_CELL, max: MAX_CELL }));
    this.render();
  }

  /** Only the height ("y") or only the width ("x") of the scheme fits the canvas. */
  fitAxis(axis) {
    this.fit(undefined, undefined, axis);
  }

  zoomAt(sx, sy, cell) {
    const v = this.ds.view;
    const c = clamp(Math.round(cell), MIN_CELL, MAX_CELL);
    if (c === v.cell) return;
    const wx = (sx - v.ox) / v.cell;
    const wy = (sy - v.oy) / v.cell;
    v.cell = c;
    v.ox = sx - wx * c;
    v.oy = sy - wy * c;
    this.render();
  }

  zoomBy(f) {
    if (!this.ds) return;
    const r = this.stage.getBoundingClientRect();
    this.zoomAt(r.width / 2, r.height / 2, this.ds.view.cell * f);
  }

  onWheel(e) {
    if (!this.ds) return;
    // over a picker or a toolbar the wheel scrolls it: only the grid (and what is drawn on it) zooms
    if (e.target !== this.canvas && !this.overlay.contains(e.target) && !this.textLayer.contains(e.target)) return;
    e.preventDefault();
    if (mod(e)) {
      // with Ctrl: the layer above (wheel up) or below, one a notch (a touchpad's small steps add up)
      clearTimeout(this.wheelTimer);
      this.wheelTimer = setTimeout(() => { this.wheelSum = 0; }, 250);
      this.wheelSum += e.deltaMode ? e.deltaY * 40 : e.deltaY;
      if (Math.abs(this.wheelSum) >= 50) {
        this.stepLayer(this.wheelSum < 0 ? 1 : -1);
        this.wheelSum = 0;
      }
      return;
    }
    const r = this.stage.getBoundingClientRect();
    const f = Math.exp(-e.deltaY * 0.0015);
    this.zoomAt(e.clientX - r.left, e.clientY - r.top, this.ds.view.cell * f);
  }

  local(e) {
    const r = this.stage.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  cellAt([sx, sy]) {
    const v = this.ds.view;
    return [Math.floor((sx - v.ox) / v.cell), Math.floor((sy - v.oy) / v.cell)];
  }

  pointAt([sx, sy]) {
    const v = this.ds.view;
    return [Math.round((sx - v.ox) / v.cell), Math.round((sy - v.oy) / v.cell)];
  }

  // ------------------------------------------------------------ tools

  setTool(tool, value) {
    this.autoTool = false; // turned on by hand (or off)
    if (this.editing) this.finishEdit(true);
    this.tool = tool;
    if (tool !== "select") this.selection = null;
    // rect / line "like this one": the new ones get its color and description (one legend entry)
    this.template = (tool === "rect" || tool === "line") && value && typeof value === "object" ? { color: value.color, label: value.label, ...(tool === "line" && value.dash ? { dash: value.dash } : {}) } : null;
    if (tool === "color" && value) this.color = value;
    if (tool === "icon" && value) this.icon = value;
    this.stage.dataset.tool = tool ?? "";
    this.updateCursor();
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  /** Right click / Esc: stops a drag, then an edit, then the tool. */
  cancel() {
    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      if (d.type === "paint" || d.type === "handle" || d.type === "move" || d.type === "selmove" || d.type === "pointer" || d.type === "select") this.restore(d);
      this.render();
      return;
    }
    // ends the edit keeping its changes (Ctrl+Z takes them back)
    if (this.editing) return this.finishEdit(true);
    // the selected area disappears (its moves stay), then the tool
    if (this.selection) {
      this.selection = null;
      this.hooks.onTool?.();
      this.render();
      return;
    }
    if (this.tool) return this.setTool(null);
  }

  restore(d) {
    if (d.type === "paint" && d.before) {
      this.ds.doc.schema = JSON.parse(d.before);
      this.idx = index(this.schema);
    }
    if (d.type === "pointer" && this.editing) {
      const t = find(this.schema, this.editing.id)?.item;
      if (t) {
        if (d.start) t.pointers = d.start;
        else delete t.pointers;
      }
    }
    if (d.type === "selmove") {
      this.ds.doc.schema = d.before;
      this.idx = index(this.schema);
      this.selection = d.start;
    }
    if (d.type === "select") this.selection = d.prev; // a new area cancelled: the previous one comes back
    if ((d.type === "handle" || d.type === "move") && this.editing) {
      const f = find(this.schema, this.editing.id);
      if (f) Object.assign(f.item, d.start);
    }
    this.hooks.onLive?.(this.ds);
  }

  /** An item of another layer (the legend lists all of them): its layer is selected first. */
  toItem(id) {
    if (!this.ds || find(this.schema, id)) return !!this.ds;
    const l = layerOfItem(this.root, id);
    if (!l || this.drag) return false;
    this.selectLayer(l.id, { ask: false }); // synchronous without the question
    return true;
  }

  /** Every color used in the scheme (cells, rects, lines, texts of all the layers), first seen first. */
  usedColors() {
    const out = [];
    for (const { data: s } of layerList(this.root)) out.push(...s.colors.map((c) => c.color), ...s.rects.map((r) => r.color), ...s.lines.map((l) => l.color), ...(s.texts ?? []).map((t) => t.color));
    return [...new Set(out)];
  }

  /** Every icon used in the scheme (all the layers). */
  usedIcons() {
    return [...new Set(layerList(this.root).flatMap((l) => l.data.icons.map((c) => c.icon)))];
  }

  startEdit(id) {
    if (!this.toItem(id) || !find(this.schema, id)) return;
    if (this.layerHidden) this.toggleLayer(this.layer.id); // from the legend: what is edited must be in sight
    if (this.editing) this.finishEdit(true);
    this.editing = { id, orig: { ...find(this.schema, id).item } };
    this.updateCursor();
    this.hover = null;
    this.render();
    this.reportSelection();
  }

  /** Ends the edit of a rect / line: keeps the changes, or puts it back as it was. */
  finishEdit(keep) {
    const e = this.editing;
    if (!e) return;
    this.editing = null;
    this.updateCursor();
    const f = find(this.schema, e.id);
    if (f) {
      if (!keep) Object.assign(f.item, e.orig);
      else if (JSON.stringify(f.item) !== JSON.stringify(e.orig)) this.commit();
    }
    this.hooks.onLive?.(this.ds);
    this.render();
    this.reportSelection();
  }

  /** The settings of a line: its description (the legend's), color and line style. */
  async lineSettings(id) {
    if (!this.toItem(id)) return;
    const f = find(this.schema, id);
    if (f?.kind !== "line") return;
    const l = f.item;
    const label = el("input", { type: "text", spellcheck: "false", autocomplete: "off", value: l.label });
    const used = [LINE_COLOR, ...this.usedColors()];
    const color = colorField({ color: l.color, used });
    const style = lineStyleField(l.dash);
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: "Line",
      body: [
        el("label", { class: "lbl" }, "Description ", el("span", { class: "muted" }, "(in the legend)")), label,
        el("label", { class: "lbl gap" }, "Color"), color.root,
        el("label", { class: "lbl gap" }, "Line"), style.root,
      ],
      ok: "Save",
      focus: label,
      select: true,
      wide: true,
    });
    if (!ok || this.ds !== ds || find(this.schema, id)?.item !== l) return;
    const before = JSON.stringify(l);
    try {
      setItem(this.schema, id, { label: label.value.trim() || l.id, color: color.get(), dash: style.get() }, this.root);
    } catch (e) {
      toast(e.message, true);
      return;
    }
    if (JSON.stringify(l) !== before) this.commit();
  }

  remove(id) {
    if (!this.toItem(id)) return;
    if (this.editing?.id === id) this.editing = null;
    deleteItem(this.schema, id);
    this.hover = null;
    this.commit();
  }

  /** The select tool's bin: what is in the area goes (cells, and rects, lines and texts wholly inside), once confirmed. */
  async askDeleteArea() {
    const sel = this.selection;
    if (!sel) return;
    const r = deleteArea(structuredClone(this.schema), sel); // a dry run, to say what goes
    if (!r.cells && !r.items) {
      toast("Nothing inside the area", true);
      return;
    }
    const what = [r.cells ? (r.cells === 1 ? "1 cell" : `${r.cells} cells`) : "", r.items ? (r.items === 1 ? "1 rectangle, line or text" : `${r.items} rectangles, lines or texts`) : ""].filter(Boolean).join(" and ");
    const ds = this.ds;
    const ok = await this.hooks.confirm("Delete what is inside the area?", `${what[0].toUpperCase()}${what.slice(1)} ${r.cells + r.items === 1 ? "is" : "are"} removed.`, "Delete");
    if (!ok || this.ds !== ds || !ds) return;
    deleteArea(this.schema, sel);
    if (this.editing && !find(this.schema, this.editing.id)) this.editing = null;
    this.hover = null;
    this.commit();
    this.hooks.onTool?.();
  }

  commit() {
    this.idxCache = new WeakMap();
    this.idx = index(this.schema);
    this.renderLayers();
    this.hooks.onCommit?.(this.ds);
    this.render();
  }

  // ------------------------------------------------------------ pointer

  onDown(e) {
    if (!this.ds) return;
    this.stage.focus({ preventScroll: true });
    // right click while typing in a text box: it leaves the box (one step of cancel)
    if (e.button === 2 && this.textLayer.contains(document.activeElement)) {
      document.activeElement.blur();
      e.preventDefault();
      return;
    }
    // a left click in a text box types in it
    if (this.textLayer.contains(e.target) && e.button === 0) return;
    // toolbars, pickers and buttons over the canvas handle their own clicks
    if (e.target !== this.canvas && !this.overlay.contains(e.target) && !this.textLayer.contains(e.target)) return;
    const p = this.local(e);
    this.pointer = p;
    // the select tool that a left drag from the background turned on goes off at the right button
    // (the view still pans with it)
    if (e.button === 2 && this.autoTool && this.tool === "select" && !this.drag) this.setTool(null);
    if (e.target.closest?.(".actions")) return;
    // the right button while dragging with the left: the drag is cancelled (what it changed comes back),
    // the tool stays selected
    if (e.button === 2 && this.drag && this.drag.type !== "pan") {
      e.preventDefault();
      this.cancel();
      return;
    }
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      this.drag = { type: "pan", button: e.button, start: p, view: { ...this.ds.view }, moved: false };
      return;
    }
    if (e.button !== 0) return;
    if (this.layerHidden) {
      e.preventDefault();
      toast(`The layer “${this.layer.name}” is hidden: show it to work on it.`, true);
      return;
    }
    const handle = e.target.closest?.("[data-h]");
    if (handle?.dataset.h === "seldel" && this.selection) {
      e.preventDefault();
      this.askDeleteArea();
      return;
    }
    if ((handle?.dataset.h === "selmove" || handle?.dataset.h === "selcopy") && this.selection) {
      // the first icon moves the area with its contents, the second copies them (the originals stay)
      this.drag = { type: "selmove", copy: handle.dataset.h === "selcopy", from: p, start: { ...this.selection }, before: structuredClone(this.root), dx: 0, dy: 0 };
      e.preventDefault();
      return;
    }
    if (handle && this.editing && /^(pc|pt)-/.test(handle.dataset.h)) {
      // a corner's empty circle or an arrow's dot: drag it on a cell
      const t = find(this.schema, this.editing.id)?.item;
      this.drag = { type: "pointer", corner: handle.dataset.h.slice(3), start: t.pointers };
      e.preventDefault();
      return;
    }
    if (handle && this.editing) {
      const f = find(this.schema, this.editing.id);
      this.drag = { type: handle.dataset.h === "move" ? "move" : "handle", h: handle.dataset.h, start: { ...f.item }, from: p };
      e.preventDefault();
      return;
    }
    if (this.editing) {
      // while editing, a click elsewhere does not end the edit (right click does); a drag draws the area
      // of the select tool, which ends it
      this.autoSelect(p);
      e.preventDefault();
      return;
    }
    const s = this.schema;
    if (this.tool === "color" || this.tool === "icon") {
      const c = this.cellAt(p);
      const erase = e.altKey;
      const value = erase ? null : this.tool === "color" ? this.color : this.icon;
      const shape = mod(e) ? "outline" : e.shiftKey ? "filled" : null;
      this.drag = { type: "paint", kind: this.tool, value, erase, shape, from: c, last: c, before: JSON.stringify(this.root), changed: 0 };
      if (!shape) {
        this.drag.changed += paint(s, this.tool, value, [c], this.root);
        this.idx = index(s);
        this.hooks.onLive?.(this.ds);
      }
      this.render();
      e.preventDefault();
      return;
    }
    if (this.tool === "text") {
      // a text box 4 cells wide on the cell clicked, ready to type in
      const [x, y] = this.cellAt(p);
      const t = addText(s, { x, y, w: TEXT_W, h: 1 }, this.root);
      this.focusText = t.id;
      this.commit();
      e.preventDefault();
      return;
    }
    if (this.tool === "select") {
      // a new area: the previous one goes
      const a = this.pointAt(p);
      this.drag = { type: "select", a, b: a, prev: this.selection };
      this.selection = null;
      this.render();
      e.preventDefault();
      return;
    }
    if (this.tool === "rect" || this.tool === "line") {
      const a = this.pointAt(p);
      this.drag = { type: this.tool, a, b: a };
      this.render();
      e.preventDefault();
      return;
    }
    // no tool and Ctrl: clear the cells (color and icon) clicked or dragged over
    if (mod(e)) {
      const c = this.cellAt(p);
      // with Shift too: a rectangle of cells, cleared when the mouse is released
      this.drag = e.shiftKey ? { type: "erase", shape: true, from: c, last: c, changed: 0 } : { type: "erase", last: c, changed: this.eraseCells([c]) };
      this.render();
      e.preventDefault();
      return;
    }
    // no tool: a left drag draws the area of the select tool (the view moves with the right button)
    this.autoSelect(p);
    e.preventDefault();
  }

  /** A left drag from the background with no tool: the area of the select tool, which comes on with it. */
  autoSelect(p) {
    const a = this.pointAt(p);
    this.drag = { type: "select", a, b: a, prev: null, auto: true };
    this.render();
  }

  /** Removes the arrow of a corner of the text being edited (part of the edit: Ctrl+Z after it takes it back). */
  removePointer(corner) {
    const t = this.editing ? find(this.schema, this.editing.id)?.item : null;
    if (!t?.pointers) return;
    t.pointers = t.pointers.filter((q) => q.corner !== corner);
    if (!t.pointers.length) delete t.pointers;
    this.hooks.onLive?.(this.ds);
    this.render();
  }

  /** Clears color and icon of these cells; the number of changes. */
  eraseCells(cells) {
    const s = this.schema;
    const n = paint(s, "color", null, cells) + paint(s, "icon", null, cells);
    if (n) {
      this.idx = index(s);
      this.hooks.onLive?.(this.ds);
    }
    return n;
  }

  /** Is the eraser on? (no tool, no edit, Ctrl held) */
  get erasing() {
    return this.ctrl && !this.tool && !this.editing && !!this.ds && !this.layerHidden;
  }

  setCtrl(on) {
    if (this.ctrl === on) return;
    this.ctrl = on;
    this.updateCursor();
    this.render();
  }

  updateCursor() {
    this.stage.style.cursor = this.erasing ? iconCursor("eraser-fill", 4, 20, "not-allowed") : this.layerHidden ? "not-allowed" : "";
  }

  onMove(e) {
    if (!this.ds || this.drag) return;
    this.setCtrl(mod(e)); // Ctrl may have been pressed while the page had no focus
    this.pointer = this.local(e);
    this.onCanvas = e.target === this.canvas;
    const over = e.target.closest?.(".actions") ? this.hover : this.hitTest(this.pointer);
    if (over !== this.hover) this.hover = over;
    this.render();
    this.reportSelection(); // debounced: the cell under the cursor reaches the server when the pointer stops
  }

  onDragMove(e) {
    const d = this.drag;
    // the right button pressed while the left drags arrives as a move (a chorded button fires no pointerdown):
    // the drag is cancelled, the tool stays selected
    if (d.type !== "pan" && e.buttons & 2) {
      this.cancel();
      return;
    }
    const p = this.local(e);
    this.pointer = p;
    const s = this.schema;
    const v = this.ds.view;
    if (d.type === "pan") {
      const dx = p[0] - d.start[0];
      const dy = p[1] - d.start[1];
      if (Math.hypot(dx, dy) > 4) d.moved = true;
      if (d.moved) {
        v.ox = d.view.ox + dx;
        v.oy = d.view.oy + dy;
        this.stage.classList.add("panning");
      }
    } else if (d.type === "erase") {
      const c = this.cellAt(p);
      if (c[0] !== d.last[0] || c[1] !== d.last[1]) {
        if (!d.shape) d.changed += this.eraseCells(segmentCells(d.last[0], d.last[1], c[0], c[1]));
        d.last = c;
      }
    } else if (d.type === "paint") {
      const c = this.cellAt(p);
      if (c[0] !== d.last[0] || c[1] !== d.last[1]) {
        if (!d.shape) {
          d.changed += paint(s, d.kind, d.value, segmentCells(d.last[0], d.last[1], c[0], c[1]), this.root);
          this.idx = index(s);
          this.hooks.onLive?.(this.ds);
        }
        d.last = c;
      }
    } else if (d.type === "selmove") {
      // the area and its contents (or a copy of them) follow the icon, cell by cell (always from the state before)
      const dx = Math.round((p[0] - d.from[0]) / v.cell);
      const dy = Math.round((p[1] - d.from[1]) / v.cell);
      if (dx !== d.dx || dy !== d.dy) {
        d.dx = dx;
        d.dy = dy;
        const moved = structuredClone(d.before);
        const layer = (findLayer(moved, this.layer.id) ?? layerList(moved)[0]).data;
        if (d.copy) copyArea(layer, d.start, dx, dy, moved);
        else moveArea(layer, d.start, dx, dy);
        this.ds.doc.schema = moved;
        this.idx = index(layer);
        this.selection = { ...d.start, x: d.start.x + dx, y: d.start.y + dy };
        this.hooks.onLive?.(this.ds);
      }
    } else if (d.type === "rect" || d.type === "line" || d.type === "select") {
      let b = this.pointAt(p);
      if (d.type === "line") b = Math.abs(b[0] - d.a[0]) >= Math.abs(b[1] - d.a[1]) ? [b[0], d.a[1]] : [d.a[0], b[1]];
      d.b = b;
    } else if (d.type === "move") {
      const dx = Math.round((p[0] - d.from[0]) / v.cell);
      const dy = Math.round((p[1] - d.from[1]) / v.cell);
      const f = find(s, this.editing.id);
      if (f.kind === "line") Object.assign(f.item, { x1: d.start.x1 + dx, y1: d.start.y1 + dy, x2: d.start.x2 + dx, y2: d.start.y2 + dy });
      else Object.assign(f.item, { x: d.start.x + dx, y: d.start.y + dy });
    } else if (d.type === "pointer") {
      const t = find(s, this.editing.id)?.item;
      const [cx, cy] = this.cellAt(p);
      const now = t.pointers?.find((q) => q.corner === d.corner);
      if (!now || now.x !== cx || now.y !== cy) {
        // a new array each time: the edit's starting copy keeps the old one
        t.pointers = CORNERS.map((c) => (c === d.corner ? { corner: c, x: cx, y: cy } : t.pointers?.find((q) => q.corner === c))).filter(Boolean);
        this.hooks.onLive?.(this.ds);
      }
    } else if (d.type === "twidth") {
      // the grip on the right border: the box is at least 3 cells wide
      const f = find(s, d.id);
      if (f) {
        const w = Math.max(TEXT_MIN_W, this.pointAt(p)[0] - f.item.x); // the grip sits on the border: it snaps to grid lines
        if (w !== f.item.w) {
          f.item.w = w;
          f.item.h = measureRows(f.item.text, w);
          this.hooks.onLive?.(this.ds);
        }
      }
    } else if (d.type === "handle") {
      this.dragHandle(d, this.pointAt(p));
    }
    this.render();
  }

  dragHandle(d, [px, py]) {
    const f = find(this.schema, this.editing.id);
    const o = d.start;
    if (f.kind === "rect") {
      let x0 = o.x;
      let y0 = o.y;
      let x1 = o.x + o.w;
      let y1 = o.y + o.h;
      if (d.h.includes("w")) x0 = px;
      if (d.h.includes("e")) x1 = px;
      if (d.h.includes("n")) y0 = py;
      if (d.h.includes("s")) y1 = py;
      const nx = Math.min(x0, x1);
      const ny = Math.min(y0, y1);
      const w = Math.abs(x1 - x0);
      const h = Math.abs(y1 - y0);
      if (w >= 1 && h >= 1) Object.assign(f.item, { x: nx, y: ny, w, h });
    } else {
      const [fx, fy] = d.h === "a" ? [o.x2, o.y2] : [o.x1, o.y1];
      const horiz = Math.abs(px - fx) >= Math.abs(py - fy);
      const q = horiz ? [px, fy] : [fx, py];
      if (q[0] === fx && q[1] === fy) return;
      if (d.h === "a") Object.assign(f.item, { x1: q[0], y1: q[1], x2: fx, y2: fy });
      else Object.assign(f.item, { x1: fx, y1: fy, x2: q[0], y2: q[1] });
    }
  }

  onUp(e) {
    const d = this.drag;
    if (d.type === "pan" && e.button !== d.button) return;
    this.drag = null;
    this.onCanvas = e.target === this.canvas; // the button may be released over a panel or outside the grid
    this.stage.classList.remove("panning");
    const s = this.schema;
    if (d.type === "pan") {
      if (d.button === 2 && !d.moved) this.cancel();
    } else if (d.type === "erase") {
      if (d.shape) d.changed += this.eraseCells(boxCells(d.from[0], d.from[1], d.last[0], d.last[1]));
      if (d.changed) this.commit();
    } else if (d.type === "paint") {
      if (d.shape) d.changed += paint(s, d.kind, d.value, boxCells(d.from[0], d.from[1], d.last[0], d.last[1], d.shape === "filled"), this.root);
      if (d.changed) this.commit();
      else if (d.before !== JSON.stringify(this.root)) this.commit(); // a new legend entry with no cells changed
    } else if (d.type === "select") {
      const [ax, ay] = d.a;
      const [bx, by] = d.b;
      const area = ax !== bx && ay !== by ? { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) } : null;
      if (d.auto) {
        // drawn from the background with no tool: the select tool comes on with that area, if it holds
        // something (an empty area just goes)
        if (area && areaHolds(s, area)) {
          this.setTool("select");
          this.autoTool = true;
          this.selection = area;
        }
      } else if (area) this.selection = area;
      this.hooks.onTool?.(); // the hint changes
    } else if (d.type === "selmove") {
      if (d.dx || d.dy) this.commit();
    } else if (d.type === "rect") {
      const [ax, ay] = d.a;
      const [bx, by] = d.b;
      if (ax !== bx && ay !== by) {
        addRect(s, { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay), ...(this.template ?? {}) }, this.root);
        this.commit();
      }
    } else if (d.type === "line") {
      if (d.a[0] !== d.b[0] || d.a[1] !== d.b[1]) {
        addLine(s, { x1: d.a[0], y1: d.a[1], x2: d.b[0], y2: d.b[1], ...(this.template ?? {}) }, this.root);
        this.commit();
      }
    } else if (d.type === "pointer") {
      const t = find(s, this.editing?.id)?.item;
      const q = t?.pointers?.find((x) => x.corner === d.corner);
      if (t && q && q.x >= t.x && q.x < t.x + t.w && q.y >= t.y && q.y < t.y + measureText(t.text, t.w).rows) {
        t.pointers = t.pointers.filter((x) => x !== q);
        if (!t.pointers.length) delete t.pointers;
      }
      this.hooks.onLive?.(this.ds);
    } else if (d.type === "move" || d.type === "handle") {
      this.hooks.onLive?.(this.ds);
    } else if (d.type === "twidth") {
      const f = find(s, d.id);
      if (f && f.item.w !== d.w) this.commit();
    }
    this.render();
  }

  /** The rect / line under a point (the last drawn wins), with the band above a rect for its buttons. */
  hitTest([sx, sy]) {
    if (!this.ds || this.layerHidden) return null;
    const { ox, oy, cell } = this.ds.view;
    for (const l of [...this.schema.lines].reverse()) {
      const x0 = Math.min(l.x1, l.x2) * cell + ox;
      const x1 = Math.max(l.x1, l.x2) * cell + ox;
      const y0 = Math.min(l.y1, l.y2) * cell + oy;
      const y1 = Math.max(l.y1, l.y2) * cell + oy;
      // the line, plus the corner above-right of its end where its buttons are
      if (sx >= x0 - 7 && sx <= x1 + 7 && sy >= y0 - 7 && sy <= y1 + 7) return l.id;
      if (sx >= x1 - 7 && sx <= x1 + 56 && sy >= y0 - 28 && sy <= y0 + 7) return l.id;
    }
    const boxes = [...(this.schema.texts ?? []).map((t) => ({ ...t, h: measureText(t.text, t.w).rows })), ...[...this.schema.rects].reverse()];
    for (const r of boxes) {
      const x0 = r.x * cell + ox;
      const y0 = r.y * cell + oy;
      if (sx >= x0 - 6 && sx <= x0 + r.w * cell + 6 && sy >= y0 - 28 && sy <= y0 + r.h * cell + 6) return r.id;
    }
    return null;
  }

  // ------------------------------------------------------------ keyboard

  onKey(e) {
    if (!this.ds) return false;
    if (e.key === "Escape") {
      this.cancel();
      return true;
    }
    if (this.editing && e.key === "Enter") {
      this.finishEdit(true);
      return true;
    }
    if (this.editing && (e.key === "Delete" || e.key === "Backspace")) {
      this.remove(this.editing.id);
      return true;
    }
    if (mod(e) || e.altKey) return false;
    const k = e.key.toLowerCase();
    if (k === "c") this.hooks.pickColor?.();
    else if (k === "i") this.hooks.pickIcon?.();
    else if (k === "r") this.setTool(this.tool === "rect" ? null : "rect");
    else if (k === "l") this.setTool(this.tool === "line" ? null : "line");
    else if (k === "t") this.setTool(this.tool === "text" ? null : "text");
    else if (k === "s") this.setTool(this.tool === "select" ? null : "select");
    else if (k === "f") this.fit();
    else if (k === "+" || k === "=") this.zoomBy(1.25);
    else if (k === "-") this.zoomBy(0.8);
    else return false;
    return true;
  }

  // ------------------------------------------------------------ what the AI chat reads

  reportSelection() {
    clearTimeout(this.selTimer);
    this.selTimer = setTimeout(() => {
      if (!this.ds) return;
      const cell = this.pointer ? this.cellAt(this.pointer) : undefined;
      this.hooks.onSelection?.(this.ds, {
        tool: this.tool ?? undefined,
        value: this.tool === "color" ? this.color : this.tool === "icon" ? this.icon : undefined,
        editing: this.editing?.id ?? (this.textLayer.contains(document.activeElement) ? document.activeElement.dataset.id : undefined),
        cell,
        layer: this.layer.id,
        layerName: this.layer.name,
        layers: layerList(this.root).length,
      });
    }, 300);
  }

  // ------------------------------------------------------------ drawing

  render() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  draw() {
    const r = this.stage.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(r.width));
    const H = Math.max(1, Math.round(r.height));
    if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) {
      this.canvas.width = Math.round(W * dpr);
      this.canvas.height = Math.round(H * dpr);
      this.canvas.style.width = `${W}px`;
      this.canvas.style.height = `${H}px`;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!this.ds) {
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, W, H);
      fill(this.overlay);
      this.overlaySig = "";
      this.syncTexts();
      this.iconTip.hidden = true;
      this.coords.textContent = "";
      return;
    }
    const s = this.schema;
    const d = this.drag;
    let preview = null;
    if (d?.type === "paint" && d.shape) preview = { cells: boxCells(d.from[0], d.from[1], d.last[0], d.last[1], d.shape === "filled"), kind: d.kind, value: d.value, erase: d.erase };
    if (d?.type === "erase" && d.shape) preview = { cells: boxCells(d.from[0], d.from[1], d.last[0], d.last[1]), erase: true };
    if (d?.type === "rect" && d.a[0] !== d.b[0] && d.a[1] !== d.b[1]) {
      preview = { rect: { x: Math.min(d.a[0], d.b[0]), y: Math.min(d.a[1], d.b[1]), w: Math.abs(d.b[0] - d.a[0]), h: Math.abs(d.b[1] - d.a[1]), color: this.template?.color ?? RECT_COLOR } };
    }
    if (d?.type === "select" && d.a[0] !== d.b[0] && d.a[1] !== d.b[1]) {
      preview = { sel: { x: Math.min(d.a[0], d.b[0]), y: Math.min(d.a[1], d.b[1]), w: Math.abs(d.b[0] - d.a[0]), h: Math.abs(d.b[1] - d.a[1]) } };
    }
    if (d?.type === "line" && (d.a[0] !== d.b[0] || d.a[1] !== d.b[1])) preview = { line: { x1: d.a[0], y1: d.a[1], x2: d.b[0], y2: d.b[1], color: this.template?.color ?? LINE_COLOR, dash: this.template?.dash } };
    const pointerCell = this.pointer ? this.cellAt(this.pointer) : null;
    const toolCell = this.layerHidden ? null : pointerCell; // no tool previews on a hidden layer
    const painting = this.tool === "color" || this.tool === "icon";
    const active = this.layer.id;
    const layers = this.shownLayers();
    // the selected layer's texts are text boxes on the page, over the canvas: with layers drawn over it,
    // they are drawn on the canvas too (in their place among the layers) and the boxes show only the caret
    this.textsCovered = layers.findIndex((l) => l.id === active) < layers.length - 1;
    for (const l of layers) l.texts = l.id !== active || this.textsCovered;
    if (this.upper.width !== this.canvas.width || this.upper.height !== this.canvas.height) {
      this.upper.width = this.canvas.width;
      this.upper.height = this.canvas.height;
    }
    drawScene(ctx, s, this.idx, this.ds.view, W, H, {
      layers,
      offscreen: this.upper,
      preview,
      highlight: this.highlight ?? (this.editing || this.tool === "select" ? null : this.hover),
      editing: this.editing?.id,
      hoverCell: (painting || this.erasing) && toolCell && (!d || d.type === "erase") ? toolCell : null,
      eraser: this.erasing,
      hoverPoint: (this.tool === "rect" || this.tool === "line" || (this.tool === "select" && (!this.selection || d?.type === "select"))) && toolCell && !this.editing && d?.type !== "selmove" ? (d?.b ?? this.pointAt(this.pointer)) : null,
      selection: this.selection,
      hoverBox: this.tool === "text" && toolCell && !d && !this.editing && !this.hover ? { x: toolCell[0], y: toolCell[1], w: TEXT_W, h: 1 } : null,
      tool: this.tool,
      toolValue: this.color,
      crossCell: this.tool && toolCell && !this.editing ? toolCell : null,
    });
    this.syncTexts();
    this.drawOverlay(preview);
    this.placeIconTip(layers, pointerCell, W, H);
    const c = this.ds.view.cell;
    this.coords.textContent = pointerCell ? `x ${pointerCell[0]}, y ${pointerCell[1]} · ${this.zoomLabel()}` : this.zoomLabel();
  }

  /**
   * The tooltip of the icon under the pointer: below its cell (the buttons and names of a rect or a line
   * are above it), or above where there is no room, always inside the canvas.
   */
  placeIconTip(layers, at, W, H) {
    const tip = this.iconTip;
    const text = at && this.onCanvas && !this.drag ? iconTextAt(layers, at[0], at[1]) : null;
    tip.hidden = !text;
    if (!text) return;
    if (tip.textContent !== text) tip.textContent = text;
    const { ox, oy, cell } = this.ds.view;
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const top = at[1] * cell + oy;
    const below = Math.max(top + cell + 6, top + cell / 2 + 22); // small cells: clear of the mouse cursor
    tip.style.left = `${Math.round(clamp((at[0] + 0.5) * cell + ox - w / 2, 6, Math.max(6, W - w - 6)))}px`;
    tip.style.top = `${Math.round(below + h + 6 <= H ? below : Math.max(6, top - h - 6))}px`;
  }

  /** The layers drawn, bottom to top, as the layer panel's mode says (the selected one with its live cells). */
  shownLayers() {
    const active = this.layer.id;
    return sceneLayers(this.root, {
      layer: active,
      mode: this.layerMode,
      hidden: this.hiddenLayers,
      idxOf: (data) => {
        if (data === this.schema) return this.idx;
        let idx = this.idxCache.get(data);
        if (!idx) this.idxCache.set(data, (idx = index(data)));
        return idx;
      },
    });
  }

  /**
   * The text boxes: one textarea each, kept (not rebuilt) so typing is never interrupted, placed on
   * the grid at every frame. The width grip (on the right border, at the first row) shows only while editing.
   */
  syncTexts() {
    const texts = this.ds && !this.layerHidden ? this.schema.texts ?? [] : [];
    const alive = new Set(texts.map((t) => t.id));
    for (const [id, e] of this.textEls) {
      if (!alive.has(id)) {
        e.box.remove();
        this.textEls.delete(id);
      }
    }
    if (!this.ds) return;
    const { ox, oy, cell } = this.ds.view;
    for (const t of texts) {
      let e = this.textEls.get(t.id);
      if (!e) {
        e = this.makeText(t.id);
        this.textEls.set(t.id, e);
        this.textLayer.append(e.box);
      }
      const { box, ta, grip } = e;
      const m = measureText(t.text, t.w);
      const k = cell / REF; // the text scales with the zoom: the box keeps its size in cells
      Object.assign(box.style, { left: `${t.x * cell + ox}px`, top: `${t.y * cell + oy}px`, width: `${t.w * cell}px`, height: `${m.rows * cell}px` });
      // the text starts at the top of the box
      Object.assign(ta.style, {
        left: `${T_PADX * k}px`, top: `${T_PADY * k}px`, width: `${(t.w * REF - 2 * T_PADX) * k}px`, height: `${m.lines * T_LINE * k}px`,
        fontSize: `${T_FONT * k}px`, lineHeight: `${T_LINE * k}px`,
        // under other layers the canvas draws the text: the box shows it only while typing in it
        color: this.textsCovered && document.activeElement !== ta ? "transparent" : T_INK,
      });
      if (document.activeElement !== ta && ta.value !== t.text) ta.value = t.text;
      // on the right border, at the height of the first row (like a rect's resize handle)
      Object.assign(grip.style, { left: `${t.w * cell}px`, top: `${0.5 * cell}px` });
      grip.hidden = this.editing?.id !== t.id; // only while the box is being edited, with the move handle
      if (this.focusText === t.id) {
        this.focusText = null;
        ta.focus();
      }
    }
  }

  makeText(id) {
    const ta = el("textarea", { class: "text-input", rows: "1", spellcheck: "false", "data-id": id, placeholder: "Text" });
    const grip = el("div", { class: "text-grip", title: "Drag to change the width (at least 3 cells)" });
    const box = el("div", { class: "text-box" }, ta, grip);
    const item = () => (this.ds ? find(this.schema, id)?.item : undefined);
    let before = null;
    ta.addEventListener("focus", () => {
      before = item()?.text ?? null;
      this.render();
      this.reportSelection();
    });
    ta.addEventListener("input", () => {
      const t = item();
      if (!t) return;
      t.text = ta.value;
      t.h = measureRows(t.text, t.w);
      this.hooks.onLive?.(this.ds);
      this.render();
    });
    ta.addEventListener("blur", () => {
      const t = item();
      if (t && before !== null && t.text !== before) this.commit();
      before = null;
      this.render(); // under other layers: the canvas draws the text again
      this.reportSelection();
    });
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") ta.blur();
    });
    // a click on the box's margin types in it too
    box.addEventListener("pointerdown", (e) => {
      if (e.target === box && e.button === 0) {
        e.preventDefault();
        ta.focus();
      }
    });
    grip.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const t = item();
      if (t) this.drag = { type: "twidth", id, w: t.w };
    });
    return { box, ta, grip };
  }

  /** Names over the rects / lines, sizes, the edit and delete buttons, the edit handles. */
  drawOverlay(preview) {
    const { ox, oy, cell } = this.ds.view;
    const s = this.layerHidden ? { rects: [], lines: [], texts: [] } : this.schema;
    const out = [];
    const lw = lineWidth(cell);
    const W = this.stage.clientWidth;
    const H = this.stage.clientHeight;
    const onScreen = (x0, y0, x1, y1) => x1 > -200 && x0 < W + 200 && y1 > -60 && y0 < H + 60;
    const sizeTag = (text, x, y, cls = "") => out.push(el("div", { class: `size ${cls}`, style: `left:${x}px;top:${y}px` }, text));
    const shownSize = this.editing?.id ?? (this.drag || this.tool === "select" ? null : this.hover);
    // the names of the rects and lines of the other layers shown, dimmed
    for (const L of this.shownLayers()) {
      if (L.data === s) continue;
      const dim = L.faded ? 0.3 : 0.6;
      for (const r of L.data.rects) {
        const x0 = r.x * cell + ox;
        const y0 = r.y * cell + oy;
        if (onScreen(x0, y0, x0 + r.w * cell, y0 + r.h * cell)) out.push(el("div", { class: "name", style: `left:${x0 - lw / 2}px;top:${y0 - lw / 2}px;color:${r.color};opacity:${dim}` }, r.label || r.id));
      }
      for (const l of L.data.lines) {
        const x0 = Math.min(l.x1, l.x2) * cell + ox;
        const y0 = Math.min(l.y1, l.y2) * cell + oy;
        if (!onScreen(x0, y0, Math.max(l.x1, l.x2) * cell + ox, Math.max(l.y1, l.y2) * cell + oy)) continue;
        const nameAt = l.y1 === l.y2 ? `left:${x0 - lw / 2}px;top:${y0 - lw / 2}px` : `left:${x0 + lw / 2 + 3}px;top:${y0 + 2}px;transform:none`;
        out.push(el("div", { class: "name", style: `${nameAt};color:${l.color};opacity:${dim}` }, l.label || l.id));
      }
    }

    for (const r of s.rects) {
      const x0 = r.x * cell + ox;
      const y0 = r.y * cell + oy;
      if (!onScreen(x0, y0, x0 + r.w * cell, y0 + r.h * cell)) continue;
      out.push(el("div", { class: "name", style: `left:${x0 - lw / 2}px;top:${y0 - lw / 2}px;color:${r.color}` }, r.label || r.id));
      if (shownSize === r.id) sizeTag(sizeText(r), x0 + (r.w * cell) / 2, y0 - lw / 2, "above");
    }
    for (const l of s.lines) {
      const x0 = Math.min(l.x1, l.x2) * cell + ox;
      const y0 = Math.min(l.y1, l.y2) * cell + oy;
      const x1 = Math.max(l.x1, l.x2) * cell + ox;
      const y1 = Math.max(l.y1, l.y2) * cell + oy;
      if (!onScreen(x0, y0, x1, y1)) continue;
      // horizontal: the name above the left end; vertical: beside the line, under its top end
      const nameAt = l.y1 === l.y2 ? `left:${x0 - lw / 2}px;top:${y0 - lw / 2}px` : `left:${x0 + lw / 2 + 3}px;top:${y0 + 2}px;transform:none`;
      out.push(el("div", { class: "name", style: `${nameAt};color:${l.color}` }, l.label || l.id));
      if (shownSize === l.id) {
        if (l.y1 === l.y2) sizeTag(sizeText(l), (x0 + x1) / 2, y0 - lw / 2, "above");
        else sizeTag(sizeText(l), x0 + lw + 4, (y0 + y1) / 2, "right");
      }
    }
    // the size reached while drawing (also the rectangles painted with Ctrl / Shift)
    const d = this.drag;
    if ((d?.type === "paint" || d?.type === "erase") && d.shape) {
      const x0 = Math.min(d.from[0], d.last[0]);
      const y0 = Math.min(d.from[1], d.last[1]);
      const w = Math.abs(d.last[0] - d.from[0]) + 1;
      const h = Math.abs(d.last[1] - d.from[1]) + 1;
      sizeTag(`${w}×${h}`, (x0 + w / 2) * cell + ox, y0 * cell + oy, "above live");
    }
    if (preview?.sel) {
      const r = preview.sel;
      sizeTag(sizeText(r), (r.x + r.w / 2) * cell + ox, r.y * cell + oy - 2, "above live");
    }
    if (this.selection && d?.type !== "select") {
      // icons side by side in the middle: move (left), copy, and (not while dragging) delete
      const r = this.selection;
      const cx = (r.x + r.w / 2) * cell + ox;
      const cy = (r.y + r.h / 2) * cell + oy;
      const k = d?.type === "selmove" ? 16 : 32;
      out.push(el("div", { class: "handle-move", "data-h": "selmove", title: "Drag to move the area and what is inside it · right click while dragging: cancel", style: `left:${cx - k}px;top:${cy}px` }, bi("arrows-move", 14)));
      out.push(el("div", { class: "handle-move", "data-h": "selcopy", title: "Drag to copy what is inside the area · right click while dragging: cancel", style: `left:${d?.type === "selmove" ? cx + k : cx}px;top:${cy}px` }, bi("copy", 14)));
      if (d?.type !== "selmove") out.push(deleteHandle(cx + k, cy));
    }
    if (preview?.rect) {
      const r = preview.rect;
      sizeTag(sizeText(r), (r.x + r.w / 2) * cell + ox, r.y * cell + oy - lw / 2, "above live");
    }
    if (preview?.line) {
      const l = preview.line;
      if (l.y1 === l.y2) sizeTag(sizeText(l), ((l.x1 + l.x2) / 2) * cell + ox, l.y1 * cell + oy - lw / 2, "above live");
      else sizeTag(sizeText(l), l.x1 * cell + ox + lw + 4, ((l.y1 + l.y2) / 2) * cell + oy, "right live");
    }

    // edit / delete on hover
    const hov = !this.drag && this.tool !== "select" && this.hover && this.hover !== this.editing?.id ? find(s, this.hover) : null;
    if (hov) {
      const o = hov.item;
      const boxy = hov.kind !== "line";
      const right = (boxy ? o.x + o.w : Math.max(o.x1, o.x2)) * cell + ox;
      const top = (boxy ? o.y : Math.min(o.y1, o.y2)) * cell + oy;
      // a rect or a text: above its top-right corner; a line: above and to the right of its right / top end
      const at = boxy ? `left:${right + lw / 2}px;top:${top - lw / 2}px` : `left:${right + lw / 2 + 2}px;top:${top - lw / 2}px;transform:translate(0,-100%)`;
      out.push(el("div", { class: "actions", style: at },
        el("button", { type: "button", title: "Move and resize (handles; right click ends the edit)", onclick: () => this.startEdit(o.id) }, bi("arrows-move", 12)),
        hov.kind === "line" ? el("button", { type: "button", title: "Description, color and line", onclick: () => this.lineSettings(o.id) }, bi("pencil", 12)) : null,
        el("button", { type: "button", class: "danger", title: "Delete", onclick: () => this.remove(o.id) }, bi("trash3", 12))));
    }

    // handles of the item being edited
    const ed = this.editing ? find(s, this.editing.id) : null;
    if (ed) {
      const o = ed.item;
      const pts = ed.kind === "text" ? {} : ed.kind === "rect"
        ? { nw: [o.x, o.y], n: [o.x + o.w / 2, o.y], ne: [o.x + o.w, o.y], e: [o.x + o.w, o.y + o.h / 2], se: [o.x + o.w, o.y + o.h], s: [o.x + o.w / 2, o.y + o.h], sw: [o.x, o.y + o.h], w: [o.x, o.y + o.h / 2] }
        : { a: [o.x1, o.y1], b: [o.x2, o.y2] };
      for (const [h, [x, y]] of Object.entries(pts)) {
        if (ed.kind === "rect" && !RECT_HANDLES.includes(h)) continue;
        out.push(el("div", { class: `handle h-${h}${ed.kind === "line" ? (o.y1 === o.y2 ? " h-line-h" : " h-line-v") : ""}`, "data-h": h, style: `left:${x * cell + ox}px;top:${y * cell + oy}px` }));
      }
      const oh = ed.kind === "text" ? measureText(o.text, o.w).rows : o.h;
      if (ed.kind === "text") {
        // an empty circle on each corner: drag it on a cell to draw an arrow; the arrows' dots move apart
        for (const c of CORNERS) {
          const [x, y] = cornerPoint(o, c, oh);
          out.push(el("div", { class: "pt-corner", "data-h": `pc-${c}`, title: "Drag on a cell: an arrow from this corner", style: `left:${x * cell + ox}px;top:${y * cell + oy}px;--c:${o.color}` }));
        }
        for (const q of o.pointers ?? []) {
          const qx = (q.x + 0.5) * cell + ox;
          const qy = (q.y + 0.5) * cell + oy;
          out.push(el("div", { class: "pt-target", "data-h": `pt-${q.corner}`, title: "Drag to another cell · drop it on the text to remove the arrow", style: `left:${qx}px;top:${qy}px;--c:${o.color}` }));
          // beside the dot: delete this arrow only (the text stays)
          out.push(el("div", { class: "actions", style: `left:${qx + 12}px;top:${qy}px;transform:translate(0,-50%);padding:0` },
            el("button", { type: "button", class: "danger", title: "Delete this arrow", onclick: () => this.removePointer(q.corner) }, bi("trash3", 12))));
        }
      }
      const [mx, my] = ed.kind === "line" ? [(o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2] : [o.x + o.w / 2, o.y + oh / 2];
      out.push(el("div", { class: "handle-move", "data-h": "move", title: "Drag to move", style: `left:${mx * cell + ox}px;top:${my * cell + oy}px` }, bi("arrows-move", 14)));
    }
    // replaced only when it changes: a button must stay the same element between press and release
    const sig = out.map((n) => n.outerHTML).join("");
    if (sig !== this.overlaySig) {
      this.overlaySig = sig;
      fill(this.overlay, out);
    }
  }
}

// the zoom bar's zoom, in percent like every scheme's
percentZoom(GridEditor);
