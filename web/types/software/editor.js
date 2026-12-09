// The canvas of the software scheme: objects on the grid (an optional icon on the left, the text on
// the right, inside a shape: rectangle, cylinder, cloud…), joined by links with optional arrows and a
// name in the middle, and groups (a rectangle around some objects that follows them). An object is a
// DOM element laid out at a 32 px cell and scaled with the zoom; only its box is snapped to the grid
// (x, y, w; h follows the text). Links are drawn in SVG under the objects, groups under the links.
import { fitCells, percentZoom } from "../../fitview.js";
import { bi, iconImage, iconsReady, onIconLoaded } from "../../icons.js";
import { growBounds, inkOn, measureContext, newImage, padBox, pageColor, path2d, pathBox } from "../../image.js";
import { numField } from "../../numfield.js";
import { colorField, iconBrowser, lineStyleField } from "../../pickers.js";
import { dashAttr, dashPattern, setDash } from "../../linestyle.js";
import { pinEl, pinSvg } from "../../pin.js";
import { areaEls, areaOf, deleteHandle, inside } from "../../select.js";
import { api, el, fill, toast } from "../../util.js";
import { contrast, drawScene, MAX_CELL, MIN_CELL } from "../grid/editor.js";
import { empty as gridEmpty } from "../grid/model.js";
import {
  addGroup, addLink, addNode, boxOf, bounds, copyArea, deleteArea, deleteItem, entryOf, findGroup, findLink, findNode, GROUP_COLOR, groupRect, ICON_GAP,
  iconSize, itemName, KIND_COLORS, KIND_GROUPS, KIND_ICONS, KIND_NAMES, KIND_SHAPES, KINDS, lineHeight, LINK_COLOR, linkCurve, lookKey, MAX_PADDING,
  MAX_SIZE, MIN_SIZE, MIN_W, moveArea, NODE_W, padOf, parentOf, REF, rowsFor, setGroup, setNode, SHAPE_NAMES, SHAPES, shapePaths, textWidth, topLevelIn,
  usesOf, GROUP_PADDING,
  deleteGroupAll, descendants,
} from "./model.js";

const BG = "#0f1316";
const GRID = gridEmpty();
const NO_CELLS = { color: new Map(), icon: new Map() };
const SVG = "http://www.w3.org/2000/svg";
const FONT = 'system-ui, "Segoe UI", sans-serif';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Where the pin of an object linked to other documents goes: its room from the top and right edges of
 * the object's box (px at the 32 px cell), so that it is inside the shape.
 */
function pinSpot(shape, W, H) {
  switch (shape) {
    case "pill": return { t: 4, r: Math.round(H * 0.25) };
    case "ellipse": return { t: Math.round(H * 0.1), r: Math.round(W * 0.17) };
    case "cylinder": return { t: 20, r: 6 }; // under the top end
    case "pipe": return { t: 4, r: 22 }; // before the right end
    case "hexagon": return { t: 4, r: 18 };
    case "cloud": return { t: Math.round(H * 0.22), r: Math.round(W * 0.2) };
    case "folder": return { t: 14, r: 4 };
    case "box": return { t: 13, r: 13 }; // on the front face
    default: return { t: 4, r: 4 };
  }
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const SIDES = ["n", "e", "s", "w"];

/** a mixed with b (t: how much of b), as #rrggbb. */
export function mix(a, b, t) {
  const x = parseInt(a.slice(1), 16);
  const y = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((x >> s) & 255) * (1 - t) + ((y >> s) & 255) * t);
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
}
/** The colors an object is painted with: its background (its color, darkened), its border, its icon. */
export const nodeFill = (c) => mix(c, "#161d23", 0.8);
export const nodeIcon = (c) => mix(c, "#ffffff", 0.25);
const INK = "#e9edf0";

/** The SVG markup of a shape for a box W × H px (class f: filled, l: lines, x: filled extras). */
export function shapeMarkup(shape, W, H) {
  const p = shapePaths(shape, W, H);
  return `<path class="f" d="${p.d}"/>${p.lines ? `<path class="l" d="${p.lines}"/>` : ""}${p.extra ? `<path class="x" d="${p.extra}"/>` : ""}`;
}

/** A small picture of a look (shape in its color, with its icon): the legend and the dialogs. */
export function lookPreview({ shape, color, icon }, w = 40, h = 26) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${w * 2} ${h * 2}`);
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  svg.setAttribute("class", "sw-look-shape");
  svg.innerHTML = shapeMarkup(shape, w * 2, h * 2);
  return el("span", { class: "sw-look", style: `--c:${color};--fill:${nodeFill(color)};--icon:${nodeIcon(color)};width:${w}px;height:${h}px` },
    svg, icon ? bi(icon, Math.round(h * 0.55)) : null);
}

/** A grid of the shapes to pick one. onChange(shape); `set(shape)` marks another. */
export function shapePicker(value, onChange = () => {}) {
  let current = value;
  const buttons = SHAPES.map((s) => el("button", {
    type: "button", class: `sw-shape-btn${s === current ? " on" : ""}`, title: SHAPE_NAMES[s], "data-shape": s,
    onclick: () => {
      set(s);
      onChange(s);
    },
  }, lookPreview({ shape: s, color: "#a3adb0", icon: null }, 44, 26)));
  const set = (s) => {
    current = s;
    for (const b of buttons) b.classList.toggle("on", b.dataset.shape === s);
  };
  return { root: el("div", { class: "sw-shapes" }, buttons), get: () => current, set };
}

/**
 * An icon field for a dialog: a button with the icon (or "No icon") that opens the icon browser below
 * it. onChange(icon); `get()` gives the icon or null, `set(icon)` shows another.
 */
export function iconPick({ icon = null, used = [], onChange = () => {} }) {
  let current = icon;
  const btn = el("button", { type: "button", class: "btn rel-iconbtn", "data-own-enter": "" });
  const box = el("div", { class: "rel-iconbox", hidden: true });
  const show = () => fill(btn, current ? bi(current, 15) : null, el("span", {}, current ?? "No icon"), bi("caret-down-fill", 10));
  btn.addEventListener("click", () => {
    box.hidden = !box.hidden;
    if (box.hidden) return;
    const b = iconBrowser({
      selected: current, none: true, used,
      onPick: (n) => {
        current = n;
        box.hidden = true;
        show();
        onChange(n);
      },
      onEscape: (e) => {
        e.stopPropagation();
        box.hidden = true;
      },
    });
    fill(box, b.root);
    b.search.focus();
  });
  show();
  return { root: [btn, box], get: () => current, set: (i) => { current = i; show(); } };
}

/** A drop-down of the kinds of object, in their two groups. */
function kindSelect(value, onChange) {
  const sel = el("select", { class: "sw-select" },
    KIND_GROUPS.map((g) => el("optgroup", { label: g.name }, g.kinds.map((k) => el("option", { value: k, selected: k === value }, KIND_NAMES[k])))));
  sel.value = value;
  sel.addEventListener("change", () => onChange(sel.value));
  sel.addEventListener("keydown", (e) => e.stopPropagation());
  return sel;
}

/** The background of a link's badge: its color, a little darker (the border keeps the color itself). */
const badgeFill = (c) => mix(c, "#000000", 0.3);

/** The size (px) of the badge of a link's description in a font of fs px. */
let measurer = null;
function badgeBox(label, fs) {
  measurer ??= document.createElement("canvas").getContext("2d");
  measurer.font = `600 ${fs}px ${FONT}`;
  return { w: Math.ceil(measurer.measureText(label).width + fs * 1.2), h: Math.ceil(fs * 1.6) };
}

/** The look a place tool makes ({ kind } / { entry } / { kind, look }), with the kind's defaults. */
function specLook(spec) {
  return spec.entry ?? spec.look ?? { shape: KIND_SHAPES[spec.kind], color: KIND_COLORS[spec.kind], icon: KIND_ICONS[spec.kind] };
}

/** The ghost of an object to place, w × h px: its shape, and its icon with the kind's name. */
function ghostEl(spec, w, h, k, cls = "sw-ghost") {
  const look = specLook(spec);
  const kind = spec.entry?.kind ?? spec.kind;
  return el("div", { class: cls, style: `width:${w}px;height:${h}px;--icon:${nodeIcon(look.color)}` },
    lookPreview({ ...look, icon: null }, w, h),
    el("span", { class: "sw-ghost-name", style: `font-size:${Math.max(9, 13 * k)}px` }, look.icon ? bi(look.icon, Math.max(10, Math.round(18 * k))) : null, KIND_NAMES[kind]));
}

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

/** The middle of a side of a box (cells). */
function sideMid(b, side) {
  if (side === "n") return [b.x + b.w / 2, b.y];
  if (side === "s") return [b.x + b.w / 2, b.y + b.h];
  if (side === "w") return [b.x, b.y + b.h / 2];
  return [b.x + b.w, b.y + b.h / 2];
}

/** How deep a group is (0: in no group). */
function depthOf(s, id) {
  let d = 0;
  let p = parentOf(s, id);
  while (p && d < 50) {
    d++;
    p = parentOf(s, p.id);
  }
  return d;
}

/** The extra button of the dialogs: it saves and shows the element's links to other documents. */
const LINKS_BUTTON = { label: "Links", icon: "link-45deg", value: "links", title: "Links to other documents, in the right column" };

export class SoftwareEditor {
  /**
   * stage: the element that holds the canvas. hooks: onCommit(ds), onLive(ds), onTool(), onSelection(ds, info),
   * modal(opts), confirm(title, text, ok).
   */
  constructor(stage, hooks) {
    this.stage = stage;
    this.hooks = hooks;
    this.canvas = el("canvas", { class: "grid-canvas" });
    this.groupLayer = el("div", { class: "sw-groups" });
    this.svg = document.createElementNS(SVG, "svg");
    this.svg.setAttribute("class", "rel-links");
    this.svgVis = document.createElementNS(SVG, "g");
    this.svgHit = document.createElementNS(SVG, "g");
    this.svg.append(this.svgHit, this.svgVis);
    this.layer = el("div", { class: "rel-layer" });
    this.overlay = el("div", { class: "overlay" });
    this.coords = el("div", { class: "coords" });
    stage.append(this.canvas, this.groupLayer, this.svg, this.layer, this.overlay, this.coords);
    this.ctx = this.canvas.getContext("2d");
    this.ds = null;
    // null, "select" (select and move / copy), "group" (an area: a group around what is inside), or an
    // object to place with a click: "kind:<kind>" or "look:<look key>" (a legend entry)
    this.tool = null;
    this.selection = null; // the area of the select tool { x, y, w, h }
    this.els = new Map(); // node id → { box, sig, fresh, shapeKey }
    this.gels = new Map(); // group id → { box, tab }
    this.editing = null; // { id, orig } the object being edited (text, move, width)
    this.hover = null; // the object under the pointer
    this.groupHover = null; // the group under the pointer
    this.linkHover = null; // the link under the pointer
    this.highlight = null; // the look hovered in the legend
    this.lastLinkColor = null;
    this.drag = null;
    this.pointer = null;
    this.focus = null;
    this.visible = true;
    // the element whose links to other documents the right column shows (Links), and the linked files
    // the server can't find (looked up every 4 s)
    this.docsItem = null;
    this.missingDocs = new Set();
    this.docsCache = null; // the schemes of the project folder, for the drop-down of the list
    setInterval(() => this.checkDocs(), 4000);
    onIconLoaded(() => this.render());
    new ResizeObserver(() => this.render()).observe(stage);
    stage.addEventListener("pointerdown", (e) => this.onDown(e));
    stage.addEventListener("pointermove", (e) => this.onMove(e));
    stage.addEventListener("pointerleave", () => {
      if (!this.drag && this.ds && this.visible) {
        this.pointer = null;
        this.ghostAt = null;
        this.hover = null;
        this.groupHover = null;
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
  }

  get schema() {
    return this.ds?.doc.schema;
  }

  setVisible(on) {
    this.visible = on;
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
    this.linkHover = null;
    this.selection = null;
    this.docsItem = null;
    this.missingDocs = new Set();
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
      if (this.editing && !findNode(this.schema, this.editing.id)) this.editing = null;
      if (this.linkHover && !findLink(this.schema, this.linkHover)) this.linkHover = null;
      if (this.groupHover && !findGroup(this.schema, this.groupHover)) this.groupHover = null;
      if (this.docsItem && !this.elementOf(this.docsItem)) this.docsItem = null;
      if (this.tool?.startsWith("look:") && !this.placeSpec()) this.tool = null;
      this.checkDocs();
      this.hooks.onTool?.();
    }
    this.render();
    this.reportSelection();
  }

  commit() {
    this.hooks.onCommit?.(this.ds);
    this.hooks.onTool?.(); // the bottom bar follows the looks placed
    this.render();
  }

  live() {
    this.hooks.onLive?.(this.ds);
    this.render();
  }

  /** After a dialog: is the same document still shown? */
  still(ds) {
    return !!ds && this.ds === ds;
  }

  /** Every color used in the scheme ("In this scheme" of every color field): objects, groups, links. */
  usedColors() {
    const s = this.schema;
    return [...new Set([...(s?.nodes ?? []).map((n) => n.color), ...(s?.groups ?? []).map((g) => g.color), ...(s?.links ?? []).map((l) => l.color)].filter(Boolean))];
  }

  usedIcons() {
    return [...new Set((this.schema?.nodes ?? []).map((n) => n.icon).filter(Boolean))];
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

  /** Is the element part of this canvas (not a toolbar or a panel over it)? */
  ours(t) {
    return t === this.canvas || this.groupLayer.contains(t) || this.svg.contains(t) || this.layer.contains(t) || this.overlay.contains(t);
  }

  onWheel(e) {
    if (!this.ds || !this.visible || !this.ours(e.target)) return;
    e.preventDefault();
    const r = this.stage.getBoundingClientRect();
    this.zoomAt(e.clientX - r.left, e.clientY - r.top, this.ds.view.cell * Math.exp(-e.deltaY * 0.0015));
  }

  local(e) {
    const r = this.stage.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  pointAt([sx, sy]) {
    const v = this.ds.view;
    return [Math.round((sx - v.ox) / v.cell), Math.round((sy - v.oy) / v.cell)];
  }

  cellAt([sx, sy]) {
    const v = this.ds.view;
    return [Math.floor((sx - v.ox) / v.cell), Math.floor((sy - v.oy) / v.cell)];
  }

  screen([x, y]) {
    const v = this.ds.view;
    return [x * v.cell + v.ox, y * v.cell + v.oy];
  }

  /** A box in cells as [x0, y0, x1, y1] on the stage. */
  stageBox(b) {
    const [x0, y0] = this.screen([b.x, b.y]);
    const [x1, y1] = this.screen([b.x + b.w, b.y + b.h]);
    return [x0, y0, x1, y1];
  }

  // ------------------------------------------------------------ tools, hint, keyboard

  /** The bottom bar: the group tool (objects come from the legend). */
  /**
   * The bottom bar: a "create object" button for each of the last five looks placed (no two alike, the
   * latest first: the bar grows to the left), or a Generic one before any; then the group tool.
   */
  toolButtons(toolButton) {
    const recent = this.recentLooks();
    const place = recent.length
      ? recent.map((r, i) => toolButton(`recent:${lookKey(r)}`, `Object like the ${i ? `${["", "2nd", "3rd", "4th", "5th"][i]} last` : "last"} placed: ${KIND_NAMES[r.kind]}, ${SHAPE_NAMES[r.shape]}, ${r.color}, ${r.size}px — click the grid to place one · Ctrl: the tool stays on${i ? "" : " (O)"}`,
        lookPreview(r, 26, 17), () => this.setTool(this.tool === `recent:${lookKey(r)}` ? null : `recent:${lookKey(r)}`)))
      : [toolButton("kind:generic", "Object: click the grid to place a Generic one · Ctrl: the tool stays on (O)",
        lookPreview({ shape: KIND_SHAPES.generic, color: KIND_COLORS.generic, icon: null }, 26, 17), () => this.setTool(this.tool === "kind:generic" ? null : "kind:generic"))];
    return [
      ...place,
      toolButton("group", "Group: drag an area around some objects; a rectangle with a name follows them (G)", bi("bounding-box-circles", 17), () => this.setTool(this.tool === "group" ? null : "group")),
    ];
  }

  /** The bottom bar grows to the left as looks are placed (the shell keeps its right end still). */
  get toolBarGrowsLeft() {
    return true;
  }

  /** The last five looks of the objects placed (the last in the list first), no two alike, with the kind of the last of each. */
  recentLooks() {
    const out = [];
    const seen = new Set();
    for (const n of [...(this.schema?.nodes ?? [])].reverse()) {
      const k = lookKey(n);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ kind: n.kind, color: n.color, size: n.size, icon: n.icon, shape: n.shape });
      if (out.length === 5) break;
    }
    return out;
  }

  /** A tool picked in the Stencil tab keeps that tab shown (until the object is placed). */
  keepPane() {
    return typeof this.tool === "string" && this.tool.startsWith("kind:");
  }

  setTool(tool) {
    this.autoTool = false; // turned on by hand (or off)
    if (this.editing) this.finishEdit(true);
    this.tool = tool === "select" || tool === "group" || (typeof tool === "string" && /^(kind|look|recent):/.test(tool)) ? tool : null;
    if (this.tool && !["select", "group"].includes(this.tool) && !this.placeSpec()) this.tool = null;
    this.selection = null;
    this.hover = null;
    this.groupHover = null;
    this.ghostAt = null;
    this.setStageTool();
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  /** What the place tool makes: { kind } or { entry } (a legend entry), or null. */
  placeSpec(tool = this.tool) {
    if (typeof tool !== "string") return null;
    if (tool.startsWith("recent:")) {
      const r = this.recentLooks().find((x) => lookKey(x) === tool.slice(7));
      return r ? { kind: r.kind, look: r } : null;
    }
    if (tool.startsWith("kind:")) return KINDS.includes(tool.slice(5)) ? { kind: tool.slice(5) } : null;
    if (tool.startsWith("look:")) {
      const e = this.schema?.legend.find((x) => lookKey(x) === tool.slice(5));
      return e ? { entry: e } : null;
    }
    return null;
  }

  specName(spec) {
    return spec.entry ? `“${spec.entry.label}”` : spec.look ? `an object like this one (${KIND_NAMES[spec.kind]})` : KIND_NAMES[spec.kind];
  }

  hintText() {
    const d = this.drag;
    if (d?.type === "connect") return "Drop on another object or group: a link to it · right click: cancel";
    if (d?.type === "place" && d.active) return "Drop the object on the grid · right click: cancel";
    if (d?.type === "area") return "Release: a group around the objects wholly inside";
    if (this.editing) return "Type the text · drag the arrows to move it, the handle to change its width · Enter or right click: done";
    if (this.tool === "select") return this.selection ? "Drag the left icon to move what is inside, the middle one to copy it; the bin deletes it · right click: drop the area" : "Drag an area between grid crossings · right click: done";
    if (this.tool === "group") return "Drag an area around the objects of the group · Ctrl: the tool stays on · right click: done";
    const spec = this.placeSpec();
    if (spec) return `Click the grid to place ${this.specName(spec)} · Ctrl: the tool stays on · right click: done`;
    if (this.ds && !this.schema.nodes.length) return "Drag an object from the legend onto the grid (or double-click the grid for a Generic one)";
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
    if (k === "s") this.setTool(this.tool === "select" ? null : "select");
    else if (k === "g") this.setTool(this.tool === "group" ? null : "group");
    else if (k === "o") {
      const first = this.recentLooks()[0];
      const t = first ? `recent:${lookKey(first)}` : "kind:generic";
      this.setTool(this.tool === t ? null : t);
    }
    else if (k === "f") this.fit();
    else if (k === "+" || k === "=") this.zoomBy(1.25);
    else if (k === "-") this.zoomBy(0.8);
    else return false;
    return true;
  }

  /** Right click / Esc: stops a drag, then the edit, then the selected area, then the tool. */
  cancel() {
    if (this.drag) return this.cancelDrag();
    if (this.editing) return this.finishEdit(true);
    if (this.selection) {
      this.selection = null;
      this.hooks.onTool?.();
      this.render();
      return;
    }
    if (this.tool) return this.setTool(null);
  }

  // ------------------------------------------------------------ objects

  /** An object of `spec` with its top left corner on the cell (x, y); its text is ready to be typed. */
  place(spec, [x, y]) {
    let n;
    try {
      n = addNode(this.schema, { ...(spec.entry ? { entry: spec.entry } : spec.look ? { ...spec.look, kind: spec.kind } : { kind: spec.kind }), x, y });
    } catch (e) {
      toast(e.message, true);
      return null;
    }
    this.commit();
    this.startEdit(n.id); // the tab shown stays (the Stencil, when the object came from there)
    return n;
  }

  startEdit(id) {
    const n = findNode(this.schema, id);
    if (!n) return;
    if (this.editing && this.editing.id !== id) this.finishEdit(true);
    this.leaveField();
    if (!this.editing) this.editing = { id, orig: structuredClone(n) };
    this.focus = id;
    this.hover = null;
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  finishEdit(keep) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    const n = findNode(this.schema, ed.id);
    if (n) {
      if (!keep) Object.assign(n, ed.orig);
      else {
        n.text = n.text.trim();
        if (JSON.stringify(n) !== JSON.stringify(ed.orig)) this.commit();
      }
    }
    this.leaveField();
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  async askDelete(id) {
    const n = findNode(this.schema, id);
    if (!n) return;
    const links = this.schema.links.filter((l) => l.from === id || l.to === id).length;
    const ds = this.ds;
    const ok = await this.hooks.confirm(`Delete ${itemName(this.schema, id)}?`, links ? `The object and its ${links === 1 ? "link" : `${links} links`} are removed.` : "The object is removed.", "Delete");
    if (!ok || !this.still(ds) || !findNode(this.schema, id)) return;
    if (this.editing?.id === id) this.editing = null;
    deleteItem(this.schema, id);
    this.hover = null;
    this.commit();
  }

  /** The select tool's bin: every object wholly inside the area goes, once confirmed. */
  async askDeleteArea() {
    const sel = this.selection;
    if (!sel) return;
    const list = this.schema.nodes.filter((x) => inside(sel, x));
    if (!list.length) {
      toast("No object wholly inside the area", true);
      return;
    }
    const ids = new Set(list.map((n) => n.id));
    const links = this.schema.links.filter((l) => ids.has(l.from) || ids.has(l.to)).length;
    const ds = this.ds;
    const ok = await this.hooks.confirm(
      `Delete ${list.length === 1 ? itemName(this.schema, list[0].id) : `${list.length} objects`}?`,
      `Everything wholly inside the area is removed${links ? `, with ${links === 1 ? "1 link" : `${links} links`}` : ""}.`,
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

  async askDeleteLink(id) {
    const l = findLink(this.schema, id);
    if (!l) return;
    const ds = this.ds;
    const ok = await this.hooks.confirm(l.label ? `Delete the link “${l.label}”?` : "Delete this link?", `It joins ${itemName(this.schema, l.from)} and ${itemName(this.schema, l.to)}.`, "Delete");
    if (!ok || !this.still(ds) || !findLink(this.schema, id)) return;
    deleteItem(this.schema, id);
    this.linkHover = null;
    this.commit();
  }

  /**
   * Deletes a group, asking first whether what it holds goes too (objects and groups inside it, with
   * their links) or only its rectangle.
   */
  async askDeleteGroup(id) {
    const g = findGroup(this.schema, id);
    if (!g) return;
    const ds = this.ds;
    const inside = [...descendants(this.schema, id)];
    const items = this.schema.nodes.filter((x) => inside.includes(x.id)).length;
    const groups = inside.filter((m) => findGroup(this.schema, m)).length;
    const n = (k, a, b) => `${k} ${k === 1 ? a : b}`;
    const what = [items ? n(items, "object", "objects") : null, groups ? n(groups, "group", "groups") : null].filter(Boolean).join(" and ");
    const choice = await this.hooks.modal({
      title: `Delete the group “${g.name}”?`,
      body: [el("p", {}, `It holds ${what}. Delete ${items + groups === 1 ? "it" : "them"} too, or only the group's rectangle?`)],
      ok: "Delete all",
      danger: true,
      extra: [{ label: "Only the group", value: "group", title: "The objects inside stay where they are" }],
    });
    if (!choice || !this.still(ds) || !findGroup(this.schema, id)) return;
    if (choice === "group") deleteItem(this.schema, id);
    else deleteGroupAll(this.schema, id);
    this.groupHover = null;
    this.commit();
  }

  /**
   * The properties of an object: text, kind, font size, shape, icon and color. The canvas shows every
   * change at once (the dialog sits beside it); Cancel puts it back. Its look decides its legend entry.
   */
  async nodeDialog(id) {
    const n0 = findNode(this.schema, id);
    if (!n0) return;
    if (this.editing) this.finishEdit(true);
    const ds = this.ds;
    const orig = structuredClone(n0);
    const cur = () => (this.still(ds) ? findNode(this.schema, id) : null);
    const vals = { kind: n0.kind, text: n0.text, shape: n0.shape, color: n0.color, size: n0.size, icon: n0.icon };
    const entry = entryOf(this.schema, n0);
    const info = el("div", { class: "where" });
    const showInfo = () => {
      const same = lookKey(vals) === lookKey(orig);
      const other = !same && entryOf(this.schema, vals);
      const n = entry ? usesOf(this.schema, orig).length : 0;
      info.textContent = same
        ? `Legend: “${entry?.label}”${n > 1 ? ` (${n} objects: to change them all, edit the entry in the legend)` : ""}`
        : other ? `Legend: it joins “${other.label}”` : n > 1 ? "Legend: a new entry for this look" : `Legend: “${entry?.label}” takes this look`;
    };
    const preview = () => {
      const n = cur();
      if (!n) return;
      Object.assign(n, vals);
      showInfo();
      this.render();
    };
    const textIn = el("textarea", { class: "sw-dlg-text", rows: "2", spellcheck: "false" });
    textIn.value = vals.text;
    textIn.addEventListener("input", () => { vals.text = textIn.value; preview(); });
    const shapes = shapePicker(vals.shape, (s) => { vals.shape = s; preview(); });
    const color = colorField({ color: vals.color, used: this.usedColors(), onChange: (c) => { vals.color = c; preview(); } });
    const icon = iconPick({ icon: vals.icon, used: this.usedIcons(), onChange: (i) => { vals.icon = i; preview(); } });
    const size = numField({ value: vals.size, min: MIN_SIZE, max: MAX_SIZE, step: 1, width: 52 });
    size.addEventListener("input", () => {
      const v = Number(size.value);
      if (size.value !== "" && v >= MIN_SIZE && v <= MAX_SIZE) {
        vals.size = v;
        preview();
      }
    });
    size.addEventListener("keydown", (e) => e.stopPropagation());
    // another kind: what still is the old kind's default (icon, shape, color, text) becomes the new one's
    const kind = kindSelect(vals.kind, (k) => {
      const old = vals.kind;
      vals.kind = k;
      if (vals.icon === KIND_ICONS[old]) {
        vals.icon = KIND_ICONS[k];
        icon.set(vals.icon);
      }
      if (vals.shape === KIND_SHAPES[old]) {
        vals.shape = KIND_SHAPES[k];
        shapes.set(vals.shape);
      }
      if (vals.color === KIND_COLORS[old] && KIND_COLORS[k] !== vals.color) color.set(KIND_COLORS[k]);
      if (vals.text === KIND_NAMES[old]) {
        vals.text = KIND_NAMES[k];
        textIn.value = vals.text;
      }
      preview();
    });
    showInfo();
    const ok = await this.hooks.modal({
      title: `Object ${n0.id}`,
      side: true,
      wide: true,
      body: [
        el("label", { class: "lbl" }, "Text"), textIn,
        el("div", { class: "sw-row" },
          el("div", { class: "sw-col grow" }, el("label", { class: "lbl" }, "Kind"), kind),
          el("div", { class: "sw-col" }, el("label", { class: "lbl" }, "Font size"), el("div", { class: "if-inline" }, size.wrap, el("span", { class: "unit" }, "px")))),
        el("label", { class: "lbl gap" }, "Shape"), shapes.root,
        el("label", { class: "lbl gap" }, "Icon ", el("span", { class: "muted" }, "(optional, on the left)")), icon.root,
        el("label", { class: "lbl gap" }, "Color"), color.root,
        info,
      ],
      ok: "Save",
      extra: [LINKS_BUTTON],
      focus: textIn,
      validate: () => (size.value === "" || Number(size.value) < MIN_SIZE || Number(size.value) > MAX_SIZE ? `Font size: from ${MIN_SIZE} to ${MAX_SIZE} px` : null),
    });
    const n = cur();
    if (!n) return;
    Object.assign(n, orig);
    if (!ok) {
      this.render();
      return;
    }
    setNode(this.schema, id, { ...vals, text: vals.text.trim() });
    if (JSON.stringify(findNode(this.schema, id)) !== JSON.stringify(orig)) this.commit();
    else this.render();
    this.hooks.onTool?.();
    if (ok === "links") this.openDocs(id);
  }

  // ------------------------------------------------------------ links

  /** The settings of a link: name (shown in its middle), arrows, color. Resolves the values or null. */
  async linkDialog({ title, from, to, link }) {
    const label = el("input", { type: "text", spellcheck: "false", autocomplete: "off", value: link.label, placeholder: "Optional: shown in the middle of the link" });
    const start = el("input", { type: "checkbox", checked: link.start });
    const end = el("input", { type: "checkbox", checked: link.end });
    const badge = el("input", { type: "checkbox", checked: link.badge === true });
    const used = [...new Set([LINK_COLOR, ...this.schema.links.map((l) => l.color), ...this.usedColors()])];
    const color = colorField({ color: link.color, used });
    const style = lineStyleField(link.dash);
    const ok = await this.hooks.modal({
      title,
      body: [
        el("div", { class: "where rel-linkends" }, "From ", el("strong", {}, itemName(this.schema, from)), " to ", el("strong", {}, itemName(this.schema, to))),
        el("label", { class: "lbl gap" }, "Description ", el("span", { class: "muted" }, "(optional)")), label,
        el("div", { class: "rel-toggles" },
          el("label", { class: "check toggle" }, start, el("span", { class: "sw-ui" }), "Arrow at the start"),
          el("label", { class: "check toggle" }, end, el("span", { class: "sw-ui" }), "Arrow at the end"),
          el("label", { class: "check toggle", title: "The description inside a badge of the link's color" }, badge, el("span", { class: "sw-ui" }), "Badge")),
        el("label", { class: "lbl gap" }, "Color"), color.root,
        el("label", { class: "lbl gap" }, "Line"), style.root,
      ],
      ok: link.id ? "Save" : "Create",
      extra: [LINKS_BUTTON],
      focus: label,
      select: true,
      wide: true,
    });
    if (!ok) return null;
    return { label: label.value.trim(), start: start.checked, end: end.checked, badge: badge.checked, color: color.get(), dash: style.get(), links: ok === "links" };
  }

  async createLink(from, to) {
    const ds = this.ds;
    const v = await this.linkDialog({ title: "New link", from, to, link: { label: "", start: false, end: true, color: this.lastLinkColor ?? LINK_COLOR, dash: this.lastLinkDash } });
    if (!v || !this.still(ds)) return;
    const { links, ...props } = v;
    let l;
    try {
      l = addLink(this.schema, { from, to, ...props });
    } catch (e) {
      toast(e.message, true);
      return;
    }
    this.lastLinkColor = v.color;
    this.lastLinkDash = v.dash;
    this.commit();
    if (links) this.openDocs(l.id);
  }

  async linkSettings(id) {
    const l = findLink(this.schema, id);
    if (!l) return;
    const ds = this.ds;
    const v = await this.linkDialog({ title: "Link", from: l.from, to: l.to, link: l });
    const cur = v && this.still(ds) ? findLink(this.schema, id) : null;
    if (!cur) return;
    const before = JSON.stringify(cur);
    const { links, ...props } = v;
    Object.assign(cur, props);
    if (!cur.badge) delete cur.badge;
    setDash(cur, v.dash); // solid: no field
    this.lastLinkColor = v.color;
    this.lastLinkDash = v.dash;
    if (JSON.stringify(cur) !== before) this.commit();
    if (links) this.openDocs(id);
  }

  /** Where the buttons of a link go: in its middle, above its description. */
  linkButtonsAt(id) {
    const c = this.curves?.get(id);
    const l = c && findLink(this.schema, id);
    if (!l) return null;
    const k = this.ds.view.cell / REF;
    return [c.mid[0], c.mid[1] - (l.label ? (l.badge ? badgeBox(l.label, clamp(12 * k, 9, 22)).h / 2 + 2 : 10 * k) : 2)];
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
        el("label", { class: "lbl gap" }, "Padding ", el("span", { class: "muted" }, "· the room around the objects")),
        el("div", { class: "if-inline" }, padding.wrap, el("span", { class: "unit" }, "cells")),
        el("div", { class: "where" }, `${count === 1 ? "1 element" : `${count} elements`} inside: the rectangle follows them when they move.`),
      ],
      ok: group.id ? "Save" : "Create",
      extra: [LINKS_BUTTON],
      focus: name,
      select: true,
      validate: () => {
        if (!name.value.trim()) return "The name is required";
        const v = Number(padding.value);
        return padding.value === "" || v < 0 || v > MAX_PADDING ? `Padding: from 0 to ${MAX_PADDING} cells` : null;
      },
    });
    if (!ok) return null;
    // Links closes the dialog without its checks: what is not valid keeps the group's value
    const pad = Number(padding.value);
    return {
      name: name.value.trim() || group.name, color: color.get(), padding: padding.value !== "" && pad >= 0 && pad <= MAX_PADDING ? pad : group.padding,
      links: ok === "links",
    };
  }

  /** A group around what is wholly inside an area (asks its name, color and padding). */
  async createGroup(area) {
    const members = topLevelIn(this.schema, area);
    if (!members.length) {
      toast("No object wholly inside the area", true);
      return;
    }
    const ds = this.ds;
    const v = await this.groupDialog({ title: "New group", group: { name: "Group", color: GROUP_COLOR, padding: GROUP_PADDING }, count: members.length });
    if (!v || !this.still(ds)) return;
    const { links, ...props } = v;
    let g;
    try {
      g = addGroup(this.schema, { ...props, members: members.filter((m) => findNode(this.schema, m) || findGroup(this.schema, m)) });
    } catch (e) {
      toast(e.message, true);
      return;
    }
    this.commit();
    if (links) this.openDocs(g.id);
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
    const { links, ...props } = v;
    setGroup(this.schema, id, props);
    if (JSON.stringify(c) !== JSON.stringify(orig)) this.commit();
    else this.render();
    if (links) this.openDocs(id);
  }

  // ------------------------------------------------------------ links to other documents

  elementOf(id) {
    return findNode(this.schema, id) ?? findLink(this.schema, id) ?? findGroup(this.schema, id);
  }

  /** The links to other documents of an object, a link or a group, in the right column (Legend tab). */
  openDocs(id) {
    if (!this.elementOf(id)) return;
    this.docsItem = id;
    this.docsCache = null;
    this.hover = null;
    this.groupHover = null;
    this.linkHover = null;
    this.hooks.showPane?.("legend");
    this.hooks.onLive?.(this.ds);
    this.render();
    this.checkDocs();
  }

  closeDocs() {
    if (!this.docsItem) return;
    this.docsItem = null;
    this.hooks.onLive?.(this.ds);
    this.render();
  }

  /** Which linked documents can't be reached (the server looks): the list marks them. */
  async checkDocs() {
    const ds = this.ds;
    if (!ds || !this.visible) return;
    const s = this.schema;
    const files = [...new Set([...s.nodes, ...s.links, ...s.groups].flatMap((x) => (x.docs ?? []).map((d) => d.file)))];
    let missing = new Set();
    if (files.length) {
      const r = await api.post("/api/exists", { files }).catch(() => null);
      if (r?.status !== 200 || !this.still(ds)) return;
      missing = new Set(files.filter((f) => r.exists?.[f] === false));
    }
    if ([...missing].sort().join("|") !== [...this.missingDocs].sort().join("|")) {
      this.missingDocs = missing;
      this.hooks.onLive?.(this.ds);
      this.render();
    }
  }

  /** The Links button of the hover bar (lit when the element has some). */
  docsButton(id, size = 12) {
    const n = this.elementOf(id)?.docs?.length ?? 0;
    return el("button", { type: "button", class: n ? "has-docs" : "", title: n ? `Links: ${n} document${n === 1 ? "" : "s"} (right column)` : "Links: to other documents (right column)", onclick: () => this.openDocs(id) }, bi("link-45deg", size));
  }

  /** The whole rectangle of a group goes into the select tool: its icons move or copy it. */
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

  /** The deepest group whose rectangle holds the stage point p (not one of the groups `skip`), or null. */
  groupAt(p, skip) {
    const v = this.ds.view;
    const x = (p[0] - v.ox) / v.cell;
    const y = (p[1] - v.oy) / v.cell;
    let best = null;
    let bestArea = Infinity;
    for (const g of this.schema.groups) {
      if (skip?.has(g.id)) continue;
      const r = groupRect(this.schema, g.id);
      if (!r || x < r.x || y < r.y || x > r.x + r.w || y > r.y + r.h) continue;
      if (r.w * r.h < bestArea) {
        best = g.id;
        bestArea = r.w * r.h;
      }
    }
    return best;
  }

  /** The object or group a link dragged to (clientX, clientY) would go to (not `exclude`), or null. */
  targetAt(e, p, exclude) {
    // An object under the pointer wins over the group around it, whatever is drawn on top of it (the line
    // being dragged, a link, its label or pin): first by the elements under the pointer, then by geometry.
    const stack = document.elementsFromPoint(e.clientX, e.clientY);
    let id = null;
    for (const under of stack) {
      const n = this.layer.contains(under) ? under.closest(".sw-node")?.dataset.id : null;
      if (n && n !== exclude) {
        id = n;
        break;
      }
    }
    id ??= this.nodeAt(p, exclude);
    if (!id) {
      for (const under of stack) {
        const g = this.groupLayer.contains(under) ? under.closest(".sw-gname")?.dataset.group : null;
        if (g && g !== exclude) {
          id = g;
          break;
        }
      }
    }
    // by area, not the groups around the object the link starts from: dropped in its own group, between
    // objects, the link goes nowhere (the group stays reachable by its name tab)
    id ??= this.groupAt(p, this.groupsAround(exclude));
    return id && id !== exclude ? id : null;
  }

  /** The ids of the groups that hold `id`, directly or not. */
  groupsAround(id) {
    const out = new Set();
    for (let g = parentOf(this.schema, id); g && !out.has(g.id); g = parentOf(this.schema, g.id)) out.add(g.id);
    return out;
  }

  /** The topmost object (not `exclude`) whose box holds the stage point p, or null. */
  nodeAt(p, exclude) {
    const v = this.ds.view;
    const x = (p[0] - v.ox) / v.cell;
    const y = (p[1] - v.oy) / v.cell;
    const nodes = this.schema.nodes;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (n.id !== exclude && x >= n.x && y >= n.y && x <= n.x + n.w && y <= n.y + n.h) return n.id;
    }
    return null;
  }

  // ------------------------------------------------------------ text fields

  leaveField() {
    const a = document.activeElement;
    if (a?.tagName === "TEXTAREA" && this.layer.contains(a)) a.blur();
  }

  onInput(e) {
    const t = e.target;
    if (!t.matches(".sw-text-in")) return;
    const n = findNode(this.schema, t.closest(".sw-node")?.dataset.id);
    if (!n) return;
    n.text = t.value;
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
    // a group's name: the whole rectangle into move / copy (also with the select tool on)
    const tab = e.target.closest?.(".sw-gname");
    if (tab) {
      this.selectGroup(tab.dataset.group);
      return;
    }
    if (this.tool === "select" || this.tool === "group") return;
    const box = e.target.closest?.(".sw-node");
    if (box) {
      this.startEdit(box.dataset.id);
      return;
    }
    const link = e.target.closest?.("[data-link]");
    if (link) {
      this.linkSettings(link.dataset.link);
      return;
    }
    if (!this.tool && (e.target === this.canvas || this.groupLayer.contains(e.target))) {
      const [cx, cy] = this.cellAt(this.local(e));
      this.place({ kind: "generic" }, [cx - Math.floor(NODE_W / 2), cy]);
    }
  }

  // ------------------------------------------------------------ pointer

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
    if (!this.ours(t)) return;
    const background = t === this.canvas || this.svg.contains(t) || this.groupLayer.contains(t);
    // select and move / copy: the icons of the area, or a new area anywhere
    if (this.tool === "select" && e.button === 0) {
      e.preventDefault();
      const h = t.closest?.("[data-h]")?.dataset.h;
      if (h === "seldel" && this.selection) {
        this.askDeleteArea();
        return;
      }
      if ((h === "selmove" || h === "selcopy") && this.selection) {
        this.drag = { type: "selmove", copy: h === "selcopy", from: p, start: { ...this.selection }, before: structuredClone(this.schema), dx: 0, dy: 0 };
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
    // a dot on a side of an object or a group: a link from it
    const dot = t.closest?.(".sw-dot");
    if (dot && e.button === 0) {
      e.preventDefault();
      this.drag = { type: "connect", from: dot.dataset.from, pos: p, target: null };
      this.stage.classList.add("dragging-link");
      this.hooks.onTool?.();
      return;
    }
    const handle = t.closest?.("[data-h]");
    if (handle && this.editing && e.button === 0) {
      const n = findNode(this.schema, this.editing.id);
      this.drag = handle.dataset.h === "move" ? { type: "move", id: n.id, from: p, start: { x: n.x, y: n.y } } : { type: "width", id: n.id, from: p, start: n.w };
      e.preventDefault();
      return;
    }
    // while an object is edited, a click on another one moves the edit there
    const box = t.closest?.(".sw-node")?.dataset.id;
    if (this.editing && e.button === 0 && box && box !== this.editing.id) {
      e.preventDefault();
      this.startEdit(box);
      return;
    }
    // the place tool: the object goes where the grid was clicked (the tool goes off, unless Ctrl is held)
    const spec = this.placeSpec();
    if (spec && e.button === 0 && !box) {
      e.preventDefault();
      const [cx, cy] = this.cellAt(p);
      if (!(e.ctrlKey || e.metaKey)) this.setTool(null);
      this.place(spec, [cx - Math.floor(NODE_W / 2), cy]);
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
   * From the legend: an object (a kind, or a legend entry) dragged onto the grid, its ghost under the
   * pointer; dropped, the object goes there. Without moving it is a click: the place tool.
   */
  beginPlaceDrag(tool, e) {
    if (!this.ds || e.button !== 0) return;
    e.preventDefault();
    this.drag = { type: "place", tool, start: [e.clientX, e.clientY], active: false, cell: null };
  }

  onMove(e) {
    if (!this.ds || this.drag || !this.visible) return;
    this.pointer = this.local(e);
    const t = e.target;
    const onButtons = t.closest?.(".overlay .actions");
    const onDot = t.closest?.(".sw-dot");
    const quiet = this.tool === "select" || this.tool === "group" || !!this.placeSpec();
    if (this.placeSpec()) {
      this.ghostAt = this.ours(t) && !t.closest?.(".sw-node, .overlay .actions") ? this.cellAt(this.pointer) : null;
      this.render();
    }
    if (!onButtons && !onDot) {
      const node = quiet ? null : t.closest?.(".sw-node")?.dataset.id ?? null;
      let group = null;
      if (!node && !quiet && !t.closest?.("[data-link]")) group = t.closest?.(".sw-gname")?.dataset.group ?? this.groupAt(this.pointer);
      if (node !== this.hover || group !== this.groupHover) {
        this.hover = node;
        this.groupHover = group;
        this.render();
      }
    }
    if (!onButtons && !quiet) {
      let lh = t.closest?.("[data-link]")?.dataset.link ?? null;
      if (!lh && this.linkHover && !t.closest?.(".sw-node")) {
        const q = this.linkButtonsAt(this.linkHover);
        if (q && Math.abs(q[0] - this.pointer[0]) < 34 && this.pointer[1] > q[1] - 36 && this.pointer[1] < q[1] + 20) lh = this.linkHover;
      }
      if (lh !== this.linkHover) {
        this.linkHover = lh;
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
    } else if (d.type === "select" || d.type === "area") {
      d.b = this.pointAt(p);
    } else if (d.type === "selmove") {
      // what is inside the area (or a copy of it) follows the icon, cell by cell, always from the state before
      const dx = Math.round((p[0] - d.from[0]) / v.cell);
      const dy = Math.round((p[1] - d.from[1]) / v.cell);
      if (dx !== d.dx || dy !== d.dy) {
        d.dx = dx;
        d.dy = dy;
        const moved = structuredClone(d.before);
        if (dx || dy) (d.copy ? copyArea : moveArea)(moved, d.start, dx, dy);
        this.ds.doc.schema = moved;
        this.selection = { ...d.start, x: d.start.x + dx, y: d.start.y + dy };
        this.hooks.onLive?.(this.ds);
      }
    } else if (d.type === "move") {
      const n = findNode(this.schema, d.id);
      if (!n) return;
      n.x = d.start.x + Math.round((p[0] - d.from[0]) / v.cell);
      n.y = d.start.y + Math.round((p[1] - d.from[1]) / v.cell);
    } else if (d.type === "width") {
      const n = findNode(this.schema, d.id);
      if (!n) return;
      n.w = Math.max(MIN_W, d.start + Math.round((p[0] - d.from[0]) / v.cell));
    } else if (d.type === "place") {
      if (!d.active) {
        if (Math.hypot(e.clientX - d.start[0], e.clientY - d.start[1]) < 4) return;
        const spec = this.placeSpec(d.tool);
        if (!spec) return;
        d.active = true;
        const c = v.cell;
        d.ghost = ghostEl(spec, NODE_W * c, 2 * c, c / REF);
        document.body.append(d.ghost);
        this.stage.classList.add("dragging-prop");
        this.hooks.onTool?.();
      }
      d.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%)`;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      d.cell = under && this.ours(under) && !this.overlay.contains(under)
        ? [Math.round((p[0] - v.ox) / v.cell - NODE_W / 2), Math.round((p[1] - v.oy) / v.cell - 1)]
        : null;
    } else if (d.type === "connect") {
      d.pos = p;
      d.target = this.targetAt(e, p, d.from);
    }
    this.render();
  }

  cancelDrag() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.stage.classList.remove("panning", "dragging-link", "dragging-prop");
    if (this.ds && d.type === "move") Object.assign(findNode(this.schema, d.id) ?? {}, d.start);
    if (this.ds && d.type === "width") {
      const n = findNode(this.schema, d.id);
      if (n) n.w = d.start;
    }
    if (this.ds && d.type === "selmove") {
      this.ds.doc.schema = d.before;
      this.selection = d.start;
      this.hooks.onLive?.(this.ds);
    }
    if (d.ghost) d.ghost.remove();
    this.hooks.onTool?.();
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
      if (!d.active) this.setTool(this.tool === d.tool ? null : d.tool); // a click: the tool
      else if (!d.cell) this.hooks.onTool?.();
      else {
        const spec = this.placeSpec(d.tool);
        this.hooks.onTool?.();
        if (spec) this.place(spec, d.cell);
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
      this.hooks.onTool?.();
    } else if (d.type === "area") {
      const area = areaOf(d.a, d.b);
      if (!(e.ctrlKey || e.metaKey)) this.setTool(null);
      else this.hooks.onTool?.();
      if (area) this.createGroup(area);
    } else if (d.type === "selmove") {
      if (d.dx || d.dy) this.commit();
    } else if (d.type === "move" || d.type === "width") {
      this.live();
    } else if (d.type === "connect") {
      this.hooks.onTool?.();
      if (d.target) this.createLink(d.from, d.target);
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
        hover: this.hover ?? this.groupHover ?? this.linkHover ?? undefined,
        area: this.selection ?? undefined,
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
    this.stageRect = r;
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
      this.syncNodes();
      this.syncGroups();
      this.svgVis.innerHTML = "";
      this.svgHit.innerHTML = "";
      this.svgVisHtml = "";
      this.svgHitHtml = "";
      fill(this.overlay);
      this.coords.textContent = "";
      return;
    }
    drawScene(ctx, GRID, NO_CELLS, this.ds.view, W, H, { background: BG });
    this.syncNodes();
    this.syncGroups();
    this.drawLinks();
    this.drawOverlay();
    if (!this.pointer) this.coords.textContent = `${this.zoomLabel()}`;
  }

  signature(n) {
    return JSON.stringify([n.kind, n.text, n.color, n.size, n.icon, n.shape, this.editing?.id === n.id, !!n.docs?.length]);
  }

  syncNodes() {
    const list = this.ds ? this.schema.nodes : [];
    const alive = new Set(list.map((n) => n.id));
    for (const [id, x] of this.els) {
      if (!alive.has(id)) {
        x.box.remove();
        this.els.delete(id);
      }
    }
    if (!this.ds) return;
    const { ox, oy, cell } = this.ds.view;
    const k = cell / REF;
    let grew = false;
    for (const n of list) {
      let x = this.els.get(n.id);
      if (!x) {
        x = { box: null, sig: null, fresh: true, shapeKey: null };
        this.els.set(n.id, x);
      }
      const sig = this.signature(n);
      const typing = document.activeElement?.tagName === "TEXTAREA" && x.box?.contains(document.activeElement);
      if (x.sig !== sig && !typing) {
        const box = this.build(n);
        if (x.box) x.box.replaceWith(box);
        else this.layer.append(box);
        x.box = box;
        x.sig = sig;
        x.fresh = true;
        x.shapeKey = null;
      }
      const box = x.box;
      const W = n.w * REF;
      if (box.style.width !== `${W}px`) {
        box.style.width = `${W}px`;
        x.fresh = true;
      }
      // the room the shape keeps around the contents (it may follow the width)
      const pad = padOf(n.shape, W);
      const body = box.querySelector(".sw-body");
      Object.assign(body.style, { left: `${pad.l}px`, right: `${pad.r}px`, top: `${pad.t}px`, bottom: `${pad.b}px` });
      if (x.fresh) {
        x.fresh = false;
        for (const ta of box.querySelectorAll("textarea")) autosize(ta);
      }
      box.classList.toggle("hover", this.hover === n.id && !this.editing);
      box.classList.toggle("editing", this.editing?.id === n.id);
      box.classList.toggle("hl", this.highlight === lookKey(n));
      Object.assign(box.style, { left: `${n.x * cell + ox}px`, top: `${n.y * cell + oy}px`, transform: `scale(${k})` });
      // the height in cells follows the contents (measured at the 32 px cell)
      const content = box.querySelector(".sw-content");
      if (box.offsetParent && content) {
        const rows = rowsFor(n, content.offsetHeight);
        if (rows !== n.h) {
          n.h = rows;
          grew = true;
        }
      }
      const H = n.h * REF;
      box.style.height = `${H}px`;
      const key = `${n.shape}|${W}|${H}`;
      if (x.shapeKey !== key) {
        x.shapeKey = key;
        const svg = box.querySelector(".sw-shape");
        svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
        svg.innerHTML = shapeMarkup(n.shape, W, H);
        // linked to other documents: the pin, inside the shape in its top right corner
        const pin = box.querySelector(":scope > .link-pin");
        if (pin) {
          const p = pinSpot(n.shape, W, H);
          Object.assign(pin.style, { top: `${p.t}px`, right: `${p.r}px` });
        }
      }
      if (this.focus === n.id) {
        this.focus = null;
        const ta = box.querySelector(".sw-text-in");
        if (ta) {
          ta.focus();
          ta.select();
        }
      }
    }
    if (grew) this.hooks.onLive?.(this.ds);
  }

  build(n) {
    const editing = this.editing?.id === n.id;
    const text = editing
      ? el("textarea", { class: "sw-text-in", rows: "1", spellcheck: "false", value: n.text, placeholder: KIND_NAMES[n.kind] })
      : el("div", { class: "sw-text" }, n.text);
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "sw-shape");
    svg.setAttribute("preserveAspectRatio", "none");
    return el("div", {
      class: `sw-node s-${n.shape}${n.icon ? "" : " no-icon"}`, "data-id": n.id,
      style: `--c:${n.color};--fill:${nodeFill(n.color)};--icon:${nodeIcon(n.color)}`, title: editing ? "" : `${KIND_NAMES[n.kind]} · double-click to edit`,
    }, svg, el("div", { class: "sw-body" },
      el("div", { class: "sw-content", style: `font-size:${n.size}px;line-height:${lineHeight(n.size)}px;gap:${ICON_GAP}px` },
        n.icon ? el("span", { class: "sw-icon" }, bi(n.icon, iconSize(n.size))) : null, text)),
    n.docs?.length ? pinEl(n.color) : null);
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
    const k = this.ds.view.cell / REF;
    for (const g of list) {
      const r = groupRect(s, g.id);
      let x = this.gels.get(g.id);
      if (!x) {
        const tab = el("div", { class: "sw-gname", "data-group": g.id, title: "Double-click: move or copy the whole group" });
        x = { box: el("div", { class: "sw-group" }, tab), tab };
        this.gels.set(g.id, x);
      }
      this.groupLayer.append(x.box); // in depth order
      if (!r) {
        x.box.hidden = true;
        continue;
      }
      x.box.hidden = false;
      const [x0, y0, x1, y1] = this.stageBox(r);
      Object.assign(x.box.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
      x.box.style.setProperty("--c", g.color);
      x.box.style.setProperty("--ink", contrast(g.color));
      x.box.classList.toggle("hover", this.groupHover === g.id || this.drag?.target === g.id);
      if (x.tab.textContent !== g.name) x.tab.textContent = g.name;
      x.tab.style.fontSize = `${clamp(12 * k, 9, 18)}px`;
      // linked to other documents: the pin in its top right corner (it follows the zoom a little)
      let pin = x.box.querySelector(":scope > .link-pin");
      if (pin && (!g.docs?.length || pin.dataset.c !== g.color)) {
        pin.remove();
        pin = null;
      }
      if (g.docs?.length && !pin) {
        x.box.append((pin = pinEl(g.color)));
        pin.dataset.c = g.color;
      }
      if (pin) Object.assign(pin.style, { transform: `scale(${clamp(k, 0.75, 1.4)})`, transformOrigin: "100% 0" });
    }
  }

  /** The links, under the objects: curves, arrows, descriptions, and the one being drawn. */
  drawLinks() {
    const s = this.schema;
    const k = this.ds.view.cell / REF;
    const cell = this.ds.view.cell;
    const w = Math.max(1.5, 2 * k);
    const size = Math.max(6, 10 * k);
    const parts = [];
    const labels = [];
    const hits = [];
    const d = this.drag;
    this.curves = new Map();
    const one = (l, a, b, { hit = true, dashed = false } = {}) => {
      const c = linkCurve(a, b, cell);
      const hot = this.linkHover === l.id;
      parts.push(`<path d="${c.d}" fill="none" stroke="${l.color}" stroke-width="${hot ? w + 1.5 : w}"${dashed ? ` stroke-dasharray="${6 * k} ${4 * k}"` : dashAttr(l.dash, w)}/>`);
      if (l.end) parts.push(`<polygon points="${arrowPoints(c.B, c.c2, size).map((q) => q.join(",")).join(" ")}" fill="${l.color}"/>`);
      if (l.start) parts.push(`<polygon points="${arrowPoints(c.A, c.c1, size).map((q) => q.join(",")).join(" ")}" fill="${l.color}"/>`);
      // the description in the middle, over the line (a dark outline keeps it readable)
      if (l.label) {
        const fs = clamp(12 * k, 9, 22);
        const [x, y] = c.mid;
        if (l.badge) {
          // the description inside a badge of the link's color, its text in the color that reads on it
          const b = badgeBox(l.label, fs);
          const bg = badgeFill(l.color);
          labels.push(`<rect x="${x - b.w / 2}" y="${y - b.h / 2}" width="${b.w}" height="${b.h}" rx="${b.h / 2}" fill="${bg}" stroke="${l.color}" stroke-width="${Math.max(1, 1.5 * k)}"/>`);
          labels.push(`<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="600" fill="${contrast(bg)}" font-family="${esc(FONT)}">${esc(l.label)}</text>`);
        } else labels.push(`<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" fill="${l.color}" stroke="${BG}" stroke-width="${Math.max(3, 4 * k)}" stroke-linejoin="round" paint-order="stroke" font-family="${esc(FONT)}">${esc(l.label)}</text>`);
      }
      // linked to other documents: the pin at the top right of its description (or of its middle)
      if (l.docs?.length) {
        const fs = clamp(12 * k, 9, 22);
        const pd = clamp(16 * k, 12, 22);
        const [x, y] = c.mid;
        let at;
        if (l.label && l.badge) {
          const b = badgeBox(l.label, fs);
          at = [x + b.w / 2 - pd * 0.15, y - b.h / 2];
        } else if (l.label) at = [x + (badgeBox(l.label, fs).w - fs * 1.2) / 2 + pd * 0.6, y - fs * 0.55];
        else at = [x + pd * 0.8, y - pd * 0.8];
        labels.push(pinSvg(at[0], at[1], l.color, pd));
      }
      if (hit) hits.push(`<path d="${c.d}" fill="none" stroke="transparent" stroke-width="14" pointer-events="stroke" data-link="${esc(l.id)}" class="rel-hit"/>`);
      return c;
    };
    for (const l of s.links) {
      const a = boxOf(s, l.from);
      const b = boxOf(s, l.to);
      if (!a || !b) continue;
      this.curves.set(l.id, one(l, this.stageBox(a), this.stageBox(b), { hit: !d || d.type === "pan" }));
    }
    if (d?.type === "connect") {
      const a = boxOf(s, d.from);
      const t = d.target && boxOf(s, d.target);
      const b = t ? this.stageBox(t) : [d.pos[0], d.pos[1], d.pos[0], d.pos[1]];
      if (a) one({ id: "", color: this.lastLinkColor ?? LINK_COLOR, end: true }, this.stageBox(a), b, { hit: false, dashed: true });
    }
    const vis = parts.join("") + labels.join("");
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

  /** The four dots on the sides of a box (cells) to drag a link from. */
  dots(box, id) {
    return SIDES.map((side) => {
      const [x, y] = this.screen(sideMid(box, side));
      return el("div", { class: "rel-anchor sw-dot", "data-from": id, title: "Drag onto another object or group: a link", style: `left:${x}px;top:${y}px` });
    });
  }

  drawOverlay() {
    const out = [];
    const s = this.schema;
    const { ox, oy, cell } = this.ds.view;
    const d = this.drag;
    // select and move / copy: the area being drawn, or the one done with its icons (move, copy, delete)
    if (d?.type === "select" || d?.type === "area") {
      const a = areaOf(d.a, d.b);
      if (a) out.push(...areaEls(a, this.ds.view, { handle: false, moving: true }));
    } else if (this.selection) {
      const r = this.selection;
      out.push(...areaEls(r, this.ds.view, { handle: false, moving: d?.type === "selmove" }));
      const cx = (r.x + r.w / 2) * cell + ox;
      const cy = (r.y + r.h / 2) * cell + oy;
      const k = d?.type === "selmove" ? 16 : 32;
      out.push(el("div", { class: "handle-move", "data-h": "selmove", title: "Drag to move what is inside the area · right click while dragging: cancel", style: `left:${cx - k}px;top:${cy}px` }, bi("arrows-move", 14)));
      out.push(el("div", { class: "handle-move", "data-h": "selcopy", title: "Drag to copy what is inside the area · right click while dragging: cancel", style: `left:${d?.type === "selmove" ? cx + k : cx}px;top:${cy}px` }, bi("copy", 14)));
      if (d?.type !== "selmove") out.push(deleteHandle(cx + k, cy));
    }
    const free = !d && !this.tool;
    // an object under the pointer: its buttons, and the dots to drag a link from
    const hov = !d && this.tool !== "select" && this.hover && this.hover !== this.editing?.id ? findNode(s, this.hover) : null;
    if (hov) {
      out.push(el("div", { class: "actions", style: `left:${(hov.x + hov.w) * cell + ox}px;top:${hov.y * cell + oy}px` },
        el("button", { type: "button", title: "Edit on the grid: text, move, width (double click too)", onclick: () => this.startEdit(hov.id) }, bi("arrows-move", 12)),
        el("button", { type: "button", title: "Properties: kind, shape, icon, color, font size", onclick: () => this.nodeDialog(hov.id) }, bi("pencil", 12)),
        this.docsButton(hov.id),
        el("button", { type: "button", class: "danger", title: "Delete", onclick: () => this.askDelete(hov.id) }, bi("trash3", 12))));
      if (free && !this.editing) out.push(...this.dots(hov, hov.id));
    }
    // a group under the pointer: its buttons, and its dots
    const gh = !d && !this.tool && !hov && this.groupHover ? findGroup(s, this.groupHover) : null;
    const gr = gh && groupRect(s, gh.id);
    if (gr) {
      out.push(el("div", { class: "actions", style: `left:${(gr.x + gr.w) * cell + ox}px;top:${gr.y * cell + oy}px` },
        el("button", { type: "button", title: "Move or copy the whole group (double-click its name too)", onclick: () => this.selectGroup(gh.id) }, bi("arrows-move", 12)),
        el("button", { type: "button", title: "Edit: name, color, padding", onclick: () => this.editGroup(gh.id) }, bi("pencil", 12)),
        this.docsButton(gh.id),
        el("button", { type: "button", class: "danger", title: "Delete the group (asks whether the objects inside go too)", onclick: () => this.askDeleteGroup(gh.id) }, bi("trash3", 12))));
      if (!this.editing) out.push(...this.dots(gr, gh.id));
    }
    // drawing a link: the object or group it would go to
    if (d?.type === "connect" && d.target) {
      const b = boxOf(s, d.target);
      if (b) out.push(el("div", { class: "rel-target", style: `left:${b.x * cell + ox}px;top:${b.y * cell + oy}px;width:${b.w * cell}px;height:${b.h * cell}px` }));
    }
    // a place tool (bottom bar, Stencil, legend): the ghost of the object where a click puts it
    const spec = !d && this.pointer && this.ghostAt ? this.placeSpec() : null;
    if (spec) {
      const [gx, gy] = [this.ghostAt[0] - Math.floor(NODE_W / 2), this.ghostAt[1]];
      const g = ghostEl(spec, NODE_W * cell, 2 * cell, cell / REF, "sw-ghost on-grid");
      Object.assign(g.style, { left: `${gx * cell + ox}px`, top: `${gy * cell + oy}px` });
      out.push(g);
    }
    // an object dragged from the legend: where it lands
    if (d?.type === "place" && d.active && d.cell) {
      out.push(el("div", { class: "rel-target flow-drop", style: `left:${d.cell[0] * cell + ox}px;top:${d.cell[1] * cell + oy}px;width:${NODE_W * cell}px;height:${2 * cell}px` }));
    }
    // a link under the pointer: edit or delete it
    const q = !d && !this.tool && this.linkHover && this.linkButtonsAt(this.linkHover);
    if (q) {
      const id = this.linkHover;
      out.push(el("div", { class: "actions rel-lactions", style: `left:${q[0]}px;top:${q[1]}px` },
        el("button", { type: "button", title: "Edit: description, arrows, color, line (double click too)", onclick: () => this.linkSettings(id) }, bi("pencil", 12)),
        this.docsButton(id),
        el("button", { type: "button", class: "danger", title: "Delete the link", onclick: () => this.askDeleteLink(id) }, bi("trash3", 12))));
    }
    const ed = this.editing && findNode(s, this.editing.id);
    if (ed) {
      const x0 = ed.x * cell + ox;
      const y0 = ed.y * cell + oy;
      out.push(el("div", { class: "handle-move", "data-h": "move", title: "Drag to move", style: `left:${x0}px;top:${y0}px` }, bi("arrows-move", 15)));
      out.push(el("div", { class: "handle h-e", "data-h": "width", title: "Drag to change the width", style: `left:${x0 + ed.w * cell}px;top:${y0 + (ed.h * cell) / 2}px` }));
      if (d?.type === "width" || d?.type === "move") out.push(el("div", { class: "size above live", style: `left:${x0 + (ed.w * cell) / 2}px;top:${y0}px` }, d.type === "width" ? `${ed.w} cells wide` : `x ${ed.x}, y ${ed.y}`));
    }
    fill(this.overlay, out);
  }
}

// ------------------------------------------------------------------ image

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
    }
    out.push(line);
  }
  return out;
}

/** An object on a canvas at the 32 px cell (the caller translates and scales). */
function paintNode(ctx, n) {
  const W = n.w * REF;
  const H = n.h * REF;
  const p = shapePaths(n.shape, W, H);
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.strokeStyle = n.color;
  ctx.fillStyle = nodeFill(n.color);
  const body = path2d(p.d);
  ctx.fill(body);
  ctx.stroke(body);
  if (p.lines) ctx.stroke(path2d(p.lines));
  if (p.extra) {
    const x = path2d(p.extra);
    ctx.fill(x);
    ctx.stroke(x);
  }
  const pad = padOf(n.shape, W);
  const lh = lineHeight(n.size);
  ctx.font = `${n.size}px ${FONT}`;
  const tw = textWidth(n);
  const lines = wrap(ctx, n.text, tw);
  const is = n.icon ? iconSize(n.size) : 0;
  const ch = Math.max(lines.length * lh, is);
  const top = pad.t + (H - pad.t - pad.b - ch) / 2;
  let x = pad.l;
  if (n.icon) {
    const img = iconImage(n.icon, nodeIcon(n.color));
    if (img) ctx.drawImage(img, x, top + (ch - is) / 2, is, is);
    x += is + ICON_GAP;
  }
  ctx.fillStyle = INK;
  ctx.textBaseline = "middle";
  ctx.textAlign = n.icon ? "left" : "center";
  const tx = n.icon ? x : pad.l + (W - pad.l - pad.r) / 2;
  const ty = top + (ch - lines.length * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, tx, ty + i * lh + lh / 2));
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

/**
 * The scheme as an image, with one cell of margin. For the AI chat (no `cell`): a PNG on the editor's dark
 * grid, cell size fitted to the image, with the cell numbers on the edges. Export (`cell` px per cell):
 * PNG or SVG (`format`) of just the scheme, without the grid, on a transparent, white or black `background`.
 */
/**
 * Where the links are drawn at `cell` px per cell (cell 0 at 0 px): boxes [x0, y0, x1, y1] of their
 * curves with the arrows' heads and of their descriptions (a long one can be wider than its objects).
 */
function linksBoxes(schema, cell) {
  const k = cell / REF;
  const fs = clamp(12 * k, 9, 22);
  const ctx = measureContext();
  ctx.font = `${fs}px ${FONT}`;
  const box = (b) => [b.x * cell, b.y * cell, (b.x + b.w) * cell, (b.y + b.h) * cell];
  const out = [];
  for (const l of schema.links) {
    const a = boxOf(schema, l.from);
    const b = boxOf(schema, l.to);
    if (!a || !b) continue;
    const c = linkCurve(box(a), box(b), cell);
    out.push(padBox(pathBox(c.d), Math.max(6, 10 * k)));
    if (!l.label) continue;
    const [x, y] = c.mid;
    const w = l.badge ? badgeBox(l.label, fs).w / 2 + 2 : ctx.measureText(l.label).width / 2 + 2 * k;
    const h = l.badge ? badgeBox(l.label, fs).h / 2 + 2 : fs * 0.7 + 2 * k;
    out.push([x - w, y - h, x + w, y + h]);
  }
  return out;
}

export async function renderImage(schema, { cell: fixed, format = "png", background = "transparent" } = {}) {
  await iconsReady(schema.nodes.filter((n) => n.icon).map((n) => [n.icon, nodeIcon(n.color)]));
  // the objects and groups, and the links where they go out of them (measured at the export's cell)
  const b0 = growBounds(bounds(schema) ?? { x: 0, y: 0, w: 8, h: 6 }, linksBoxes(schema, fixed ?? REF), fixed ?? REF);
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
  const box = (b) => [...at([b.x, b.y]), ...at([b.x + b.w, b.y + b.h])];
  // the groups, outer ones first: a tinted rectangle with its border, the name on a tab above it
  const groups = [...schema.groups].sort((a, b) => depthOf(schema, a.id) - depthOf(schema, b.id));
  for (const g of groups) {
    const r = groupRect(schema, g.id);
    if (!r) continue;
    const [x0, y0, x1, y1] = box(r);
    ctx.fillStyle = `${g.color}14`;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = g.color;
    ctx.lineWidth = Math.max(1, 1.5 * k);
    ctx.setLineDash([6 * k, 4 * k]);
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    ctx.setLineDash([]);
    const fs = clamp(12 * k, 9, 18);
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
  // the links, under the objects
  const size = Math.max(6, 10 * k);
  const labels = [];
  for (const l of schema.links) {
    const a = boxOf(schema, l.from);
    const b = boxOf(schema, l.to);
    if (!a || !b) continue;
    const c = linkCurve(box(a), box(b), cell);
    ctx.strokeStyle = ink(l.color);
    ctx.fillStyle = ink(l.color);
    ctx.lineWidth = Math.max(1.5, 2 * k);
    ctx.setLineDash(dashPattern(l.dash, ctx.lineWidth));
    ctx.stroke(path2d(c.d));
    ctx.setLineDash([]);
    for (const [on, tip, from] of [[l.end, c.B, c.c2], [l.start, c.A, c.c1]]) {
      if (!on) continue;
      const t = arrowPoints(tip, from, size);
      ctx.beginPath();
      ctx.moveTo(...t[0]);
      ctx.lineTo(...t[1]);
      ctx.lineTo(...t[2]);
      ctx.closePath();
      ctx.fill();
    }
    if (l.label) labels.push([l, c.mid]);
  }
  for (const n of schema.nodes) {
    ctx.save();
    ctx.translate(...at([n.x, n.y]));
    ctx.scale(k, k);
    paintNode(ctx, n);
    ctx.restore();
  }
  // the links' descriptions, over everything
  ctx.font = `${clamp(12 * k, 9, 22)}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const [l, [x, y]] of labels) {
    if (l.badge) {
      const fs = clamp(12 * k, 9, 22);
      const b = badgeBox(l.label, fs);
      const bg = badgeFill(l.color);
      ctx.fillStyle = bg;
      ctx.strokeStyle = l.color;
      ctx.lineWidth = Math.max(1, 1.5 * k);
      ctx.beginPath();
      ctx.roundRect(x - b.w / 2, y - b.h / 2, b.w, b.h, b.h / 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = `600 ${fs}px ${FONT}`;
      ctx.fillStyle = contrast(bg);
      ctx.fillText(l.label, x, y);
      ctx.font = `${fs}px ${FONT}`;
      continue;
    }
    if (halo) {
      ctx.lineWidth = Math.max(3, 4 * k);
      ctx.strokeStyle = halo;
      ctx.strokeText(l.label, x, y);
    }
    ctx.fillStyle = ink(l.color);
    ctx.fillText(l.label, x, y);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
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
percentZoom(SoftwareEditor);
