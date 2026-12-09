// The relational scheme's canvas: a grid a little darker than the grid scheme's, with entities on it.
// An entity is a box snapped to the grid (x, y, w in cells; its height in cells follows its contents):
// a title band, the properties one under the other, an optional note and three buttons (Note, Add
// New, Add Property). Entities are DOM elements laid out at a 32 px cell and scaled with the zoom, so
// what they contain is never snapped: only the box is. Properties can be dragged inside an entity,
// between entities, and from the legend.
import { fitCells, percentZoom } from "../../fitview.js";
import { bi, iconImage, iconsReady, onIconLoaded } from "../../icons.js";
import { colorField, iconBrowser, lineStyleField } from "../../pickers.js";
import { dashAttr, dashPattern, setDash } from "../../linestyle.js";
import { growBounds, inkOn, measureContext, newImage, padBox, pageColor, pathBox } from "../../image.js";
import { numField } from "../../numfield.js";
import { areaEls, areaOf, inside } from "../../select.js";
import { el, fill, toast } from "../../util.js";
import { contrast, drawScene, MAX_CELL, MIN_CELL } from "../grid/editor.js";
import { empty as gridEmpty } from "../grid/model.js";
import {
  addEntity, addGroup, addLink, addProperty, bounds, deleteArea, deleteItem, depthOf, endName, ENTITY_COLOR, ENTITY_MIN_W, entryOf, findEntity, findGroup, findLink,
  findProperty, GROUP_COLOR, GROUP_PADDING, groupRect, LINK_COLOR, MAX_PADDING, moveProperty, nextLabel, propKey, pruneLinks, setGroup, setLink, DATA_TYPES, dataType,
  topLevelIn, typeInfo, setItem, kindType,
  deleteGroupAll, descendants, fontScale, fontSizeOf, setFontSize, MIN_FONT, MAX_FONT, FONT_SIZE,
} from "./model.js";

const BG = "#0f1316"; // a little darker than the grid scheme's
const REF = 32; // entities are laid out at this cell size, then scaled
const GRID = gridEmpty();
const NO_CELLS = { color: new Map(), icon: new Map() };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SVG = "http://www.w3.org/2000/svg";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/**
 * The curve of a link from A (leaving its box on side `as`) to B (entering on side `bs`): a cubic
 * curve that starts and ends horizontally, outwards from each box. k = zoom (1 at a 32 px cell).
 * Both ends on the same side (boxes one above the other, or a box linked to itself): the loop goes
 * out more the farther apart the ends are, so it does not hug the boxes.
 */
export function linkCurve(A, as, B, bs, k = 1) {
  const dx = Math.abs(B[0] - A[0]);
  const dy = Math.abs(B[1] - A[1]);
  const d = as === bs ? Math.max(80 * k, dx / 2, Math.min(dy * 0.35, 200 * k)) : Math.max(40 * k, dx / 2);
  const c1 = [A[0] + (as === "l" ? -d : d), A[1]];
  const c2 = [B[0] + (bs === "l" ? -d : d), B[1]];
  const mid = [0.125 * A[0] + 0.375 * c1[0] + 0.375 * c2[0] + 0.125 * B[0], 0.125 * A[1] + 0.375 * c1[1] + 0.375 * c2[1] + 0.125 * B[1]];
  return { A, B, c1, c2, mid, d: `M${A[0]},${A[1]} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${B[0]},${B[1]}` };
}

/** The triangle of an arrow with its tip at `tip`, coming from `from` (points as "x,y x,y x,y"). */
export function arrowPoints(tip, from, size) {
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

/** A textarea as tall as its text (its width is fixed by its box). */
function autosize(ta) {
  ta.style.height = "0px";
  ta.style.height = `${ta.scrollHeight}px`;
}

/** The square of a kind of property: its color with its icon. */
export function kindSquare(color, icon, size = 16, cls = "rel-sq") {
  const sq = el("span", { class: cls, style: `background:${color};color:${contrast(color)}` });
  if (icon) sq.append(bi(icon, Math.round(size * 0.75)));
  return sq;
}

/**
 * An icon field for a dialog: a button with the icon (or "No icon") that opens the icon browser of the
 * grid scheme below it. `onChange(icon)`; `get()` gives the icon or null. Returns { root, get }.
 */
export function iconField({ icon = null, used = [], onChange = () => {} }) {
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
  return { root: [btn, box], get: () => current };
}

/**
 * The data type of a property in a dialog: the type (between C# and T-SQL; none at first), its size
 * when it has one (a length, or precision and scale) and whether it can be null. `get()` gives the stored type or null; `problem()` what is wrong, or null.
 */
export function typeField(type = null) {
  const info = type ? typeInfo(type) : null;
  const base = el("select", { class: "rel-tbase" },
    el("option", { value: "" }, "No type"),
    DATA_TYPES.map((t) => el("option", { value: t.name }, `${t.name} · ${t.cs} / ${t.sql}${t.args ? (t.args === "length" ? "(n)" : "(p,s)") : ""}`)));
  base.value = info?.name ?? "";
  const input = (title) => el("input", { type: "text", class: "rel-targ", spellcheck: "false", autocomplete: "off", title });
  const len = input("Length: a number, or max");
  const prec = input("Precision: how many digits (1-38)");
  const scale = input("Scale: how many after the point");
  const nullIn = el("input", { type: "checkbox", checked: !!info?.nullable });
  const args = el("div", { class: "rel-targs" });
  const preview = el("div", { class: "where rel-tpreview" });
  if (info?.args && info.name !== "decimal") len.value = info.args;
  if (info?.name === "decimal") [prec.value, scale.value] = info.args.split(",");
  const kind = () => DATA_TYPES.find((x) => x.name === base.value);
  const typed = () => {
    const t = kind();
    if (!t) return null;
    let a = "";
    if (t.args === "length" && len.value.trim()) a = `(${len.value.trim()})`;
    if (t.args === "precision" && (prec.value.trim() || scale.value.trim())) a = `(${prec.value.trim() || "18"},${scale.value.trim() || "0"})`;
    return `${t.name}${a}${nullIn.checked ? "?" : ""}`;
  };
  // the fields of the size: laid out when the type changes (never while typing in them: they keep the focus)
  const layoutArgs = () => {
    const t = kind();
    len.placeholder = t?.def ?? "";
    prec.placeholder = "18";
    scale.placeholder = "2";
    fill(args,
      t?.args === "length" ? [el("span", { class: "muted" }, t.name === "char" ? "Length" : "Length (empty: max)"), len] : null,
      t?.args === "precision" ? [el("span", { class: "muted" }, "Precision"), prec, el("span", { class: "muted" }, "Scale"), scale] : null);
  };
  // under the toggle a line kept empty: only a size that can't be is told there
  const show = () => {
    nullIn.disabled = !kind();
    try {
      if (kind()) dataType(typed());
      fill(preview);
    } catch (err) {
      fill(preview, el("span", { class: "rel-terr" }, err.message));
    }
  };
  for (const i of [len, prec, scale]) {
    i.addEventListener("input", show);
    i.addEventListener("keydown", (e) => e.stopPropagation());
  }
  base.addEventListener("change", () => {
    layoutArgs();
    show();
  });
  base.addEventListener("keydown", (e) => e.stopPropagation());
  nullIn.addEventListener("change", show);
  layoutArgs();
  show();
  return {
    root: [el("div", { class: "rel-trow" }, base, args), el("label", { class: "check toggle rel-tnull" }, nullIn, el("span", { class: "sw-ui" }), "Can be null (", el("code", {}, "?"), ")"), preview],
    get: () => dataType(typed()),
    problem: () => {
      try {
        dataType(typed());
        return null;
      } catch (err) {
        return err.message;
      }
    },
  };
}

export class RelationalEditor {
  /**
   * stage: the element that holds the canvas. hooks: onCommit(ds), onLive(ds), onTool(), onSelection(ds, info),
   * modal(opts), confirm(title, text, ok), schemeColors(), showPane(name).
   */
  constructor(stage, hooks) {
    this.stage = stage;
    this.hooks = hooks;
    this.canvas = el("canvas", { class: "grid-canvas" });
    this.svg = document.createElementNS(SVG, "svg");
    this.svg.setAttribute("class", "rel-links");
    // what is drawn, and under it the wide invisible strokes the pointer hits (kept apart: hovering a
    // link restyles the first without replacing the second, so a double click finds the same element)
    this.svgVis = document.createElementNS(SVG, "g");
    this.svgHit = document.createElementNS(SVG, "g");
    this.svg.append(this.svgHit, this.svgVis);
    this.layer = el("div", { class: "rel-layer" });
    this.overlay = el("div", { class: "overlay" });
    this.coords = el("div", { class: "coords" });
    // the groups: rectangles under the links, their names on tabs above them
    this.groupLayer = el("div", { class: "sw-groups" });
    stage.append(this.canvas, this.groupLayer, this.svg, this.layer, this.overlay, this.coords);
    this.ctx = this.canvas.getContext("2d");
    this.ds = null;
    this.tool = null; // "select" (select and move), "group" (an area: a group around what is inside) or null: entities are added with a double click
    this.selection = null; // the area of the select tool { x, y, w, h } (grid lines), moved with the entities inside
    this.els = new Map(); // entity id → { box, sig }
    this.gels = new Map(); // group id → { box, tab }
    this.groupHover = null; // the group under the pointer
    this.editing = null; // { id, orig } the entity being edited (move, width, title)
    this.nameEdit = null; // { pid, orig } the property whose name is being edited
    this.hover = null; // the entity under the pointer
    this.highlight = null; // the kind (color|icon) hovered in the legend
    this.drag = null;
    this.pointer = null;
    this.focus = null; // { id, what: "title" | "note" | "name", pid } to focus once built
    this.lastColor = ENTITY_COLOR;
    this.lastLinkColor = null; // the color of the last link made or changed (light grey before)
    this.anchorHover = null; // the title (entity id) or property (id) whose link dots are shown
    this.linkHover = null; // { id, end: "from" | "to" } the link under the pointer, and its nearer end
    this.linkEdit = null; // { id, orig } the link whose ends are being moved
    this.visible = true;
    onIconLoaded(() => this.render());
    new ResizeObserver(() => this.render()).observe(stage);
    stage.addEventListener("pointerdown", (e) => this.onDown(e));
    stage.addEventListener("pointermove", (e) => this.onMove(e));
    stage.addEventListener("pointerleave", () => {
      if (!this.drag && this.ds) {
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
    // typing in the boxes: names, titles and notes follow the text
    this.layer.addEventListener("input", (e) => this.onInput(e));
    this.layer.addEventListener("keydown", (e) => this.onFieldKey(e));
    this.layer.addEventListener("focusout", (e) => this.onBlur(e));
    this.layer.addEventListener("click", (e) => this.onClick(e));
  }

  get schema() {
    return this.ds?.doc.schema;
  }

  setVisible(on) {
    this.visible = on;
    // the attribute, not the property: an <svg> has no `hidden` property (it would stay on screen)
    for (const e of [this.canvas, this.groupLayer, this.svg, this.layer, this.overlay, this.coords]) e.toggleAttribute("hidden", !on);
    if (on) {
      for (const x of this.els.values()) x.fresh = true; // fields measured while hidden are measured again
      this.stage.dataset.tool = this.tool ?? "";
      this.stage.style.cursor = "";
      this.render();
    }
  }

  setDoc(ds) {
    this.cancelDrag();
    for (const e of this.els.values()) e.box.remove();
    this.els.clear();
    this.editing = null;
    this.nameEdit = null;
    this.linkEdit = null;
    this.linkHover = null;
    this.anchorHover = null;
    this.hover = null;
    this.groupHover = null;
    this.selection = null;
    this.ds = ds;
    if (ds && !ds.view) {
      ds.view = { ox: 64, oy: 96, cell: 32 };
      const b = bounds(ds.doc.schema);
      if (b) this.fit(b);
    }
    this.changed();
  }

  /** The document changed from outside (undo, the AI chat, legend): every box is rebuilt. */
  changed() {
    if (this.ds) {
      for (const e of this.els.values()) e.sig = null;
      if (this.editing && !findEntity(this.schema, this.editing.id)) this.editing = null;
      if (this.nameEdit && !findProperty(this.schema, this.nameEdit.pid)) this.nameEdit = null;
      if (this.linkEdit && !findLink(this.schema, this.linkEdit.id)) this.linkEdit = null;
      if (this.linkHover && !findLink(this.schema, this.linkHover.id)) this.linkHover = null;
      if (this.groupHover && !findGroup(this.schema, this.groupHover)) this.groupHover = null;
      this.hooks.onTool?.(); // the hint may change (an empty scheme, or one no longer empty)
    }
    this.render();
    this.reportSelection();
  }

  commit() {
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

  /** The icons of the kinds of property. */
  usedIcons() {
    return [...new Set((this.schema?.props ?? []).map((p) => p.icon).filter(Boolean))];
  }

  /** Every color used in the scheme ("In this scheme" of every color field): entities, kinds of property, groups, links. */
  usedColors() {
    const s = this.schema;
    if (!s) return [];
    return [...new Set([...s.entities.map((e) => e.color), ...s.props.map((p) => p.color), ...(s.groups ?? []).map((g) => g.color), ...(s.links ?? []).map((l) => l.color)].filter(Boolean))];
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
    if (e.target !== this.canvas && !this.groupLayer.contains(e.target) && !this.svg.contains(e.target) && !this.layer.contains(e.target) && !this.overlay.contains(e.target)) return;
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

  /** The select and move tool (top bar), the group tool (bottom bar), or none. */
  setTool(tool) {
    this.autoTool = false; // turned on by hand (or off)
    if (this.editing) this.finishEdit(true);
    if (this.linkEdit) this.finishLinkEdit(true);
    if (this.nameEdit) this.endName(false);
    this.tool = tool === "select" || tool === "group" ? tool : null;
    this.selection = null;
    this.anchorHover = null;
    this.linkHover = null;
    this.groupHover = null;
    this.stage.dataset.tool = this.tool ?? "";
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  cellAt([sx, sy]) {
    const v = this.ds.view;
    return [Math.floor((sx - v.ox) / v.cell), Math.floor((sy - v.oy) / v.cell)];
  }

  // ------------------------------------------------------------ toolbar, hint, keyboard

  toolButtons(toolButton) {
    return [
      toolButton("entity", "New entity (N) · or double-click the grid", bi("plus-square", 17), () => this.newEntityAtCenter()),
      toolButton("group", "Group: drag an area around some entities; a rectangle with a name follows them (G)", bi("bounding-box-circles", 17), () => this.setTool(this.tool === "group" ? null : "group")),
    ];
  }

  hintText() {
    if (this.drag?.type === "prop" && this.drag.active) return "Drop the property on an entity, where it goes · right click: cancel";
    if (this.drag?.type === "link" || this.drag?.type === "lend") return "Drop on a title or a property: on its left or right half, for that side's dot · right click: cancel";
    if (this.linkEdit) return "Drag an end of the link onto another title or property · Enter or right click: done · Ctrl+Z undoes";
    if (this.editing) return "Drag the arrows to move it, the handle to change its width · Enter or right click: done · Ctrl+Z undoes";
    if (this.drag?.type === "area") return "Release: a group around the entities wholly inside";
    if (this.tool === "select") return this.selection ? "Drag the center icon to move the area and the entities inside, or delete them with the bin · right click: drop the area" : "Drag an area between grid crossings · right click: done";
    if (this.tool === "group") return "Drag an area around the entities of the group · Ctrl: the tool stays on · right click: done";
    if (this.ds && !this.schema.entities.length) return "Double-click the grid to add an entity";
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
    if (this.linkEdit && e.key === "Enter") {
      this.finishLinkEdit(true);
      return true;
    }
    if (this.linkEdit && (e.key === "Delete" || e.key === "Backspace")) {
      this.askDeleteLink(this.linkEdit.id);
      return true;
    }
    if (this.editing && (e.key === "Delete" || e.key === "Backspace")) {
      this.askDelete(this.editing.id);
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const k = e.key.toLowerCase();
    if (k === "n") this.newEntityAtCenter();
    else if (k === "s") this.setTool(this.tool === "select" ? null : "select");
    else if (k === "g") this.setTool(this.tool === "group" ? null : "group");
    else if (k === "f") this.fit();
    else if (k === "+" || k === "=") this.zoomBy(1.25);
    else if (k === "-") this.zoomBy(0.8);
    else return false;
    return true;
  }

  /** Right click / Esc: stops a drag, then a name being edited, then the edit of an entity. */
  cancel() {
    if (this.drag) {
      this.cancelDrag();
      return;
    }
    if (this.nameEdit) return this.endName(true);
    if (this.linkEdit) return this.finishLinkEdit(true);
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

  // ------------------------------------------------------------ entities: create, edit, delete

  newEntityAtCenter() {
    if (!this.ds) return;
    const r = this.stage.getBoundingClientRect();
    const [x, y] = this.cellAt([r.width / 2, r.height / 2]);
    this.newEntity(x - 4, y - 2);
  }

  /** The dialog of a new entity: its title (required) and its color; the box goes at the cell (x, y). */
  async newEntity(x, y) {
    const title = el("input", { type: "text", spellcheck: "false", autocomplete: "off", placeholder: "Customer, Order, Invoice…" });
    const color = colorField({ color: this.lastColor, used: this.usedColors() });
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: "New entity",
      body: [el("label", { class: "lbl" }, "Title"), title, el("label", { class: "lbl gap" }, "Color"), color.root],
      ok: "Create",
      focus: title,
      validate: () => (title.value.trim() ? null : "The title is required"),
    });
    if (!ok || !this.still(ds)) return;
    this.lastColor = color.get();
    const e = addEntity(this.schema, { x, y, title: title.value.trim(), color: color.get() });
    this.commit();
    this.hooks.onTool?.(); // the hint changes
    return e;
  }

  /** The dialog of an entity's title (required) and color. */
  async editEntity(id) {
    const e = findEntity(this.schema, id);
    if (!e) return;
    if (this.editing) this.finishEdit(true);
    const title = el("input", { type: "text", spellcheck: "false", autocomplete: "off", value: e.title });
    const color = colorField({ color: e.color, used: this.usedColors() });
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: `Entity “${e.title}”`,
      body: [el("label", { class: "lbl" }, "Title"), title, el("label", { class: "lbl gap" }, "Color"), color.root],
      ok: "Save",
      focus: title,
      select: true,
      validate: () => (title.value.trim() ? null : "The title is required"),
    });
    const cur = ok && this.still(ds) ? findEntity(this.schema, id) : null;
    if (!cur) return;
    const t = title.value.trim();
    const c = color.get();
    if (cur.title === t && cur.color === c) return;
    cur.title = t;
    cur.color = c;
    this.lastColor = c;
    this.commit();
  }

  startEdit(id, { focusTitle = true } = {}) {
    const e = findEntity(this.schema, id);
    if (!e) return;
    if (this.nameEdit) this.endName(false);
    if (this.linkEdit) this.finishLinkEdit(true);
    if (this.editing && this.editing.id !== id) this.finishEdit(true);
    this.leaveField();
    if (!this.editing) this.editing = { id, orig: structuredClone(e) };
    this.setHover(null);
    if (focusTitle) this.focus = { id, what: "title" };
    this.render();
    this.reportSelection();
  }

  /** Ends the edit of an entity: keeps the changes (one undo step), or puts it back as it was. */
  finishEdit(keep) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    const e = findEntity(this.schema, ed.id);
    if (e) {
      if (!keep) Object.assign(e, ed.orig);
      else {
        if (!e.title.trim()) e.title = ed.orig.title;
        e.title = e.title.trim();
        if (JSON.stringify(e) !== JSON.stringify(ed.orig)) this.commit();
      }
    }
    if (this.layer.contains(document.activeElement)) document.activeElement.blur();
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
    const e = findEntity(this.schema, id);
    if (!e) return;
    const n = e.properties.length;
    const ids = new Set([e.id, ...e.properties.map((p) => p.id)]);
    const nl = (this.schema.links ?? []).filter((l) => ids.has(l.from.id) || ids.has(l.to.id)).length;
    const links = nl ? ` ${nl === 1 ? "1 link" : `${nl} links`} to it ${nl === 1 ? "goes" : "go"} too.` : "";
    const ds = this.ds;
    const ok = await this.hooks.confirm(`Delete “${e.title}”?`, (n ? `The entity and its ${n === 1 ? "property" : `${n} properties`} are removed.` : "The entity is removed.") + links, "Delete");
    // the document may have been reloaded meanwhile (the AI chat, the file on disk): the entity is looked up again
    const cur = ok && this.still(ds) ? findEntity(this.schema, id) : null;
    if (!cur) return;
    if (this.editing?.id === id) this.editing = null;
    if (this.nameEdit && findProperty(this.schema, this.nameEdit.pid)?.entity === cur) this.nameEdit = null;
    deleteItem(this.schema, cur.id); // its links go with it, and a group left empty
    this.setHover(null);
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
        el("label", { class: "lbl gap" }, "Padding ", el("span", { class: "muted" }, "· the room around the entities")),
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
      toast("No entity wholly inside the area", true);
      return;
    }
    const ds = this.ds;
    const v = await this.groupDialog({ title: "New group", group: { name: "Group", color: GROUP_COLOR, padding: GROUP_PADDING }, count: members.length });
    if (!v || !this.still(ds)) return;
    try {
      addGroup(this.schema, { ...v, members: members.filter((m) => findEntity(this.schema, m) || findGroup(this.schema, m)) });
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
   * Deletes a group, asking first whether what it holds goes too (entities and groups inside it, with
   * their links) or only its rectangle.
   */
  async askDeleteGroup(id) {
    const g = findGroup(this.schema, id);
    if (!g) return;
    const ds = this.ds;
    const inside = [...descendants(this.schema, id)];
    const items = this.schema.entities.filter((x) => inside.includes(x.id)).length;
    const groups = inside.filter((m) => findGroup(this.schema, m)).length;
    const n = (k, a, b) => `${k} ${k === 1 ? a : b}`;
    const what = [items ? n(items, "entity", "entities") : null, groups ? n(groups, "group", "groups") : null].filter(Boolean).join(" and ");
    const choice = await this.hooks.modal({
      title: `Delete the group “${g.name}”?`,
      body: [el("p", {}, `It holds ${what}. Delete ${items + groups === 1 ? "it" : "them"} too, or only the group's rectangle?`)],
      ok: "Delete all",
      danger: true,
      extra: [{ label: "Only the group", value: "group", title: "The entities inside stay where they are" }],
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
    if (this.linkEdit) this.finishLinkEdit(true);
    if (this.nameEdit) this.endName(false);
    this.tool = "select";
    this.stage.dataset.tool = "select";
    this.selection = { ...r };
    this.hover = null;
    this.groupHover = null;
    this.anchorHover = null;
    this.linkHover = null;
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
    for (const g of this.schema.groups ?? []) {
      const r = groupRect(this.schema, g.id);
      if (!r || x < r.x || y < r.y || x > r.x + r.w || y > r.y + r.h) continue;
      if (r.w * r.h < bestArea) {
        best = g.id;
        bestArea = r.w * r.h;
      }
    }
    return best;
  }

  /** The select tool's bin: everything wholly inside the area goes, once confirmed. */
  async askDeleteArea() {
    const sel = this.selection;
    if (!sel) return;
    const list = this.schema.entities.filter((x) => inside(sel, x));
    if (!list.length) {
      toast("No entity wholly inside the area", true);
      return;
    }
    const ids = new Set(list.flatMap((e) => [e.id, ...e.properties.map((p) => p.id)]));
    const nl = (this.schema.links ?? []).filter((l) => ids.has(l.from.id) || ids.has(l.to.id)).length;
    const ds = this.ds;
    const ok = await this.hooks.confirm(
      `Delete ${list.length === 1 ? `“${list[0].title}”` : `${list.length} entities`}?`,
      `Everything wholly inside the area is removed${nl ? `, with ${nl === 1 ? "1 link" : `${nl} links`} to it` : ""}.`,
      "Delete",
    );
    if (!ok || !this.still(ds)) return;
    if (this.editing && list.some((e) => e.id === this.editing.id)) this.editing = null;
    if (this.nameEdit && ids.has(this.nameEdit.pid)) this.nameEdit = null;
    if (!deleteArea(this.schema, sel)) return;
    this.hover = null;
    this.groupHover = null;
    this.commit();
    this.hooks.onTool?.();
  }

  // ------------------------------------------------------------ properties

  /** The name of a property becomes a text field. */
  editName(pid) {
    const f = findProperty(this.schema, pid);
    if (!f) return;
    if (this.nameEdit) this.endName(false);
    this.leaveField();
    this.nameEdit = { pid, orig: f.prop.name };
    this.focus = { id: f.entity.id, what: "name", pid };
    this.render();
    this.reportSelection();
  }

  /** Ends the edit of a name: an empty name (or `revert`) puts back the old one. */
  endName(revert) {
    const ne = this.nameEdit;
    if (!ne) return;
    this.nameEdit = null;
    const f = findProperty(this.schema, ne.pid);
    if (f) {
      if (revert || !f.prop.name.trim()) f.prop.name = ne.orig;
      f.prop.name = f.prop.name.trim();
      if (f.prop.name !== ne.orig) this.commit();
      else this.live();
    }
    if (this.layer.contains(document.activeElement)) document.activeElement.blur();
    this.render();
    this.reportSelection();
  }

  /** "Add New": a property of a new kind (name required; color: the entity's by default; icon optional). */
  async addNew(entity) {
    const name = el("input", { type: "text", spellcheck: "false", autocomplete: "off", placeholder: "id, name, total…" });
    const kind = el("div", { class: "rel-kindline" });
    const showKind = () => {
      const e = entryOf(this.schema, color.get(), iconF.get());
      fill(kind, kindSquare(color.get(), iconF.get(), 18), el("span", {}, e ? `${e.label}` : `${nextLabel(this.schema)}`), el("span", { class: "muted" }, e ? " · already in the legend" : " · new in the legend"));
    };
    const color = colorField({ color: entity.color, used: this.usedColors(), onChange: () => showKind() });
    const iconF = iconField({ used: this.usedIcons(), onChange: () => showKind() });
    const type = typeField();
    showKind();
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: `New property of “${entity.title}”`,
      body: [
        el("label", { class: "lbl" }, "Name"), name,
        el("label", { class: "lbl gap" }, "Data type ", el("span", { class: "muted" }, "(optional)")), type.root,
        el("label", { class: "lbl gap" }, "Color ", el("span", { class: "muted" }, "(optional: the entity's color by default)")), color.root,
        el("label", { class: "lbl gap" }, "Icon ", el("span", { class: "muted" }, "(optional)")), iconF.root,
        el("label", { class: "lbl gap" }, "Kind in the legend"), kind,
      ],
      ok: "Add",
      focus: name,
      wide: true,
      validate: () => (name.value.trim() ? type.problem() : "The name is required"),
    });
    if (!ok || !this.still(ds) || !findEntity(this.schema, entity.id)) return;
    addProperty(this.schema, entity.id, { name: name.value.trim(), color: color.get(), icon: iconF.get(), type: type.get() });
    this.commit();
  }

  /** "Add Property": a property of a kind already in the legend; only its name is asked. */
  async addExisting(entity) {
    const kinds = this.schema.props;
    if (!kinds.length) {
      toast("No kinds of property yet: use “Add New” first", true);
      return;
    }
    let chosen = kinds[0];
    const list = el("div", { class: "rel-kinds" });
    const showList = () => fill(list, kinds.map((k) => el("button", {
      type: "button", class: `rel-kind${k === chosen ? " on" : ""}`, title: `${k.color}${k.icon ? ` · ${k.icon}` : ""}`,
      onclick: () => {
        chosen = k;
        showList();
        showType();
        name.focus();
      },
    }, kindSquare(k.color, k.icon, 18), el("span", { class: "rel-kind-label" }, k.label || "(no description)"))));
    const name = el("input", { type: "text", spellcheck: "false", autocomplete: "off", placeholder: "id, name, total…" });
    // the data type: the chosen kind's (it changes with the kind)
    const typeBox = el("div", {});
    let type = null;
    const showType = () => {
      type = typeField(kindType(this.schema, chosen.color, chosen.icon).type);
      fill(typeBox, type.root);
    };
    showType();
    showList();
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: `Add a property to “${entity.title}”`,
      body: [el("label", { class: "lbl" }, "Kind"), list, el("label", { class: "lbl gap" }, "Name"), name, el("label", { class: "lbl gap" }, "Data type ", el("span", { class: "muted" }, "(optional: the kind's)")), typeBox],
      ok: "Add",
      focus: name,
      wide: true,
      validate: () => (name.value.trim() ? type.problem() : "The name is required"),
    });
    if (!ok || !this.still(ds) || !findEntity(this.schema, entity.id)) return;
    addProperty(this.schema, entity.id, { name: name.value.trim(), color: chosen.color, icon: chosen.icon, type: type.get() });
    this.commit();
  }

  /**
   * A kind dropped from the legend (or a field of the Stencil tab: `kind.field`, its name offered and its
   * data type) at a place of an entity: only the name is asked.
   */
  async dropKind(kind, entityId, index) {
    const entity = findEntity(this.schema, entityId);
    if (!entity) return;
    const stencil = typeof kind.field === "string";
    const name = el("input", { type: "text", spellcheck: "false", autocomplete: "off", value: stencil ? kind.field : "" });
    const type = typeField(stencil ? kind.type : kindType(this.schema, kind.color, kind.icon).type);
    const known = entryOf(this.schema, kind.color, kind.icon);
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: `Add a property to “${entity.title}”`,
      body: [el("div", { class: "rel-kindline" }, kindSquare(kind.color, kind.icon, 18), el("span", {}, known?.label ?? kind.label), stencil && !known ? el("span", { class: "muted" }, " · new in the legend") : null),
        el("label", { class: "lbl gap" }, "Name"), name,
        el("label", { class: "lbl gap" }, "Data type ", el("span", { class: "muted" }, stencil ? "(the field's)" : "(optional: the kind's)")), type.root],
      ok: "Add",
      focus: name,
      select: stencil,
      wide: true,
      validate: () => (name.value.trim() ? type.problem() : "The name is required"),
    });
    if (!ok || !this.still(ds) || !findEntity(this.schema, entityId)) return;
    // a field of the stencil not in the legend yet: its entry takes the field's label and data type
    const fresh = stencil && !entryOf(this.schema, kind.color, kind.icon);
    addProperty(this.schema, entityId, { name: name.value.trim(), color: kind.color, icon: kind.icon, index, type: type.get(), label: fresh ? kind.label : undefined });
    if (fresh) {
      const e = entryOf(this.schema, kind.color, kind.icon);
      if (e && kind.type) e.type = kind.type;
    }
    this.commit();
  }

  async toggleNote(entity) {
    if (typeof entity.note === "string") {
      const ds = this.ds;
      if (entity.note.trim() && !(await this.hooks.confirm("Remove the note?", "Its text is lost (Ctrl+Z brings it back).", "Remove"))) return;
      // looked up again: the document may have been reloaded while the dialog was open
      const cur = this.still(ds) ? findEntity(this.schema, entity.id) : null;
      if (!cur) return;
      delete cur.note;
    } else {
      entity.note = "";
      this.focus = { id: entity.id, what: "note" };
    }
    this.commit();
  }

  /** The data type of a property (between C# and T-SQL), or none. */
  async typeDialog(pid) {
    const f = findProperty(this.schema, pid);
    if (!f) return;
    const type = typeField(f.prop.type ?? null);
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: `Data type of “${f.prop.name}”`,
      body: [el("div", { class: "where" }, `In “${f.entity.title}”`), el("label", { class: "lbl gap" }, "Data type"), type.root],
      ok: "Save",
      wide: true,
      validate: () => type.problem(),
    });
    if (!ok || !this.still(ds) || !findProperty(this.schema, pid)) return;
    const before = findProperty(this.schema, pid).prop.type ?? null;
    const now = type.get();
    if (before === now) return;
    setItem(this.schema, pid, { type: now });
    this.commit();
  }

  async deleteProperty(pid) {
    const f = findProperty(this.schema, pid);
    if (!f) return;
    if (this.nameEdit?.pid === pid) this.nameEdit = null;
    f.entity.properties.splice(f.index, 1);
    pruneLinks(this.schema);
    this.commit();
  }

  // ------------------------------------------------------------ links

  /** The settings of a link: name (optional: shown on the canvas when there is one), arrows, color. Resolves the values or null. */
  async linkDialog({ title, from, to, link }) {
    const label = el("input", { type: "text", spellcheck: "false", autocomplete: "off", value: link.label, placeholder: "Optional: shown on the link" });
    const start = el("input", { type: "checkbox", checked: link.start });
    const end = el("input", { type: "checkbox", checked: link.end });
    const color = colorField({ color: link.color, used: [...new Set([LINK_COLOR, ...this.usedColors()])] });
    const style = lineStyleField(link.dash);
    const ok = await this.hooks.modal({
      title,
      body: [
        el("div", { class: "where rel-linkends" }, "From ", el("strong", {}, `“${endName(this.schema, from.id)}”`), " to ", el("strong", {}, `“${endName(this.schema, to.id)}”`)),
        el("label", { class: "lbl gap" }, "Name ", el("span", { class: "muted" }, "(optional)")), label,
        el("div", { class: "rel-toggles" },
          el("label", { class: "check toggle" }, start, el("span", { class: "sw-ui" }), "Arrow at the start"),
          el("label", { class: "check toggle" }, end, el("span", { class: "sw-ui" }), "Arrow at the end")),
        el("label", { class: "lbl gap" }, "Color"), color.root,
        el("label", { class: "lbl gap" }, "Line"), style.root,
      ],
      ok: link.id ? "Save" : "Create",
      focus: label,
      select: true,
      wide: true,
    });
    if (!ok) return null;
    return { label: label.value.trim(), start: start.checked, end: end.checked, color: color.get(), dash: style.get() };
  }

  /** A link dropped from one end onto another: its dialog, then the link. */
  async createLink(from, to) {
    const ds = this.ds;
    const v = await this.linkDialog({
      title: "New link", from, to,
      link: { label: "", start: false, end: true, color: this.lastLinkColor ?? LINK_COLOR, dash: this.lastLinkDash },
    });
    if (!v || !this.still(ds) || !findEntity(this.schema, from.id) && !findProperty(this.schema, from.id)) return;
    try {
      addLink(this.schema, { from, to, ...v });
    } catch (e) {
      toast(e.message, true);
      return;
    }
    this.lastLinkColor = v.color;
    this.lastLinkDash = v.dash;
    this.commit();
  }

  /** The settings of a link being edited (part of the edit: one undo step when it ends). */
  async linkSettings(id) {
    const l = findLink(this.schema, id);
    if (!l) return;
    const ds = this.ds;
    const v = await this.linkDialog({ title: "Link settings", from: l.from, to: l.to, link: l });
    const cur = v && this.still(ds) ? findLink(this.schema, id) : null;
    if (!cur) return;
    Object.assign(cur, v);
    setDash(cur, v.dash); // solid: no field
    this.lastLinkColor = v.color;
    this.lastLinkDash = v.dash;
    if (this.linkEdit?.id === id) this.live();
    else this.commit();
  }

  startLinkEdit(id) {
    const l = findLink(this.schema, id);
    if (!l) return;
    if (this.nameEdit) this.endName(false);
    if (this.editing) this.finishEdit(true);
    if (this.linkEdit && this.linkEdit.id !== id) this.finishLinkEdit(true);
    this.leaveField();
    if (!this.linkEdit) this.linkEdit = { id, orig: structuredClone(l) };
    this.linkHover = null;
    this.anchorHover = null;
    this.hooks.onTool?.(); // the hint
    this.render();
    this.reportSelection();
  }

  finishLinkEdit(keep) {
    const le = this.linkEdit;
    if (!le) return;
    this.linkEdit = null;
    const l = findLink(this.schema, le.id);
    if (l) {
      if (!keep) {
        if (!le.orig.dash) delete l.dash;
        Object.assign(l, le.orig);
      }
      else if (JSON.stringify(l) !== JSON.stringify(le.orig)) this.commit();
    }
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  async askDeleteLink(id) {
    const l = findLink(this.schema, id);
    if (!l) return;
    const ds = this.ds;
    const ok = await this.hooks.confirm(l.label ? `Delete the link “${l.label}”?` : "Delete this link?", `It joins “${endName(this.schema, l.from.id)}” and “${endName(this.schema, l.to.id)}”.`, "Delete");
    const cur = ok && this.still(ds) ? findLink(this.schema, id) : null;
    if (!cur) return;
    if (this.linkEdit?.id === id) this.linkEdit = null;
    this.linkHover = null;
    this.schema.links.splice(this.schema.links.indexOf(cur), 1);
    this.commit();
    this.hooks.onTool?.();
  }

  /** Where the buttons of a link go: in the middle of its curve, just above its name. */
  buttonsAt(id) {
    const c = this.curves?.get(id);
    const l = c && findLink(this.schema, id);
    if (!l) return null;
    const k = this.ds.view.cell / REF;
    return [c.mid[0], c.mid[1] - (l.label ? 6 * k + 13 * k : 2)];
  }

  /** The element an end of a link is on: an entity's title band or a property's row. */
  endEl(id) {
    const x = this.els.get(id);
    if (x) return x.box.querySelector(".rel-head");
    return this.layer.querySelector(`.rel-prop[data-pid="${CSS.escape(id)}"]`);
  }

  /** Where an end is on the stage: the left or right edge of its title or property (the property's first line). */
  endPoint(id, side) {
    const e = this.endEl(id);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    const sr = this.stageRect;
    const k = this.ds.view.cell / REF;
    const h = e.classList.contains("rel-prop") ? Math.min(r.height, 30 * k * fontScale(this.schema)) : r.height;
    return [(side === "l" ? r.left : r.right) - sr.left, r.top + h / 2 - sr.top];
  }

  /** The title or property under (cx, cy) a link can go to, with the side of the half the pointer is on. */
  linkTarget(cx, cy, exclude) {
    for (const dx of [0, 10, -10]) {
      const under = document.elementFromPoint(cx + dx, cy);
      if (!under || !this.layer.contains(under)) continue;
      const row = under.closest(".rel-prop");
      const head = row ? null : under.closest(".rel-head");
      const id = row ? row.dataset.pid : head ? head.closest(".rel-entity").dataset.id : null;
      if (!id || id === exclude) return null;
      const r = (row ?? head).getBoundingClientRect();
      return { id, side: cx < r.left + r.width / 2 ? "l" : "r" };
    }
    return null;
  }

  /** The links, under the entities: curves, arrows, labels, and the one being drawn. */
  drawLinks() {
    const s = this.schema;
    const k = this.ds.view.cell / REF;
    const w = Math.max(1.5, 2 * k);
    const arrow = Math.max(6, 10 * k);
    const d = this.drag;
    const parts = [];
    const hits = [];
    const fs = fontScale(this.schema);
    const one = (l, A, B, { hit = true, dashed = false } = {}) => {
      const c = linkCurve(A, l.from.side, B, l.to.side, k);
      const hot = this.linkHover?.id === l.id || this.linkEdit?.id === l.id;
      parts.push(`<path d="${c.d}" fill="none" stroke="${l.color}" stroke-width="${hot ? w + 1.5 : w}"${dashed ? ` stroke-dasharray="${6 * k} ${4 * k}"` : dashAttr(l.dash, w)}/>`);
      if (l.end) parts.push(`<polygon points="${arrowPoints(B, c.c2, arrow).map((q) => q.join(",")).join(" ")}" fill="${l.color}"/>`);
      if (l.start) parts.push(`<polygon points="${arrowPoints(A, c.c1, arrow).map((q) => q.join(",")).join(" ")}" fill="${l.color}"/>`);
      if (l.label) parts.push(`<text x="${c.mid[0]}" y="${c.mid[1] - 6 * k * fs}" text-anchor="middle" font-size="${12 * k * fs}" fill="${l.color}" stroke="${BG}" stroke-width="${4 * k}" paint-order="stroke" font-family="system-ui, 'Segoe UI', sans-serif">${esc(l.label)}</text>`);
      if (hit) hits.push(`<path d="${c.d}" fill="none" stroke="transparent" stroke-width="14" pointer-events="stroke" data-link="${esc(l.id)}" class="rel-hit"/>`);
      return c;
    };
    this.curves = new Map();
    for (const l of s.links ?? []) {
      let A = this.endPoint(l.from.id, l.from.side);
      let B = this.endPoint(l.to.id, l.to.side);
      let view = l;
      // an end being moved follows the pointer (or the title / property it would go to)
      if (d?.type === "lend" && d.id === l.id) {
        const at = d.target ? this.endPoint(d.target.id, d.target.side) : d.pos;
        view = { ...l, [d.end]: d.target ?? { ...l[d.end] } };
        if (d.end === "from") A = at;
        else B = at;
      }
      if (!A || !B) continue;
      this.curves.set(l.id, one(view, A, B, { hit: !d || d.type === "pan" }));
    }
    if (d?.type === "link") {
      const A = this.endPoint(d.from.id, d.from.side);
      const B = d.target ? this.endPoint(d.target.id, d.target.side) : d.pos;
      if (A && B) one({ id: "", from: d.from, to: d.target ?? { side: B[0] < A[0] ? "r" : "l" }, color: this.lastLinkColor ?? LINK_COLOR, end: true }, A, B, { hit: false, dashed: true });
    }
    // each group rebuilt only when it changes: a double click needs the same element under both clicks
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

  // ------------------------------------------------------------ fields inside the boxes

  onInput(e) {
    const t = e.target;
    const box = t.closest(".rel-entity");
    const ent = box && findEntity(this.schema, box.dataset.id);
    if (!ent) return;
    if (t.matches(".rel-title-in")) ent.title = t.value;
    else if (t.matches(".rel-note-in")) ent.note = t.value;
    else if (t.matches(".rel-pname-in")) {
      const f = findProperty(this.schema, t.dataset.pid);
      if (f) f.prop.name = t.value;
    }
    autosize(t);
    this.live();
  }

  onFieldKey(e) {
    const t = e.target;
    if (t.tagName !== "TEXTAREA") return;
    e.stopPropagation(); // the canvas shortcuts don't apply while typing
    if (t.matches(".rel-title-in")) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        this.finishEdit(true);
      } else if (e.key === "Escape") this.finishEdit(true);
    } else if (t.matches(".rel-pname-in")) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        this.endName(false);
      } else if (e.key === "Escape") this.endName(true);
    } else if (t.matches(".rel-note-in") && e.key === "Escape") t.blur();
  }

  onBlur(e) {
    const t = e.target;
    if (t.matches?.(".rel-pname-in") && this.nameEdit?.pid === t.dataset.pid) {
      // a click elsewhere keeps the name
      setTimeout(() => this.nameEdit?.pid === t.dataset.pid && this.endName(false), 0);
    } else if (t.matches?.(".rel-note-in")) {
      this.commit();
    } else if (t.matches?.(".rel-title-in")) {
      this.live();
    }
  }

  onClick(e) {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const box = b.closest(".rel-entity");
    const ent = box && findEntity(this.schema, box.dataset.id);
    if (!ent) return;
    e.stopPropagation();
    const act = b.dataset.act;
    if (act === "note") this.toggleNote(ent);
    else if (act === "new") this.addNew(ent);
    else if (act === "add") this.addExisting(ent);
    else if (act === "pdel") this.deleteProperty(b.dataset.pid);
    else if (act === "ptype") this.typeDialog(b.dataset.pid);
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
    if (this.tool) return;
    const hit = e.target.closest?.("[data-link]");
    if (hit) {
      this.startLinkEdit(hit.dataset.link);
      return;
    }
    const name = e.target.closest?.(".rel-pname");
    if (name) {
      this.editName(name.dataset.pid);
      return;
    }
    const box = e.target.closest?.(".rel-entity");
    if (box) {
      if (e.target.closest(".rel-head")) this.startEdit(box.dataset.id);
      return;
    }
    if (e.target === this.canvas) {
      const [x, y] = this.cellAt(this.local(e));
      this.newEntity(x, y);
    }
  }

  // ------------------------------------------------------------ pointer

  /** Leaves the text field of a box (note, title, name) if one has the focus: its box can be rebuilt. */
  leaveField() {
    const a = document.activeElement;
    if (a?.tagName === "TEXTAREA" && this.layer.contains(a)) a.blur();
  }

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
    // right click while typing: it leaves the field (one step of cancel)
    if (e.button === 2 && this.layer.contains(document.activeElement)) {
      e.preventDefault();
      if (this.nameEdit) this.endName(false);
      else if (this.editing) this.finishEdit(true);
      else document.activeElement.blur();
      return;
    }
    const t = e.target;
    if (e.button === 0 && t.closest?.("textarea")) return;
    // a click anywhere else leaves the field being typed in (the drags below prevent the default focus change)
    this.leaveField();
    if (e.button === 0 && t.closest?.("button")) return;
    if (t !== this.canvas && !this.groupLayer.contains(t) && !this.svg.contains(t) && !this.layer.contains(t) && !this.overlay.contains(t)) return;
    // select and move: a new area anywhere, or the area's center icon to move it with what is inside
    if (this.tool === "select" && e.button === 0) {
      e.preventDefault();
      if (t.closest?.("[data-h]")?.dataset.h === "seldel" && this.selection) {
        this.askDeleteArea();
        return;
      }
      if (t.closest?.("[data-h]")?.dataset.h === "selmove" && this.selection) {
        const items = this.schema.entities.filter((x) => inside(this.selection, x)).map((x) => ({ id: x.id, x: x.x, y: x.y }));
        this.drag = { type: "selmove", from: p, start: { ...this.selection }, items, dx: 0, dy: 0 };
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
    // a dot of a title or a property: a new link from it
    const dot = t.closest?.(".rel-anchor");
    if (dot && e.button === 0) {
      this.drag = { type: "link", from: { id: dot.dataset.id, side: dot.dataset.side }, pos: p, target: null };
      this.anchorHover = null;
      this.stage.classList.add("dragging-link");
      this.hooks.onTool?.();
      e.preventDefault();
      return;
    }
    // an end of the link being edited: it goes onto another title or property
    const lend = t.closest?.("[data-lend]");
    if (lend && this.linkEdit && e.button === 0) {
      this.drag = { type: "lend", id: this.linkEdit.id, end: lend.dataset.lend, pos: p, target: null };
      this.stage.classList.add("dragging-link");
      this.hooks.onTool?.();
      e.preventDefault();
      return;
    }
    const handle = t.closest?.("[data-h]");
    if (handle && this.editing && e.button === 0) {
      const ent = findEntity(this.schema, this.editing.id);
      this.drag = handle.dataset.h === "move"
        ? { type: "move", id: ent.id, from: p, start: { x: ent.x, y: ent.y } }
        : { type: "width", id: ent.id, from: p, start: ent.w };
      e.preventDefault();
      return;
    }
    // while an entity or a link is being edited, a click on another entity or link moves the edit there
    if ((this.editing || this.linkEdit) && e.button === 0) {
      const box = t.closest?.(".rel-entity")?.dataset.id;
      if (box && box !== this.editing?.id) {
        e.preventDefault();
        this.startEdit(box);
        return;
      }
      const link = t.closest?.("[data-link]")?.dataset.link;
      if (link && link !== this.linkEdit?.id) {
        e.preventDefault();
        this.startLinkEdit(link);
        return;
      }
    }
    const row = t.closest?.(".rel-prop");
    if (row && e.button === 0 && !this.nameEdit) {
      this.drag = { type: "prop", kind: null, pid: row.dataset.pid, start: [e.clientX, e.clientY], active: false };
      e.preventDefault();
      return;
    }
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      this.drag = { type: "pan", button: e.button, start: p, view: { ...this.ds.view }, moved: false };
    } else if (e.button === 0 && (t === this.canvas || this.svg.contains(t) || this.groupLayer.contains(t))) {
      // a left drag from the background draws the area of the select tool (the view moves with the right button)
      e.preventDefault();
      const a = this.pointAt(p);
      this.drag = { type: "select", a, b: a, auto: true };
      this.render();
    }
  }

  /** From the legend: a kind of property dragged onto an entity (the name is asked when it is dropped). */
  beginLegendDrag(kind, e) {
    if (!this.ds || e.button !== 0) return;
    e.preventDefault();
    this.drag = { type: "prop", kind, pid: null, start: [e.clientX, e.clientY], active: false };
  }

  onMove(e) {
    if (!this.ds || this.drag || !this.visible) return;
    this.pointer = this.local(e);
    const t = e.target;
    const onButtons = t.closest?.(".overlay .actions");
    if (!onButtons) {
      const entity = t.closest?.(".rel-entity")?.dataset.id ?? null;
      // a group under the pointer (not over an entity or a link, no tool): its buttons
      const group = entity || this.tool || t.closest?.("[data-link]") ? null : t.closest?.(".sw-gname")?.dataset.group ?? this.groupAt(this.pointer);
      if (group !== this.groupHover) {
        this.groupHover = group;
        this.render();
      }
      this.setHover(entity);
    }
    // the dots of a title or a property (not while something is being edited)
    if (!onButtons && !t.closest?.(".rel-anchor")) {
      let a = null;
      if (!this.editing && !this.nameEdit && !this.linkEdit && !this.tool) {
        const row = t.closest?.(".rel-prop");
        const head = row ? null : t.closest?.(".rel-head");
        a = row ? row.dataset.pid : head ? head.closest(".rel-entity").dataset.id : null;
      }
      if (a !== this.anchorHover) {
        this.anchorHover = a;
        this.render();
      }
    }
    // a link under the pointer: its buttons in the middle, above its name (they stay while the pointer goes to them)
    if (!onButtons) {
      let lh = null;
      const hit = t.closest?.("[data-link]");
      const near = (id) => {
        const q = this.buttonsAt(id);
        return q && Math.abs(q[0] - this.pointer[0]) < 40 && this.pointer[1] > q[1] - 40 && this.pointer[1] < q[1] + 30;
      };
      if (hit && !this.linkEdit && !this.tool) lh = { id: hit.dataset.link };
      else if (this.linkHover && near(this.linkHover.id) && !t.closest?.(".rel-entity")) lh = this.linkHover;
      if (lh?.id !== this.linkHover?.id) {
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
    // the right button pressed during a drag (it comes as a move, not as a press): the drag is cancelled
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
      this.render();
    } else if (d.type === "select" || d.type === "area") {
      d.b = this.pointAt(p);
      this.render();
    } else if (d.type === "selmove") {
      d.dx = Math.round((p[0] - d.from[0]) / v.cell);
      d.dy = Math.round((p[1] - d.from[1]) / v.cell);
      for (const it of d.items) Object.assign(findEntity(this.schema, it.id) ?? {}, { x: it.x + d.dx, y: it.y + d.dy });
      this.selection = { ...d.start, x: d.start.x + d.dx, y: d.start.y + d.dy };
      this.render();
    } else if (d.type === "move") {
      const ent = findEntity(this.schema, d.id);
      if (!ent) return; // deleted meanwhile (a reload)
      ent.x = d.start.x + Math.round((p[0] - d.from[0]) / v.cell);
      ent.y = d.start.y + Math.round((p[1] - d.from[1]) / v.cell);
      this.render();
    } else if (d.type === "width") {
      const ent = findEntity(this.schema, d.id);
      if (!ent) return;
      ent.w = Math.max(ENTITY_MIN_W, d.start + Math.round((p[0] - d.from[0]) / v.cell));
      this.render();
    } else if (d.type === "link" || d.type === "lend") {
      d.pos = p;
      const l = d.type === "lend" ? findLink(this.schema, d.id) : null;
      const other = l ? l[d.end === "from" ? "to" : "from"].id : d.from.id;
      d.target = this.linkTarget(e.clientX, e.clientY, other);
      this.render();
    } else if (d.type === "prop") {
      if (!d.active) {
        if (Math.hypot(e.clientX - d.start[0], e.clientY - d.start[1]) < 4) return;
        this.startPropDrag(d);
      }
      d.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 10}px)`;
      d.target = this.dropTarget(e.clientX, e.clientY, d.pid);
      this.render();
    }
  }

  startPropDrag(d) {
    d.active = true;
    const f = d.pid ? findProperty(this.schema, d.pid) : null;
    const color = f ? f.prop.color : d.kind.color;
    const icon = f ? f.prop.icon : d.kind.icon;
    d.ghost = el("div", { class: "rel-ghost" }, kindSquare(color, icon, 16), el("span", {}, f ? f.prop.name : d.kind.label));
    document.body.append(d.ghost);
    if (f) this.layer.querySelector(`.rel-prop[data-pid="${CSS.escape(d.pid)}"]`)?.classList.add("dragging");
    this.stage.classList.add("dragging-prop");
    this.hooks.onTool?.(); // the hint
  }

  /** Where a property dropped at (cx, cy) goes: the entity under it and the index among its properties. */
  dropTarget(cx, cy, pid) {
    const under = document.elementFromPoint(cx, cy);
    const box = under?.closest?.(".rel-entity");
    if (!box || !this.layer.contains(box)) return null;
    const rows = [...box.querySelectorAll(".rel-prop")].filter((r) => r.dataset.pid !== pid);
    let index = 0;
    for (const r of rows) {
      const rr = r.getBoundingClientRect();
      if (cy > rr.top + rr.height / 2) index++;
    }
    return { id: box.dataset.id, index };
  }

  cancelDrag() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.stage.classList.remove("panning", "dragging-prop", "dragging-link");
    if (d.ghost) d.ghost.remove();
    for (const r of this.layer.querySelectorAll(".rel-prop.dragging")) r.classList.remove("dragging");
    if (d.type === "link" || d.type === "lend") this.hooks.onTool?.();
    if (d.type === "selmove" && this.ds) {
      for (const it of d.items) Object.assign(findEntity(this.schema, it.id) ?? {}, { x: it.x, y: it.y });
      this.selection = d.start;
    }
    if ((d.type === "move" || d.type === "width") && this.ds) {
      const ent = findEntity(this.schema, d.id);
      if (ent && d.type === "move") Object.assign(ent, d.start);
      if (ent && d.type === "width") ent.w = d.start;
    }
    if (d.type === "prop" && d.active) this.hooks.onTool?.();
    this.render();
  }

  onUp(e) {
    const d = this.drag;
    if (d.type === "pan" && e.button !== d.button) return;
    if (d.type !== "pan" && e.button === 2) return this.cancelDrag(); // right click: no drop
    if (d.type !== "pan" && e.button !== 0) return;
    this.drag = null;
    this.stage.classList.remove("panning", "dragging-prop", "dragging-link");
    if (d.ghost) d.ghost.remove();
    for (const r of this.layer.querySelectorAll(".rel-prop.dragging")) r.classList.remove("dragging");
    if (d.type === "pan") {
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
      this.live(); // part of the edit: one undo step when the edit ends
    } else if (d.type === "link") {
      this.hooks.onTool?.();
      if (d.target) this.createLink(d.from, d.target);
    } else if (d.type === "lend") {
      this.hooks.onTool?.();
      if (d.target) {
        try {
          setLink(this.schema, d.id, { [d.end]: d.target });
          this.live(); // part of the edit
        } catch (err) {
          toast(err.message, true);
        }
      }
    } else if (d.type === "prop" && d.active) {
      this.hooks.onTool?.();
      const to = d.target;
      if (to && d.pid) {
        const f = findProperty(this.schema, d.pid);
        if (f && !(f.entity.id === to.id && f.index === to.index)) {
          moveProperty(this.schema, d.pid, to.id, to.index);
          this.commit();
        }
      } else if (to && d.kind) {
        this.dropKind(d.kind, to.id, to.index);
      }
    }
    this.render();
  }

  // ------------------------------------------------------------ what the AI chat reads

  reportSelection() {
    clearTimeout(this.selTimer);
    this.selTimer = setTimeout(() => {
      if (!this.ds) return;
      this.hooks.onSelection?.(this.ds, {
        editing: this.nameEdit?.pid ?? this.editing?.id ?? this.linkEdit?.id ?? undefined,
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
      this.syncEntities();
      this.svgVis.innerHTML = "";
      this.svgHit.innerHTML = "";
      this.svgVisHtml = "";
      this.svgHitHtml = "";
      fill(this.overlay);
      this.coords.textContent = "";
      this.syncGroups();
      return;
    }
    drawScene(ctx, GRID, NO_CELLS, this.ds.view, W, H, { background: BG });
    this.syncGroups();
    this.syncEntities();
    this.stageRect = r;
    this.drawLinks();
    this.drawOverlay();
    if (!this.pointer) this.coords.textContent = `${this.zoomLabel()}`;
  }

  /** What makes a box's contents (rebuilt when it changes; its position and size are set at every frame). */
  signature(e) {
    const ne = this.nameEdit && e.properties.some((p) => p.id === this.nameEdit.pid) ? this.nameEdit.pid : null;
    return JSON.stringify([e.title, e.color, e.properties, typeof e.note === "string", this.editing?.id === e.id, ne, this.highlight, fontScale(this.schema)]);
  }

  /** The groups' rectangles and name tabs, outer ones first (under the inner ones). */
  syncGroups() {
    const s = this.schema;
    const list = this.ds ? [...(s.groups ?? [])].sort((a, b) => depthOf(s, a.id) - depthOf(s, b.id)) : [];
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

  /** The boxes of the entities: built when their contents change, placed and measured at every frame. */
  syncEntities() {
    const list = this.ds ? this.schema.entities : [];
    const alive = new Set(list.map((e) => e.id));
    for (const [id, x] of this.els) {
      if (!alive.has(id)) {
        x.box.remove();
        this.els.delete(id);
      }
    }
    if (!this.ds) return;
    // the scheme's text size: the boxes' CSS scales its texts by --fs
    this.layer.style.setProperty("--fs", String(fontScale(this.schema)));
    const { ox, oy, cell } = this.ds.view;
    const k = cell / REF;
    let grew = false;
    for (const e of list) {
      let x = this.els.get(e.id);
      if (!x) {
        x = { box: null, sig: null };
        this.els.set(e.id, x);
      }
      const sig = this.signature(e);
      // typing in a box: it is not rebuilt under the caret (the next change after it rebuilds it)
      const typing = document.activeElement?.tagName === "TEXTAREA" && x.box?.contains(document.activeElement);
      if (x.sig !== sig && !typing) {
        const box = this.build(e);
        if (x.box) x.box.replaceWith(box);
        else this.layer.append(box);
        x.box = box;
        x.sig = sig;
        x.fresh = true;
      }
      const box = x.box;
      // width first: the fields wrap their text in it
      if (box.style.width !== `${e.w * REF}px`) {
        box.style.width = `${e.w * REF}px`;
        x.fresh = true;
      }
      if (x.fresh) {
        x.fresh = false;
        for (const ta of box.querySelectorAll("textarea")) autosize(ta);
      }
      const note = box.querySelector(".rel-note-in");
      if (note && document.activeElement !== note && note.value !== (e.note ?? "")) {
        note.value = e.note ?? "";
        autosize(note);
      }
      box.classList.toggle("hover", this.hover === e.id && !this.editing);
      box.classList.toggle("editing", this.editing?.id === e.id);
      Object.assign(box.style, { left: `${e.x * cell + ox}px`, top: `${e.y * cell + oy}px`, transform: `scale(${k})` });
      // the height in cells follows the contents (measured at the 32 px cell)
      const rows = this.measure(box);
      if (rows && rows !== e.h) {
        e.h = rows;
        grew = true;
      }
      box.style.height = `${e.h * REF}px`;
      this.focusIn(e, box);
    }
    if (grew) this.hooks.onLive?.(this.ds);
  }

  measure(box) {
    if (!box.offsetParent) return 0;
    let px = 2; // the border
    for (const part of box.children) if (!part.classList.contains("rel-fill")) px += part.offsetHeight;
    return Math.max(2, Math.ceil(px / REF));
  }

  focusIn(e, box) {
    const f = this.focus;
    if (!f || f.id !== e.id) return;
    this.focus = null;
    const ta = f.what === "title" ? box.querySelector(".rel-title-in")
      : f.what === "note" ? box.querySelector(".rel-note-in")
        : box.querySelector(`.rel-pname-in[data-pid="${CSS.escape(f.pid)}"]`);
    if (!ta) return;
    ta.focus();
    if (f.what === "name" || f.what === "title") ta.select();
  }

  /** The box of an entity: title band, properties, note, buttons. */
  build(e) {
    const editing = this.editing?.id === e.id;
    const ink = contrast(e.color);
    const head = el("div", { class: "rel-head", title: editing ? "" : "Double-click to edit" },
      editing
        ? el("textarea", { class: "rel-title-in", rows: "1", spellcheck: "false", value: e.title, placeholder: "Title" })
        : el("div", { class: "rel-title" }, e.title));
    const props = el("div", { class: "rel-props" }, e.properties.map((p) => {
      const named = this.nameEdit?.pid === p.id;
      const hl = this.highlight && this.highlight === propKey(p.color, p.icon);
      return el("div", { class: `rel-prop${hl ? " hl" : ""}`, "data-pid": p.id, title: named ? "" : "Drag to move it · double-click to rename it" },
        kindSquare(p.color, p.icon),
        named
          ? el("textarea", { class: "rel-pname-in", rows: "1", spellcheck: "false", value: p.name, "data-pid": p.id })
          : el("div", { class: "rel-pname", "data-pid": p.id }, p.name),
        // its data type (a click sets it; without one, a hint on hover)
        named ? null : el("button", {
          type: "button", class: `rel-ptype${p.type ? "" : " empty"}`, "data-act": "ptype", "data-pid": p.id,
          title: p.type ? (() => { const i = typeInfo(p.type); return `C# ${i.cs} · T-SQL ${i.sql} — click to change it`; })() : "Data type (optional)",
        }, p.type ?? "type"),
        named ? null : el("button", { type: "button", class: "rel-pdel", title: "Delete this property", "data-act": "pdel", "data-pid": p.id }, bi("x-lg", 10)));
    }));
    const hasNote = typeof e.note === "string";
    const note = hasNote ? el("div", { class: "rel-note" }, el("textarea", { class: "rel-note-in", rows: "1", spellcheck: "true", value: e.note, placeholder: "Note" })) : null;
    const foot = el("div", { class: "rel-foot" },
      el("button", { type: "button", class: hasNote ? "on" : "", title: hasNote ? "Remove the note" : "Note: a text under the properties", "data-act": "note" }, bi("sticky", 13)),
      el("button", { type: "button", title: "Add New: a property of a new kind (name, color, icon)", "data-act": "new" }, bi("plus-square", 13)),
      el("button", { type: "button", title: "Add Property: a property of a kind already in the legend", "data-act": "add", disabled: !this.schema.props.length }, bi("list-check", 13)));
    return el("div", { class: "rel-entity", "data-id": e.id, style: `--c:${e.color};--ink:${ink}` }, head, props, note, el("div", { class: "rel-fill" }), foot);
  }

  /** Buttons over the hovered entity (edit, delete), the handles of the one being edited, the drop line. */
  drawOverlay() {
    const out = [];
    const { ox, oy, cell } = this.ds.view;
    const s = this.schema;
    const hov = !this.drag && !this.tool && this.hover && this.hover !== this.editing?.id ? findEntity(s, this.hover) : null;
    if (hov) {
      out.push(el("div", { class: "actions", style: `left:${(hov.x + hov.w) * cell + ox}px;top:${hov.y * cell + oy}px` },
        el("button", { type: "button", title: "Move and resize: position, width, title", onclick: () => this.startEdit(hov.id) }, bi("arrows-move", 12)),
        el("button", { type: "button", title: "Properties: title and color", onclick: () => this.editEntity(hov.id) }, bi("pencil", 12)),
        el("button", { type: "button", class: "danger", title: "Delete", onclick: () => this.askDelete(hov.id) }, bi("trash3", 12))));
    }
    const ed = this.editing && findEntity(s, this.editing.id);
    if (ed) {
      const x0 = ed.x * cell + ox;
      const y0 = ed.y * cell + oy;
      out.push(el("div", { class: "handle-move", "data-h": "move", title: "Drag to move", style: `left:${x0}px;top:${y0}px` }, bi("arrows-move", 15)));
      out.push(el("div", { class: "handle h-e", "data-h": "width", title: "Drag to change the width", style: `left:${x0 + ed.w * cell}px;top:${y0 + Math.min(ed.h * cell, cell) / 2}px` }));
      if (this.drag?.type === "width" || this.drag?.type === "move") {
        out.push(el("div", { class: "size above live", style: `left:${x0 + (ed.w * cell) / 2}px;top:${y0}px` }, this.drag.type === "width" ? `${ed.w} cells wide` : `x ${ed.x}, y ${ed.y}`));
      }
    }
    const d = this.drag;
    // select and move: the area being drawn, or the one done (with its center icons); the group tool's area
    if (d?.type === "select" || d?.type === "area") {
      const a = areaOf(d.a, d.b);
      if (a) out.push(...areaEls(a, this.ds.view, { handle: false, moving: true }));
    } else if (this.selection) {
      out.push(...areaEls(this.selection, this.ds.view, { moving: d?.type === "selmove", del: true }));
    }
    // a group under the pointer: its buttons
    const gh = !d && !this.tool && !hov && this.groupHover ? findGroup(s, this.groupHover) : null;
    const gr = gh && groupRect(s, gh.id);
    if (gr) {
      out.push(el("div", { class: "actions", style: `left:${(gr.x + gr.w) * cell + ox}px;top:${gr.y * cell + oy}px` },
        el("button", { type: "button", title: "Move the whole group (double-click its name too)", onclick: () => this.selectGroup(gh.id) }, bi("arrows-move", 12)),
        el("button", { type: "button", title: "Edit: name, color, padding", onclick: () => this.editGroup(gh.id) }, bi("pencil", 12)),
        el("button", { type: "button", class: "danger", title: "Delete the group (asks whether the entities inside go too)", onclick: () => this.askDeleteGroup(gh.id) }, bi("trash3", 12))));
    }
    // the dots of the title or property under the pointer: drag one onto another title or property
    if (!d && this.anchorHover && !this.editing && !this.nameEdit && !this.linkEdit) {
      for (const side of ["l", "r"]) {
        const q = this.endPoint(this.anchorHover, side);
        if (q) out.push(el("div", { class: "rel-anchor", "data-id": this.anchorHover, "data-side": side, title: "Drag onto another title or property: a link", style: `left:${q[0]}px;top:${q[1]}px` }));
      }
    }
    // dragging a link: the title or property it would go to, and which of its two dots
    if ((d?.type === "link" || d?.type === "lend") && d.target) {
      const e2 = this.endEl(d.target.id);
      if (e2) {
        const r = e2.getBoundingClientRect();
        const sr = this.stageRect;
        out.push(el("div", { class: "rel-target", style: `left:${r.left - sr.left}px;top:${r.top - sr.top}px;width:${r.width}px;height:${r.height}px` }));
        for (const side of ["l", "r"]) {
          const q = this.endPoint(d.target.id, side);
          if (q) out.push(el("div", { class: `rel-anchor target${side === d.target.side ? " on" : ""}`, style: `left:${q[0]}px;top:${q[1]}px` }));
        }
      }
    }
    // a link under the pointer: edit and delete in its middle, above its name
    const lh = !d && !this.linkEdit && !this.tool && this.linkHover && this.buttonsAt(this.linkHover.id);
    if (lh) {
      const q = lh;
      const id = this.linkHover.id;
      out.push(el("div", { class: "actions rel-lactions", style: `left:${q[0]}px;top:${q[1]}px` },
        el("button", { type: "button", title: "Move its ends (double click too)", onclick: () => this.startLinkEdit(id) }, bi("arrows-move", 12)),
        el("button", { type: "button", title: "Settings: description, arrows, color, line", onclick: () => this.linkSettings(id) }, bi("pencil", 12)),
        el("button", { type: "button", class: "danger", title: "Delete the link", onclick: () => this.askDeleteLink(id) }, bi("trash3", 12))));
    }
    // the link being edited: its two ends to drag, its settings and delete
    const le = this.linkEdit && this.curves?.get(this.linkEdit.id);
    if (le) {
      const l = findLink(s, this.linkEdit.id);
      for (const [end, q] of [["from", le.A], ["to", le.B]]) {
        if (d?.type === "lend" && d.end === end) continue;
        out.push(el("div", { class: "rel-lhandle", "data-lend": end, title: "Drag onto another title or property", style: `left:${q[0]}px;top:${q[1]}px;--c:${l.color}` }));
      }
      const q = this.buttonsAt(l.id);
      if (!d && q) {
        out.push(el("div", { class: "actions rel-lactions", style: `left:${q[0]}px;top:${q[1]}px` },
          el("button", { type: "button", title: "Settings: description, arrows, color, line", onclick: () => this.linkSettings(l.id) }, bi("pencil", 12)),
          el("button", { type: "button", class: "danger", title: "Delete the link", onclick: () => this.askDeleteLink(l.id) }, bi("trash3", 12))));
      }
    }
    if (d?.type === "prop" && d.active && d.target) {
      const x = this.els.get(d.target.id);
      if (x) {
        const sr = this.stage.getBoundingClientRect();
        const br = x.box.getBoundingClientRect();
        const rows = [...x.box.querySelectorAll(".rel-prop")].filter((r) => r.dataset.pid !== d.pid);
        let y;
        if (rows.length === 0) y = x.box.querySelector(".rel-head").getBoundingClientRect().bottom;
        else if (d.target.index < rows.length) y = rows[d.target.index].getBoundingClientRect().top;
        else y = rows[rows.length - 1].getBoundingClientRect().bottom;
        out.push(el("div", { class: "rel-drop", style: `left:${br.left - sr.left + 4}px;top:${y - sr.top - 1}px;width:${br.width - 8}px` }));
      }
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
      // a word longer than the line is cut (the first of a line too)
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

const FONT = 'system-ui, "Segoe UI", sans-serif';

/** An entity drawn on a canvas at the 32 px cell (the caller scales). */
/**
 * An entity laid out on a canvas at the 32 px cell (the caller scales): returns `paint()` and the
 * heights of its link ends (`anchors`: id → y of the title band or of a property's first line).
 */
function layoutEntity(ctx, e, f = 1) {
  const W = e.w * REF;
  let y = 0;
  const parts = [];
  const anchors = new Map();
  // title band
  ctx.font = `600 ${15 * f}px ${FONT}`;
  const tl = wrap(ctx, e.title, W - 16);
  const headH = tl.length * 20 * f + 10;
  anchors.set(e.id, headH / 2);
  parts.push(() => {
    ctx.fillStyle = e.color;
    ctx.fillRect(0, 0, W, headH);
    ctx.fillStyle = contrast(e.color);
    ctx.font = `600 ${15 * f}px ${FONT}`;
    tl.forEach((l, i) => ctx.fillText(l, 8, 5 + (i * 20 + 15) * f));
  });
  y = headH;
  // properties
  ctx.font = `${13 * f}px ${FONT}`;
  e.properties.forEach((p, i) => {
    // the data type on the right of the name, small and grey
    ctx.font = `${11 * f}px ui-monospace, Consolas, monospace`;
    const tw = p.type ? ctx.measureText(p.type).width + 8 * f : 0;
    ctx.font = `${13 * f}px ${FONT}`;
    const nl = wrap(ctx, p.name, W - 8 - 30 * f - 36 - tw);
    const sep = i > 0 ? 1 : 0;
    const h = Math.max(30 * f, (nl.length * 18 + 12) * f) + sep;
    const top = y;
    anchors.set(p.id, top + sep + 15 * f);
    parts.push(() => {
      if (i > 0) {
        ctx.fillStyle = "rgba(214,220,224,.35)";
        ctx.fillRect(0, top, W, 1);
      }
      // the square of the kind: as tall as a row of one line, on the left edge; the icon keeps its size
      ctx.fillStyle = p.color;
      ctx.fillRect(0, top + sep, 30 * f, 30 * f);
      const img = p.icon ? iconImage(p.icon, contrast(p.color)) : null;
      if (img) ctx.drawImage(img, 15 * f - 6, top + sep + 15 * f - 6, 12, 12);
      ctx.fillStyle = "#e9edf0";
      ctx.font = `${13 * f}px ${FONT}`;
      nl.forEach((l, j) => ctx.fillText(l, 30 * f + 8, top + sep + (6 + j * 18 + 13) * f));
      if (p.type) {
        ctx.font = `${11 * f}px ui-monospace, Consolas, monospace`;
        ctx.fillStyle = "#a3adb0";
        ctx.textAlign = "right";
        ctx.fillText(p.type, W - 36, top + sep + 19 * f);
        ctx.textAlign = "left";
      }
    });
    y += h;
  });
  if (typeof e.note === "string") {
    ctx.font = `italic ${12 * f}px ${FONT}`;
    const ll = wrap(ctx, e.note, W - 16);
    const top = y;
    const h = ll.length * 16 * f + 12;
    parts.push(() => {
      ctx.fillStyle = "rgba(0,0,0,.18)";
      ctx.fillRect(0, top, W, h);
      ctx.fillStyle = "rgba(255,255,255,.1)";
      ctx.fillRect(0, top, W, 1);
      ctx.fillStyle = "#a3adb0";
      ctx.font = `italic ${12 * f}px ${FONT}`;
      ll.forEach((l, j) => ctx.fillText(l, 8, top + 6 + (j * 16 + 12) * f));
    });
    y += h;
  }
  const H = Math.max(e.h * REF, Math.ceil((y + 2) / REF) * REF);
  const paint = () => {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, W, H, 4);
    ctx.fillStyle = "#1a2229";
    ctx.fill();
    ctx.clip();
    for (const draw of parts) draw();
    ctx.restore();
    ctx.strokeStyle = e.color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(0.5, 0.5, W - 1, H - 1, 4);
    ctx.stroke();
  };
  return { paint, anchors, W, H };
}

/** The links on a canvas (under the entities), with `at(id, side)` giving the point of an end. */
function paintLinks(ctx, links, at, k, { ink = (c) => c, halo = BG, f = 1 } = {}) {
  const path = (c) => {
    ctx.beginPath();
    ctx.moveTo(...c.A);
    ctx.bezierCurveTo(...c.c1, ...c.c2, ...c.B);
  };
  const tri = (pts) => {
    ctx.beginPath();
    ctx.moveTo(...pts[0]);
    ctx.lineTo(...pts[1]);
    ctx.lineTo(...pts[2]);
    ctx.closePath();
    ctx.fill();
  };
  for (const l of links ?? []) {
    const A = at(l.from.id, l.from.side);
    const B = at(l.to.id, l.to.side);
    if (!A || !B) continue;
    const c = linkCurve(A, l.from.side, B, l.to.side, k);
    ctx.strokeStyle = ink(l.color);
    ctx.fillStyle = ink(l.color);
    ctx.lineWidth = Math.max(1.5, 2 * k);
    ctx.setLineDash(dashPattern(l.dash, ctx.lineWidth));
    path(c);
    ctx.stroke();
    ctx.setLineDash([]);
    const size = Math.max(6, 10 * k);
    if (l.end) tri(arrowPoints(B, c.c2, size));
    if (l.start) tri(arrowPoints(A, c.c1, size));
    if (l.label) {
      ctx.font = `${12 * k * f}px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      if (halo) {
        ctx.lineWidth = 4 * k;
        ctx.strokeStyle = halo;
        ctx.lineJoin = "round";
        ctx.strokeText(l.label, c.mid[0], c.mid[1] - 6 * k * f);
      }
      ctx.fillStyle = ink(l.color);
      ctx.fillText(l.label, c.mid[0], c.mid[1] - 6 * k * f);
      ctx.textAlign = "left";
    }
  }
}

/**
 * Where the links are drawn at `cell` px per cell (cell 0 at 0 px): boxes [x0, y0, x1, y1] of their
 * curves with the arrows' heads and of their texts. A loop on one side goes out of the entities' area.
 */
function linksBoxes(schema, cell, f) {
  const ctx = measureContext();
  const k = cell / REF;
  const ends = new Map();
  for (const e of schema.entities) {
    const { anchors } = layoutEntity(ctx, e, f);
    for (const [id, ay] of anchors) ends.set(id, { l: e.x * cell, r: (e.x + e.w) * cell, y: e.y * cell + ay * k });
  }
  const out = [];
  ctx.font = `${12 * k * f}px ${FONT}`;
  for (const l of schema.links ?? []) {
    const a = ends.get(l.from.id);
    const b = ends.get(l.to.id);
    if (!a || !b) continue;
    const c = linkCurve([a[l.from.side], a.y], l.from.side, [b[l.to.side], b.y], l.to.side, k);
    out.push(padBox(pathBox(c.d), Math.max(6, 10 * k)));
    if (l.label) {
      const w = ctx.measureText(l.label).width / 2 + 2 * k;
      const y = c.mid[1] - 6 * k * f;
      out.push([c.mid[0] - w, y - 14 * k * f, c.mid[0] + w, y + 4 * k * f]);
    }
  }
  return out;
}

/**
 * The scheme as an image, with one cell of margin. For the AI chat (no `cell`): a PNG on the editor's dark
 * grid, cell size fitted to the image, with the cell numbers on the edges. Export (`cell` px per cell):
 * PNG or SVG (`format`) of just the scheme, without the grid, on a transparent, white or black `background`.
 */
export async function renderImage(schema, { cell: fixed, format = "png", background = "transparent" } = {}) {
  const pairs = schema.entities.flatMap((e) => e.properties.filter((p) => p.icon).map((p) => [p.icon, contrast(p.color)]));
  await iconsReady(pairs);
  const fscale = fontScale(schema);
  // the entities and groups, and the links where they go out of them (measured at the export's cell)
  const b = growBounds(bounds(schema) ?? { x: 0, y: 0, w: 8, h: 6 }, linksBoxes(schema, fixed ?? REF, fscale), fixed ?? REF);
  const margin = 1;
  const cols = b.w + 2 * margin;
  const rows = b.h + 2 * margin;
  const cell = fixed ?? clamp(Math.floor(2000 / Math.max(cols, rows)), 16, 40);
  const ruler = fixed ? 0 : 22;
  const W = cols * cell + ruler;
  const H = rows * cell + ruler;
  // for the AI chat a PNG on the editor's dark grid; an export without the grid, on the background asked
  const img = newImage(W, H, fixed ? { format, background } : { background: BG });
  const ctx = img.ctx;
  const view = { ox: ruler + (margin - b.x) * cell, oy: ruler + (margin - b.y) * cell, cell };
  if (!fixed) drawScene(ctx, GRID, NO_CELLS, view, W, H, { background: BG });
  // the colors drawn straight on the page, and the halo behind the labels on it (none on a transparent one)
  const ink = (c) => (fixed ? inkOn(c, background) : c);
  const halo = fixed ? pageColor(background) : BG;
  const k = cell / REF;
  // the groups, outer ones first: a tinted rectangle with its border, the name on a tab above it
  for (const g of [...(schema.groups ?? [])].sort((a, c) => depthOf(schema, a.id) - depthOf(schema, c.id))) {
    const r = groupRect(schema, g.id);
    if (!r) continue;
    const x0 = view.ox + r.x * cell;
    const y0 = view.oy + r.y * cell;
    const w = r.w * cell;
    const h = r.h * cell;
    ctx.fillStyle = `${g.color}14`;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = g.color;
    ctx.lineWidth = Math.max(1, 1.5 * k);
    ctx.setLineDash([6 * k, 4 * k]);
    ctx.strokeRect(x0, y0, w, h);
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
  // the entities laid out first: the links (under them) need where their ends are
  const laid = schema.entities.map((e) => ({ e, ...layoutEntity(ctx, e, fscale) }));
  const ends = new Map();
  for (const { e, anchors, W: w } of laid) {
    const x0 = view.ox + e.x * cell;
    const y0 = view.oy + e.y * cell;
    for (const [id, ay] of anchors) ends.set(id, { l: x0, r: x0 + w * k, y: y0 + ay * k });
  }
  paintLinks(ctx, schema.links, (id, side) => {
    const q = ends.get(id);
    return q ? [q[side], q.y] : null;
  }, k, { ink, halo, f: fscale });
  for (const { e, paint } of laid) {
    ctx.save();
    ctx.translate(view.ox + e.x * cell, view.oy + e.y * cell);
    ctx.scale(k, k);
    ctx.textBaseline = "alphabetic";
    paint();
    ctx.restore();
  }
  if (!fixed) {
    ctx.fillStyle = "#0b0f12";
    ctx.fillRect(0, 0, W, ruler);
    ctx.fillRect(0, 0, ruler, H);
    ctx.fillStyle = "#a3adb0";
    ctx.font = "10px ui-monospace, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const step = cell < 18 ? 5 : cell < 26 ? 2 : 1;
    for (let x = b.x - margin; x < b.x + b.w + margin; x++) if (x % step === 0) ctx.fillText(String(x), view.ox + (x + 0.5) * cell, ruler / 2);
    for (let y = b.y - margin; y < b.y + b.h + margin; y++) if (y % step === 0) ctx.fillText(String(y), ruler / 2, view.oy + (y + 0.5) * cell);
  }
  return img.done();
}

// the zoom bar's zoom, in percent like every scheme's
percentZoom(RelationalEditor);
