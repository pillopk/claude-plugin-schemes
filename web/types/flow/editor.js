// The flowchart's canvas: the grid of the relational scheme with blocks on it (start, process,
// decision, end) joined by arrows. A block is a DOM element laid out at a 32 px cell and scaled with
// the zoom; only its box is snapped to the grid (x, y, w; h follows the text). The arrows, under the
// blocks, are drawn in SVG from the connectors' geometry (model.js).
import { fitCells, percentZoom } from "../../fitview.js";
import { bi, onIconLoaded } from "../../icons.js";
import { growBounds, inkOn, measureContext, newImage, padBox, pageColor, path2d, pathBox } from "../../image.js";
import { numField } from "../../numfield.js";
import { pinEl } from "../../pin.js";
import { colorField, lineStyleField } from "../../pickers.js";
import { dashAttr, dashPattern } from "../../linestyle.js";
import { areaEls, areaOf, inside } from "../../select.js";
import { api, el, fill, toast } from "../../util.js";
import { contrast, drawScene, MAX_CELL, MIN_CELL } from "../grid/editor.js";
import { empty as gridEmpty } from "../grid/model.js";
import {
  addBlock, addGroup, blockName, bounds, connect, connectors, deleteArea, deleteItem, depthOf, sidePoint, SIDES, edgeCurve, edgeFrom, edgeProblem, findBlock, findEdge, findGroup,
  GROUP_COLOR, GROUP_PADDING, groupRect, KIND_COLORS, KIND_FILL, KIND_NAMES, KIND_W, KINDS, MAX_PADDING, MIN_H, MIN_W, rowsFor, setBlock, setGroup, setOutputs,
  syncColors, topLevelIn, EDGE_COLOR, setEdge,
  deleteGroupAll, descendants, fontScale, fontSizeOf, setFontSize, MIN_FONT, MAX_FONT, FONT_SIZE,
} from "./model.js";

const BG = "#0f1316";
const REF = 32;
const GRID = gridEmpty();
const NO_CELLS = { color: new Map(), icon: new Map() };
const SVG = "http://www.w3.org/2000/svg";
/** The tilt of a decision output's label, in degrees down from the horizontal. */
const LABEL_TILT = 30;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** The icon of each kind of block (toolbar, legend). */
export const KIND_ICONS = { start: "play-circle", process: "square", decision: "question-square", loop: "arrow-repeat", subprocess: "window-stack", end: "stop-circle", note: "sticky" };
// the keys 1, 2, 3… in the order of the legend (S is the select and move tool, as in every scheme)
const KIND_KEYS = Object.fromEntries(KINDS.map((k, i) => [k, String(i + 1)]));
const NOTE_BG = "#15191c"; // a note hides the grid under it, as the grid scheme's texts

/** The shape a block draws itself with, when CSS alone can't: the flattened hexagon of a loop. */
export function shapeEl(kind) {
  if (kind !== "loop") return null;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "flow-shape");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.innerHTML = '<polygon points="50,1 99,26 99,74 50,99 1,74 1,26" vector-effect="non-scaling-stroke"/>';
  return svg;
}

/**
 * Where a note's arrow starts: the middle of its side, moved a little inside the box (under its border,
 * the box drawn over it), so the arrow comes out of the border with no gap. inset in stage px.
 */
export function arrowStart([x, y], side, inset) {
  if (side === "n") return [x, y + inset];
  if (side === "s") return [x, y - inset];
  if (side === "w") return [x + inset, y];
  return [x - inset, y];
}

/** The look of a block: what the buttons of the bottom bar make (kind, color, fill). */
const lookKey = (l) => `${l.kind}|${l.color}|${l.fill ? 1 : 0}`;

/** A small picture of a block of a look (the buttons of the bottom bar), w × h px. */
function miniBlock({ kind, color, fill }, w = 26, h = 17) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("width", w);
  svg.setAttribute("height", h);
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.setAttribute("class", "flow-mini");
  const bg = kind === "note" ? color : fill ? color : "#1a2229";
  const line = `stroke="${color}" stroke-width="1.6" fill="${bg}"`;
  const r = kind === "start" || kind === "end" ? h / 2 - 1 : kind === "decision" ? 4.5 : kind === "note" ? 0 : 2;
  let inner = kind === "loop"
    ? `<polygon points="${w / 2},1 ${w - 1},${h * 0.26} ${w - 1},${h * 0.74} ${w / 2},${h - 1} 1,${h * 0.74} 1,${h * 0.26}" ${line}/>`
    : `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${r}" ${line}/>`;
  if (kind === "subprocess") inner += `<rect x="1" y="1" width="3.5" height="${h - 2}" fill="${color}"/><rect x="${w - 4.5}" y="1" width="3.5" height="${h - 2}" fill="${color}"/>`;
  svg.innerHTML = inner;
  return svg;
}

/** A block of a look as a ghost: under the pointer, or on the grid where a click puts it. */
function ghostEl(look, cell, cls = "flow-ghost", f = 1) {
  const g = el("div", {
    class: `${cls} k-${look.kind}${look.fill ? " filled" : ""}`,
    style: `width:${KIND_W[look.kind] * cell}px;height:${MIN_H[look.kind] * cell}px;--c:${look.color};--ink:${contrast(look.color)};font-size:${13 * (cell / REF) * f}px`,
  }, KIND_NAMES[look.kind]);
  const shape = shapeEl(look.kind);
  if (shape) g.prepend(shape);
  return g;
}

/** The last part of a path: the file name. */
const baseName = (f) => String(f).split(/[\\/]/).pop();

function autosize(ta) {
  ta.style.height = "0px";
  ta.style.height = `${ta.scrollHeight}px`;
}

/** The triangle of an arrow with its tip at `tip`, coming from `from`. */
function arrowPoints(tip, from, size) {
  let ux = tip[0] - from[0];
  let uy = tip[1] - from[1];
  const n = Math.hypot(ux, uy) || 1;
  ux /= n;
  uy /= n;
  const bx = tip[0] - ux * size;
  const by = tip[1] - uy * size;
  const w = size * 0.55;
  return [[tip[0], tip[1]], [bx - uy * w, by + ux * w], [bx + uy * w, by - ux * w]];
}


export class FlowEditor {
  /**
   * stage: the element that holds the canvas. hooks: onCommit(ds), onLive(ds), onTool(), onSelection(ds, info),
   * modal(opts), confirm(title, text, ok).
   */
  constructor(stage, hooks) {
    this.stage = stage;
    this.hooks = hooks;
    this.canvas = el("canvas", { class: "grid-canvas" });
    this.svg = document.createElementNS(SVG, "svg");
    this.svg.setAttribute("class", "rel-links");
    // what is drawn, and under it the wide invisible strokes the pointer hits (kept apart: a hover
    // restyles the first without replacing the second)
    this.svgVis = document.createElementNS(SVG, "g");
    this.svgHit = document.createElementNS(SVG, "g");
    this.svg.append(this.svgHit, this.svgVis);
    this.layer = el("div", { class: "rel-layer" });
    this.overlay = el("div", { class: "overlay" });
    this.coords = el("div", { class: "coords" });
    // the groups: rectangles under the arrows, their names on tabs above them
    this.groupLayer = el("div", { class: "sw-groups" });
    stage.append(this.canvas, this.groupLayer, this.svg, this.layer, this.overlay, this.coords);
    this.ctx = this.canvas.getContext("2d");
    this.ds = null;
    // a kind of block (the legend) or "recent:<look>" (the bottom bar): placed by a click on the grid;
    // "select" (select and move); "group" (an area: a group around what is inside)
    this.tool = null;
    this.gels = new Map(); // group id → { box, tab }
    this.groupHover = null; // the group under the pointer
    this.ghostAt = null; // the cell under the pointer while a place tool is on (its ghost)
    this.selection = null; // the area of the select tool { x, y, w, h } (grid lines), moved with the blocks inside
    this.els = new Map(); // block id → { box, sig, fresh }
    this.editing = null; // { id, orig } the block being edited (move, width, text)
    this.hover = null; // the block under the pointer
    this.edgeHover = null; // the arrow under the pointer
    this.highlight = null; // the color hovered in the legend
    this.drag = null;
    this.pointer = null;
    this.focus = null; // a block whose text gets the focus once built
    this.visible = true;
    onIconLoaded(() => this.render());
    new ResizeObserver(() => this.render()).observe(stage);
    stage.addEventListener("pointerdown", (e) => this.onDown(e));
    stage.addEventListener("pointermove", (e) => this.onMove(e));
    stage.addEventListener("pointerleave", () => {
      if (!this.drag && this.ds && this.visible) {
        this.pointer = null;
        this.setHover(null);
        this.render();
        this.reportSelection();
      }
    });
    stage.addEventListener("dblclick", (e) => this.onDouble(e));
    window.addEventListener("pointermove", (e) => this.drag && this.onDragMove(e));
    window.addEventListener("pointerup", (e) => this.drag && this.onUp(e));
    stage.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    stage.addEventListener("contextmenu", (e) => e.preventDefault());
    this.layer.addEventListener("input", (e) => this.onInput(e));
    this.layer.addEventListener("keydown", (e) => this.onFieldKey(e));
    // the file of a subprocess: a click opens it
    this.layer.addEventListener("click", (e) => {
      const f = e.target.closest?.(".flow-file");
      if (f && this.tool !== "select") this.openLinked(f.dataset.file);
    });
    // which linked files can be reached: asked to the server now and then (a file may go away)
    this.missing = new Set();
    this.filesTimer = setInterval(() => this.checkFiles(), 4000);
  }

  get schema() {
    return this.ds?.doc.schema;
  }

  setVisible(on) {
    this.visible = on;
    // the attribute, not the property: an <svg> has no `hidden` property (it would stay on screen)
    for (const e of [this.canvas, this.groupLayer, this.svg, this.layer, this.overlay, this.coords]) e.toggleAttribute("hidden", !on);
    if (on) {
      for (const x of this.els.values()) x.fresh = true;
      this.setStageTool();
      this.stage.style.cursor = "";
      this.render();
    }
  }

  setStageTool() {
    this.stage.dataset.tool = this.tool === "select" || this.tool === "group" ? this.tool : this.tool ? "flow" : "";
  }

  setDoc(ds) {
    this.cancelDrag();
    for (const e of this.els.values()) e.box.remove();
    this.els.clear();
    for (const g of this.gels.values()) g.box.remove();
    this.gels.clear();
    this.editing = null;
    this.hover = null;
    this.groupHover = null;
    this.ghostAt = null;
    this.edgeHover = null;
    this.selection = null;
    this.ds = ds;
    if (ds && !ds.view) {
      ds.view = { ox: 64, oy: 96, cell: 32 };
      const b = bounds(ds.doc.schema);
      if (b) this.fit(b);
    }
    this.changed();
  }

  changed() {
    if (this.ds) {
      for (const e of this.els.values()) e.sig = null;
      if (this.editing && !findBlock(this.schema, this.editing.id)) this.editing = null;
      if (this.edgeHover && !findEdge(this.schema, this.edgeHover)) this.edgeHover = null;
      if (this.groupHover && !findGroup(this.schema, this.groupHover)) this.groupHover = null;
      if (this.tool?.startsWith?.("recent:") && !this.placeSpec()) this.tool = null;
      this.hooks.onTool?.(); // the hint may change (an empty scheme, or one no longer empty)
      this.checkFiles();
    }
    this.render();
    this.reportSelection();
  }

  commit() {
    syncColors(this.schema);
    this.hooks.onCommit?.(this.ds);
    this.render();
  }

  /** The scheme's text size, for the number field at the top right of the shell (`fontSize` of the file). */
  get fontSize() {
    return fontSizeOf(this.schema?.fontSize);
  }

  /** The limits of the text size: [min, max, default]. */
  get fontLimits() {
    return [MIN_FONT, MAX_FONT, FONT_SIZE];
  }

  /** Changes the text size: while the field changes a preview (`done` false), then one undo step (`done` true). */
  setFontSize(n, done) {
    if (!this.ds) return;
    if (fontSizeOf(n) !== this.fontSize) {
      setFontSize(this.schema, n);
      this.live();
    }
    if (done) this.commit();
  }

  live() {
    this.hooks.onLive?.(this.ds);
    this.render();
  }

  /** Every color used in the scheme ("In this scheme" of every color field): blocks, then groups. */
  usedColors() {
    const s = this.schema;
    return [...new Set([...(s?.blocks ?? []).map((b) => b.color), ...(s?.groups ?? []).map((g) => g.color), ...(s?.edges ?? []).map((e) => e.color)].filter(Boolean))];
  }

  // ------------------------------------------------------------ view

  /** The whole scheme in view (a cell 48 px at most); `axis` "x" or "y": only its width or only its height (`fitCells`). */
  fit(b = this.schema && bounds(this.schema), axis = null) {
    if (!this.ds) return;
    Object.assign(this.ds.view, fitCells(this.ds.view, b, this.stage.getBoundingClientRect(), { axis, min: MIN_CELL, max: MAX_CELL, cap: 48 }));
    this.render();
  }

  /** Only the height ("y") or only the width ("x") of the scheme fits the canvas. */
  fitAxis(axis) {
    this.fit(undefined, axis);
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
    if (!this.ds || !this.visible) return;
    if (e.target !== this.canvas && !this.svg.contains(e.target) && !this.layer.contains(e.target) && !this.overlay.contains(e.target)) return;
    e.preventDefault();
    const r = this.stage.getBoundingClientRect();
    this.zoomAt(e.clientX - r.left, e.clientY - r.top, this.ds.view.cell * Math.exp(-e.deltaY * 0.0015));
  }

  local(e) {
    const r = this.stage.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  /** The grid crossing nearest to a stage point. */
  pointAt([sx, sy]) {
    const v = this.ds.view;
    return [Math.round((sx - v.ox) / v.cell), Math.round((sy - v.oy) / v.cell)];
  }

  cellAt([sx, sy]) {
    const v = this.ds.view;
    return [Math.floor((sx - v.ox) / v.cell), Math.floor((sy - v.oy) / v.cell)];
  }

  /** A point in cells on the stage. */
  screen([x, y]) {
    const v = this.ds.view;
    return [x * v.cell + v.ox, y * v.cell + v.oy];
  }

  // ------------------------------------------------------------ tools, hint, keyboard

  /**
   * The bottom bar: a "create block" button for each of the last five looks placed (kind, color, fill;
   * no two alike, the latest first: the bar grows to the left), or a Process one before any; then the
   * group tool.
   */
  toolButtons(toolButton) {
    const recent = this.recentLooks();
    const nth = ["last", "2nd last", "3rd last", "4th last", "5th last"];
    const place = recent.length
      ? recent.map((r, i) => toolButton(`recent:${lookKey(r)}`, `Block like the ${nth[i]} placed: ${KIND_NAMES[r.kind]}, ${r.color}${r.fill ? ", filled" : ""} — click the grid to place one · Ctrl: the tool stays on${i ? "" : " (O)"}`,
        miniBlock(r), () => this.setTool(this.tool === `recent:${lookKey(r)}` ? null : `recent:${lookKey(r)}`)))
      : [toolButton("process", "Block: click the grid to place a Process one · Ctrl: the tool stays on (O)",
        miniBlock({ kind: "process", color: KIND_COLORS.process, fill: KIND_FILL.process }), () => this.setTool(this.tool === "process" ? null : "process"))];
    return [
      ...place,
      toolButton("group", "Group: drag an area around some blocks; a rectangle with a name follows them (G)", bi("bounding-box-circles", 17), () => this.setTool(this.tool === "group" ? null : "group")),
    ];
  }

  /** The bottom bar grows to the left as looks are placed (the shell keeps its right end still). */
  get toolBarGrowsLeft() {
    return true;
  }

  /** The last five looks of the blocks placed (the last in the list first), no two alike. */
  recentLooks() {
    const out = [];
    const seen = new Set();
    for (const b of [...(this.schema?.blocks ?? [])].reverse()) {
      const k = lookKey(b);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ kind: b.kind, color: b.color, fill: b.fill });
      if (out.length === 5) break;
    }
    return out;
  }

  /** What the place tool makes: { kind, color?, fill? }, or null. */
  placeSpec(tool = this.tool) {
    if (typeof tool !== "string") return null;
    if (KINDS.includes(tool)) return { kind: tool };
    if (tool.startsWith("recent:")) return this.recentLooks().find((x) => lookKey(x) === tool.slice(7)) ?? null;
    return null;
  }

  setTool(tool) {
    this.autoTool = false; // turned on by hand (or off)
    if (this.editing) this.finishEdit(true);
    this.tool = tool === "select" || tool === "group" || this.placeSpec(tool) ? tool : null;
    this.selection = null;
    this.hover = null;
    this.groupHover = null;
    this.ghostAt = null;
    this.setStageTool();
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  hintText() {
    if (this.drag?.type === "connect") return "Drop on a block: the arrow goes into its input · right click: cancel";
    if (this.drag?.type === "place" && this.drag.active) return "Drop the block on the grid · right click: cancel";
    if (this.drag?.type === "area") return "Release: a group around the blocks wholly inside";
    if (this.editing) return "Type the text · drag the arrows to move it, the handle to change its width · Enter or right click: done";
    if (this.tool === "select") return this.selection ? "Drag the center icon to move the area and the blocks inside, or delete them with the bin · right click: drop the area" : "Drag an area between grid crossings · right click: done";
    if (this.tool === "group") return "Drag an area around the blocks of the group · Ctrl: the tool stays on · right click: done";
    const spec = this.placeSpec();
    if (spec) return `Click the grid to place a ${KIND_NAMES[spec.kind]} block${spec.color ? " like this one" : ""} · Ctrl: the tool stays on · right click: done`;
    if (this.ds && !this.schema.blocks.length) return "Drag a block from the legend onto the grid (or double-click the grid for a Process block)";
    return null;
  }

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
      this.askDelete(this.editing.id);
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const k = e.key.toLowerCase();
    const kind = KINDS.find((x) => KIND_KEYS[x] === k);
    if (kind) this.setTool(this.tool === kind ? null : kind);
    else if (k === "s") this.setTool(this.tool === "select" ? null : "select");
    else if (k === "g") this.setTool(this.tool === "group" ? null : "group");
    else if (k === "o") {
      const first = this.recentLooks()[0];
      const t = first ? `recent:${lookKey(first)}` : "process";
      this.setTool(this.tool === t ? null : t);
    }
    else if (k === "f") this.fit();
    else if (k === "+" || k === "=") this.zoomBy(1.25);
    else if (k === "-") this.zoomBy(0.8);
    else return false;
    return true;
  }

  /** Right click / Esc: stops a drag, then the edit of a block, then the tool. */
  cancel() {
    if (this.drag) return this.cancelDrag();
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

  // ------------------------------------------------------------ blocks

  /** A block of `kind` (or of a look { kind, color, fill }) centered on the cell (x, y); its text is ready to be typed. */
  place(spec, [cx, cy]) {
    const look = typeof spec === "string" ? { kind: spec } : spec;
    const w = KIND_W[look.kind];
    const b = addBlock(this.schema, { kind: look.kind, color: look.color, fill: look.fill, x: cx - Math.floor(w / 2), y: cy });
    this.commit();
    this.startEdit(b.id);
    return b;
  }

  startEdit(id) {
    const b = findBlock(this.schema, id);
    if (!b) return;
    if (this.editing && this.editing.id !== id) this.finishEdit(true);
    this.leaveField();
    if (!this.editing) this.editing = { id, orig: structuredClone(b) };
    this.focus = id;
    this.hover = null;
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  /** Ends the edit of a block: keeps the changes (one undo step), or puts it back. */
  finishEdit(keep) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    const b = findBlock(this.schema, ed.id);
    if (b) {
      if (!keep) Object.assign(b, ed.orig);
      else {
        b.text = b.text.trim();
        if (JSON.stringify(b) !== JSON.stringify(ed.orig)) this.commit();
      }
    }
    this.leaveField();
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  /**
   * After a dialog: is the same document still shown? (Another tab shown meanwhile cancels the action.)
   * The objects read before the dialog may be stale (a reload replaces them): look them up again by id.
   */
  still(ds) {
    return !!ds && this.ds === ds;
  }

  async askDelete(id) {
    const b = findBlock(this.schema, id);
    if (!b) return;
    const n = this.schema.edges.filter((e) => e.from === id || e.to === id).length;
    const ds = this.ds;
    const ok = await this.hooks.confirm(`Delete ${blockName(this.schema, id)}?`, n ? `The block and its ${n === 1 ? "arrow" : `${n} arrows`} are removed.` : "The block is removed.", "Delete");
    const cur = ok && this.still(ds) ? findBlock(this.schema, id) : null;
    if (!cur) return;
    if (this.editing?.id === id) this.editing = null;
    deleteItem(this.schema, id); // its arrows go with it, and a group left empty
    this.setHover(null);
    this.commit();
  }

  /** The select tool's bin: every block wholly inside the area goes, once confirmed. */
  async askDeleteArea() {
    const sel = this.selection;
    if (!sel) return;
    const list = this.schema.blocks.filter((x) => inside(sel, x));
    if (!list.length) {
      toast("No block wholly inside the area", true);
      return;
    }
    const ids = new Set(list.map((b) => b.id));
    const n = this.schema.edges.filter((e) => ids.has(e.from) || ids.has(e.to)).length;
    const ds = this.ds;
    const ok = await this.hooks.confirm(
      `Delete ${list.length === 1 ? blockName(this.schema, list[0].id) : `${list.length} blocks`}?`,
      `Everything wholly inside the area is removed${n ? `, with ${n === 1 ? "1 arrow" : `${n} arrows`}` : ""}.`,
      "Delete",
    );
    if (!ok || !this.still(ds)) return;
    if (this.editing && ids.has(this.editing.id)) this.editing = null;
    if (!deleteArea(this.schema, sel)) return;
    this.hover = null;
    this.groupHover = null;
    this.commit();
    this.hooks.onTool?.();
  }

  // ------------------------------------------------------------ groups

  /** The settings of a group: name, color, padding (cells). Resolves the values or null. */
  async groupDialog({ title, group, count, onChange }) {
    const name = el("input", { type: "text", spellcheck: "false", autocomplete: "off", value: group.name });
    const color = colorField({ color: group.color, used: [...new Set([GROUP_COLOR, ...this.usedColors()])], onChange: (c) => onChange?.({ color: c }) });
    const padding = numField({ value: group.padding, min: 0, max: MAX_PADDING, step: 1, width: 52 });
    padding.addEventListener("input", () => {
      const v = Number(padding.value);
      if (padding.value !== "" && v >= 0 && v <= MAX_PADDING) onChange?.({ padding: v });
    });
    padding.addEventListener("keydown", (e) => e.stopPropagation());
    name.addEventListener("input", () => onChange?.({ name: name.value }));
    const ok = await this.hooks.modal({
      title,
      side: !!onChange,
      wide: true,
      body: [
        el("label", { class: "lbl" }, "Name"), name,
        el("label", { class: "lbl gap" }, "Color"), color.root,
        el("label", { class: "lbl gap" }, "Padding ", el("span", { class: "muted" }, "· the room around the blocks")),
        el("div", { class: "if-inline" }, padding.wrap, el("span", { class: "unit" }, "cells")),
        el("div", { class: "where" }, `${count === 1 ? "1 element" : `${count} elements`} inside: the rectangle follows them when they move.`),
      ],
      ok: group.id ? "Save" : "Create",
      focus: name,
      select: true,
      validate: () => {
        if (!name.value.trim()) return "The name is required";
        const v = Number(padding.value);
        return padding.value === "" || v < 0 || v > MAX_PADDING ? `Padding: from 0 to ${MAX_PADDING} cells` : null;
      },
    });
    return ok ? { name: name.value.trim(), color: color.get(), padding: Number(padding.value) } : null;
  }

  /** A group around what is wholly inside an area (asks its name, color and padding). */
  async createGroup(area) {
    const members = topLevelIn(this.schema, area);
    if (!members.length) {
      toast("No block wholly inside the area", true);
      return;
    }
    const ds = this.ds;
    const v = await this.groupDialog({ title: "New group", group: { name: "Group", color: GROUP_COLOR, padding: GROUP_PADDING }, count: members.length });
    if (!v || !this.still(ds)) return;
    try {
      addGroup(this.schema, { ...v, members: members.filter((m) => findBlock(this.schema, m) || findGroup(this.schema, m)) });
    } catch (e) {
      toast(e.message, true);
      return;
    }
    this.commit();
  }

  async editGroup(id) {
    const g = findGroup(this.schema, id);
    if (!g) return;
    const ds = this.ds;
    const orig = structuredClone(g);
    const cur = () => (this.still(ds) ? findGroup(this.schema, id) : null);
    const v = await this.groupDialog({
      title: `Group ${g.id}`, group: g, count: g.members.length,
      onChange: (props) => {
        if (!cur()) return;
        try {
          setGroup(this.schema, id, props);
        } catch {
          return;
        }
        this.render();
      },
    });
    const c = cur();
    if (!c) return;
    Object.assign(c, orig);
    if (!v) return this.render();
    setGroup(this.schema, id, v);
    if (JSON.stringify(c) !== JSON.stringify(orig)) this.commit();
    else this.render();
  }

  /**
   * Deletes a group, asking first whether what it holds goes too (blocks and groups inside it, with
   * their links) or only its rectangle.
   */
  async askDeleteGroup(id) {
    const g = findGroup(this.schema, id);
    if (!g) return;
    const ds = this.ds;
    const inside = [...descendants(this.schema, id)];
    const items = this.schema.blocks.filter((x) => inside.includes(x.id)).length;
    const groups = inside.filter((m) => findGroup(this.schema, m)).length;
    const n = (k, a, b) => `${k} ${k === 1 ? a : b}`;
    const what = [items ? n(items, "block", "blocks") : null, groups ? n(groups, "group", "groups") : null].filter(Boolean).join(" and ");
    const choice = await this.hooks.modal({
      title: `Delete the group “${g.name}”?`,
      body: [el("p", {}, `It holds ${what}. Delete ${items + groups === 1 ? "it" : "them"} too, or only the group's rectangle?`)],
      ok: "Delete all",
      danger: true,
      extra: [{ label: "Only the group", value: "group", title: "The blocks inside stay where they are" }],
    });
    if (!choice || !this.still(ds) || !findGroup(this.schema, id)) return;
    if (choice === "group") deleteItem(this.schema, id);
    else deleteGroupAll(this.schema, id);
    this.groupHover = null;
    this.commit();
  }

  /** The whole rectangle of a group goes into the select tool: its center icon moves it. */
  selectGroup(id) {
    const r = groupRect(this.schema, id);
    if (!r) return;
    if (this.editing) this.finishEdit(true);
    this.tool = "select";
    this.setStageTool();
    this.selection = { ...r };
    this.hover = null;
    this.groupHover = null;
    this.hooks.onTool?.();
    this.render();
  }

  /** The deepest group whose rectangle holds the stage point p, or null. */
  groupAt(p) {
    const v = this.ds.view;
    const x = (p[0] - v.ox) / v.cell;
    const y = (p[1] - v.oy) / v.cell;
    let best = null;
    let bestArea = Infinity;
    for (const g of this.schema.groups) {
      const r = groupRect(this.schema, g.id);
      if (!r || x < r.x || y < r.y || x > r.x + r.w || y > r.y + r.h) continue;
      if (r.w * r.h < bestArea) {
        best = g.id;
        bestArea = r.w * r.h;
      }
    }
    return best;
  }

  async askDeleteEdge(id) {
    const e = findEdge(this.schema, id);
    if (!e) return;
    const out = e.out ? findBlock(this.schema, e.from)?.outputs?.find((o) => o.id === e.out) : null;
    const ds = this.ds;
    const ok = await this.hooks.confirm("Delete this arrow?", `It goes from ${blockName(this.schema, e.from)}${out ? ` (${out.label || "output"})` : ""} to ${blockName(this.schema, e.to)}.`, "Delete");
    const cur = ok && this.still(ds) ? findEdge(this.schema, id) : null;
    if (!cur) return;
    this.schema.edges.splice(this.schema.edges.indexOf(cur), 1);
    this.edgeHover = null;
    this.commit();
  }

  /** The settings of an arrow: its text (in its middle), color and line. */
  async edgeSettings(id) {
    const e = findEdge(this.schema, id);
    if (!e) return;
    const out = e.out ? findBlock(this.schema, e.from)?.outputs?.find((o) => o.id === e.out) : null;
    const label = el("input", { type: "text", spellcheck: "false", autocomplete: "off", value: e.label ?? "", placeholder: "Optional: shown in the middle of the arrow" });
    const color = colorField({ color: e.color ?? EDGE_COLOR, used: [...new Set([EDGE_COLOR, ...this.usedColors()])] });
    const style = lineStyleField(e.dash);
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: "Arrow",
      body: [
        el("div", { class: "where rel-linkends" }, "From ", el("strong", {}, blockName(this.schema, e.from)), out ? ` (${out.label || "output"})` : "", " to ", el("strong", {}, blockName(this.schema, e.to))),
        el("label", { class: "lbl gap" }, "Text ", el("span", { class: "muted" }, "(optional)")), label,
        el("label", { class: "lbl gap" }, "Color"), color.root,
        el("label", { class: "lbl gap" }, "Line"), style.root,
      ],
      ok: "Save",
      focus: label,
      select: true,
      wide: true,
    });
    const cur = ok && this.still(ds) ? findEdge(this.schema, id) : null;
    if (!cur) return;
    const before = JSON.stringify(cur);
    setEdge(this.schema, cur, { label: label.value, color: color.get(), dash: style.get() });
    if (JSON.stringify(cur) !== before) this.commit();
  }

  /** The color of a block, and whether it fills the block or is only its border. */
  async blockColor(id) {
    const b = findBlock(this.schema, id);
    if (!b) return;
    const color = colorField({ color: b.color, used: this.usedColors() });
    const fillIn = el("input", { type: "checkbox", checked: b.fill });
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: `Color of ${blockName(this.schema, id)}`,
      body: [
        color.root,
        b.kind === "note" ? null : el("label", { class: "check toggle" }, fillIn, el("span", { class: "sw-ui" }), "Fill the background (off: only the border)"),
      ],
      ok: "Save",
      wide: true,
    });
    if (!ok || !this.still(ds) || !findBlock(this.schema, id)) return;
    const to = { color: color.get(), fill: b.kind === "note" ? b.fill : fillIn.checked };
    // the other blocks of the same kind: the same change, if wanted (by id: the objects may be replaced by a reload)
    const others = this.schema.blocks.filter((x) => x.id !== id && x.kind === b.kind && (x.color !== to.color || x.fill !== to.fill)).map((x) => x.id);
    let targets = [id];
    if (others.length && (b.color !== to.color || b.fill !== to.fill)) {
      const n = others.length + 1;
      const all = await this.hooks.modal({
        title: `All the ${KIND_NAMES[b.kind]} blocks?`,
        body: [el("p", {}, `Give the same ${b.kind === "note" ? "color" : "color and fill"} to all the ${n} ${KIND_NAMES[b.kind]} blocks of this scheme, or only to this one?`)],
        ok: `All ${n}`,
        cancel: "Only this one",
      });
      if (!this.still(ds)) return;
      if (all) targets = [id, ...others];
    }
    for (const tid of targets) {
      const x = findBlock(this.schema, tid);
      if (!x) continue;
      x.color = to.color;
      x.fill = to.fill;
    }
    this.commit();
  }

  // ------------------------------------------------------------ subprocess files, loop side, note arrows

  /** Which linked files can't be reached (the server looks); the blocks show it. */
  async checkFiles() {
    if (!this.ds || !this.visible) return;
    const files = [...new Set(this.schema.blocks.filter((b) => b.kind === "subprocess" && b.file).map((b) => b.file))];
    let missing = new Set();
    if (files.length) {
      const r = await api.post("/api/exists", { files });
      if (r.status !== 200) return;
      missing = new Set(files.filter((f) => r.exists?.[f] === false));
    }
    if ([...missing].sort().join("|") !== [...this.missing].sort().join("|")) {
      this.missing = missing;
      this.render();
    }
  }

  async openLinked(file) {
    if (this.missing.has(file)) {
      toast(`Not found: ${file}`, true);
      return;
    }
    const r = await api.post("/api/open-linked", { file });
    if (r.status !== 200) toast(r.error ?? `Can't open ${file}`, true);
  }

  /** The scheme a subprocess stands for: picked from the same drop-down as + Open (anchor: the button clicked). */
  linkFile(id, anchor) {
    const b = findBlock(this.schema, id);
    if (!b) return;
    this.hooks.pickScheme?.({
      title: `Link ${blockName(this.schema, id)} to…`,
      anchor,
      onPick: (file) => {
        if (!findBlock(this.schema, id)) return;
        setBlock(this.schema, id, { file });
        this.commit();
        this.checkFiles();
      },
    });
  }

  /** The subprocess no longer stands for a scheme. */
  unlinkFile(id) {
    const b = findBlock(this.schema, id);
    if (!b?.file) return;
    setBlock(this.schema, id, { file: null });
    this.commit();
  }

  /** A loop's "loop" output goes to the other side. */
  swapSide(id) {
    const b = findBlock(this.schema, id);
    if (!b || b.kind !== "loop") return;
    b.side = b.side === "l" ? "r" : "l";
    this.commit();
  }

  /** Puts the notes' arrows `list` ({id, side, x, y} as they were) at (x + dx, y + dy). */
  movePointers(list, dx, dy) {
    for (const it of list ?? []) {
      const q = findBlock(this.schema, it.id)?.pointers?.find((x) => x.side === it.side);
      if (q) Object.assign(q, { x: it.x + dx, y: it.y + dy });
    }
  }

  /** Removes a note's arrow (key "noteId|side"). */
  removePointer(key) {
    const [id, side] = key.split("|");
    const b = findBlock(this.schema, id);
    if (!b?.pointers) return;
    b.pointers = b.pointers.filter((q) => q.side !== side);
    if (!b.pointers.length) delete b.pointers;
    this.ptrHover = null;
    this.commit();
  }

  /** The dot (stage px) a note's arrow ends in (key "noteId|side"), or null. */
  ptrPoint(key) {
    const [id, side] = String(key).split("|");
    const q = findBlock(this.schema, id)?.pointers?.find((x) => x.side === side);
    return q ? this.screen([q.x + 0.5, q.y + 0.5]) : null;
  }

  /** The outputs of a decision: their labels, more or fewer (at least one); arrows of removed ones go. */
  async editOutputs(id) {
    const b = findBlock(this.schema, id);
    if (!b || b.kind !== "decision") return;
    const rows = b.outputs.map((o) => ({ id: o.id, label: o.label }));
    const list = el("div", { class: "flow-outs" });
    // the number of a row is its handle: dragged up or down, the row moves (the outputs go left to right in this order)
    const reorder = (e, row) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const rowEl = e.currentTarget.closest(".flow-out-row");
      rowEl.classList.add("dragging");
      const move = (ev) => {
        const others = [...list.children].filter((c) => c !== rowEl);
        let to = others.length;
        for (let i = 0; i < others.length; i++) {
          const q = others[i].getBoundingClientRect();
          if (ev.clientY < q.top + q.height / 2) {
            to = i;
            break;
          }
        }
        const from = rows.indexOf(row);
        if (to === from) return;
        rows.splice(from, 1);
        rows.splice(to, 0, row);
        list.insertBefore(rowEl, others[to] ?? null);
      };
      const up = () => {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        show();
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
    };
    const show = () => fill(list, rows.map((r, i) => {
      const input = el("input", { type: "text", value: r.label, spellcheck: "false", autocomplete: "off", placeholder: `Output ${i + 1}` });
      input.addEventListener("input", () => { r.label = input.value; });
      const joined = r.id && edgeFrom(this.schema, b.id, r.id);
      return el("div", { class: "flow-out-row" },
        el("span", { class: "flow-out-n", title: "Drag to change the order (outputs go left to right in this order)", onpointerdown: (e) => reorder(e, r) }, String(i + 1)),
        input,
        el("span", { class: "muted flow-out-to", title: joined ? blockName(this.schema, joined.to) : "" }, joined ? `→ ${blockName(this.schema, joined.to)}` : "not joined"),
        el("button", { type: "button", class: "btn flow-out-del", title: "Remove this output (and its arrow)", disabled: rows.length <= 1, onclick: () => { rows.splice(i, 1); show(); } }, bi("trash3", 12)));
    }));
    show();
    const add = el("button", { type: "button", class: "btn", onclick: () => { rows.push({ label: "" }); show(); list.querySelector("input:last-of-type")?.focus(); } }, bi("plus-lg", 12), " Add output");
    const ds = this.ds;
    const ok = await this.hooks.modal({ title: `Outputs of ${blockName(this.schema, id)}`, body: [list, el("div", { class: "flow-out-add" }, add)], ok: "Save", wide: true });
    if (!ok || !this.still(ds) || !findBlock(this.schema, id)) return;
    // rows added in the dialog are new outputs (never an old one with the same label)
    setOutputs(this.schema, id, rows.map((r, i) => (r.id ? { id: r.id, label: r.label.trim() || `Output ${i + 1}` } : { new: true, label: r.label.trim() || `Output ${i + 1}` })));
    this.commit();
  }

  // ------------------------------------------------------------ text fields

  leaveField() {
    const a = document.activeElement;
    if (a?.tagName === "TEXTAREA" && this.layer.contains(a)) a.blur();
  }

  onInput(e) {
    const t = e.target;
    if (!t.matches(".flow-text-in")) return;
    const b = findBlock(this.schema, t.closest(".flow-block")?.dataset.id);
    if (!b) return;
    b.text = t.value;
    autosize(t);
    this.live();
  }

  onFieldKey(e) {
    const t = e.target;
    if (t.tagName !== "TEXTAREA") return;
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      this.finishEdit(true);
    } else if (e.key === "Escape") this.finishEdit(true);
  }

  onDouble(e) {
    if (!this.ds || !this.visible) return;
    if (e.target.closest?.("textarea, button")) return;
    // a group's name: the whole rectangle into move (also with the select tool on)
    const tab = e.target.closest?.(".sw-gname");
    if (tab) {
      this.selectGroup(tab.dataset.group);
      return;
    }
    if (this.tool === "select" || this.tool === "group") return;
    const box = e.target.closest?.(".flow-block");
    if (box) {
      this.startEdit(box.dataset.id);
      return;
    }
    const edge = e.target.closest?.("[data-edge]");
    if (edge) {
      this.edgeSettings(edge.dataset.edge);
      return;
    }
    if ((e.target === this.canvas || this.groupLayer.contains(e.target)) && !this.tool) this.place("process", this.cellAt(this.local(e)));
  }

  // ------------------------------------------------------------ pointer

  setHover(id) {
    if (this.hover === id) return;
    this.hover = id;
    this.render();
  }

  onDown(e) {
    if (!this.ds || !this.visible) return;
    const p = this.local(e);
    this.pointer = p;
    // the select tool that a left drag from the background turned on goes off at the right button
    // (the view still pans with it)
    if (e.button === 2 && this.autoTool && this.tool === "select" && !this.drag) this.setTool(null);
    if (e.button === 2 && this.layer.contains(document.activeElement)) {
      e.preventDefault();
      this.finishEdit(true);
      return;
    }
    const t = e.target;
    if (e.button === 0 && t.closest?.("textarea")) return;
    this.leaveField();
    if (e.button === 0 && t.closest?.("button")) return;
    if (t !== this.canvas && !this.groupLayer.contains(t) && !this.svg.contains(t) && !this.layer.contains(t) && !this.overlay.contains(t)) return;
    const background = t === this.canvas || this.svg.contains(t) || this.groupLayer.contains(t);
    // select and move: a new area anywhere, or the area's center icon to move it with what is inside
    if (this.tool === "select" && e.button === 0) {
      e.preventDefault();
      if (t.closest?.("[data-h]")?.dataset.h === "seldel" && this.selection) {
        this.askDeleteArea();
        return;
      }
      if (t.closest?.("[data-h]")?.dataset.h === "selmove" && this.selection) {
        const items = this.schema.blocks.filter((x) => inside(this.selection, x)).map((x) => ({ id: x.id, x: x.x, y: x.y }));
        // the notes' arrows pointing at a cell of the area move with it (as in the grid scheme), whatever their note does
        const sel = this.selection;
        const ptrs = this.schema.blocks.flatMap((x) => (x.pointers ?? [])
          .filter((q) => q.x >= sel.x && q.x < sel.x + sel.w && q.y >= sel.y && q.y < sel.y + sel.h)
          .map((q) => ({ id: x.id, side: q.side, x: q.x, y: q.y })));
        this.drag = { type: "selmove", from: p, start: { ...sel }, items, ptrs, dx: 0, dy: 0 };
        return;
      }
      const a = this.pointAt(p);
      this.selection = null;
      this.drag = { type: "select", a, b: a };
      this.render();
      return;
    }
    // the group tool: an area
    if (this.tool === "group" && e.button === 0) {
      e.preventDefault();
      const a = this.pointAt(p);
      this.drag = { type: "area", a, b: a };
      this.hooks.onTool?.();
      this.render();
      return;
    }
    // a note's side circle (hover) or the dot of one of its arrows: dragged onto a cell (not while editing it)
    const ptr = t.closest?.("[data-ptr]");
    if (ptr && e.button === 0) {
      const [id, side] = ptr.dataset.ptr.split("|");
      const b = findBlock(this.schema, id);
      if (b && this.editing?.id !== id) {
        this.drag = { type: "pointer", id, side, start: b.pointers ? structuredClone(b.pointers) : undefined };
        this.ptrHover = null;
        e.preventDefault();
        return;
      }
    }
    const handle = t.closest?.("[data-h]");
    if (handle && this.editing && e.button === 0) {
      const b = findBlock(this.schema, this.editing.id);
      this.drag = handle.dataset.h === "move" ? { type: "move", id: b.id, from: p, start: { x: b.x, y: b.y } } : { type: "width", id: b.id, from: p, start: b.w };
      e.preventDefault();
      return;
    }
    // an output: an arrow from it (an output already joined: its arrow moves)
    const dot = t.closest?.(".flow-out-dot");
    if (dot && e.button === 0) {
      this.drag = { type: "connect", from: dot.dataset.id, out: dot.dataset.out || null, pos: p, target: null };
      this.stage.classList.add("dragging-link");
      this.hooks.onTool?.();
      e.preventDefault();
      return;
    }
    // while a block is being edited, a click on another one moves the edit there
    const box = t.closest?.(".flow-block")?.dataset.id;
    if (this.editing && e.button === 0 && box && box !== this.editing.id) {
      e.preventDefault();
      this.startEdit(box);
      return;
    }
    // a place tool: the block goes where the grid was clicked (the tool goes off, unless Ctrl is held)
    const spec = this.placeSpec();
    if (spec && e.button === 0 && background) {
      e.preventDefault();
      if (!(e.ctrlKey || e.metaKey)) this.setTool(null);
      this.place(spec, this.cellAt(p));
      return;
    }
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      this.drag = { type: "pan", button: e.button, start: p, view: { ...this.ds.view }, moved: false };
    } else if (e.button === 0 && background) {
      // a left drag from the background draws the area of the select tool (the view moves with the right button)
      e.preventDefault();
      const a = this.pointAt(p);
      this.drag = { type: "select", a, b: a, auto: true };
      this.render();
    }
  }

  /**
   * From the legend: a kind of block dragged onto the grid, its ghost under the pointer; dropped, the
   * block goes there. Without moving it is a click: the kind becomes the tool.
   */
  beginKindDrag(kind, e) {
    if (!this.ds || e.button !== 0) return;
    e.preventDefault();
    this.drag = { type: "place", kind, start: [e.clientX, e.clientY], active: false, cell: null };
  }

  /** Where a block of `kind` dropped at the stage point p goes: its top left cell, the block centered on p. */
  dropCell(kind, p) {
    const v = this.ds.view;
    return [Math.round((p[0] - v.ox) / v.cell - KIND_W[kind] / 2), Math.round((p[1] - v.oy) / v.cell - MIN_H[kind] / 2)];
  }

  onMove(e) {
    if (!this.ds || this.drag || !this.visible) return;
    this.pointer = this.local(e);
    const t = e.target;
    const onButtons = t.closest?.(".overlay .actions");
    const quiet = this.tool === "select" || this.tool === "group";
    // a place tool: its ghost on the grid, where a click puts the block
    if (this.placeSpec()) {
      const at = (t === this.canvas || this.svg.contains(t) || this.groupLayer.contains(t) || this.overlay.contains(t)) && !onButtons ? this.cellAt(this.pointer) : null;
      if (String(at) !== String(this.ghostAt)) {
        this.ghostAt = at;
        this.render();
      }
    }
    if (!onButtons && !t.closest?.(".flow-out-dot, .pt-corner")) {
      const block = quiet ? null : t.closest?.(".flow-block")?.dataset.id ?? null;
      // a group under the pointer (not over a block or an arrow): its buttons
      const group = block || quiet || this.tool || t.closest?.("[data-edge]") ? null : t.closest?.(".sw-gname")?.dataset.group ?? this.groupAt(this.pointer);
      if (group !== this.groupHover) {
        this.groupHover = group;
        this.render();
      }
      this.setHover(block);
    }
    // the dot of a note's arrow under the pointer: its delete button beside it (it stays while the pointer goes to it)
    if (!onButtons) {
      let ph = !this.tool ? t.closest?.(".ptr-dot")?.dataset.ptr ?? null : null;
      if (!ph && this.ptrHover) {
        const q = this.ptrPoint(this.ptrHover);
        if (q && Math.hypot(q[0] - this.pointer[0], q[1] - this.pointer[1]) < 34) ph = this.ptrHover;
      }
      if (ph !== this.ptrHover) {
        this.ptrHover = ph;
        this.render();
      }
    }
    if (!onButtons && !quiet) {
      const hit = t.closest?.("[data-edge]");
      let eh = hit ? hit.dataset.edge : null;
      if (!eh && this.edgeHover && !t.closest?.(".flow-block")) {
        const q = this.edgeButtonsAt(this.edgeHover);
        if (q && Math.abs(q[0] - this.pointer[0]) < 30 && this.pointer[1] > q[1] - 36 && this.pointer[1] < q[1] + 20) eh = this.edgeHover;
      }
      if (eh !== this.edgeHover) {
        this.edgeHover = eh;
        this.render();
      }
    }
    const c = this.cellAt(this.pointer);
    this.coords.textContent = `x ${c[0]}, y ${c[1]} · ${this.zoomLabel()}`;
    this.reportSelection();
  }

  onDragMove(e) {
    const d = this.drag;
    if (d.type !== "pan" && e.button === 2) {
      this.cancelDrag();
      return;
    }
    const p = this.local(e);
    const v = this.ds.view;
    if (d.type === "pan") {
      if (!d.moved && Math.hypot(p[0] - d.start[0], p[1] - d.start[1]) < 4) return;
      d.moved = true;
      this.stage.classList.add("panning");
      v.ox = d.view.ox + p[0] - d.start[0];
      v.oy = d.view.oy + p[1] - d.start[1];
    } else if (d.type === "pointer") {
      const b = findBlock(this.schema, d.id);
      const [cx, cy] = this.cellAt(p);
      const now = b?.pointers?.find((q) => q.side === d.side);
      if (b && (!now || now.x !== cx || now.y !== cy)) b.pointers = SIDES.map((c) => (c === d.side ? { side: c, x: cx, y: cy } : b.pointers?.find((q) => q.side === c))).filter(Boolean);
    } else if (d.type === "select" || d.type === "area") {
      d.b = this.pointAt(p);
    } else if (d.type === "selmove") {
      d.dx = Math.round((p[0] - d.from[0]) / v.cell);
      d.dy = Math.round((p[1] - d.from[1]) / v.cell);
      for (const it of d.items) Object.assign(findBlock(this.schema, it.id) ?? {}, { x: it.x + d.dx, y: it.y + d.dy });
      this.movePointers(d.ptrs, d.dx, d.dy);
      this.selection = { ...d.start, x: d.start.x + d.dx, y: d.start.y + d.dy };
    } else if (d.type === "move") {
      const b = findBlock(this.schema, d.id);
      if (!b) return; // deleted meanwhile (a reload)
      b.x = d.start.x + Math.round((p[0] - d.from[0]) / v.cell);
      b.y = d.start.y + Math.round((p[1] - d.from[1]) / v.cell);
    } else if (d.type === "width") {
      const b = findBlock(this.schema, d.id);
      if (!b) return;
      b.w = Math.max(MIN_W[b.kind], d.start + Math.round((p[0] - d.from[0]) / v.cell));
    } else if (d.type === "place") {
      if (!d.active) {
        if (Math.hypot(e.clientX - d.start[0], e.clientY - d.start[1]) < 4) return;
        d.active = true;
        const c = v.cell;
        d.ghost = ghostEl({ kind: d.kind, color: KIND_COLORS[d.kind], fill: KIND_FILL[d.kind] }, c, undefined, fontScale(this.schema));
        document.body.append(d.ghost);
        this.stage.classList.add("dragging-prop");
        this.hooks.onTool?.(); // the hint
      }
      // the ghost centered under the pointer; on the grid, where the block will land
      d.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%)`;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      d.cell = under && (under === this.canvas || this.svg.contains(under) || this.layer.contains(under)) ? this.dropCell(d.kind, p) : null;
    } else if (d.type === "connect") {
      d.pos = p;
      const under = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".flow-block");
      const id = under && this.layer.contains(under) ? under.dataset.id : null;
      d.target = id && !edgeProblem(this.schema, d.from, d.out, id) ? id : null;
    }
    this.render();
  }

  cancelDrag() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.stage.classList.remove("panning", "dragging-link");
    if (this.ds && d.type === "move") Object.assign(findBlock(this.schema, d.id) ?? {}, d.start);
    if (this.ds && d.type === "pointer") {
      const b = findBlock(this.schema, d.id);
      if (b && d.start) b.pointers = d.start;
      else if (b) delete b.pointers;
    }
    if (this.ds && d.type === "selmove") {
      for (const it of d.items) Object.assign(findBlock(this.schema, it.id) ?? {}, { x: it.x, y: it.y });
      this.movePointers(d.ptrs, 0, 0);
      this.selection = d.start;
    }
    if (this.ds && d.type === "width") {
      const b = findBlock(this.schema, d.id);
      if (b) b.w = d.start;
    }
    if (d.type === "connect") this.hooks.onTool?.();
    if (d.ghost) d.ghost.remove();
    this.stage.classList.remove("dragging-prop");
    this.render();
  }

  onUp(e) {
    const d = this.drag;
    if (d.type === "pan" && e.button !== d.button) return;
    if (d.type !== "pan" && e.button === 2) return this.cancelDrag();
    if (d.type !== "pan" && e.button !== 0) return;
    this.drag = null;
    this.stage.classList.remove("panning", "dragging-link", "dragging-prop");
    if (d.ghost) d.ghost.remove();
    if (d.type === "place") {
      if (!d.active) this.setTool(this.tool === d.kind ? null : d.kind); // a click: the tool
      else if (!d.cell) this.hooks.onTool?.();
      else {
        const b = addBlock(this.schema, { kind: d.kind, x: d.cell[0], y: d.cell[1] });
        this.commit();
        this.startEdit(b.id);
      }
    } else if (d.type === "pan") {
      if (d.button === 2 && !d.moved) this.cancel();
    } else if (d.type === "select" && d.auto) {
      // drawn from the background with no tool: the select tool comes on with that area, if it holds
      // something (an empty area just goes)
      const area = areaOf(d.a, d.b);
      if (area && topLevelIn(this.schema, area).length) {
        this.setTool("select");
        this.autoTool = true;
        this.selection = area;
        this.hooks.onTool?.();
      }
      this.render();
    } else if (d.type === "select") {
      this.selection = areaOf(d.a, d.b);
      this.hooks.onTool?.(); // the hint
    } else if (d.type === "area") {
      const area = areaOf(d.a, d.b);
      if (!(e.ctrlKey || e.metaKey)) this.setTool(null);
      else this.hooks.onTool?.();
      if (area) this.createGroup(area);
    } else if (d.type === "selmove") {
      if (d.dx || d.dy) this.commit();
    } else if (d.type === "move" || d.type === "width") {
      this.live();
    } else if (d.type === "pointer") {
      // a dot dropped on its own note: that arrow goes
      const b = findBlock(this.schema, d.id);
      const q = b?.pointers?.find((x) => x.side === d.side);
      if (b && q && q.x >= b.x && q.x < b.x + b.w && q.y >= b.y && q.y < b.y + b.h) {
        b.pointers = b.pointers.filter((x) => x !== q);
        if (!b.pointers.length) delete b.pointers;
      }
      if (JSON.stringify(b?.pointers) !== JSON.stringify(d.start)) this.commit();
    } else if (d.type === "connect") {
      this.hooks.onTool?.();
      if (d.target) {
        try {
          connect(this.schema, { from: d.from, out: d.out, to: d.target });
          this.commit();
        } catch (err) {
          toast(err.message, true);
        }
      }
    }
    this.render();
  }

  reportSelection() {
    clearTimeout(this.selTimer);
    this.selTimer = setTimeout(() => {
      if (!this.ds) return;
      this.hooks.onSelection?.(this.ds, {
        tool: this.tool ?? undefined,
        editing: this.editing?.id,
        cell: this.pointer ? this.cellAt(this.pointer) : undefined,
      });
    }, 300);
  }

  // ------------------------------------------------------------ drawing

  render() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  draw() {
    if (!this.visible) return;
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
      this.syncGroups();
      this.syncBlocks();
      this.svgVis.innerHTML = "";
      this.svgHit.innerHTML = "";
      this.svgVisHtml = "";
      this.svgHitHtml = "";
      fill(this.overlay);
      this.coords.textContent = "";
      return;
    }
    drawScene(ctx, GRID, NO_CELLS, this.ds.view, W, H, { background: BG });
    this.syncGroups();
    this.syncBlocks();
    this.drawEdges();
    this.drawOverlay();
    if (!this.pointer) this.coords.textContent = `${this.zoomLabel()}`;
  }

  signature(b) {
    return JSON.stringify([b.kind, b.text, b.color, b.fill, b.file, b.file && this.missing.has(b.file), this.editing?.id === b.id, this.highlight === b.color, fontScale(this.schema)]);
  }

  syncBlocks() {
    const list = this.ds ? this.schema.blocks : [];
    const alive = new Set(list.map((b) => b.id));
    for (const [id, x] of this.els) {
      if (!alive.has(id)) {
        x.box.remove();
        this.els.delete(id);
      }
    }
    if (!this.ds) return;
    // the scheme's text size: the blocks' CSS scales their texts by --fs
    this.layer.style.setProperty("--fs", String(fontScale(this.schema)));
    const { ox, oy, cell } = this.ds.view;
    const k = cell / REF;
    let grew = false;
    for (const b of list) {
      let x = this.els.get(b.id);
      if (!x) {
        x = { box: null, sig: null, fresh: true };
        this.els.set(b.id, x);
      }
      const sig = this.signature(b);
      const typing = document.activeElement?.tagName === "TEXTAREA" && x.box?.contains(document.activeElement);
      if (x.sig !== sig && !typing) {
        const box = this.build(b);
        if (x.box) x.box.replaceWith(box);
        else this.layer.append(box);
        x.box = box;
        x.sig = sig;
        x.fresh = true;
      }
      const box = x.box;
      if (box.style.width !== `${b.w * REF}px`) {
        box.style.width = `${b.w * REF}px`;
        x.fresh = true;
      }
      if (x.fresh) {
        x.fresh = false;
        for (const ta of box.querySelectorAll("textarea")) autosize(ta);
      }
      box.classList.toggle("hover", this.hover === b.id && !this.editing);
      box.classList.toggle("editing", this.editing?.id === b.id);
      Object.assign(box.style, { left: `${b.x * cell + ox}px`, top: `${b.y * cell + oy}px`, transform: `scale(${k})` });
      // the height in cells follows the text (measured at the 32 px cell), and a subprocess's file name
      const body = box.querySelector(".flow-body");
      if (box.offsetParent && body) {
        const rows = rowsFor(b.kind, body.offsetHeight);
        if (rows !== b.h) {
          b.h = rows;
          grew = true;
        }
      }
      box.style.height = `${b.h * REF}px`;
      if (this.focus === b.id) {
        this.focus = null;
        const ta = box.querySelector(".flow-text-in");
        if (ta) {
          ta.focus();
          ta.select();
        }
      }
    }
    if (grew) this.hooks.onLive?.(this.ds);
  }

  /** The groups' rectangles and name tabs, outer ones first (under the inner ones). */
  syncGroups() {
    const s = this.schema;
    const list = this.ds ? [...s.groups].sort((a, b) => depthOf(s, a.id) - depthOf(s, b.id)) : [];
    const alive = new Set(list.map((g) => g.id));
    for (const [id, x] of this.gels) {
      if (!alive.has(id)) {
        x.box.remove();
        this.gels.delete(id);
      }
    }
    if (!this.ds) return;
    const { ox, oy, cell } = this.ds.view;
    const k = cell / REF;
    for (const g of list) {
      const r = groupRect(s, g.id);
      let x = this.gels.get(g.id);
      if (!x) {
        const tab = el("div", { class: "sw-gname", "data-group": g.id, title: "Double-click: move the whole group" });
        x = { box: el("div", { class: "sw-group" }, tab), tab };
        this.gels.set(g.id, x);
      }
      this.groupLayer.append(x.box); // in depth order
      if (!r) {
        x.box.hidden = true;
        continue;
      }
      x.box.hidden = false;
      Object.assign(x.box.style, { left: `${r.x * cell + ox}px`, top: `${r.y * cell + oy}px`, width: `${r.w * cell}px`, height: `${r.h * cell}px` });
      x.box.style.setProperty("--c", g.color);
      x.box.style.setProperty("--ink", contrast(g.color));
      x.box.classList.toggle("hover", this.groupHover === g.id);
      if (x.tab.textContent !== g.name) x.tab.textContent = g.name;
      x.tab.style.fontSize = `${clamp(12 * k, 9, 18) * fontScale(s)}px`;
    }
  }

  build(b) {
    const editing = this.editing?.id === b.id;
    const text = editing
      ? el("textarea", { class: "flow-text-in", rows: "1", spellcheck: "false", value: b.text, placeholder: KIND_NAMES[b.kind] })
      : el("div", { class: "flow-text" }, b.text);
    // a subprocess linked to a scheme: its file name, small, under the text (red when it can't be reached)
    const missing = b.file && this.missing.has(b.file);
    const file = b.kind === "subprocess" && b.file
      ? el("div", { class: `flow-file${missing ? " missing" : ""}`, "data-file": b.file, title: missing ? `Not found: ${b.file}` : `Open ${b.file}` },
        bi(missing ? "exclamation-triangle-fill" : "box-arrow-up-right", 9), el("span", {}, baseName(b.file)), missing ? el("span", { class: "flow-miss" }, "not found") : null)
      : null;
    return el("div", {
      class: `flow-block k-${b.kind}${b.fill ? " filled" : ""}${missing ? " missing-file" : ""}${this.highlight === b.color ? " hl" : ""}`,
      "data-id": b.id, style: `--c:${b.color};--ink:${contrast(b.color)}`, title: editing ? "" : "Double-click to edit",
    }, shapeEl(b.kind), el("div", { class: "flow-body" }, text, file),
    // linked to a scheme: the pin, inside the block in its top right corner
    b.kind === "subprocess" && b.file ? pinEl(b.color) : null);
  }

  /** The point an arrow leaves from (stage px) and its direction, and the point it enters. */
  outPoint(b, out) {
    const o = connectors(b).outs.find((x) => (x.id ?? null) === (out ?? null));
    return o ? { p: this.screen([o.x, o.y]), dir: o.dir } : null;
  }

  inPoint(b) {
    const c = connectors(b).in;
    return c ? this.screen([c.x, c.y]) : null;
  }

  edgeButtonsAt(id) {
    const c = this.curves?.get(id);
    if (!c) return null;
    const lift = findEdge(this.schema, id)?.label ? 14 * (this.ds.view.cell / REF) * fontScale(this.schema) + 4 : 0;
    return [c.mid[0], c.mid[1] - 4 - lift];
  }

  /** The arrows, under the blocks; the labels of the decisions' outputs; the arrow being drawn. */
  drawEdges() {
    const s = this.schema;
    const k = this.ds.view.cell / REF;
    const cell = this.ds.view.cell;
    const w = Math.max(1.5, 2 * k);
    const size = Math.max(6, 10 * k);
    const parts = [];
    const hits = [];
    const d = this.drag;
    this.curves = new Map();
    const box = (b) => [b.x * cell + this.ds.view.ox, b.y * cell + this.ds.view.oy, (b.x + b.w) * cell + this.ds.view.ox, (b.y + b.h) * cell + this.ds.view.oy];
    const fs = fontScale(s);
    const texts = [];
    const one = (A, dir, B, { color = EDGE_COLOR, dash, label, hot = false, dashed = false, id = null, from, to } = {}) => {
      const c = edgeCurve(A, dir, B, cell, from && box(from), to && box(to));
      parts.push(`<path d="${c.d}" fill="none" stroke="${color}" stroke-width="${hot ? w + 1.5 : w}"${dashed ? ` stroke-dasharray="${6 * k} ${4 * k}"` : dashAttr(dash, w)}/>`);
      // the text in the middle, over the line (a dark outline keeps it readable)
      if (label) texts.push(`<text x="${c.mid[0]}" y="${c.mid[1] - 6 * k * fs}" text-anchor="middle" font-size="${12 * k * fs}" fill="${color}" stroke="${BG}" stroke-width="${4 * k}" paint-order="stroke" font-family="system-ui, 'Segoe UI', sans-serif">${esc(label)}</text>`);
      parts.push(`<polygon points="${arrowPoints(B, c.into, size).map((q) => q.join(",")).join(" ")}" fill="${color}"/>`);
      if (id) hits.push(`<path d="${c.d}" fill="none" stroke="transparent" stroke-width="14" pointer-events="stroke" data-edge="${esc(id)}" class="rel-hit"/>`);
      return c;
    };
    for (const e of s.edges) {
      if (d?.type === "connect" && d.from === e.from && (d.out ?? null) === (e.out ?? null)) continue; // being moved
      const a = findBlock(s, e.from);
      const b = findBlock(s, e.to);
      const o = a && this.outPoint(a, e.out);
      const i = b && this.inPoint(b);
      if (!o || !i) continue;
      this.curves.set(e.id, one(o.p, o.dir, i, { color: e.color ?? EDGE_COLOR, dash: e.dash, label: e.label, hot: this.edgeHover === e.id, id: e.id, from: a, to: b }));
    }
    parts.push(...texts);
    // the labels of the decisions' outputs, under the block, beside where each arrow leaves, tilted
    // 30° down from where they start (LABEL_TILT)
    for (const b of s.blocks) {
      if (b.kind !== "decision") continue;
      for (const o of connectors(b).outs) {
        const label = b.outputs.find((x) => x.id === o.id)?.label;
        if (!label) continue;
        const [x, y] = this.screen([o.x, o.y]);
        // small, as the names of the grid scheme's rectangles (the same size at any zoom)
        parts.push(`<text x="${x + 5}" y="${y + 2 + 10 * fs}" transform="rotate(${LABEL_TILT} ${x + 5} ${y + 2 + 10 * fs})" text-anchor="start" font-size="${10 * fs}" font-weight="600" fill="${b.color}" stroke="${BG}" stroke-width="3" paint-order="stroke" font-family="system-ui, 'Segoe UI', sans-serif">${esc(label)}</text>`);
      }
    }
    // a loop's connectors: "in" at the top, "out" at the bottom, "loop" on its side
    const small = (x, y, label, color, anchor = "start") => parts.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${10 * fs}" font-weight="600" fill="${color}" stroke="${BG}" stroke-width="3" paint-order="stroke" font-family="system-ui, 'Segoe UI', sans-serif">${esc(label)}</text>`);
    for (const b of s.blocks) {
      if (b.kind !== "loop") continue;
      const c = connectors(b);
      const [ix, iy] = this.screen([c.in.x, c.in.y]);
      small(ix + 6, iy - 4, "in", b.color);
      for (const o of c.outs) {
        const [x, y] = this.screen([o.x, o.y]);
        if (o.id === "out") small(x + 6, y + 2 + 10 * fs, "out", b.color);
        else small(x + (o.dir[0] < 0 ? -5 : 5), y - 6, "loop", b.color, o.dir[0] < 0 ? "end" : "start");
      }
    }
    // a note's arrows: from the middle of a side to the center of a cell, ending in a dot
    for (const b of s.blocks) {
      if (b.kind !== "note") continue;
      for (const q of b.pointers ?? []) {
        const [ax, ay] = arrowStart(this.screen(sidePoint(b, q.side)), q.side, 3 * k);
        const [bx, by] = this.screen([q.x + 0.5, q.y + 0.5]);
        // the line here, under the blocks; its dot over them (the overlay), where it can be dragged
        parts.push(`<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${b.color}" stroke-width="${Math.max(1.5, 1.2 * k)}"/>`);
      }
    }
    if (d?.type === "connect") {
      const a = findBlock(s, d.from);
      const o = a && this.outPoint(a, d.out);
      const t = d.target && findBlock(s, d.target);
      const B = t ? this.inPoint(t) : d.pos;
      if (o && B) one(o.p, o.dir, B, { dashed: true, from: a, to: t || null });
    }
    const vis = parts.join("");
    if (vis !== this.svgVisHtml) {
      this.svgVisHtml = vis;
      this.svgVis.innerHTML = vis;
    }
    const hit = hits.join("");
    if (hit !== this.svgHitHtml) {
      this.svgHitHtml = hit;
      this.svgHit.innerHTML = hit;
    }
  }

  drawOverlay() {
    const out = [];
    const s = this.schema;
    const { ox, oy, cell } = this.ds.view;
    const d = this.drag;
    // select and move: the area being drawn, or the one done (with its center icon); the group tool's area
    if (d?.type === "select" || d?.type === "area") {
      const a = areaOf(d.a, d.b);
      if (a) out.push(...areaEls(a, this.ds.view, { handle: false, moving: true }));
    } else if (this.selection) {
      out.push(...areaEls(this.selection, this.ds.view, { moving: d?.type === "selmove", del: true }));
    }
    const hov = !d && this.tool !== "select" && this.tool !== "group" && this.hover && this.hover !== this.editing?.id ? findBlock(s, this.hover) : null;
    if (hov) {
      out.push(el("div", { class: "actions", style: `left:${(hov.x + hov.w) * cell + ox}px;top:${hov.y * cell + oy}px` },
        el("button", { type: "button", title: "Edit on the grid: text, move, width", onclick: () => this.startEdit(hov.id) }, bi("arrows-move", 12)),
        el("button", { type: "button", title: "Color and fill", onclick: () => this.blockColor(hov.id) }, bi("pencil", 12)),
        hov.kind === "decision" ? el("button", { type: "button", title: "Outputs: their labels, more or fewer", onclick: () => this.editOutputs(hov.id) }, bi("signpost-split", 12)) : null,
        hov.kind === "subprocess" ? el("button", { type: "button", title: hov.file ? `Linked to ${hov.file}: link to another scheme` : "Link to a scheme (the subprocess it stands for)", onpointerdown: (e) => e.stopPropagation(), onclick: (e) => this.linkFile(hov.id, e.currentTarget) }, bi("link-45deg", 12)) : null,
        hov.kind === "subprocess" && hov.file ? el("button", { type: "button", title: "Unlink the scheme", onclick: () => this.unlinkFile(hov.id) }, bi("x-lg", 11)) : null,
        hov.kind === "loop" ? el("button", { type: "button", title: "Move the loop output to the other side", onclick: () => this.swapSide(hov.id) }, bi("arrow-left-right", 12)) : null,
        el("button", { type: "button", class: "danger", title: "Delete", onclick: () => this.askDelete(hov.id) }, bi("trash3", 12))));
      // its connectors: the input, and the outputs to drag onto another block
      if (!this.editing && !this.tool) {
        const c = connectors(hov);
        if (c.in) {
          const [x, y] = this.screen([c.in.x, c.in.y]);
          out.push(el("div", { class: "rel-anchor target flow-in-dot", style: `left:${x}px;top:${y}px` }));
        }
        for (const o of c.outs) {
          const [x, y] = this.screen([o.x, o.y]);
          const joined = edgeFrom(s, hov.id, o.id);
          out.push(el("div", { class: `rel-anchor flow-out-dot${joined ? " joined" : ""}`, "data-id": hov.id, "data-out": o.id ?? "", title: joined ? "Drag onto another block to move this arrow" : "Drag onto a block: an arrow into its input", style: `left:${x}px;top:${y}px` }));
        }
      }
    }
    // a group under the pointer: its buttons
    const gh = !d && !this.tool && !hov && this.groupHover ? findGroup(s, this.groupHover) : null;
    const gr = gh && groupRect(s, gh.id);
    if (gr) {
      out.push(el("div", { class: "actions", style: `left:${(gr.x + gr.w) * cell + ox}px;top:${gr.y * cell + oy}px` },
        el("button", { type: "button", title: "Move the whole group (double-click its name too)", onclick: () => this.selectGroup(gh.id) }, bi("arrows-move", 12)),
        el("button", { type: "button", title: "Edit: name, color, padding", onclick: () => this.editGroup(gh.id) }, bi("pencil", 12)),
        el("button", { type: "button", class: "danger", title: "Delete the group (asks whether the blocks inside go too)", onclick: () => this.askDeleteGroup(gh.id) }, bi("trash3", 12))));
    }
    // a place tool (bottom bar, legend, keys): the ghost of the block where a click puts it
    const spec = !d && this.pointer && this.ghostAt ? this.placeSpec() : null;
    if (spec) {
      const look = { kind: spec.kind, color: spec.color ?? KIND_COLORS[spec.kind], fill: spec.fill ?? KIND_FILL[spec.kind] };
      const g = ghostEl(look, cell, "flow-ghost on-grid", fontScale(this.schema));
      Object.assign(g.style, { left: `${(this.ghostAt[0] - Math.floor(KIND_W[look.kind] / 2)) * cell + ox}px`, top: `${this.ghostAt[1] * cell + oy}px` });
      out.push(g);
    }
    // a block dragged from the legend: where it lands
    if (d?.type === "place" && d.active && d.cell) {
      out.push(el("div", { class: "rel-target flow-drop", style: `left:${d.cell[0] * cell + ox}px;top:${d.cell[1] * cell + oy}px;width:${KIND_W[d.kind] * cell}px;height:${MIN_H[d.kind] * cell}px` }));
    }
    // drawing an arrow: the block it would go into, and its input
    if (d?.type === "connect" && d.target) {
      const t = findBlock(s, d.target);
      out.push(el("div", { class: "rel-target", style: `left:${t.x * cell + ox}px;top:${t.y * cell + oy}px;width:${t.w * cell}px;height:${t.h * cell}px` }));
      const i = this.inPoint(t);
      if (i) out.push(el("div", { class: "rel-anchor target on", style: `left:${i[0]}px;top:${i[1]}px` }));
    }
    // an arrow under the pointer: delete it
    const q = !d && this.tool !== "select" && this.tool !== "group" && this.edgeHover && this.edgeButtonsAt(this.edgeHover);
    if (q) {
      const id = this.edgeHover;
      out.push(el("div", { class: "actions rel-lactions", style: `left:${q[0]}px;top:${q[1]}px` },
        el("button", { type: "button", title: "Text, color and line of the arrow (also double click)", onclick: () => this.edgeSettings(id) }, bi("pencil", 12)),
        el("button", { type: "button", class: "danger", title: "Delete the arrow (to move it, drag its output again)", onclick: () => this.askDeleteEdge(id) }, bi("trash3", 12))));
    }
    const ed = this.editing && findBlock(s, this.editing.id);
    if (ed) {
      const x0 = ed.x * cell + ox;
      const y0 = ed.y * cell + oy;
      out.push(el("div", { class: "handle-move", "data-h": "move", title: "Drag to move", style: `left:${x0}px;top:${y0}px` }, bi("arrows-move", 15)));
      out.push(el("div", { class: "handle h-e", "data-h": "width", title: "Drag to change the width", style: `left:${x0 + ed.w * cell}px;top:${y0 + (ed.h * cell) / 2}px` }));
      if (d?.type === "width" || d?.type === "move") out.push(el("div", { class: "size above live", style: `left:${x0 + (ed.w * cell) / 2}px;top:${y0}px` }, d.type === "width" ? `${ed.w} cells wide` : `x ${ed.x}, y ${ed.y}`));
    }
    // a note under the pointer (not being edited): an empty circle in the middle of each side, dragged onto a cell = an arrow there
    const nh = !d && !this.tool && this.hover && this.hover !== this.editing?.id ? findBlock(s, this.hover) : null;
    if (nh?.kind === "note") {
      for (const side of SIDES) {
        const [x, y] = this.screen(sidePoint(nh, side));
        out.push(el("div", { class: "pt-corner", "data-ptr": `${nh.id}|${side}`, title: "Drag onto a cell: an arrow from this side", style: `left:${x}px;top:${y}px;--c:${nh.color}` }));
      }
    }
    // the dots of the notes' arrows, over the blocks: dragged to another cell (not while the note is edited)
    const r = Math.max(3, cell * 0.12);
    for (const b of s.blocks) {
      if (b.kind !== "note") continue;
      for (const q of b.pointers ?? []) {
        const [qx, qy] = this.screen([q.x + 0.5, q.y + 0.5]);
        const live = !this.tool && this.editing?.id !== b.id;
        out.push(el("div", { class: `ptr-dot${live ? " live" : ""}`, "data-ptr": live ? `${b.id}|${q.side}` : undefined, title: live ? "Drag to another cell · drop it on the note to remove the arrow" : "", style: `left:${qx}px;top:${qy}px;width:${2 * r}px;height:${2 * r}px;--c:${b.color}` }));
      }
    }
    // the dot of a note's arrow under the pointer: delete that arrow
    const pq = !d && this.ptrHover && this.ptrPoint(this.ptrHover);
    if (pq) {
      const key = this.ptrHover;
      out.push(el("div", { class: "actions", style: `left:${pq[0] + 12}px;top:${pq[1]}px;transform:translate(0,-50%);padding:0` },
        el("button", { type: "button", class: "danger", title: "Delete this arrow (or drop its dot on the note)", onclick: () => this.removePointer(key) }, bi("trash3", 12))));
    }
    fill(this.overlay, out);
  }
}

// ------------------------------------------------------------------ image

const FONT = 'system-ui, "Segoe UI", sans-serif';

function wrap(ctx, str, width) {
  const out = [];
  for (const para of String(str ?? "").split("\n")) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (line && ctx.measureText(next).width > width) {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else line = next;
      // a word longer than the line is cut, as in the editor
      while (ctx.measureText(line).width > width && line.length > 1) {
        let n = line.length - 1;
        while (n > 1 && ctx.measureText(line.slice(0, n)).width > width) n--;
        out.push(line.slice(0, n));
        line = line.slice(n);
      }
    }
    out.push(line);
  }
  return out;
}

/** A block on a canvas at the 32 px cell (the caller translates and scales). */
/** A color a little darker (t: how much of black, 0..1), as #rrggbb. */
function darker(hex, t) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s) => Math.round(((n >> s) & 255) * (1 - t));
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
}

function paintBlock(ctx, b, f = 1) {
  const W = b.w * REF;
  const H = b.h * REF;
  // a filled subprocess: border and side strips darker than its filled middle
  const edge = b.kind === "subprocess" && b.fill ? darker(b.color, 0.32) : b.color;
  ctx.lineWidth = 2;
  ctx.strokeStyle = edge;
  ctx.beginPath();
  if (b.kind === "loop") {
    // the flattened hexagon: points at the top and the bottom
    const pts = [[W / 2, 1], [W - 1, H * 0.26], [W - 1, H * 0.74], [W / 2, H - 1], [1, H * 0.74], [1, H * 0.26]];
    ctx.moveTo(...pts[0]);
    for (const q of pts.slice(1)) ctx.lineTo(...q);
    ctx.closePath();
  } else {
    const radius = b.kind === "decision" ? 14 : b.kind === "process" || b.kind === "subprocess" ? 4 : b.kind === "note" ? 0 : Math.min(H, W) / 2;
    ctx.roundRect(1, 1, W - 2, H - 2, radius);
  }
  ctx.fillStyle = b.kind === "note" ? NOTE_BG : b.fill ? b.color : "#1a2229";
  ctx.fill();
  ctx.stroke();
  if (b.kind === "subprocess") {
    // the strips between the side lines and the border: always in the block's color
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(1, 1, W - 2, H - 2, 4);
    ctx.clip();
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, 10, H);
    ctx.fillRect(W - 10, 0, 10, H);
    ctx.restore();
  }
  const ink = b.kind === "note" ? "#ffffff" : b.fill ? contrast(b.color) : "#e9edf0";
  if (b.kind === "note") {
    // as the grid scheme's texts: from the top left, 12 px
    ctx.font = `${12 * f}px ${FONT}`;
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    wrap(ctx, b.text, W - 12).forEach((l, i) => ctx.fillText(l, 6, 4 + (i * 16 + 12) * f));
    return;
  }
  const bold = b.kind === "start" || b.kind === "end";
  ctx.font = `${bold ? "600 " : ""}${13 * f}px ${FONT}`;
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const width = b.kind === "loop" ? W * 0.64 : b.kind === "subprocess" ? W - 36 : W - 20;
  const lines = wrap(ctx, b.text, width);
  const file = b.kind === "subprocess" && b.file ? 16 * f : 0;
  const top = H / 2 - (lines.length * 18 * f + file) / 2;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, top + (i * 18 + 13) * f));
  if (file) {
    ctx.font = `${10 * f}px ui-monospace, Consolas, monospace`;
    ctx.globalAlpha = 0.7;
    ctx.fillText(baseName(b.file), W / 2, top + (lines.length * 18 + 13) * f);
    ctx.globalAlpha = 1;
  }
  ctx.textAlign = "left";
}

/**
 * The flowchart as an image, with one cell of margin. For the AI chat (no `cell`): a PNG on the editor's dark
 * grid, cell size fitted to the image, with the cell numbers on the edges. Export (`cell` px per cell):
 * PNG or SVG (`format`) of just the scheme, without the grid, on a transparent, white or black `background`.
 */
/**
 * Where the arrows are drawn at `cell` px per cell (cell 0 at 0 px): boxes [x0, y0, x1, y1] of their
 * curves with the heads and of their texts (an arrow going back runs beside the blocks).
 */
function edgesBoxes(schema, cell, f) {
  const k = cell / REF;
  const ctx = measureContext();
  ctx.font = `${12 * k * f}px ${FONT}`;
  const at = ([x, y]) => [x * cell, y * cell];
  const box = (x) => [x.x * cell, x.y * cell, (x.x + x.w) * cell, (x.y + x.h) * cell];
  const out = [];
  for (const e of schema.edges) {
    const a = findBlock(schema, e.from);
    const b = findBlock(schema, e.to);
    const o = a && connectors(a).outs.find((x) => (x.id ?? null) === (e.out ?? null));
    const i = b && connectors(b).in;
    if (!o || !i) continue;
    const c = edgeCurve(at([o.x, o.y]), o.dir, at([i.x, i.y]), cell, box(a), box(b));
    out.push(padBox(pathBox(c.d), Math.max(6, 10 * k)));
    if (e.label) {
      const w = ctx.measureText(e.label).width / 2 + 2 * k;
      const y = c.mid[1] - 6 * k * f;
      out.push([c.mid[0] - w, y - 14 * k * f, c.mid[0] + w, y + 4 * k * f]);
    }
  }
  return out;
}

export async function renderImage(schema, { cell: fixed, format = "png", background = "transparent" } = {}) {
  const fscale = fontScale(schema);
  // the blocks, groups and notes, and the arrows where they go out of them (measured at the export's cell)
  const b0 = growBounds(bounds(schema) ?? { x: 0, y: 0, w: 8, h: 6 }, edgesBoxes(schema, fixed ?? REF, fscale), fixed ?? REF);
  const margin = 1;
  const cols = b0.w + 2 * margin;
  const rows = b0.h + 2 * margin;
  const cell = fixed ?? clamp(Math.floor(2000 / Math.max(cols, rows)), 16, 40);
  const ruler = fixed ? 0 : 22;
  const W = cols * cell + ruler;
  const H = rows * cell + ruler;
  // for the AI chat a PNG on the editor's dark grid; an export without the grid, on the background asked
  const img = newImage(W, H, fixed ? { format, background } : { background: BG });
  const ctx = img.ctx;
  const view = { ox: ruler + (margin - b0.x) * cell, oy: ruler + (margin - b0.y) * cell, cell };
  if (!fixed) drawScene(ctx, GRID, NO_CELLS, view, W, H, { background: BG });
  // the colors drawn straight on the page, and the halo behind the labels on it (none on a transparent one)
  const ink = (c) => (fixed ? inkOn(c, background) : c);
  const halo = fixed ? pageColor(background) : BG;
  const k = cell / REF;
  const at = ([x, y]) => [x * cell + view.ox, y * cell + view.oy];
  // the groups, outer ones first: a tinted rectangle with its border, the name on a tab above it
  for (const g of [...(schema.groups ?? [])].sort((a, b) => depthOf(schema, a.id) - depthOf(schema, b.id))) {
    const r = groupRect(schema, g.id);
    if (!r) continue;
    const [x0, y0] = at([r.x, r.y]);
    const [x1, y1] = at([r.x + r.w, r.y + r.h]);
    ctx.fillStyle = `${g.color}14`;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = g.color;
    ctx.lineWidth = Math.max(1, 1.5 * k);
    ctx.setLineDash([6 * k, 4 * k]);
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    ctx.setLineDash([]);
    const fs = clamp(12 * k, 9, 18) * fscale;
    ctx.font = `600 ${fs}px ${FONT}`;
    const tw = ctx.measureText(g.name).width + 12 * Math.max(0.6, k);
    const th = fs + 8 * Math.max(0.6, k);
    ctx.fillStyle = g.color;
    ctx.fillRect(x0, y0 - th, tw, th);
    ctx.fillStyle = contrast(g.color);
    ctx.textBaseline = "middle";
    ctx.fillText(g.name, x0 + 6 * Math.max(0.6, k), y0 - th / 2);
    ctx.textBaseline = "alphabetic";
  }
  // the arrows, under the blocks
  ctx.lineWidth = Math.max(1.5, 2 * k);
  const edgeTexts = [];
  for (const e of schema.edges) {
    const a = findBlock(schema, e.from);
    const b = findBlock(schema, e.to);
    const o = a && connectors(a).outs.find((x) => (x.id ?? null) === (e.out ?? null));
    const i = b && connectors(b).in;
    if (!o || !i) continue;
    const box = (x) => [...at([x.x, x.y]), ...at([x.x + x.w, x.y + x.h])];
    const c = edgeCurve(at([o.x, o.y]), o.dir, at([i.x, i.y]), cell, box(a), box(b));
    const color = e.color ?? EDGE_COLOR;
    ctx.strokeStyle = ink(color);
    ctx.fillStyle = ink(color);
    ctx.setLineDash(dashPattern(e.dash, ctx.lineWidth));
    ctx.stroke(path2d(c.d));
    ctx.setLineDash([]);
    if (e.label) edgeTexts.push([e.label, c.mid, color]);
    const t = arrowPoints(c.B, c.into, Math.max(6, 10 * k));
    ctx.beginPath();
    ctx.moveTo(...t[0]);
    ctx.lineTo(...t[1]);
    ctx.lineTo(...t[2]);
    ctx.closePath();
    ctx.fill();
  }
  // the arrows' texts, over the arrows (in the middle, as in the editor)
  ctx.font = `${12 * k * fscale}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  for (const [label, mid, color] of edgeTexts) {
    if (halo) {
      ctx.lineWidth = 4 * k;
      ctx.strokeStyle = halo;
      ctx.strokeText(label, mid[0], mid[1] - 6 * k * fscale);
    }
    ctx.fillStyle = ink(color);
    ctx.fillText(label, mid[0], mid[1] - 6 * k * fscale);
  }
  ctx.textAlign = "left";
  // the arrows of the notes: from the middle of a side to the center of a cell, ending in a dot
  for (const b of schema.blocks) {
    if (b.kind !== "note") continue;
    for (const q of b.pointers ?? []) {
      const A = arrowStart(at(sidePoint(b, q.side)), q.side, 3 * k);
      const B = at([q.x + 0.5, q.y + 0.5]);
      ctx.strokeStyle = ink(b.color);
      ctx.fillStyle = ink(b.color);
      ctx.lineWidth = Math.max(1.5, 1.2 * k);
      ctx.beginPath();
      ctx.moveTo(...A);
      ctx.lineTo(...B);
      ctx.stroke();
    }
  }
  for (const b of schema.blocks) {
    ctx.save();
    ctx.translate(...at([b.x, b.y]));
    ctx.scale(k, k);
    paintBlock(ctx, b, fscale);
    ctx.restore();
  }
  // the dots of the notes' arrows, over the blocks
  for (const b of schema.blocks) {
    if (b.kind !== "note") continue;
    for (const q of b.pointers ?? []) {
      const B = at([q.x + 0.5, q.y + 0.5]);
      ctx.fillStyle = ink(b.color);
      ctx.beginPath();
      ctx.arc(B[0], B[1], Math.max(3, cell * 0.12), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // the labels of the decisions' outputs
  // as the names of the grid scheme's rectangles in its images
  const lfs = clamp(Math.round(cell * 0.32), 10, 14) * fscale;
  ctx.font = `600 ${lfs}px ${FONT}`;
  ctx.lineJoin = "round";
  const small = (label, x, y, color, align = "left") => {
    ctx.textAlign = align;
    if (halo) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = halo;
      ctx.strokeText(label, x, y);
    }
    ctx.fillStyle = ink(color);
    ctx.fillText(label, x, y);
  };
  for (const b of schema.blocks) {
    if (b.kind === "decision") {
      for (const o of connectors(b).outs) {
        const label = b.outputs.find((x) => x.id === o.id)?.label;
        if (!label) continue;
        const [x, y] = at([o.x, o.y]);
        ctx.save();
        ctx.translate(x + 5, y + 2 + lfs);
        ctx.rotate((LABEL_TILT * Math.PI) / 180);
        small(label, 0, 0, b.color);
        ctx.restore();
      }
    } else if (b.kind === "loop") {
      // in at the top, out at the bottom, loop on its side
      const c = connectors(b);
      const [ix, iy] = at([c.in.x, c.in.y]);
      small("in", ix + 6, iy - 4, b.color);
      for (const o of c.outs) {
        const [x, y] = at([o.x, o.y]);
        if (o.id === "out") small("out", x + 6, y + 2 + lfs, b.color);
        else small("loop", x + (o.dir[0] < 0 ? -5 : 5), y - 6, b.color, o.dir[0] < 0 ? "right" : "left");
      }
    }
  }
  ctx.textAlign = "left";
  if (!fixed) {
    ctx.fillStyle = "#0b0f12";
    ctx.fillRect(0, 0, W, ruler);
    ctx.fillRect(0, 0, ruler, H);
    ctx.fillStyle = "#a3adb0";
    ctx.font = "10px ui-monospace, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const step = cell < 18 ? 5 : cell < 26 ? 2 : 1;
    for (let x = b0.x - margin; x < b0.x + b0.w + margin; x++) if (x % step === 0) ctx.fillText(String(x), view.ox + (x + 0.5) * cell, ruler / 2);
    for (let y = b0.y - margin; y < b0.y + b0.h + margin; y++) if (y % step === 0) ctx.fillText(String(y), ruler / 2, view.oy + (y + 0.5) * cell);
  }
  return img.done();
}

// the zoom bar's zoom, in percent like every scheme's
percentZoom(FlowEditor);
