// The interface scheme's canvas: a screen (a light grey border on the dark canvas) of the chosen ratio, split into columns and
// rows. The two bars anchored to the top and left edges of the canvas hold the columns and the rows:
// a click cuts one in two, a divider is dragged (or clicked: its sizes in a dialog), the size of one
// shows a delete button on hover. From every divider, and from the two ends of each bar, a dark grey
// line runs across the whole canvas. Positions are px of the screen (1920×1080…), shown at a zoom.
// The tools at the bottom put content on the screen: a region is a rectangle over a group of cells
// (dragged over them; on hover: edit with handles, palette, delete, drill down).
// Drilling down into a region (its button, or a double click) zooms on it (80% of the canvas), fades
// what is outside, and the two bars then split the region's content: its own columns and rows, where
// regions go in turn. The path at the top (or Esc) goes back up.
// A new interface asks first: fixed (a finished screen, as now) or flow (a page that scrolls). In a
// flow page the left bar holds rows in px, each with its own height: its bottom edge is dragged, a
// click on its size sets it, "+" below adds a row; right of the bar a scrollbar as tall as the screen
// is dragged along the page, its two ends marked by dashed lines across it: the part seen at once.
import { zoomPresets } from "../../fitview.js";
import { bi, iconCursor, iconImage, iconsReady, onIconLoaded } from "../../icons.js";
import { newImage } from "../../image.js";
import { numField } from "../../numfield.js";
import { drawPin } from "../../pin.js";
import { colorField } from "../../pickers.js";
import { api, el, fill, toast } from "../../util.js";
import {
  addContent, addRegion, addStyle, ALIGNS, MEDIA_TYPES, findStyle, setStyle, styled, allContents, allRegions, AXES, CONTENT_NAMES, contentBoxes, findContent, removeContent, setContent, TEXT_SIZES, VALIGNS, cellBox, cut, cutAt, findRegion, findSeg, frameOf, fromPx, layout, MAX_SPACE, MIN_PX, moveDivider, pathTo, RATIOS, RATIO_NAMES,
  frames, fieldsFromEntity, pageTexts, syncRepeats, isBody, pageLabel, previewPage, refit, regionBoxes, regionSpan, REPEAT_COUNT, removeRegion, removeSeg, STEP, segName, setRatio, setRegion, setSize, setUnit, screenSize, sizeText, toPx, touched, addRow, FLOW_ROW, isFlow, pageSize, setFixed,
  TEXT_REMS, FORM, FORM_COLUMNS, FORM_LABELS, formLayout, FIELD_FONT, REGION_COLORS, textPx, textSizeText,
  MAX_DEPTH, resolveSections, sectionFiles, setSection, WIDTHS, WIDTH_NAMES, widthOf, setWidth,
} from "./model.js";

const BG = "#0f1316";
export const BAR = 28; // the thickness of the bars, in px of the stage
const SCREEN = "#c3c9cc";
const LINE = "#3a4247";
const ACCENT = "#4c9aff";
const FOLD = "#ffb84d"; // the part of a flow page seen at once: its two dashed lines and the scrollbar
const SECTION_COLOR = "#2ec4b6"; // a section row: its tag and border on the canvas, its band in the row bar
export const MIN_SCALE = 0.05;
export const MAX_SCALE = 4;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FONT = 'system-ui, "Segoe UI", sans-serif';
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** #rrggbb with an alpha. */
function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * The size of a text or a style in a dialog: the number and its unit (rem or px). `onSize(size, unit)`
 * while typing; `onUnit(unit)` when the unit changes, returns the same size in the new unit (the field
 * shows it). `read()` gives { size, unit }; `problem()` what is wrong, or null.
 */
function textSizeField(t, { onSize, onUnit }) {
  const box = el("div", { class: "if-inline if-tsize" });
  const unit = el("select", { class: "if-tunit", title: "rem: 1rem = 16px · px: fixed pixels" }, el("option", { value: "rem" }, "rem"), el("option", { value: "px" }, "px"));
  unit.value = t.unit ?? "px";
  unit.addEventListener("keydown", (e) => e.stopPropagation());
  let input;
  const range = () => (unit.value === "rem" ? TEXT_REMS : TEXT_SIZES);
  const build = (size) => {
    const rem = unit.value === "rem";
    input = numField({ value: size, min: range()[0], max: range()[1], step: rem ? 0.125 : 1, decimals: rem ? 3 : 0, width: 64 });
    input.addEventListener("input", () => { if (input.value !== "") onSize(Number(input.value), unit.value); });
    input.addEventListener("keydown", (e) => e.stopPropagation());
    fill(box, input.wrap, unit);
  };
  unit.addEventListener("change", () => build(onUnit(unit.value)));
  build(t.size);
  return {
    root: box,
    read: () => ({ size: Number(input.value), unit: unit.value }),
    problem: () => {
      const v = Number(input.value);
      const [lo, hi] = range();
      return input.value === "" || !Number.isFinite(v) || v < lo || v > hi ? `Size: from ${lo} to ${hi} ${unit.value}` : null;
    },
  };
}

export class InterfaceEditor {
  /** stage: the element that holds the canvas. hooks: onCommit(ds), onLive(ds), onTool(), modal(opts). */
  constructor(stage, hooks) {
    this.stage = stage;
    this.hooks = hooks;
    this.canvas = el("canvas", { class: "grid-canvas" });
    this.top = el("div", { class: "if-bar top", "data-axis": "columns" });
    this.left = el("div", { class: "if-bar left", "data-axis": "rows" });
    this.corner = el("div", { class: "if-corner", title: "Columns: the top bar · rows: the left bar" });
    this.ratioBar = el("div", { class: "floating if-ratio", role: "toolbar", "aria-label": "Screen" });
    this.crumbs = el("div", { class: "floating if-crumbs", role: "navigation", "aria-label": "Drill down path" });
    // a flow page: the scrollbar right of the left bar (the track: the page; the thumb: the screen)
    this.thumb = el("div", { class: "if-thumb", title: "The part of the page seen at once: drag it along the page" });
    this.scroll = el("div", { class: "if-scroll", hidden: true }, this.thumb);
    this.showFold = false; // a flow page: the scrollbar and the part seen at once, shown by the toggle left of the formats
    this.ui = el("div", { class: "if-ui" }, this.top, this.left, this.corner, this.ratioBar, this.crumbs, this.scroll);
    this.overlay = el("div", { class: "overlay" });
    this.coords = el("div", { class: "coords" });
    stage.append(this.canvas, this.overlay, this.ui, this.coords);
    this.ctx = this.canvas.getContext("2d");
    this.ds = null;
    this.tool = null; // "region": a drag over the screen makes a region
    this.editing = null; // { id, orig }: the region being edited (handles)
    this.hover = null; // the region under the pointer
    this.highlight = null; // the region hovered in the legend
    this.drag = null;
    this.preview = null; // { axis, pos, text }: where a click on a bar cuts
    this.over = null; // what the pointer is on: "bar", "divider", null (the hint)
    this.visible = true;
    this.barSig = null;
    this.linkErrors = new Map(); // a linked form whose scheme can't be read: its error
    this.pagesRegion = null; // the body container whose pages the right column shows
    this.pageDocs = new Map(); // a page's file → { doc } or { error }
    this.sectionDocs = new Map(); // a section's file (and those of its sections) → { key, doc } or { error }
    this.sectionErrors = new Map(); // a section row's file → why its height can't be taken (a cycle, a file gone)
    // the pages are read again now and then (a file changed or gone)
    setInterval(() => { if (this.ds && this.visible) this.loadPages(true); }, 5000);
    this.linkCache = { files: null, entities: new Map() }; // the relational schemes and their entities, for the Data pane
    // what the shell needs to know: no select tool, no legend to import, no cell size in the export
    this.selectable = false;
    this.legendImport = false;
    this.exportCells = false;
    this.zoomTitle = `Zoom (${MIN_SCALE * 100}%-${MAX_SCALE * 100}%)`;
    new ResizeObserver(() => this.render()).observe(stage);
    onIconLoaded(() => this.render()); // the pin of the absolute regions
    stage.addEventListener("pointerdown", (e) => this.onDown(e));
    stage.addEventListener("pointermove", (e) => this.onMove(e));
    stage.addEventListener("pointerleave", () => {
      if (!this.drag && this.ds && this.visible) {
        this.pointer = null;
        this.setStyleCursor(false);
        this.setBlockCursor(false);
        this.setHover(null);
        this.setFed(null);
        this.setPreview(null, null);
        this.showCoords();
      }
    });
    // a double click on a region drills down into it; on a content, its dialog
    stage.addEventListener("dblclick", (e) => {
      if (!this.ds || !this.visible || this.tool || e.target !== this.canvas) return;
      const id = this.regionAt(this.local(e));
      if (id && findContent(this.schema, id)) this.contentDialog(id);
      else if (id) this.drill(id);
    });
    window.addEventListener("pointermove", (e) => this.drag && this.onDragMove(e));
    window.addEventListener("pointerup", (e) => this.drag && this.onUp(e));
    stage.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    stage.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  get schema() {
    return this.ds?.doc.schema;
  }

  /** The region drilled into ("": the screen): its content is what the bars split. */
  get fid() {
    return this.ds?.frame ?? "";
  }

  /** The frame shown: { id, node, x, y, w, h } in px of the screen (the screen, if its region is gone). */
  get F() {
    if (this.fid && !findRegion(this.schema, this.fid)) this.ds.frame = "";
    return frameOf(this.schema, this.fid);
  }

  setVisible(on) {
    this.visible = on;
    for (const e of [this.canvas, this.overlay, this.ui, this.coords]) e.toggleAttribute("hidden", !on);
    this.stage.classList.toggle("iface", on);
    this.setStyleCursor(false); // another kind of scheme takes the stage: no bucket left on it
    this.setBlockCursor(false);
    if (on) {
      this.stage.dataset.tool = this.tool ?? "";
      this.barSig = null;
      this.render();
      this.askModeSoon();
    }
  }

  /** A new interface: fixed or flow, asked once the tab is shown (not chosen yet: shown as fixed). */
  askModeSoon() {
    clearTimeout(this.askTimer);
    this.askTimer = setTimeout(() => this.askMode(), 60);
  }

  async askMode() {
    const ds = this.ds;
    if (!ds || !this.visible || this.schema.fixed !== null || this.asking === ds) return;
    // another dialog open: asked as soon as it closes
    if (!document.querySelector("#modal")?.hidden) {
      clearTimeout(this.askTimer);
      this.askTimer = setTimeout(() => this.askMode(), 400);
      return;
    }
    this.asking = ds;
    let choice = null;
    const cards = [
      ["fixed", "window", "Fixed", "A finished screen as tall as the screen: a window form, a dialog, an app view. Rows in % or px fill it."],
      ["flow", "file-earmark-text", "Flow", "A page that scrolls: a web site. Rows in px, each with its own height; the page grows as rows are added."],
    ].map(([v, icon, title, text]) => el("button", {
      type: "button", class: "if-mode", "data-v": v,
      onclick: () => {
        choice = v;
        for (const c of cards) c.classList.toggle("on", c.dataset.v === v);
      },
      ondblclick: () => document.querySelector("#modal .btn.primary")?.click(),
    }, bi(icon, 30), el("strong", {}, title), el("span", {}, text)));
    const ok = await this.hooks.modal({
      title: "Fixed or flow?",
      body: [el("p", { class: "if-mode-q" }, "How does this wireframe behave?"), el("div", { class: "if-modes" }, cards)],
      ok: "Start", cancel: null, wide: true,
      validate: () => (choice ? null : "Pick Fixed or Flow"),
    });
    this.asking = null;
    if (!ok || !this.still(ds) || this.schema.fixed !== null) return;
    setFixed(this.schema, choice === "fixed");
    ds.scrollY = 0;
    this.commit();
    this.openFit();
  }

  setDoc(ds) {
    this.cancelDrag();
    this.preview = null;
    this.over = null;
    this.editing = null;
    this.hover = null;
    this.fed = null;
    this.dataForm = null;
    this.linkErrors = new Map();
    this.linkCache = { files: null, entities: new Map() };
    this.pagesRegion = null;
    this.pageDocs = new Map();
    this.sectionDocs = new Map();
    this.sectionErrors = new Map();
    this.ds = ds;
    this.barSig = null;
    this.shownScreen = null; // the screen of this scheme, not of the one shown before
    if (ds && ds.frame && !findRegion(ds.doc.schema, ds.frame)) ds.frame = "";
    if (ds && !ds.view?.scale) {
      ds.view = { ox: 0, oy: 0, scale: 0.4 };
      this.openFit();
    }
    this.changed();
    this.askModeSoon();
    // the linked forms take their fields from their schemes again (what changed there), the pages are read
    if (ds) {
      this.refreshLinks();
      this.loadPages(true);
    }
  }

  /**
   * The linked forms (all, or those of `ids`) take their fields again from their entity: what was
   * changed in the relational scheme (properties added, gone, renamed, another type) comes in, each
   * field keeps whether it is shown. A scheme that can't be reached (or an entity gone): the fields
   * stay as they were, and the form shows an error at its top.
   */
  async refreshLinks(ids = null) {
    const ds = this.ds;
    if (!ds) return;
    const forms = allContents(this.schema).map((x) => x.content)
      .filter((c) => c.kind === "form" && c.source === "linked" && c.link?.file && (!ids || ids.includes(c.id)));
    if (!forms.length) return;
    let changed = false;
    const byFile = new Map();
    for (const c of forms) {
      let r = byFile.get(c.link.file);
      if (!r) {
        r = await api.get(`/api/entities?file=${encodeURIComponent(c.link.file)}`).catch((e) => ({ error: String(e?.message ?? e) }));
        byFile.set(c.link.file, r);
        if (!r.error) this.linkCache.entities.set(c.link.file, r.entities);
      }
      if (!this.still(ds)) return;
      const cur = findContent(this.schema, c.id)?.content;
      if (!cur?.link) continue;
      if (r.error) {
        this.linkErrors.set(c.id, `Can't read ${cur.link.file}: the fields are the last ones read`);
        continue;
      }
      if (!cur.link.entity) {
        this.linkErrors.delete(c.id);
        continue;
      }
      const ent = r.entities.find((e) => e.id === cur.link.entity);
      if (!ent) {
        this.linkErrors.set(c.id, `The entity is no longer in ${cur.link.file}: the fields are the last ones read`);
        continue;
      }
      this.linkErrors.delete(c.id);
      const fields = fieldsFromEntity(ent, cur.link.fields);
      if (JSON.stringify(fields) !== JSON.stringify(cur.link.fields)) {
        cur.link.fields = fields;
        changed = true;
      }
    }
    if (changed) this.commit();
    else this.hooks.onLive?.(ds);
    this.render();
  }

  changed() {
    this.barSig = null;
    if (this.ds) {
      if (this.editing && !this.item(this.editing.id)) this.editing = null;
      // a style gone (an undo, the AI chat): its tool goes on without it
      if (this.toolStyle && !findStyle(this.schema, this.toolStyle)) this.toolStyle = null;
      if (this.hover && !findRegion(this.schema, this.hover)) this.hover = null;
      if (this.dataForm && !findContent(this.schema, this.dataForm)) this.dataForm = null;
      if (this.pagesRegion && !findRegion(this.schema, this.pagesRegion)?.body) this.pagesRegion = null;
      // the region drilled into is gone (an undo, the AI chat): back to the screen
      if (this.fid && !findRegion(this.schema, this.fid)) {
        this.ds.frame = "";
        this.fit();
      }
    }
    // another screen (an undo, the AI chat; a flow page: another width): all of it in view again
    if (this.ds && this.shownScreen && this.shownScreen !== screenSize(this.schema).join("x")) this.fit();
    this.hooks.onTool?.();
    this.render();
  }

  commit() {
    this.barSig = null;
    this.hooks.onCommit?.(this.ds);
    this.render();
  }

  live() {
    this.barSig = null;
    this.hooks.onLive?.(this.ds);
    this.render();
  }

  // ------------------------------------------------------------ regions

  /** A region or a content, by id: the object (or null). */
  item(id) {
    return findRegion(this.schema, id) ?? findContent(this.schema, id)?.content ?? null;
  }

  /** The border of a region or a content, in px of the screen. */
  boxOf(id) {
    const r = findRegion(this.schema, id);
    if (r) return regionBoxes(this.schema, r).box;
    const c = findContent(this.schema, id)?.content;
    return c ? contentBoxes(this.schema, c).box : null;
  }

  /** A region or a content in edit: handles on its border, the icon in its center moves it. */
  startEdit(id) {
    const r = this.item(id);
    if (!r) return;
    if (this.editing && this.editing.id !== id) this.finishEdit(true);
    if (this.tool) this.setTool(null);
    if (!this.editing) this.editing = { id, orig: structuredClone(r) };
    this.hover = null;
    this.fed = null;
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  /** Ends the edit (each handle released is already a step of undo); without keep, puts it back. */
  finishEdit(keep) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    const r = this.item(ed.id);
    if (r && !keep && JSON.stringify(r) !== JSON.stringify(ed.orig)) {
      Object.assign(r, ed.orig);
      this.commit();
    }
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  /**
   * Deletes a region. One that is not empty (regions inside, or its own columns or rows) asks first:
   * all of it goes.
   */
  async deleteRegion(id) {
    // a content goes at once
    if (findContent(this.schema, id)) {
      if (this.editing?.id === id) this.editing = null;
      if (this.hover === id) this.hover = null;
      if (this.highlight === id) this.highlight = null;
      if (this.dataForm === id) this.dataForm = null;
      removeContent(this.schema, id);
      this.hooks.onTool?.();
      this.commit();
      return;
    }
    const r = findRegion(this.schema, id);
    if (!r) return;
    const inside = allRegions({ regions: r.regions }).length + allContents({ contents: r.contents, regions: r.regions }).length;
    const split = r.columns.length > 1 || r.rows.length > 1;
    if (inside || split) {
      const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
      const what = [
        inside ? (inside === 1 ? "what is inside it" : `the ${inside} regions and contents inside it`) : null,
        split ? `its ${n(r.columns.length, "column", "columns")} and ${n(r.rows.length, "row", "rows")}` : null,
      ].filter(Boolean).join(" and ");
      const ds = this.ds;
      const ok = await this.hooks.confirm(`Delete “${r.name}”?`, `It is not empty: deleting it also deletes ${what}.`, "Delete");
      if (!ok || !this.still(ds) || !findRegion(this.schema, id)) return;
    }
    if (this.editing?.id === id) this.editing = null;
    if (this.hover === id) this.hover = null;
    if (this.highlight === id) this.highlight = null;
    const around = parentIdOf(this.schema, id);
    removeRegion(this.schema, id);
    // the region drilled into was this one, or inside it: back to the one that held it
    const out = this.fid && !findRegion(this.schema, this.fid);
    if (out) this.ds.frame = around;
    this.barSig = null;
    this.hooks.onTool?.();
    this.commit();
    if (out) this.drill(around);
  }

  /** The topmost region or content of the frame shown whose border holds a stage point (the contents are on top). */
  regionAt(p) {
    const [x, y] = this.toScreen(p);
    const list = this.ds ? [...stacked(this.F.node.regions ?? []), ...(this.F.node.contents ?? [])] : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const box = this.boxOf(list[i].id);
      if (box && x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return list[i].id;
    }
    return null;
  }

  setHover(id) {
    if (this.hover === id) return;
    this.hover = id;
    this.render();
  }

  /** Drills down into a region ("": back to the screen): the view zooms on it, the bars split its content. */
  drill(id) {
    if (!this.ds) return;
    if (id && !findRegion(this.schema, id)) return;
    this.cancelDrag();
    if (this.editing) this.finishEdit(true);
    if (this.tool) this.setTool(null);
    this.ds.frame = id || "";
    this.hover = null;
    this.fed = null;
    this.highlight = null;
    this.preview = null;
    this.barSig = null;
    this.fit(true);
    this.hooks.onTool?.();
    this.hooks.onLive?.(); // the legend marks the region drilled into
    this.reportSelection();
  }

  /** One level up: the region around this one, or the screen. */
  drillUp() {
    const path = pathTo(this.schema, this.fid);
    this.drill(path.length > 1 ? path[path.length - 2].id : "");
  }

  /**
   * The palette of a region: its name, color, how it is placed (Flow: on the cells, with a margin;
   * Absolute: anywhere inside its parent, X Y W H) and padding. The canvas shows every change at once
   * (the dialog sits beside it); Cancel puts it back.
   */
  async regionDialog(id) {
    const r0 = findRegion(this.schema, id);
    if (!r0) return;
    const ds = this.ds;
    const orig = structuredClone(r0);
    const cur = () => (this.still(ds) ? findRegion(this.schema, id) : null);
    const apply = (props) => {
      if (!cur()) return;
      try {
        setRegion(this.schema, id, props);
      } catch {
        return; // a value being typed
      }
      this.live();
    };
    const name = el("input", { type: "text", value: r0.name, spellcheck: "false", autocomplete: "off" });
    name.addEventListener("input", () => apply({ name: name.value }));
    const color = colorField({ color: r0.color, used: [...new Set(allRegions(this.schema).map((x) => x.region.color))], onChange: (c) => apply({ color: c }) });
    const num = (v, what, min = 0) => {
      const i = numField({ value: v, min, max: what === "margin" || what === "padding" ? MAX_SPACE : 100000, step: what === "margin" || what === "padding" ? 1 : STEP, width: 64 });
      i.addEventListener("input", () => {
        const n = Number(i.value);
        if (i.value !== "" && Number.isFinite(n) && n >= min) apply({ [what]: n });
      });
      i.addEventListener("keydown", (e) => e.stopPropagation());
      return i;
    };
    const margin = num(r0.margin, "margin");
    const padding = num(r0.padding, "padding");
    const rect = { x: num(0, "x"), y: num(0, "y"), w: num(8, "w", 1), h: num(8, "h", 1) };
    // after a change: the fields show the region as it is, and how far each one can go inside its space
    const sync = () => {
      const r = cur();
      if (!r?.rect) return;
      for (const k of ["x", "y", "w", "h"]) if (document.activeElement !== rect[k]) rect[k].value = String(r.rect[k]);
      const P = frameOf(this.schema, parentIdOf(this.schema, id));
      const q = r.rect;
      rect.x.setRange(0, Math.floor(P.w - q.w));
      rect.y.setRange(0, Math.floor(P.h - q.h));
      rect.w.setRange(Math.min(MIN_PX, P.w), Math.floor(P.w - q.x));
      rect.h.setRange(Math.min(MIN_PX, P.h), Math.floor(P.h - q.y));
    };
    for (const k of ["x", "y", "w", "h"]) {
      rect[k].addEventListener("change", sync);
      rect[k].addEventListener("input", () => setTimeout(sync, 0));
    }
    // margin (flow only) and padding on one row
    const flowRow = el("div", { class: "if-space" }, el("label", { class: "lbl" }, "Margin"), margin.wrap, el("span", { class: "unit" }, "px"));
    const spaces = el("div", { class: "row2 if-spaces if-space-row" }, flowRow,
      el("div", { class: "if-space" }, el("label", { class: "lbl" }, "Padding"), padding.wrap, el("span", { class: "unit" }, "px")));
    const absRow = el("div", { class: "if-rect" },
      ["x", "y", "w", "h"].map((k) => el("label", { class: "if-rect-f" }, el("span", {}, k.toUpperCase()), rect[k].wrap, el("span", { class: "unit" }, "px"))));
    const note = el("div", { class: "where" });
    const pos = el("div", { class: "if-segctl", role: "radiogroup" });
    const showPos = () => {
      const abs = cur()?.position === "absolute";
      flowRow.hidden = abs;
      absRow.hidden = !abs;
      note.textContent = abs
        ? `Anywhere inside ${this.fid ? "the region it is in" : "the screen"}: X, Y from its top left corner (the editor moves it by ${STEP} px; Shift: 1 px) · padding: the room inside the border`
        : "On the cells it covers · margin: the room between the cells and the border · padding: the room inside the border";
      fill(pos, [["flow", "grid-3x2", "Flow", "On the cells of the space it is in"], ["absolute", "pin-angle", "Absolute", "Free position and size, inside the space it is in"]].map(([v, icon, label, title]) =>
        el("button", { type: "button", class: (cur()?.position ?? "flow") === v ? "on" : "", role: "radio", "aria-checked": String((cur()?.position ?? "flow") === v), title, onclick: () => { apply({ position: v }); showPos(); sync(); } }, bi(icon, 13), label)));
    };
    showPos();
    sync();
    // a repeater: how it repeats (a number of items, or the height of an item), never absolute
    let repeatBlock = null;
    let repCount = null;
    let repHeight = null;
    if (r0.repeat) {
      repCount = numField({ value: r0.repeat.count, min: REPEAT_COUNT[0], max: REPEAT_COUNT[1], step: 1, width: 56 });
      repHeight = numField({ value: r0.repeat.height, min: MIN_PX, max: 100000, step: 1, width: 64 }); // any height: steps of 1 px (Shift: 10)
      // typing: the region follows and the line below says how many items; the field itself stays (its focus too)
      repCount.addEventListener("input", () => { if (repCount.value !== "") { apply({ repeat: { count: Number(repCount.value) } }); showInfo(); } });
      repHeight.addEventListener("input", () => { if (repHeight.value !== "") { apply({ repeat: { height: Number(repHeight.value) } }); showInfo(); } });
      const by = el("div", { class: "if-segctl", role: "radiogroup" });
      const field = el("div", { class: "if-inline if-rep-field" });
      const info = el("div", { class: "where" });
      // the items from the pages of a body container of the scheme: then neither count nor height
      const bodies = allRegions(this.schema).map((x) => x.region).filter((x) => x.body);
      const source = el("select", { class: "if-link-sel if-rep-source", title: "One item for each page of a body container (its first text shows the page's label)" },
        el("option", { value: "" }, bodies.length ? "No pages: repetitions or item height" : "No body container in the scheme"),
        bodies.map((x) => el("option", { value: x.id }, `Pages of “${x.name}” (${x.body.pages.length})`)));
      source.value = r0.repeat.source ?? "";
      source.addEventListener("keydown", (e) => e.stopPropagation());
      source.addEventListener("change", () => {
        apply({ repeat: { source: source.value || null } });
        showRep();
      });
      const showRep = () => {
        const r = cur();
        const fed = !!r?.repeat?.source;
        repBox.hidden = fed;
        if (fed) {
          const body = findRegion(this.schema, r.repeat.source)?.body;
          info.textContent = `${r.repeat.count} item${r.repeat.count === 1 ? "" : "s"}: one for each page of “${findRegion(this.schema, r.repeat.source)?.name}”, its first text shows the page's label${body?.pages.length ? "" : " (no pages yet: one item)"}`;
          return;
        }
        const b = r?.repeat?.by ?? "count";
        fill(by, [["count", "list-ol", "Repetitions", "A number of items, sharing the height"], ["height", "arrows-vertical", "Item height", "Items of a height: as many as fit, the last one cut"]].map(([v, icon, label, title]) =>
          el("button", { type: "button", class: b === v ? "on" : "", role: "radio", "aria-checked": String(b === v), title, onclick: () => { apply({ repeat: { by: v } }); showRep(); } }, bi(icon, 13), label)));
        fill(field, b === "height" ? [repHeight.wrap, el("span", { class: "unit" }, "px")] : [repCount.wrap, el("span", { class: "unit" }, "items")]);
        showInfo();
      };
      const showInfo = () => {
        const r = cur();
        if (!r?.repeat) return;
        const q = regionBoxes(this.schema, r);
        const cut = q.items * q.item.h > q.inner.h + 0.5;
        info.textContent = r.repeat.by === "height"
          ? `${q.items} item${q.items === 1 ? "" : "s"} of ${Math.round(q.item.h)} px fit${cut ? ", the last one cut" : ""}`
          : `${q.items} item${q.items === 1 ? "" : "s"} of ${Math.round(q.item.h)} px each`;
      };
      const repBox = el("div", { class: "if-rep" }, by, field);
      showRep();
      repeatBlock = [el("label", { class: "lbl if-gap" }, "Repeat ", el("span", { class: "muted" }, "· vertically")), source, repBox, info];
    }
    // a body container: no contents of its own but pages (other wireframes); only an empty
    // region can become one; Pages closes the dialog (keeping its changes) and lists them
    let goPages = false;
    const empty = !(r0.regions ?? []).length && !(r0.contents ?? []).length;
    const bodyIn = el("input", { type: "checkbox", checked: !!r0.body, disabled: !!r0.repeat || (!r0.body && !empty) });
    const pagesBtn = el("button", {
      type: "button", class: "btn if-pages-btn", title: "Its pages, in the right column",
      onclick: () => {
        goPages = true;
        document.querySelector("#modal .btn.primary")?.click();
      },
    }, bi("files", 13), " Pages");
    const bodyNote = el("div", { class: "where" });
    const showBody = () => {
      const on = !!cur()?.body;
      // Pages only for a body container already saved (not one just turned on in this dialog)
      pagesBtn.hidden = !(on && orig.body);
      bodyNote.textContent = r0.repeat ? "A repeater can't be a body container"
        : !on && !empty ? "Only an empty region can be a body container"
          : on && !orig.body ? "It holds no contents: save, then its Pages button links the pages (other wireframes)"
            : on ? "It holds no contents: its pages (other wireframes) go in it · off: its pages are lost" : "On: it holds pages (other wireframes), no contents";
    };
    bodyIn.addEventListener("change", () => {
      apply({ body: bodyIn.checked });
      showBody();
    });
    showBody();
    const bodyBlock = [
      el("div", { class: "if-body-row" }, el("label", { class: "check toggle" }, bodyIn, el("span", { class: "sw-ui" }), "Body Container"), pagesBtn),
      bodyNote,
    ];
    const ok = await this.hooks.modal({
      title: `${r0.repeat ? "Repeater" : "Region"} ${r0.id}`,
      wide: true, // margin and padding on one row
      side: true,
      body: [
        el("label", { class: "lbl" }, "Name"), name,
        el("label", { class: "lbl if-gap" }, "Color"), color.root,
        r0.repeat ? repeatBlock : [el("label", { class: "lbl if-gap" }, "Position"), pos],
        absRow,
        spaces,
        note,
        // a repeater can't be a body container: no flag for it
        r0.repeat ? null : bodyBlock,
      ],
      ok: "Save",
      focus: name,
      select: true,
      validate: () => {
        const abs = cur()?.position === "absolute";
        const list = [[padding, "Padding", 0], ...(abs ? [[rect.x, "X", 0], [rect.y, "Y", 0], [rect.w, "W", 1], [rect.h, "H", 1]] : [[margin, "Margin", 0]]),
          ...(cur()?.repeat && !cur().repeat.source ? (cur().repeat.by === "height" ? [[repHeight, "Item height", MIN_PX]] : [[repCount, "Repetitions", 1]]) : [])];
        for (const [i, n, min] of list) {
          const v = Number(i.value);
          if (i.value === "" || !Number.isFinite(v) || v < min) return `${n}: a number of px, ${min} or more`;
        }
        return null;
      },
    });
    const r = cur();
    if (!r) return;
    if (!ok) {
      // back as it was (every key: an absolute region had a rect a flow one has not)
      for (const k of Object.keys(r)) if (!(k in orig)) delete r[k];
      Object.assign(r, orig);
      refit(this.schema);
      this.live();
      return;
    }
    const props = { name: name.value, color: color.get(), padding: Number(padding.value) };
    if (r.position === "absolute") Object.assign(props, { x: Number(rect.x.value), y: Number(rect.y.value), w: Number(rect.w.value), h: Number(rect.h.value) });
    else props.margin = Number(margin.value);
    setRegion(this.schema, id, props);
    if (JSON.stringify(r) !== JSON.stringify(orig)) this.commit();
    else this.render();
    if (!r.body && this.pagesRegion === id) this.closePages();
    if (goPages && r.body) this.openPages(id);
    this.loadPages();
  }

  // ------------------------------------------------------------ body containers

  /**
   * The body containers: the page in preview drawn inside (read only: laid out in the container's
   * content, as its screen), or a hint; a page whose scheme can't be read: an error over all of it.
   */
  drawBodies(ctx, v) {
    for (const { region: r } of allRegions(this.schema)) {
      if (!r.body) continue;
      const { inner } = regionBoxes(this.schema, r);
      const X = v.ox + inner.x * v.scale;
      const Y = v.oy + inner.y * v.scale;
      const W = inner.w * v.scale;
      const H = inner.h * v.scale;
      if (W < 2 || H < 2) continue;
      const page = previewPage(r);
      const got = page ? this.pageDocs.get(page.file)?.doc : null;
      ctx.save();
      ctx.beginPath();
      ctx.rect(X, Y, W, H);
      ctx.clip();
      if (got) {
        const sub = structuredClone(got.schema);
        sub.viewport = [Math.max(1, inner.w), Math.max(1, inner.h)];
        refit(sub);
        const view = { ox: X, oy: Y, scale: v.scale };
        drawRegions(ctx, sub, view);
        drawContents(ctx, sub, view);
        drawRepeats(ctx, sub, view);
      } else {
        ctx.fillStyle = rgba(r.color, 0.08);
        ctx.fillRect(X, Y, W, H);
        ctx.font = `600 12px ${FONT}`;
        ctx.fillStyle = rgba(r.color, 0.95);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const n = r.body.pages.length;
        ctx.fillText(n ? (page ? "Loading the preview…" : `Body container · ${n} ${n === 1 ? "page" : "pages"} · no preview`) : "Body container · no pages yet", X + W / 2, Y + H / 2);
      }
      ctx.restore();
      // the page shown: its label and file, at the top left of the container
      if (got) {
        const tag = `Preview · ${page.label} · ${page.file}`;
        ctx.font = `600 11px ${FONT}`;
        const tw = ctx.measureText(tag).width + 14;
        ctx.fillStyle = rgba(r.color, 0.92);
        ctx.fillRect(X, Y, Math.min(tw, W), 20);
        ctx.fillStyle = contrast(r.color);
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(tag, X + 7, Y + 10);
      }
      // a page whose scheme can't be read: an error over the whole container
      const missing = r.body.pages.filter((p) => this.pageDocs.get(p.file)?.error);
      if (missing.length) {
        ctx.fillStyle = "rgba(60,10,10,.72)";
        ctx.fillRect(X, Y, W, H);
        ctx.font = `600 13px ${FONT}`;
        ctx.fillStyle = "#ff8a7e";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const msg = `⚠ ${missing.length === 1 ? "A page can't be read" : `${missing.length} pages can't be read`}: ${missing.map((p) => p.file).join(", ")}`;
        ctx.save();
        ctx.beginPath();
        ctx.rect(X, Y, W, H);
        ctx.clip();
        ctx.fillText(msg, X + W / 2, Y + H / 2);
        ctx.restore();
      }
    }
    ctx.textAlign = "left";
  }

  /** The innermost repeater fed by a body container under a stage point, in the frame shown (null when none);
   *  at any depth: the hover only knows the regions of the frame shown. */
  fedAt(p) {
    const s = this.schema;
    if (!this.ds || !p) return null;
    const [x, y] = this.toScreen(p);
    const shown = (id) => {
      if (!this.ds.frame) return true;
      for (let rid = id; rid; rid = parentIdOf(s, rid)) if (rid === this.ds.frame) return true;
      return false;
    };
    let found = null;
    for (const { region: r } of allRegions(s)) {
      if (!r.repeat?.source || !findRegion(s, r.repeat.source)?.body || !shown(r.id)) continue;
      const b = regionBoxes(s, r).box;
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) found = r;
    }
    return found;
  }

  setFed(id) {
    if (this.fed === id) return;
    this.fed = id;
    this.render();
  }

  /** A body container shows its page k (from 0) in preview. */
  previewPageOf(bodyId, k) {
    const r = findRegion(this.schema, bodyId);
    if (!r?.body?.pages[k] || r.body.pages[k].preview) return;
    setRegion(this.schema, bodyId, { preview: k + 1 });
    this.commit();
    this.loadPages();
  }

  /** The pages of a body container in the right column (the Tree tab shows them until closed). */
  openPages(id) {
    if (!findRegion(this.schema, id)?.body) return;
    this.dataForm = null;
    this.pagesRegion = id;
    this.hover = null;
    this.fed = null;
    this.linkCache.files = null;
    this.hooks.showPane?.("legend");
    this.hooks.onLive?.(this.ds);
    this.render();
  }

  closePages() {
    if (!this.pagesRegion) return;
    this.pagesRegion = null;
    this.hooks.onLive?.(this.ds);
    this.render();
  }

  /**
   * The schemes of the pages of every body container, read from the server (`force`: all of them
   * again): the one in preview is drawn in its container; one that can't be read is an error over it.
   */
  async loadPages(force = false) {
    const ds = this.ds;
    if (!ds) return;
    // the section rows are read with the pages (every 5 s, and when the tab opens)
    this.loadSections(force);
    const files = [...new Set(allRegions(this.schema).flatMap((x) => (x.region.body?.pages ?? []).map((p) => p.file)))];
    const todo = files.filter((f) => force || !this.pageDocs.has(f));
    if (!todo.length) return;
    let changed = false;
    for (const f of todo) {
      const r = await api.get(`/api/scheme?file=${encodeURIComponent(f)}`).catch((e) => ({ error: String(e?.message ?? e) }));
      if (!this.still(ds)) return;
      const v = r.error || r.doc?.type !== "interface" ? { error: r.error ?? `${f} is not a wireframe` } : { doc: r.doc };
      if (JSON.stringify(v) !== JSON.stringify(this.pageDocs.get(f))) changed = true;
      this.pageDocs.set(f, v);
    }
    if (changed) {
      this.hooks.onLive?.(ds);
      this.render();
    }
  }

  /**
   * The section rows of a flow page: their schemes read from the server (`force`: all of them again),
   * then each row takes the height of its scheme. A new height is a change of the page (to save) but
   * not an undo step; a section that can't be read, or makes a cycle, keeps its height and shows why.
   */
  async loadSections(force = false) {
    const ds = this.ds;
    if (!ds || !isFlow(this.schema)) return;
    if (!sectionFiles(this.schema).length && !this.sectionErrors.size) return;
    await fetchSections(this.schema, this.sectionDocs, force);
    if (!this.still(ds)) return;
    const { changed, errors } = resolveSections(this.schema, readFrom(this.sectionDocs), this.hooks.ownPath?.(ds) ?? null);
    const same = JSON.stringify([...errors]) === JSON.stringify([...this.sectionErrors]);
    this.sectionErrors = errors;
    if (changed) this.live();
    else if (!same || force) this.render();
  }

  /**
   * The dialog of a content: its name (the legend), its margin and, for a text, what it says (with
   * buttons that add lorem ipsum), its size and its alignment. The canvas shows every change at once
   * (the dialog sits beside it); Cancel puts it back.
   */
  async contentDialog(id) {
    const c0 = findContent(this.schema, id)?.content;
    if (!c0) return;
    const ds = this.ds;
    // all of the scheme: a style made here, or changed (with its other texts), goes back with Cancel
    const before = structuredClone(this.schema);
    const cur = () => (this.still(ds) ? findContent(this.schema, id)?.content : null);
    const apply = (props) => {
      if (!cur()) return;
      try {
        setContent(this.schema, id, props);
      } catch {
        return; // a value being typed
      }
      this.live();
    };
    const name = el("input", { type: "text", value: c0.name, spellcheck: "false", autocomplete: "off" });
    name.addEventListener("input", () => apply({ name: name.value }));
    const margin = numField({ value: c0.margin, min: 0, max: MAX_SPACE, step: 1, width: 64 });
    margin.addEventListener("input", () => { if (margin.value !== "") apply({ margin: Number(margin.value) }); });
    const body = [el("label", { class: "lbl" }, "Name ", el("span", { class: "muted" }, "· in the legend")), name];
    let area = null;
    let size = null;
    let formNums = null;
    if (c0.kind === "text") {
      area = el("textarea", { class: "if-text", rows: "6", spellcheck: "true" });
      area.value = c0.text;
      area.addEventListener("input", () => apply({ text: area.value }));
      area.addEventListener("keydown", (e) => e.stopPropagation());
      // lorem ipsum, added at the end: one sentence goes on the same line; three or ten are a paragraph
      // of their own, after an empty line (two line breaks)
      let next = 0;
      const lorem = (n) => {
        const add = Array.from({ length: n }, () => LOREM[next++ % LOREM.length]).join(" ");
        const t = area.value.replace(/[ \t]+$/, "");
        const sep = !t.trim() ? "" : n > 1 ? (t.endsWith("\n\n") ? "" : t.endsWith("\n") ? "\n" : "\n\n") : /\s$/.test(t) ? "" : " ";
        area.value = `${t.trim() ? t : ""}${sep}${add}`;
        apply({ text: area.value });
        area.focus();
      };
      const loremBtn = (n) => el("button", { type: "button", class: "btn if-lorem", title: `Add ${n === 1 ? "one sentence" : `${n} sentences`} of lorem ipsum`, onclick: () => lorem(n) }, `+${n}`);
      size = textSizeField(c0, {
        onSize: (v, u) => apply({ size: v, unit: u }),
        onUnit: (u) => {
          apply({ unit: u });
          return cur()?.size ?? c0.size;
        },
      });
      const seg = (key, values, icons, titles) => {
        const box = el("div", { class: "if-segctl" });
        const draw = () => fill(box, values.map((v, i) => el("button", {
          type: "button", class: cur()?.[key] === v ? "on" : "", title: titles[i], "aria-pressed": String(cur()?.[key] === v),
          onclick: () => { apply({ [key]: v }); draw(); },
        }, bi(icons[i], 14))));
        draw();
        return box;
      };
      // the style: saved from this text (a name asked here), or the one it is linked to
      const styleBox = el("div", { class: "if-style" });
      const drawStyle = (asking = false) => {
        const c = cur();
        const st = c?.style ? findStyle(this.schema, c.style) : null;
        if (st) {
          const n = styled(this.schema, st.id).length;
          return fill(styleBox,
            el("div", { class: "if-style-chip" }, bi("bookmark-fill", 13), el("span", {}, "Style: ", el("strong", {}, st.name)),
              el("span", { class: "muted" }, n > 1 ? ` · ${n} texts` : " · only this text"),
              el("button", { type: "button", class: "btn if-style-act", title: "Unlink this text from the style (it keeps its size and alignment)", onclick: () => { apply({ style: null }); drawStyle(); } }, bi("link-45deg", 13), "Detach")),
            el("div", { class: "where" }, "Size and alignment are the style's: changing them here changes every text with this style"));
        }
        if (!asking) {
          return fill(styleBox, el("button", { type: "button", class: "btn if-style-act", title: "Save the size and alignment of this text as a style, with a name", onclick: () => drawStyle(true) }, bi("bookmark-plus", 13), "Save as style"));
        }
        const input = el("input", { type: "text", placeholder: "Style name (e.g. Heading)", spellcheck: "false", autocomplete: "off", "data-own-enter": "" });
        const create = () => {
          const v = input.value.trim();
          if (!v) return input.focus();
          if (!cur()) return;
          addStyle(this.schema, { name: v, from: id });
          this.live();
          drawStyle();
        };
        input.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            create();
          } else if (e.key === "Escape") {
            e.preventDefault();
            drawStyle();
          }
        });
        fill(styleBox, el("div", { class: "if-style-ask" }, bi("bookmark-plus", 13), input,
          el("button", { type: "button", class: "btn primary", onclick: create }, "Create"),
          el("button", { type: "button", class: "btn", onclick: () => drawStyle() }, "Cancel")));
        input.focus();
      };
      drawStyle();
      body.push(
        el("label", { class: "lbl if-gap" }, "Text ", el("span", { class: "muted" }, "· on the canvas")),
        el("div", { class: "if-textrow" }, area, el("div", { class: "if-lorems", title: "Lorem ipsum" }, loremBtn(1), loremBtn(3), loremBtn(10))),
        // the two alignments on a row, then size and margin on a row, the style last
        el("div", { class: "if-textopts if-grid2" },
          el("div", {}, el("label", { class: "lbl" }, "Horizontal"), seg("align", ALIGNS, ["text-left", "text-center", "text-right", "justify"], ["Left", "Center", "Right", "Justified"])),
          el("div", {}, el("label", { class: "lbl" }, "Vertical"), seg("valign", VALIGNS, ["align-top", "align-middle", "align-bottom"], ["Top", "Middle", "Bottom"])),
          el("div", {}, el("label", { class: "lbl" }, "Size"), size.root),
          el("div", {}, el("label", { class: "lbl" }, "Margin"), el("div", { class: "if-inline" }, margin.wrap, el("span", { class: "unit" }, "px")))),
        el("div", { class: "where" }, "It fills its cells less the margin"),
        styleBox,
      );
    } else if (c0.kind === "form") {
      // a form: color, how many fields a row, the room between them, where the labels go
      const color = colorField({ color: c0.color, used: [...new Set([...REGION_COLORS, ...allContents(this.schema).map((x) => x.content.color).filter(Boolean)])], onChange: (col) => apply({ color: col }) });
      const num = (key, v, min, max) => {
        const i = numField({ value: v, min, max, step: 1, width: 56 });
        i.addEventListener("input", () => { if (i.value !== "") apply({ [key]: Number(i.value) }); });
        i.addEventListener("keydown", (e) => e.stopPropagation());
        return i;
      };
      const cols = num("columns", c0.columns, FORM_COLUMNS[0], FORM_COLUMNS[1]);
      const gapX = num("gapX", c0.gapX, 0, MAX_SPACE);
      const gapY = num("gapY", c0.gapY, 0, MAX_SPACE);
      const label = el("div", { class: "if-segctl", role: "radiogroup" });
      const drawLabel = () => fill(label, FORM_LABELS.map((v) => el("button", {
        type: "button", class: cur()?.label === v ? "on" : "", role: "radio", "aria-checked": String(cur()?.label === v),
        title: v === "left" ? "The label on the left of its field" : "The label above its field",
        onclick: () => { apply({ label: v }); drawLabel(); },
      }, bi(v === "left" ? "layout-sidebar-inset" : "layout-text-window", 13), v === "left" ? "Left" : "Top")));
      drawLabel();
      formNums = [[cols, "Columns", FORM_COLUMNS[0]], [gapX, "Horizontal spacing", 0], [gapY, "Vertical spacing", 0]];
      // one grid, two columns: columns | labels, horizontal | vertical spacing, margin
      const cell = (label, ...control) => el("div", { class: "if-fcell" }, el("label", { class: "lbl" }, label), el("div", { class: "if-inline" }, control));
      body.push(
        el("label", { class: "lbl if-gap" }, "Color"), color.root,
        el("div", { class: "if-fgrid" },
          cell("Columns", cols.wrap),
          cell("Labels", label),
          cell("Horizontal spacing", gapX.wrap, el("span", { class: "unit" }, "px")),
          cell("Vertical spacing", gapY.wrap, el("span", { class: "unit" }, "px")),
          cell("Margin", margin.wrap, el("span", { class: "unit" }, "px"))),
        el("div", { class: "where" }, "Spacing: the room between the fields · its fields: Data"),
      );
    } else {
      // a media: an image or a video, for now only told by its icon
      const type = el("div", { class: "if-segctl", role: "radiogroup" });
      const drawType = () => fill(type, MEDIA_TYPES.map((v) => el("button", {
        type: "button", class: cur()?.media === v ? "on" : "", role: "radio", "aria-checked": String(cur()?.media === v),
        title: v === "video" ? "A video (only its icon, for now)" : "An image (only its icon, for now)",
        onclick: () => { apply({ media: v }); drawType(); },
      }, bi(MEDIA_ICONS[v], 13), v === "video" ? "Video" : "Image")));
      drawType();
      body.push(
        el("label", { class: "lbl if-gap" }, "Type ", el("span", { class: "muted" }, "· only its icon on the canvas")), type,
        el("div", { class: "row2 if-spaces" }, el("label", { class: "lbl" }, "Margin"), margin.wrap, el("span", { class: "unit" }, "px")),
        el("div", { class: "where" }, "It fills its cells less the margin · for now a placeholder"),
      );
    }
    const ok = await this.hooks.modal({
      title: `${CONTENT_NAMES[c0.kind]} ${c0.id}`,
      side: true,
      wide: c0.kind === "text" || c0.kind === "form",
      body,
      ok: "Save",
      // a form: Data closes the dialog (keeping its changes) and shows its fields in the right column
      extra: c0.kind === "form" ? [{ label: "Data", icon: "database", value: "data", title: "Its fields, in the right column" }] : [],
      focus: area ?? name,
      select: !area,
      validate: () => {
        const v = Number(margin.value);
        if (margin.value === "" || !Number.isFinite(v) || v < 0) return "Margin: a number of px, 0 or more";
        for (const [i, n, min] of formNums ?? []) {
          const x = Number(i.value);
          if (i.value === "" || !Number.isFinite(x) || x < min) return `${n}: ${min} or more`;
        }
        return size ? size.problem() : null;
      },
    });
    const c = cur();
    if (!c) return;
    if (!ok) {
      this.ds.doc.schema = before;
      this.live();
      return;
    }
    const props = { name: name.value, margin: Number(margin.value) };
    if (area) Object.assign(props, { text: area.value, ...size.read() });
    setContent(this.schema, id, props);
    if (JSON.stringify(this.schema) !== JSON.stringify(before)) this.commit();
    else this.render();
    if (ok === "data") this.openData(id);
  }

  /** The fields of a form in the right column (the Tree tab shows them until closed). */
  openData(id) {
    if (!findContent(this.schema, id)) return;
    this.pagesRegion = null;
    this.dataForm = id;
    this.hover = null;
    this.fed = null;
    this.linkCache = { files: null, entities: new Map() };
    this.hooks.showPane?.("legend");
    this.hooks.onLive?.(this.ds);
    this.render();
  }

  /** Back to the tree of the layout. */
  closeData() {
    if (!this.dataForm) return;
    this.dataForm = null;
    this.hooks.onLive?.(this.ds);
    this.render();
  }

  /**
   * The dialog of a style: its name, size and alignment. Every text with the style follows each
   * change at once on the canvas (the dialog sits beside it); Cancel puts all back.
   */
  async styleDialog(id) {
    const st0 = findStyle(this.schema, id);
    if (!st0) return;
    const ds = this.ds;
    const before = structuredClone(this.schema);
    const cur = () => (this.still(ds) ? findStyle(this.schema, id) : null);
    const apply = (props) => {
      if (!cur()) return;
      try {
        setStyle(this.schema, id, props);
      } catch {
        return; // a value being typed
      }
      this.live();
    };
    const name = el("input", { type: "text", value: st0.name, spellcheck: "false", autocomplete: "off" });
    name.addEventListener("input", () => apply({ name: name.value }));
    const size = textSizeField(st0, {
      onSize: (v, u) => apply({ size: v, unit: u }),
      onUnit: (u) => {
        apply({ unit: u });
        return cur()?.size ?? st0.size;
      },
    });
    const seg = (key, values, icons, titles) => {
      const box = el("div", { class: "if-segctl" });
      const draw = () => fill(box, values.map((v, i) => el("button", {
        type: "button", class: cur()?.[key] === v ? "on" : "", title: titles[i], "aria-pressed": String(cur()?.[key] === v),
        onclick: () => { apply({ [key]: v }); draw(); },
      }, bi(icons[i], 14))));
      draw();
      return box;
    };
    const n = styled(this.schema, id).length;
    // the texts of the style light up while the dialog is open
    this.highlightStyle = id;
    this.render();
    const ok = await this.hooks.modal({
      title: `Style ${st0.id}`,
      side: true,
      wide: true,
      body: [
        el("label", { class: "lbl" }, "Name"), name,
        el("div", { class: "if-textopts if-grid2" },
          el("div", {}, el("label", { class: "lbl" }, "Horizontal"), seg("align", ALIGNS, ["text-left", "text-center", "text-right", "justify"], ["Left", "Center", "Right", "Justified"])),
          el("div", {}, el("label", { class: "lbl" }, "Vertical"), seg("valign", VALIGNS, ["align-top", "align-middle", "align-bottom"], ["Top", "Middle", "Bottom"])),
          el("div", {}, el("label", { class: "lbl" }, "Size"), size.root)),
        el("div", { class: "where" }, n ? `Every change goes to the ${n === 1 ? "text" : `${n} texts`} with this style` : "No text has this style yet"),
      ],
      ok: "Save",
      focus: name,
      select: true,
      validate: () => size.problem(),
    });
    if (this.highlightStyle === id) this.highlightStyle = null;
    if (!this.still(ds)) return;
    if (!ok) {
      this.ds.doc.schema = before;
      this.live();
      return;
    }
    if (cur()) setStyle(this.schema, id, { name: name.value, ...size.read() });
    if (JSON.stringify(this.schema) !== JSON.stringify(before)) this.commit();
    else this.render();
  }

  /** Flow ↔ absolute, from the region's buttons: an absolute one starts where the region is. */
  togglePosition(id) {
    const r = findRegion(this.schema, id);
    if (!r || r.repeat) return; // a repeater is always flow
    try {
      setRegion(this.schema, id, { position: r.position === "absolute" ? "flow" : "absolute" });
    } catch (err) {
      return toast(err.message, true); // back on cells that are a section row's
    }
    this.commit();
  }

  reportSelection() {
    clearTimeout(this.selTimer);
    this.selTimer = setTimeout(() => {
      if (this.ds) this.hooks.onSelection?.(this.ds, { tool: this.tool ?? undefined, editing: this.editing?.id, value: this.fid ? `dentro ${this.fid}` : undefined });
    }, 300);
  }

  /** After a dialog: is the same document still shown? */
  still(ds) {
    return !!ds && this.ds === ds;
  }

  // ------------------------------------------------------------ view

  /** The zooms of the drop-up on the zoom value (100%: the screen at its real size). */
  zoomPresets() {
    return zoomPresets();
  }

  /** The zoom: 1 = the screen at its real size. */
  zoomScale() {
    return this.ds?.view?.scale ?? 1;
  }

  /** A zoom, around the center of the canvas, smoothly. */
  zoomTo(scale) {
    if (!this.ds) return;
    const r = this.stage.getBoundingClientRect();
    const v = this.ds.view;
    const k = clamp(scale, MIN_SCALE, MAX_SCALE);
    // the point in the middle of the canvas (right of and below the bars) stays where it is
    const cx = BAR + (r.width - BAR) / 2;
    const cy = BAR + (r.height - BAR) / 2;
    const wx = (cx - v.ox) / v.scale;
    const wy = (cy - v.oy) / v.scale;
    const from = { ...v };
    const to = { scale: k, ox: cx - wx * k, oy: cy - wy * k };
    cancelAnimationFrame(this.anim);
    const t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / 220);
      const e = 1 - (1 - p) ** 3;
      v.scale = from.scale * (to.scale / from.scale) ** e;
      v.ox = from.ox + (to.ox - from.ox) * e;
      v.oy = from.oy + (to.oy - from.oy) * e;
      this.barSig = null;
      this.draw();
      if (p < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  zoomLabel() {
    return `${Math.round((this.ds?.view?.scale ?? 1) * 100)}%`;
  }

  /**
   * The whole screen (a flow page: all the page) in view, between the bars and the toolbars; drilled
   * into a region, the region's border takes 80% of the canvas. `animate`: the view moves there smoothly.
   * `axis` "x" or "y": only the width or only the height fits; across, what is in the middle of the
   * canvas stays there (or, if it all fits that way too, it is centered). `top`: a page taller than the
   * canvas shows its top.
   */
  fit(animate = false, axis = null, { top = false } = {}) {
    if (!this.ds) return;
    const r = this.stage.getBoundingClientRect();
    const v = this.ds.view;
    // what fits (px of the screen) and the room for it on the canvas: its left, top, width and height
    let box, area;
    if (this.fid) {
      box = regionBoxes(this.schema, findRegion(this.schema, this.fid)).box;
      const aw = Math.max(100, r.width - BAR);
      const ah = Math.max(100, r.height - BAR);
      area = { x: BAR + aw * 0.1, y: BAR + ah * 0.1, w: aw * 0.8, h: ah * 0.8 };
    } else {
      const [W, H] = pageSize(this.schema);
      box = { x: 0, y: 0, w: W, h: H };
      // (the height it is scaled to leaves a little more room than the one it is centered in)
      area = { x: BAR + 40, y: BAR + 56, w: Math.max(100, r.width - BAR - 80), h: Math.max(100, r.height - BAR - 56 - 60), fh: Math.max(100, r.height - BAR - 130) };
    }
    const kx = area.w / Math.max(1, box.w);
    const ky = (area.fh ?? area.h) / Math.max(1, box.h);
    const scale = clamp(axis === "x" ? kx : axis === "y" ? ky : Math.min(kx, ky), MIN_SCALE, MAX_SCALE);
    // along each axis: centered in its room when it fits (or when that axis is the one fitted),
    // otherwise the point in the middle of the canvas stays where it is
    const place = (a) => {
      const [p, len, o, room0, room] = a === "x" ? [box.x, box.w, v.ox, area.x, area.w] : [box.y, box.h, v.oy, area.y, area.h];
      if (top && a === "y" && len * scale > room) return Math.round(room0 - p * scale);
      if (!axis || axis === a || len * scale <= room || !v.scale) return Math.round(room0 + (room - len * scale) / 2 - p * scale);
      const mid = BAR + ((a === "x" ? r.width : r.height) - BAR) / 2;
      return Math.round(mid - ((mid - o) / v.scale) * scale);
    };
    const to = { scale, ox: place("x"), oy: place("y") };
    cancelAnimationFrame(this.anim);
    if (!animate || !v.scale) {
      Object.assign(v, to);
      this.render();
      return;
    }
    // zoom in screen space: the scale moves geometrically, the origin along with it
    const from = { ...v };
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 320);
      const e = 1 - (1 - t) ** 3;
      v.scale = from.scale * (to.scale / from.scale) ** e;
      v.ox = from.ox + (to.ox - from.ox) * e;
      v.oy = from.oy + (to.oy - from.oy) * e;
      this.barSig = null;
      this.draw();
      if (t < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  /**
   * The view of a scheme just opened: a flow page fits its width only, its top in view (scrolled like
   * a site); a fixed screen, or a region drilled into, all of it.
   */
  openFit() {
    if (this.ds && isFlow(this.schema) && !this.fid) this.fit(false, "x", { top: true });
    else this.fit();
  }

  /** Only the height ("y") or only the width ("x") of the screen, or of the region drilled into, fits the canvas. */
  fitAxis(axis) {
    this.fit(true, axis);
  }

  zoomAt(sx, sy, scale) {
    const v = this.ds.view;
    const k = clamp(scale, MIN_SCALE, MAX_SCALE);
    if (Math.abs(k - v.scale) < 1e-4) return;
    const wx = (sx - v.ox) / v.scale;
    const wy = (sy - v.oy) / v.scale;
    v.scale = k;
    v.ox = sx - wx * k;
    v.oy = sy - wy * k;
    this.render();
  }

  zoomBy(f) {
    if (!this.ds) return;
    const r = this.stage.getBoundingClientRect();
    this.zoomAt(r.width / 2, r.height / 2, this.ds.view.scale * f);
  }

  onWheel(e) {
    if (!this.ds || !this.visible) return;
    if (e.target !== this.canvas && !this.top.contains(e.target) && !this.left.contains(e.target)) return;
    e.preventDefault();
    const [sx, sy] = this.local(e);
    this.zoomAt(sx, sy, this.ds.view.scale * Math.exp(-e.deltaY * 0.0015));
  }

  local(e) {
    const r = this.stage.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  /** A stage point in px of the screen. */
  toScreen([sx, sy]) {
    const v = this.ds.view;
    return [(sx - v.ox) / v.scale, (sy - v.oy) / v.scale];
  }

  /** The position along an axis of a stage point, from the edge of the frame shown (px of the screen). */
  along(axis, p) {
    const q = this.toScreen(p);
    const F = this.F;
    return axis === "rows" ? q[1] - F.y : q[0] - F.x;
  }

  // ------------------------------------------------------------ hint, keyboard

  /** The bar at the bottom: the contents to put on the screen. */
  toolButtons(toolButton) {
    return [
      toolButton("region", "Region: drag over the screen, it takes every cell it touches (R)", bi("bounding-box-circles", 17), () => this.setTool(this.tool === "region" ? null : "region")),
      toolButton("repeater", "Repeater: drag over the cells like a region; its content repeats vertically (P)", bi("view-stacked", 17), () => this.setTool(this.tool === "repeater" ? null : "repeater")),
      toolButton("media", "Media (an image or a video): drag over the cells it fills (M)", bi("image", 17), () => this.setTool(this.tool === "media" ? null : "media")),
      toolButton("text", "Text: drag over the cells it fills (T)", bi("fonts", 19), () => this.setTool(this.tool === "text" ? null : "text")),
      toolButton("form", "Form: drag over the cells it fills; its fields in the right column (O)", bi("ui-checks-grid", 17), () => this.setTool(this.tool === "form" ? null : "form")),
    ];
  }

  /**
   * The tool of the bottom bar ("region", "repeater", "media", "text"), or none. `style`: a style of that kind of
   * content (from the Styles tab): new contents get it, and a click on one of that kind gives it.
   */
  setTool(tool, style) {
    if (this.editing) this.finishEdit(true);
    this.tool = ["region", "repeater", "media", "text", "form"].includes(tool) ? tool : null;
    const st = style ? findStyle(this.schema, style) : null;
    this.toolStyle = st && st.kind === this.tool ? st.id : null;
    this.setStyleCursor(false);
    this.setBlockCursor(false);
    this.stage.dataset.tool = this.tool ?? "";
    this.hover = null;
    this.fed = null;
    this.hooks.onTool?.();
    this.render();
    this.reportSelection();
  }

  hintText() {
    if (!this.ds) return null;
    if (this.drag?.type === "region-new") return `Drag over the cells · on release the ${this.drag.kind} takes every cell it touches · right click: cancel`;
    if (this.drag?.type === "region-edit") {
      return findRegion(this.schema, this.drag.id)?.position === "absolute"
        ? `Steps of ${STEP} px (Shift: 1 px), always inside ${this.fid ? "the region" : "the screen"} · right click: cancel`
        : "On release the region fits the cells it touches · right click: cancel";
    }
    if (this.drag?.type === "divider" && this.drag.moved) {
      return this.drag.flow ? "Drag: the height of the row above (10 px; Shift: free), the page follows · right click: cancel" : "Drag: the two sizes change (whole % or 10 px; Shift: free) · right click: cancel";
    }
    if (this.drag?.type === "scroll") return "Drag along the page: the part seen at once on the screen";
    if (this.over === "edge") return "Drag the edge: the height of the row above · click its size to type it · + below: a new row";
    if (this.over === "divider") return "Drag the divider to move it · click it to set the sizes";
    if (this.over === "bar") return "Click to cut here in two (whole % or 10 px; Shift: free)";
    if (this.editing) {
      return findRegion(this.schema, this.editing.id)?.position === "absolute"
        ? `Drag the handles or the center: steps of ${STEP} px (Shift: 1 px) · Enter or right click: done · Delete removes it`
        : "Drag the handles or the center: the region fits the cells it touches · Enter or right click: done · Delete removes it";
    }
    if (this.tool && this.toolStyle) {
      const st = findStyle(this.schema, this.toolStyle);
      return `Style “${st?.name}”: drag over the cells for a new ${this.tool} with it, or click a ${this.tool} to give it the style · hold Ctrl for more · right click: done`;
    }
    if (this.tool) return `Drag over ${this.fid ? "the region" : "the screen"}: the ${this.tool} takes every cell it touches · hold Ctrl to place more · right click: done`;
    const node = this.F.node;
    if (this.fid) {
      const name = findRegion(this.schema, this.fid)?.name;
      if (node.columns.length === 1 && node.rows.length === 1) return `Inside “${name}”: the bars split it into columns and rows · right click: up · Esc: the screen`;
      return `Inside “${name}” · right click: one level up · Esc: back to the screen`;
    }
    if (node.columns.length === 1 && node.rows.length === 1) return "Click the top bar to split the screen into columns, the left bar to split it into rows";
    return null;
  }

  onKey(e) {
    if (!this.ds) return false;
    if (e.key === "Escape") {
      // nothing else to stop: back to the screen
      if (!this.drag && !this.editing && !this.tool && this.fid) this.drill("");
      else this.cancel();
      return true;
    }
    if (this.editing && e.key === "Enter") {
      this.finishEdit(true);
      return true;
    }
    if (this.editing && (e.key === "Delete" || e.key === "Backspace")) {
      this.deleteRegion(this.editing.id);
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const k = e.key.toLowerCase();
    const toolKey = { r: "region", p: "repeater", m: "media", t: "text", o: "form" }[k];
    if (toolKey) this.setTool(this.tool === toolKey ? null : toolKey);
    else if (k === "f") this.fit(true);
    else if (k === "+" || k === "=") this.zoomBy(1.25);
    else if (k === "-") this.zoomBy(0.8);
    else return false;
    return true;
  }

  /** Right click / Esc: stops a drag, then the edit of a region, then the tool. */
  cancel() {
    if (this.drag) return this.cancelDrag();
    if (this.editing) return this.finishEdit(true);
    if (this.tool) return this.setTool(null);
    this.setPreview(null, null);
  }

  // ------------------------------------------------------------ screen

  setRatio(r) {
    if (!this.ds || this.schema.ratio === r) return;
    setRatio(this.schema, r);
    this.commit();
    this.fit();
  }

  /** A flow page: how wide the site is (Xs … XXL: Bootstrap's containers; HD: 1920 px). */
  setWidth(w) {
    if (!this.ds || !isFlow(this.schema) || widthOf(this.schema) === WIDTHS[w]) return;
    setWidth(this.schema, w);
    this.commit();
    this.fit();
  }

  /** A flow page: a new row at the bottom (240 px). */
  addRow() {
    if (!this.ds || !isFlow(this.schema)) return;
    addRow(this.schema, FLOW_ROW);
    this.commit();
  }

  /** The screen row of a flow page that is a section under `y` (px of the page), or null. */
  sectionRowAt(y) {
    if (!this.ds || !isFlow(this.schema)) return null;
    return layout(this.schema, "rows").find((x) => x.seg.section && y >= x.start && y < x.end)?.seg ?? null;
  }

  /**
   * A row of a flow page becomes a section: another wireframe of the folder, chosen in a dialog.
   * Its scheme is read first: one that can't be read, or would include this page again, is refused.
   */
  async sectionDialog(id) {
    const ds = this.ds;
    // an edit in progress ends first: cancelled later, it would put a region back on the new section
    if (this.editing) this.finishEdit(true);
    const f = findSeg(this.schema, id);
    if (!f) return;
    const own = this.hooks.ownPath?.(ds) ?? null;
    const r = await api.get("/api/schemes?type=interface").catch(() => ({ files: [] }));
    if (!this.still(ds)) return;
    const files = (r.files ?? []).filter((x) => x.file !== own);
    if (!files.length) return toast("No other wireframe in the folder", true);
    const pick = el("select", { class: "if-link-sel" }, files.map((x) => el("option", { value: x.file }, `${x.file} · ${x.name}`)));
    pick.addEventListener("keydown", (e) => e.stopPropagation());
    const ok = await this.hooks.modal({
      title: `Section in ${segName("rows", f.index)}`,
      body: [
        el("label", { class: "lbl" }, "Scheme"), pick,
        el("div", { class: "where" }, "The row takes the whole width and the height of the scheme: nothing else can go on it."),
      ],
      ok: "Link", focus: pick,
    });
    if (!ok || !this.still(ds) || !findSeg(this.schema, id)) return;
    const file = pick.value;
    // tried on a copy first: the scheme must be readable and must not include this page
    const test = structuredClone(this.schema);
    try {
      setSection(test, id, file);
    } catch (err) {
      return toast(err.message, true);
    }
    await fetchSections(test, this.sectionDocs, true);
    if (!this.still(ds)) return;
    const { errors } = resolveSections(test, readFrom(this.sectionDocs), own);
    if (errors.has(file)) return toast(errors.get(file), true);
    try {
      setSection(this.schema, id, file);
    } catch (err) {
      return toast(err.message, true);
    }
    resolveSections(this.schema, readFrom(this.sectionDocs), own);
    this.commit();
  }

  /** A section row is a row again, as tall as it is. */
  unlinkSection(id) {
    if (!this.ds || !findSeg(this.schema, id)) return;
    setSection(this.schema, id, null);
    this.commit();
  }

  /** The scheme of a section row in its own editor tab (brought forward if it is open). */
  async openSection(file) {
    const r = await api.post("/api/open-linked", { file });
    if (r.status !== 200) toast(r.error ?? `Can't open ${file}`, true);
  }

  /** A flow page: the height of a row (the page follows). */
  async rowDialog(id) {
    const f = findSeg(this.schema, id);
    if (!f) return;
    const value = numField({ value: f.seg.size, min: MIN_PX, max: 100000, step: 10, width: 76 });
    value.addEventListener("keydown", (e) => e.stopPropagation());
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: `Height of ${segName("rows", f.index)}`,
      body: [
        el("label", { class: "lbl" }, "Height"), el("div", { class: "if-inline" }, value.wrap, el("span", { class: "unit" }, "px")),
        el("div", { class: "where" }, "Only this row changes: the page gets taller or shorter."),
      ],
      ok: "Save", focus: value, select: true,
      validate: () => (value.value === "" || Number(value.value) < MIN_PX ? `At least ${MIN_PX}px` : null),
    });
    if (!ok || !this.still(ds) || !findSeg(this.schema, id)) return;
    try {
      setSize(this.schema, id, Number(value.value), "px");
    } catch (err) {
      return toast(err.message, true);
    }
    this.commit();
  }

  /** A flow page: how far down the page the screen (the part seen at once) is, in px, kept inside the page. */
  get scrollY() {
    if (!this.ds || !isFlow(this.schema)) return 0;
    const max = Math.max(0, pageSize(this.schema)[1] - screenSize(this.schema)[1]);
    this.ds.scrollY = clamp(this.ds.scrollY ?? 0, 0, max);
    return this.ds.scrollY;
  }

  /** A column or row from px to percent or back: the same size on this screen. */
  toggleUnit(id) {
    try {
      setUnit(this.schema, id);
    } catch (err) {
      return toast(err.message, true);
    }
    this.commit();
  }

  remove(id) {
    try {
      removeSeg(this.schema, id);
    } catch (err) {
      return toast(err.message, true);
    }
    this.setPreview(null, null);
    this.commit();
  }

  /**
   * The dialog of a divider: the size of one of the two columns (rows) it touches, in % or px; the
   * other one takes the rest. At first it is the one before the divider; a click on the other card
   * makes that one the one to set. A small picture of the space (the screen, or the region drilled
   * into) shows its columns (rows), the one being set in blue and the other striped, and follows
   * what is typed.
   */
  async sizeDialog(axis, index) {
    const s = this.schema;
    const F = this.F;
    const L = layout(s, axis, this.fid);
    if (!L[index] || !L[index + 1]) return;
    const rows = axis === "rows";
    const total = rows ? F.h : F.w;
    const pair = L[index].px + L[index + 1].px;
    const names = rows ? ["Top row", "Bottom row"] : ["Left column", "Right column"];
    const where = this.fid ? `“${findRegion(s, this.fid).name}”` : "the screen";
    // the two sides: 0 = before the divider, 1 = after; `on` is the one being set
    const side = [L[index], L[index + 1]];
    let on = 0;
    const value = numField({ value: side[0].seg.size, min: 0, step: 1, decimals: 2, width: 76 });
    const unit = el("select", {}, el("option", { value: "%" }, "%"), el("option", { value: "px" }, "px"));
    unit.value = side[0].seg.unit;
    let prev = unit.value;
    const pxOf = () => toPx({ unit: unit.value, size: Number(value.value) }, total);
    const valid = (px) => Number.isFinite(px) && px >= MIN_PX && pair - px >= MIN_PX;
    // the picture: the space at its proportions, its columns (rows) side by side
    const k = Math.min(400 / F.w, 150 / F.h);
    const pic = el("div", { class: `if-pic ${axis}`, style: `width:${Math.max(rows ? 90 : 160, F.w * k)}px;height:${Math.max(rows ? 120 : 60, F.h * k)}px` });
    const cells = L.map((x) => el("div", { class: `if-pseg${x.index === L.length - 1 ? " last" : ""}` }, x.index === index || x.index === index + 1 ? el("span", {}) : null));
    const line = el("div", { class: "if-pline" });
    fill(pic, cells, line);
    // the two cards: the one being set holds the field, the other one shows what it gets
    const cards = side.map((x, i) => el("div", { class: "if-card" },
      el("div", { class: "if-card-h" }, el("span", { class: "sw" }), names[i], el("span", { class: "muted" }, ` · ${segName(axis, x.index)}`)),
      el("div", { class: "if-card-body" })));
    const label = (seg, px) => sizeText({ unit: seg.unit, size: fromPx(px, seg.unit, total) });
    const show = () => {
      const px = pxOf();
      const ok = valid(px);
      pic.classList.toggle("bad", !ok);
      const off = 1 - on;
      const pxs = [0, 0];
      pxs[on] = ok ? px : side[on].px;
      pxs[off] = pair - pxs[on];
      // the picture
      let at = 0;
      L.forEach((x, i) => {
        const px2 = i === index ? pxs[0] : i === index + 1 ? pxs[1] : x.px;
        cells[i].style.flexBasis = `${(px2 / total) * 100}%`;
        cells[i].classList.toggle("a", i === side[on].index);
        cells[i].classList.toggle("b", i === side[off].index);
        if (i === index) line.style[rows ? "top" : "left"] = `${((at + px2) / total) * 100}%`;
        at += px2;
      });
      cells[side[on].index].firstChild.textContent = label({ unit: unit.value }, pxs[on]);
      cells[side[off].index].firstChild.textContent = label(side[off].seg, pxs[off]);
      // the card of the other one: what it gets
      const body = cards[off].querySelector(".if-card-body");
      const rest = pxs[off];
      const alt = side[off].seg.unit === "px" ? `${+((rest / total) * 100).toFixed(2)}%` : `${Math.round(rest)}px`;
      fill(body, el("div", { class: "if-readonly" }, ok ? [el("strong", {}, label(side[off].seg, rest)), el("span", { class: "muted" }, ` · ${alt}`)] : "—"),
        el("div", { class: "if-card-note" }, "takes the rest · click to set this one instead"));
    };
    // which card is being set: the field moves there, with that one's size in its own unit
    const setOn = (i) => {
      const px = pxOf();
      const now = valid(px) ? px : side[on].px; // the size the current one has in the picture
      const target = i === on ? now : pair - now;
      on = i;
      unit.value = side[i].seg.unit;
      prev = unit.value;
      value.value = String(fromPx(target, unit.value, total));
      cards.forEach((c, j) => {
        c.classList.toggle("a", j === on);
        c.classList.toggle("b", j !== on);
        c.title = j === on ? "" : "Click to set this one instead";
      });
      fill(cards[on].querySelector(".if-card-body"), el("div", { class: "row2 if-size-row" }, value.wrap, unit));
      show();
      value.focus();
      value.select();
    };
    cards.forEach((c, i) => c.addEventListener("click", () => { if (i !== on) setOn(i); }));
    value.addEventListener("input", show);
    value.addEventListener("keydown", (e) => e.stopPropagation());
    // another unit: the same size, in the new unit
    unit.addEventListener("change", () => {
      const px = toPx({ unit: prev, size: Number(value.value) }, total);
      if (Number.isFinite(px)) value.value = String(fromPx(px, unit.value, total));
      prev = unit.value;
      show();
    });
    setOn(0);
    const ds = this.ds;
    const ok = await this.hooks.modal({
      title: rows ? "Row sizes" : "Column sizes",
      body: [
        el("div", { class: "if-pic-where" }, `${rows ? "Rows" : "Columns"} of ${where} · ${Math.round(total)} px ${rows ? "tall" : "wide"}`),
        el("div", { class: "if-pic-wrap" }, pic),
        el("div", { class: `if-pair ${axis}` }, cards),
      ],
      ok: "Save",
      focus: value,
      select: true,
      wide: true,
      validate: () => {
        const px = pxOf();
        if (!Number.isFinite(px) || px <= 0) return "Write a size";
        if (px < MIN_PX) return `At least ${MIN_PX}px`;
        if (pair - px < MIN_PX) return `Too big: the ${names[1 - on].toLowerCase()} would be under ${MIN_PX}px`;
        return null;
      },
    });
    if (!ok || !this.still(ds)) return;
    const f = findSeg(this.schema, side[0].seg.id);
    if (!f || f.node[axis][f.index + 1]?.id !== side[1].seg.id) return; // changed meanwhile
    try {
      setSize(this.schema, side[on].seg.id, Number(value.value), unit.value, side[1 - on].seg.id);
    } catch (err) {
      return toast(err.message, true);
    }
    this.commit();
  }

  // ------------------------------------------------------------ pointer

  setPreview(preview, over) {
    const was = this.over;
    const same = JSON.stringify(preview) === JSON.stringify(this.preview);
    this.preview = preview;
    this.over = over;
    if (was !== over) this.hooks.onTool?.(); // the hint
    if (!same) this.render();
  }

  onMove(e) {
    if (!this.ds || this.drag || !this.visible) return;
    const p = this.local(e);
    const t = e.target;
    const bar = t.closest?.(".if-bar");
    let preview = null;
    let over = null;
    if (t.closest?.(".if-div")) over = t.closest(".if-div").dataset.locked ? null : t.closest(".if-div").dataset.flow ? "edge" : "divider";
    else if (bar && t.closest?.(".if-seg") && !t.closest(".if-size") && !t.closest(".if-seg").dataset.section) {
      const axis = bar.dataset.axis;
      const c = cutAt(this.schema, axis, this.along(axis, p), { free: e.shiftKey, frame: this.fid });
      over = "bar";
      if (c) {
        const seg = this.F.node[axis][c.index];
        const second = seg.unit === "px" ? seg.size - c.first : +(seg.size - c.first).toFixed(2);
        preview = { axis, pos: c.pos, text: `${sizeText({ unit: seg.unit, size: c.first })} | ${sizeText({ unit: seg.unit, size: second })}` };
      }
    }
    this.pointer = p;
    this.setPreview(preview, over);
    // a region under the pointer: its buttons (they stay while the pointer is on them)
    if (!t.closest?.(".overlay .actions")) {
      let h = t === this.canvas ? this.regionAt(p) : null;
      // a tool: nothing under it is hovered, but with a style, the contents it would give it to
      if (this.tool && !(this.toolStyle && findContent(this.schema, h)?.content.kind === this.tool)) h = null;
      this.setHover(h);
      this.setFed(t === this.canvas && !this.tool ? this.fedAt(p)?.id ?? null : null);
      // over one of them, the cursor is a paint bucket: a click pours the style on it
      this.setStyleCursor(!!(this.tool && this.toolStyle && h));
      // a tool over a body container: nothing can go there
      let blocked = false;
      if (this.tool && t === this.canvas) {
        const [x, y] = this.toScreen(p);
        const frame = this.dropFrame({ x, y, w: 0, h: 0 }, this.tool);
        blocked = isBody(this.schema, frame) || (!frame && !!this.sectionRowAt(y));
      }
      this.setBlockCursor(blocked);
    }
    this.showCoords();
  }

  /** The paint bucket cursor of a style tool over a content it can give the style to (or the tool's own cursor). */
  setStyleCursor(on) {
    if (this.styleCursor === on) return;
    this.styleCursor = on;
    this.showCursor();
  }

  /** The blocked cursor: a tool over a body container, where nothing can go. */
  setBlockCursor(on) {
    if (this.blockCursor === on) return;
    this.blockCursor = on;
    this.showCursor();
  }

  showCursor() {
    this.stage.style.cursor = this.blockCursor ? "not-allowed" : this.styleCursor ? iconCursor("paint-bucket", 19, 19, "copy") : "";
  }

  /** Where the pointer is on the screen (px), and the zoom. */
  showCoords() {
    const p = this.pointer;
    const [x, y] = p ? this.toScreen(p) : [-1, -1];
    const [W, H] = pageSize(this.schema);
    this.coords.textContent = x >= 0 && y >= 0 && x <= W && y <= H ? `x ${Math.round(x)}, y ${Math.round(y)} px · ${this.zoomLabel()}` : this.zoomLabel();
  }

  onDown(e) {
    if (!this.ds || !this.visible) return;
    const t = e.target;
    if (t.closest?.(".if-ratio, .if-del, .if-add, .if-num-link, .floating, .menu, .popover, .overlay .actions")) return;
    const p = this.local(e);
    // the scrollbar of a flow page: the part seen at once, dragged along the page
    if (t.closest?.(".if-thumb") && e.button === 0) {
      e.preventDefault();
      this.drag = { type: "scroll", start: p, y0: this.scrollY };
      this.hooks.onTool?.();
      return;
    }
    // a handle of the region in edit: its border (or all of it) follows the pointer, then fits the cells
    const handle = t.closest?.("[data-h]");
    if (handle && this.editing && e.button === 0) {
      e.preventDefault();
      const r = this.item(this.editing.id);
      if (!r) return;
      const box = { ...this.boxOf(r.id) };
      this.drag = { type: "region-edit", id: r.id, h: handle.dataset.h, start: p, box0: box, box, span: null };
      this.hooks.onTool?.();
      return;
    }
    // a divider: dragged, or clicked (its dialog)
    const div = t.closest?.(".if-div");
    if (div?.dataset.locked) return e.preventDefault(); // a section row's edge: never dragged
    if (div && e.button === 0) {
      e.preventDefault();
      const axis = div.dataset.axis;
      // the whole scheme is kept: moving a divider can change the regions inside
      this.drag = { type: "divider", axis, index: Number(div.dataset.index), flow: !!div.dataset.flow, start: p, moved: false, orig: structuredClone(this.schema) };
      this.barSig = null;
      this.render();
      return;
    }
    // a bar: a cut where the line is
    const bar = t.closest?.(".if-bar");
    if (bar && e.button === 0) {
      e.preventDefault();
      if (!t.closest(".if-seg") || t.closest(".if-size")) return;
      if (t.closest(".if-seg").dataset.section) return; // a section row: its height is its scheme's
      const axis = bar.dataset.axis;
      try {
        cut(this.schema, axis, this.along(axis, p), { free: e.shiftKey, frame: this.fid });
      } catch {
        return toast(`Too close to the edge: each part must be at least ${MIN_PX}px`, true);
      }
      this.setPreview(null, "bar");
      this.commit();
      return;
    }
    // the region tool: a drag over the frame shown (the screen, or the region drilled into)
    if (this.tool && e.button === 0 && t === this.canvas) {
      e.preventDefault();
      const [x, y] = this.toScreen(p);
      const F = this.F;
      if (x < F.x || y < F.y || x > F.x + F.w || y > F.y + F.h) return toast(this.fid ? "Start the region inside the region you are in" : "Start the region inside the screen", true);
      this.drag = { type: "region-new", kind: this.tool, style: this.toolStyle, a: [x, y], b: [x, y], at: p };
      this.hooks.onTool?.();
      this.render();
      return;
    }
    // while a region is edited, a click on another one moves the edit there
    if (this.editing && e.button === 0 && t === this.canvas) {
      const id = this.regionAt(p);
      if (id && id !== this.editing.id) {
        e.preventDefault();
        this.startEdit(id);
        return;
      }
    }
    if (e.button === 1 || e.button === 2 || (e.button === 0 && t === this.canvas)) {
      e.preventDefault();
      this.drag = { type: "pan", button: e.button, start: p, view: { ...this.ds.view }, moved: false };
    }
  }

  /**
   * An absolute region's rectangle being dragged (px of the screen): its moving edges (or its corner,
   * when moved) in steps of STEP px from the corner of the frame shown (`free`: 1 px), inside it.
   */
  snapRect(b, h, free) {
    const F = this.F;
    const q = (v) => (free ? Math.round(v) : Math.round(v / STEP) * STEP);
    let L = b.x - F.x;
    let T = b.y - F.y;
    let R = L + b.w;
    let B = T + b.h;
    const min = Math.min(MIN_PX, F.w, F.h);
    if (h === "move") {
      const w = Math.min(Math.round(b.w), Math.floor(F.w));
      const hh = Math.min(Math.round(b.h), Math.floor(F.h));
      L = Math.max(0, Math.min(Math.floor(F.w) - w, q(L)));
      T = Math.max(0, Math.min(Math.floor(F.h) - hh, q(T)));
      R = L + w;
      B = T + hh;
    } else {
      if (h.includes("w")) L = Math.max(0, Math.min(R - min, q(L)));
      if (h.includes("e")) R = Math.min(Math.floor(F.w), Math.max(L + min, q(R)));
      if (h.includes("n")) T = Math.max(0, Math.min(B - min, q(T)));
      if (h.includes("s")) B = Math.min(Math.floor(F.h), Math.max(T + min, q(B)));
    }
    return { x: F.x + L, y: F.y + T, w: R - L, h: B - T };
  }

  /** The cells of the frame shown that a rectangle (px of the screen) touches: { cols: [i, j], rows: [i, j] }. */
  spanOf(b, frame = this.fid) {
    return { cols: touched(this.schema, "columns", b.x, b.x + b.w, frame), rows: touched(this.schema, "rows", b.y, b.y + b.h, frame) };
  }

  /** The frame an element sits in: a content's own (it may be inside a region under the frame shown), a region's parent. */
  frameOfItem(id) {
    const f = findContent(this.schema, id);
    if (f) return f.frame;
    return findRegion(this.schema, id) ? parentIdOf(this.schema, id) : this.fid;
  }

  /**
   * Where a content dragged over the rectangle b (px of the screen) goes: the deepest region, from the
   * frame shown down, whose content holds the middle of b (so it keeps that region's padding); the
   * frame shown when none does. A region or a repeater always goes in the frame shown.
   */
  dropFrame(b, kind) {
    if (kind === "region" || kind === "repeater") return this.fid;
    const map = frames(this.schema);
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    let at = this.fid;
    for (;;) {
      const node = map.get(at)?.node;
      const inner = (node?.regions ?? []).filter((r) => {
        const F = map.get(r.id);
        return F && cx >= F.x && cx <= F.x + F.w && cy >= F.y && cy <= F.y + F.h;
      });
      if (!inner.length) return at;
      // the one drawn on top: absolute ones over flow ones, the later over the earlier
      at = [...inner].sort((a, c) => (a.position === "absolute") - (c.position === "absolute")).pop().id;
    }
  }

  onDragMove(e) {
    const d = this.drag;
    const p = this.local(e);
    if (d.type === "pan") {
      if (!d.moved && Math.hypot(p[0] - d.start[0], p[1] - d.start[1]) < 4) return;
      d.moved = true;
      this.stage.classList.add("panning");
      this.ds.view.ox = d.view.ox + p[0] - d.start[0];
      this.ds.view.oy = d.view.oy + p[1] - d.start[1];
      this.render();
    } else if (d.type === "scroll") {
      this.ds.scrollY = d.y0 + (p[1] - d.start[1]) / this.ds.view.scale;
      this.render();
    } else if (d.type === "region-new") {
      if (e.buttons & 2) return this.cancelDrag();
      d.b = this.toScreen(p);
      this.render();
    } else if (d.type === "region-edit") {
      if (e.buttons & 2) return this.cancelDrag();
      const k = this.ds.view.scale;
      const dx = (p[0] - d.start[0]) / k;
      const dy = (p[1] - d.start[1]) / k;
      const b = { ...d.box0 };
      const min = 4;
      if (d.h === "move") {
        b.x += dx;
        b.y += dy;
      } else {
        if (d.h.includes("w")) {
          b.x = Math.min(d.box0.x + d.box0.w - min, d.box0.x + dx);
          b.w = d.box0.x + d.box0.w - b.x;
        }
        if (d.h.includes("e")) b.w = Math.max(min, d.box0.w + dx);
        if (d.h.includes("n")) {
          b.y = Math.min(d.box0.y + d.box0.h - min, d.box0.y + dy);
          b.h = d.box0.y + d.box0.h - b.y;
        }
        if (d.h.includes("s")) b.h = Math.max(min, d.box0.h + dy);
      }
      d.box = findRegion(this.schema, d.id)?.position === "absolute" ? this.snapRect(b, d.h, e.shiftKey) : b;
      this.render();
    } else if (d.type === "divider") {
      if (!d.moved && Math.hypot(p[0] - d.start[0], p[1] - d.start[1]) < 4) return;
      if (!d.moved) {
        d.moved = true;
        this.hooks.onTool?.();
      }
      this.ds.doc.schema = structuredClone(d.orig);
      moveDivider(this.schema, d.axis, d.index, this.along(d.axis, p), { free: e.shiftKey, frame: this.fid });
      this.live();
    }
  }

  cancelDrag() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.stage.classList.remove("panning");
    if (d.type === "region-new" || d.type === "region-edit") this.hooks.onTool?.();
    if (d.type === "divider" && this.ds && d.moved) {
      this.ds.doc.schema = d.orig;
      this.live();
    }
    this.barSig = null;
    this.hooks.onTool?.();
    this.render();
  }

  onUp(e) {
    const d = this.drag;
    if (d.type === "pan" && e.button !== d.button) return;
    if (d.type !== "pan" && e.button === 2) return this.cancelDrag();
    if (d.type !== "pan" && e.button !== 0) return;
    this.drag = null;
    this.stage.classList.remove("panning");
    this.barSig = null;
    if (d.type === "scroll") {
      this.hooks.onTool?.();
    } else if (d.type === "pan") {
      // a right click: stops the edit or the tool; with nothing to stop, inside a region, one level up
      if (d.button === 2 && !d.moved) {
        if (!this.editing && !this.tool && this.fid) this.drillUp();
        else this.cancel();
      }
    } else if (d.type === "divider") {
      this.hooks.onTool?.();
      // a click on a divider opens its dialog; not the edge of a flow page's row (its size does)
      if (!d.moved && !d.flow) this.sizeDialog(d.axis, d.index);
      else if (JSON.stringify(this.schema) !== JSON.stringify(d.orig)) this.commit();
    } else if (d.type === "region-new") {
      const b = { x: Math.min(d.a[0], d.b[0]), y: Math.min(d.a[1], d.b[1]), w: Math.abs(d.b[0] - d.a[0]), h: Math.abs(d.b[1] - d.a[1]) };
      // a style tool clicked (not dragged) on a content of its kind: that content takes the style
      const p = this.local(e);
      const target = d.style && Math.hypot(p[0] - d.at[0], p[1] - d.at[1]) < 4 ? findContent(this.schema, this.regionAt(p))?.content : null;
      // the tool goes off after one use (no second content on the first by mistake); held Ctrl keeps it
      const keep = e.ctrlKey || e.metaKey;
      if (target && target.kind === d.kind) {
        if (target.style !== d.style) {
          setContent(this.schema, target.id, { style: d.style });
          this.commit();
        }
        if (!keep) this.setTool(null);
        this.hooks.onTool?.();
        this.render();
        return;
      }
      // a content goes into the region under it (with that region's cells and padding)
      const frame = this.dropFrame(b, d.kind);
      if (isBody(this.schema, frame)) {
        toast("A body container holds pages, not contents: its Pages button links them", true);
        if (!keep) this.setTool(null);
        this.hooks.onTool?.();
        this.render();
        return;
      }
      const { cols, rows } = this.spanOf(b, frame);
      const at = { cols: [cols[0] + 1, cols[1] + 1], rows: [rows[0] + 1, rows[1] + 1], in: frame };
      try {
        if (d.kind === "region") addRegion(this.schema, at);
        else if (d.kind === "repeater") addRegion(this.schema, { ...at, repeat: true });
        else addContent(this.schema, d.kind, { ...at, style: d.style ?? undefined });
      } catch (err) {
        // over a section row: nothing goes there
        toast(err.message, true);
        if (!keep) this.setTool(null);
        this.hooks.onTool?.();
        this.render();
        return;
      }
      if (!keep) this.setTool(null);
      this.hooks.onTool?.();
      this.commit();
    } else if (d.type === "region-edit") {
      this.hooks.onTool?.();
      const c = findContent(this.schema, d.id)?.content;
      const r = findRegion(this.schema, d.id);
      if (c) {
        // a content fits the cells it touches (of the space it is in), as a flow region
        const { cols, rows } = this.spanOf(d.box, this.frameOfItem(c.id));
        const before = JSON.stringify(c.cells);
        try {
          setContent(this.schema, c.id, { cols: [cols[0] + 1, cols[1] + 1], rows: [rows[0] + 1, rows[1] + 1] });
        } catch (err) {
          toast(err.message, true);
        }
        if (JSON.stringify(findContent(this.schema, c.id)?.content?.cells) !== before) this.commit();
      } else if (r?.position === "absolute") {
        // where it was dropped, from the corner of the frame shown
        const F = this.F;
        const before = JSON.stringify(r.rect);
        setRegion(this.schema, r.id, { x: d.box.x - F.x, y: d.box.y - F.y, w: d.box.w, h: d.box.h });
        if (JSON.stringify(r.rect) !== before) this.commit();
      } else if (r) {
        const { cols, rows } = this.spanOf(d.box, this.frameOfItem(r.id));
        const before = JSON.stringify(r.cells);
        try {
          setRegion(this.schema, r.id, { cols: [cols[0] + 1, cols[1] + 1], rows: [rows[0] + 1, rows[1] + 1] });
        } catch (err) {
          toast(err.message, true);
        }
        if (JSON.stringify(findRegion(this.schema, r.id)?.cells) !== before) this.commit();
      }
    }
    this.render();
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
      this.ui.hidden = true;
      this.coords.textContent = "";
      return;
    }
    this.ui.hidden = false;
    this.shownScreen = screenSize(this.schema).join("x");
    syncRepeats(this.schema);
    const v = this.ds.view;
    const F = this.F;
    drawScreen(ctx, this.schema, v, W, H, { divider: this.drag?.type === "divider" && this.drag.moved ? this.drag : null, frame: F });
    // the section rows under everything of the page: the name tabs of the regions below them and the
    // absolute regions over them stay on top
    drawSections(ctx, this.schema, v, this.sectionDocs, { errors: this.sectionErrors });
    const d = this.drag;
    const moving = d?.type === "region-edit" ? d.id : null;
    // lit: hovered, hovered in the legend, edited, and the texts of a style hovered in the Styles tab
    const lit = new Set([this.hover, this.highlight, this.editing?.id, this.dataForm, ...(this.highlightStyle ? styled(this.schema, this.highlightStyle).map((c) => c.id) : [])].filter(Boolean));
    drawRegions(ctx, this.schema, v, { lit, skip: moving, open: this.fid });
    drawContents(ctx, this.schema, v, { lit, skip: moving, errors: this.linkErrors });
    drawRepeats(ctx, this.schema, v);
    this.drawBodies(ctx, v);
    drawLinkPins(ctx, this.schema, v, { skip: moving });
    // drilled into a region: what is outside its border fades
    if (this.fid) {
      const { box } = regionBoxes(this.schema, F.node);
      ctx.save();
      ctx.fillStyle = "rgba(15,19,22,.78)";
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.rect(v.ox + box.x * v.scale, v.oy + box.y * v.scale, box.w * v.scale, box.h * v.scale);
      ctx.fill("evenodd");
      ctx.restore();
    }
    // a flow page, with its toggle on: what is outside the part seen at once is darkened; two dashed lines mark it
    const flowView = isFlow(this.schema) && !this.fid && this.showFold;
    if (flowView) {
      const [PW, PH] = pageSize(this.schema);
      const SH = screenSize(this.schema)[1];
      const top = this.scrollY;
      const y0 = v.oy + top * v.scale;
      const y1 = v.oy + Math.min(PH, top + SH) * v.scale;
      const x0 = v.ox;
      const x1 = v.ox + PW * v.scale;
      ctx.save();
      ctx.fillStyle = "rgba(15,19,22,.68)";
      ctx.fillRect(x0, v.oy, x1 - x0, y0 - v.oy);
      ctx.fillRect(x0, y1, x1 - x0, v.oy + PH * v.scale - y1);
      ctx.strokeStyle = FOLD;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      for (const y of [y0, y1]) {
        ctx.moveTo(BAR, Math.round(y) + 0.5);
        ctx.lineTo(W, Math.round(y) + 0.5);
      }
      ctx.stroke();
      ctx.restore();
    }
    this.drawScroll(flowView);
    // a region being drawn or changed: the cells it will take, and (changed) the rectangle dragged
    if (d?.type === "region-new" || d?.type === "region-edit") {
      const b = d.type === "region-new"
        ? { x: Math.min(d.a[0], d.b[0]), y: Math.min(d.a[1], d.b[1]), w: Math.abs(d.b[0] - d.a[0]), h: Math.abs(d.b[1] - d.a[1]) }
        : d.box;
      const abs = d.type === "region-edit" && findRegion(this.schema, d.id)?.position === "absolute";
      const frame = d.type === "region-new" ? this.dropFrame(b, d.kind) : this.frameOfItem(d.id);
      const sp = this.spanOf(b, frame);
      const c = abs ? b : cellBox(this.schema, sp.cols, sp.rows, frame);
      const color = d.type === "region-edit" ? findRegion(this.schema, d.id)?.color ?? ACCENT : ACCENT;
      ctx.save();
      ctx.fillStyle = rgba(color, 0.18);
      ctx.fillRect(v.ox + c.x * v.scale, v.oy + c.y * v.scale, c.w * v.scale, c.h * v.scale);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(v.ox + c.x * v.scale, v.oy + c.y * v.scale, c.w * v.scale, c.h * v.scale);
      if (d.type === "region-edit" && !abs) {
        ctx.setLineDash([]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#ffffff";
        ctx.strokeRect(v.ox + b.x * v.scale, v.oy + b.y * v.scale, b.w * v.scale, b.h * v.scale);
      }
      ctx.restore();
    }
    // where a click on a bar cuts: a line across the canvas, the two sizes beside it
    const pv = this.preview;
    if (pv) {
      const at = pv.axis === "rows" ? v.oy + (F.y + pv.pos) * v.scale : v.ox + (F.x + pv.pos) * v.scale;
      ctx.save();
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (pv.axis === "rows") {
        ctx.moveTo(0, Math.round(at) + 0.5);
        ctx.lineTo(W, Math.round(at) + 0.5);
      } else {
        ctx.moveTo(Math.round(at) + 0.5, 0);
        ctx.lineTo(Math.round(at) + 0.5, H);
      }
      ctx.stroke();
      ctx.restore();
      ctx.font = `600 11px ${FONT}`;
      const tw = ctx.measureText(pv.text).width;
      const [bx, by] = pv.axis === "rows" ? [BAR + 6, at - 22] : [at - tw / 2 - 6, BAR + 6];
      ctx.fillStyle = "#000000cc";
      ctx.fillRect(bx, by, tw + 12, 18);
      ctx.fillStyle = "#ffffff";
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(pv.text, bx + 6, by + 9);
    }
    this.drawBars(W, H);
    this.drawRatioBar();
    this.drawCrumbs();
    this.drawOverlay();
    this.showCoords();
  }

  /** The buttons of the region under the pointer, the handles of the one in edit. */
  drawOverlay() {
    const s = this.schema;
    const v = this.ds.view;
    const out = [];
    const sx = (x) => v.ox + x * v.scale;
    const sy = (y) => v.oy + y * v.scale;
    const d = this.drag;
    const hovC = !d && !this.tool && this.hover && this.hover !== this.editing?.id ? findContent(s, this.hover)?.content : null;
    if (hovC) {
      const box = this.boxOf(hovC.id);
      out.push(el("div", { class: "actions if-actions", style: `left:${sx(box.x + box.w)}px;top:${Math.max(BAR + 32, sy(box.y))}px` },
        el("button", { type: "button", title: "Edit: resize or move it over the cells", onclick: () => this.startEdit(hovC.id) }, bi("arrows-move", 14)),
        el("button", { type: "button", title: hovC.kind === "text" ? "Name, text, size, alignment and margin" : hovC.kind === "form" ? "Name, color, columns, spacing and labels" : "Name, image or video, and margin", onclick: () => this.contentDialog(hovC.id) }, bi("pencil", 14)),
        el("button", { type: "button", class: "danger", title: "Delete", onclick: () => this.deleteRegion(hovC.id) }, bi("trash3", 14)),
        hovC.kind === "form" ? el("button", { type: "button", class: "if-drill", title: "Data: its fields in the right column", onclick: () => this.openData(hovC.id) }, bi("database", 14)) : null));
    }
    // a repeater fed by a body container, under the pointer (or something in it): an eye on the right of
    // each item, a click shows that page in the body container (the eye of the one shown is full)
    const fed = !d && !this.tool && this.fed ? findRegion(s, this.fed) : null;
    if (fed?.repeat?.source && findRegion(s, fed.repeat.source)?.body) {
      const body = findRegion(s, fed.repeat.source);
      const { inner, item, items } = regionBoxes(s, fed);
      for (let k = 0; k < items; k++) {
        const page = body.body.pages[k];
        if (!page) continue;
        out.push(el("div", { class: "actions if-eye", style: `left:${sx(inner.x + inner.w) - 6}px;top:${sy(inner.y + (k + 0.5) * item.h)}px` },
          el("button", {
            type: "button", class: page.preview ? "on" : "", title: page.preview ? `“${page.label}” is shown in “${body.name}”` : `Show “${page.label}” (${page.file}) in “${body.name}”`,
            onclick: () => this.previewPageOf(body.id, k),
          }, bi(page.preview ? "eye-fill" : "eye", 14))));
      }
    }
    const hov = !d && !this.tool && this.hover && this.hover !== this.editing?.id ? findRegion(s, this.hover) : null;
    if (hov) {
      const { box } = regionBoxes(s, hov);
      const abs = hov.position === "absolute";
      out.push(el("div", { class: "actions if-actions", style: `left:${sx(box.x + box.w)}px;top:${Math.max(BAR + 32, sy(box.y))}px` },
        el("button", { type: "button", title: abs ? `Edit: move or resize it (steps of ${STEP} px)` : "Edit: resize or move it over the cells", onclick: () => this.startEdit(hov.id) }, bi("arrows-move", 14)),
        el("button", { type: "button", title: "Name, color, position, margin and padding", onclick: () => this.regionDialog(hov.id) }, bi("pencil", 14)),
        hov.repeat ? null : el("button", {
          type: "button", class: abs ? "on" : "",
          title: abs ? "Absolute (free position and size): click for Flow, on the cells it touches" : "Flow (on the cells): click for Absolute, free position and size inside its space",
          onclick: () => this.togglePosition(hov.id),
        }, bi(abs ? "pin-angle-fill" : "pin-angle", 14)),
        el("button", { type: "button", class: "danger", title: "Delete (with the regions inside)", onclick: () => this.deleteRegion(hov.id) }, bi("trash3", 14)),
        hov.body ? el("button", { type: "button", class: "if-drill", title: "Pages: the schemes that go in this body container", onclick: () => this.openPages(hov.id) }, bi("files", 14)) : null,
        el("button", { type: "button", class: "if-drill", title: "Drill down: split this region into its own columns and rows (or double click it)", onclick: () => this.drill(hov.id) }, bi("zoom-in", 14))));
    }
    const ed = this.editing ? this.item(this.editing.id) : null;
    if (ed) {
      const b = d?.type === "region-edit" && d.id === ed.id ? d.box : this.boxOf(ed.id);
      const pts = { nw: [b.x, b.y], n: [b.x + b.w / 2, b.y], ne: [b.x + b.w, b.y], e: [b.x + b.w, b.y + b.h / 2], se: [b.x + b.w, b.y + b.h], s: [b.x + b.w / 2, b.y + b.h], sw: [b.x, b.y + b.h], w: [b.x, b.y + b.h / 2] };
      for (const h of HANDLES) out.push(el("div", { class: `handle h-${h}`, "data-h": h, style: `left:${sx(pts[h][0])}px;top:${sy(pts[h][1])}px` }));
      out.push(el("div", { class: "handle-move", "data-h": "move", title: "Move it", style: `left:${sx(b.x + b.w / 2)}px;top:${sy(b.y + b.h / 2)}px` }, bi("arrows-move", 15)));
      let text;
      if (ed.position === "absolute") {
        const F = this.F;
        text = `x ${Math.round(b.x - F.x)}, y ${Math.round(b.y - F.y)} · ${Math.round(b.w)}×${Math.round(b.h)} px`;
      } else {
        const fr = this.frameOfItem(ed.id);
        const sp = d?.type === "region-edit" ? this.spanOf(b, fr) : this.spanOf(shrinkBack(b), fr);
        const n = (a) => (a[0] === a[1] ? `${a[0] + 1}` : `${a[0] + 1}-${a[1] + 1}`);
        text = `col ${n(sp.cols)} · row ${n(sp.rows)}`;
      }
      out.push(el("div", { class: `size above${d ? " live" : ""}`, style: `left:${sx(b.x + b.w / 2)}px;top:${Math.max(BAR + 22, sy(b.y) - 8)}px` }, text));
    }
    fill(this.overlay, out);
  }

  /** The two bars (DOM: hover, buttons): rebuilt only when what they show changes. */
  drawBars() {
    const s = this.schema;
    const v = this.ds.view;
    const F = this.F;
    const dragging = this.drag?.type === "divider" ? `${this.drag.axis}${this.drag.index}` : "";
    const sig = JSON.stringify([s.fixed, F.node.columns, F.node.rows, F.x, F.y, F.w, F.h, v.ox, v.oy, v.scale, dragging]);
    if (sig === this.barSig) return;
    this.barSig = sig;
    const where = this.fid ? "the region" : "the screen";
    for (const axis of AXES) {
      const bar = axis === "rows" ? this.left : this.top;
      bar.classList.toggle("inner", !!this.fid);
      // the bar starts after the corner; drilled into a region, it covers the region's content
      const origin = (axis === "rows" ? v.oy + F.y * v.scale : v.ox + F.x * v.scale) - BAR;
      const total = axis === "rows" ? F.h : F.w;
      const L = layout(s, axis, this.fid);
      const many = L.length > 1;
      const pos = (px) => origin + px * v.scale;
      // the rows of a flow page: px only, each with its own height
      const flow = axis === "rows" && !this.fid && isFlow(s);
      if (flow) {
        const btn = (icon, title, fn, cls = "") => el("button", {
          type: "button", class: `if-del ${cls}`, title,
          onpointerdown: (e) => e.stopPropagation(),
          onclick: (e) => { e.stopPropagation(); fn(); },
        }, bi(icon, 12));
        const del = (x) => (many ? btn("trash3", `Delete ${segName(axis, x.index)} (the page gets shorter)`, () => this.remove(x.seg.id), "danger") : null);
        const segs = L.map((x) => {
          const style = `top:${pos(x.start)}px;height:${x.px * v.scale}px`;
          const big = x.px * v.scale >= 34;
          // a section row: as tall as its scheme, never cut nor sized by hand
          if (x.seg.section) {
            const file = x.seg.section.file;
            return el("div", { class: "if-seg px section", "data-section": "1", style, title: `${segName(axis, x.index)}: section ${file} · ${sizeText(x.seg)}, as tall as the scheme` },
              big ? el("div", { class: "if-size" },
                el("span", { class: "if-num" }, sizeText(x.seg)),
                el("div", { class: "if-delwrap" },
                  btn("box-arrow-up-right", `Open ${file} in the editor`, () => this.openSection(file)),
                  btn("link-45deg", `Unlink ${file}: a row again, as tall as it is`, () => this.unlinkSection(x.seg.id)),
                  del(x))) : null);
          }
          return el("div", { class: "if-seg px", style, title: `${segName(axis, x.index)}: ${sizeText(x.seg)} · click to cut it in two` },
            big ? el("div", { class: "if-size" },
              el("span", { class: "if-num if-num-link", title: `Set the height of ${segName(axis, x.index)}`, onclick: (e) => { e.stopPropagation(); this.rowDialog(x.seg.id); } }, sizeText(x.seg)),
              el("div", { class: "if-delwrap" },
                btn("layers", "Make it a section: another wireframe", () => this.sectionDialog(x.seg.id)),
                del(x))) : null);
        });
        // every row's bottom edge, the last one too: dragged, it sets the height of the row above;
        // a section row's is drawn the same but locked (its height is its scheme's)
        const divs = L.map((x) => (x.seg.section
          ? el("div", { class: "if-div locked", "data-locked": "1", style: `top:${pos(x.end)}px`, title: `${segName(axis, x.index)}: as tall as its section` })
          : el("div", {
            class: `if-div${dragging === `${axis}${x.index}` ? " on" : ""}`, "data-axis": axis, "data-index": String(x.index), "data-flow": "1",
            style: `top:${pos(x.end)}px`, title: `Drag: the height of ${segName(axis, x.index)} (the page follows)`,
          })));
        const end = L.length ? L[L.length - 1].end : 0;
        const add = el("button", {
          type: "button", class: "if-add", style: `top:${pos(end) + 8}px`, title: `Add a row of ${FLOW_ROW}px at the bottom of the page`,
          onpointerdown: (e) => e.stopPropagation(),
          onclick: (e) => { e.stopPropagation(); this.addRow(); },
        }, bi("plus-lg", 13));
        fill(bar, segs, divs, add);
        continue;
      }
      const segs = L.map((x) => {
        const a = pos(x.start);
        const len = x.px * v.scale;
        const style = axis === "rows" ? `top:${a}px;height:${len}px` : `left:${a}px;width:${len}px`;
        const alt = x.seg.unit === "px" ? `${+((x.px / total) * 100).toFixed(2)}%` : `${Math.round(x.px)}px`;
        return el("div", { class: `if-seg ${x.seg.unit === "px" ? "px" : "pct"}`, style, title: `${segName(axis, x.index)}: ${sizeText(x.seg)} (${alt}) · ${x.seg.unit === "px" ? "fixed pixels" : "a percent: it adapts"}` },
          len >= 34 ? el("div", { class: "if-size" },
            el("span", { class: "if-num" }, sizeText(x.seg)),
            // its buttons: under the size (columns) or on its right (rows), outside the bar
            el("div", { class: "if-delwrap" },
              el("button", {
                type: "button", class: "if-del if-unit",
                title: x.seg.unit === "px" ? `Make it a percent of ${where} (it adapts when ${where} changes)` : `Make it fixed pixels (it stays when ${where} changes)`,
                onpointerdown: (e) => e.stopPropagation(),
                onclick: (e) => { e.stopPropagation(); this.toggleUnit(x.seg.id); },
              }, x.seg.unit === "px" ? "%" : "px"),
              many ? el("button", {
                type: "button", class: "if-del danger", title: `Delete ${segName(axis, x.index)}`,
                onpointerdown: (e) => e.stopPropagation(),
                onclick: (e) => { e.stopPropagation(); this.remove(x.seg.id); },
              }, bi("trash3", 12)) : null)) : null);
      });
      const divs = L.slice(0, -1).map((x) => el("div", {
        class: `if-div${dragging === `${axis}${x.index}` ? " on" : ""}`, "data-axis": axis, "data-index": String(x.index),
        style: axis === "rows" ? `top:${pos(x.end)}px` : `left:${pos(x.end)}px`,
        title: "Drag to move · click to set the sizes",
      }));
      fill(bar, segs, divs);
    }
  }

  /**
   * The scrollbar of a flow page, just right of the left bar: its track as tall as the page, its thumb
   * as tall as the screen, where the part seen at once is (dragged only when the page is taller).
   */
  drawScroll(on) {
    this.scroll.hidden = !on;
    if (!on) return;
    const v = this.ds.view;
    const PH = pageSize(this.schema)[1];
    const SH = screenSize(this.schema)[1];
    Object.assign(this.scroll.style, { top: `${v.oy}px`, height: `${PH * v.scale}px` });
    Object.assign(this.thumb.style, { top: `${this.scrollY * v.scale}px`, height: `${Math.min(PH, SH) * v.scale}px` });
    this.thumb.classList.toggle("fixed", PH <= SH);
    this.thumb.classList.toggle("on", this.drag?.type === "scroll");
  }

  /** The path of the regions drilled into, at the top left: a click goes back to one of them (or the screen). */
  drawCrumbs() {
    const path = this.fid ? pathTo(this.schema, this.fid) : [];
    const sig = JSON.stringify(path.map((r) => [r.id, r.name, r.color]));
    if (sig === this.crumbSig) return;
    this.crumbSig = sig;
    this.crumbs.hidden = !path.length;
    if (!path.length) return fill(this.crumbs);
    fill(this.crumbs, el("div", { class: "group" },
      el("button", { type: "button", title: "One level up (right click)", onclick: () => this.drillUp() }, bi("arrow-90deg-up", 13)),
      el("button", { type: "button", class: "crumb", title: "Back to the screen (Esc)", onclick: () => this.drill("") }, "Screen"),
      path.map((r, i) => [
        el("span", { class: "sep" }, bi("chevron-right", 10)),
        el("button", {
          type: "button", class: `crumb${i === path.length - 1 ? " on" : ""}`, title: r.id, style: `--c:${r.color}`,
          onclick: () => this.drill(r.id),
        }, el("span", { class: "dot" }), r.name),
      ])));
  }

  /** A flow page: shows or hides the scrollbar, its two dashed lines and the fading outside them. */
  toggleFold() {
    this.showFold = !this.showFold;
    this.render();
  }

  drawRatioBar() {
    const s = this.schema;
    const flow = isFlow(s);
    const sig = JSON.stringify([s.ratio, flow, flow && widthOf(s).px, this.showFold]);
    if (sig === this.ratioSig && this.ratioBar.firstChild) return;
    this.ratioSig = sig;
    // a flow page: the toggle of the scrollbar (the part of the page seen at once), left of the formats
    const fold = flow ? el("div", { class: "group" }, el("button", {
      type: "button", class: this.showFold ? "on" : "", "aria-pressed": String(this.showFold),
      title: this.showFold ? "Hide the scrollbar: the part of the page seen at once" : "Show the scrollbar: the part of the page seen at once (its height on the screen)",
      onclick: () => this.toggleFold(),
    }, bi("arrows-vertical", 14))) : null;
    // a flow page has a width (how wide the site is), not a format: the part seen at once is 1080 px tall
    const cur = widthOf(s);
    const buttons = flow
      ? WIDTH_NAMES.map((w) => el("button", {
        type: "button", class: cur === WIDTHS[w] ? "on" : "", title: `${WIDTHS[w].label}: ${WIDTHS[w].px} px (${WIDTHS[w].tip})`,
        onclick: () => this.setWidth(w),
      }, WIDTHS[w].label))
      : RATIO_NAMES.map((r) => el("button", {
        type: "button", class: s.ratio === r ? "on" : "", title: `${r}: ${RATIOS[r][0]} × ${RATIOS[r][1]} px`,
        onclick: () => this.setRatio(r),
      }, r));
    fill(this.ratioBar, el("div", { class: "if-formats" }, fold, el("div", { class: "group" }, buttons)));
  }
}

/**
 * The canvas: always dark, a dark grey line across all of it from every divider and from the two ends
 * of each axis, and the screen as a light grey border on top (a flow page: all the page, as tall as
 * its rows).
 */
export function drawScreen(ctx, s, view, W, H, { divider = null, background = BG, frame = null, clear = false } = {}) {
  const [SW, SH] = pageSize(s);
  const { ox, oy, scale } = view;
  const F = frame ?? frameOf(s, "");
  // an exported image (clear): the page stays as it is, only the screen has the editor's dark color,
  // and no line of the columns and rows crosses the image
  ctx.fillStyle = background;
  if (clear) ctx.fillRect(ox, oy, SW * scale, SH * scale);
  else ctx.fillRect(0, 0, W, H);
  ctx.lineWidth = 1;
  // the lines of the frame shown: the screen's, or (drilled into a region) the region's
  for (const axis of clear ? [] : AXES) {
    const L = layout(s, axis, F.id);
    const o = axis === "rows" ? F.y : F.x;
    const cuts = [0, ...L.map((x) => x.end)].map((c) => o + c);
    cuts.forEach((c, i) => {
      const on = divider && divider.axis === axis && divider.index === i - 1;
      ctx.strokeStyle = on ? ACCENT : LINE;
      ctx.lineWidth = on ? 2 : 1;
      ctx.beginPath();
      if (axis === "rows") {
        const y = Math.round(oy + c * scale) + 0.5;
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
      } else {
        const x = Math.round(ox + c * scale) + 0.5;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
      }
      ctx.stroke();
    });
  }
  // the screen: only its border
  const x0 = Math.round(ox) + 0.5;
  const y0 = Math.round(oy) + 0.5;
  const x1 = Math.round(ox + SW * scale) + 0.5;
  const y1 = Math.round(oy + SH * scale) + 0.5;
  ctx.save();
  ctx.strokeStyle = SCREEN;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x0, y1);
  ctx.lineTo(x0, y0);
  ctx.lineTo(x1, y0);
  ctx.lineTo(x1, y1);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

/**
 * The regions: each one a rectangle of its color (lightly filled) inside its cells less the margin,
 * its padding a dashed rectangle inside, its name in the top left corner. `lit`: the ones hovered or
 * edited (a thicker border, and their cells dotted when they have a margin); `skip`: one not drawn.
 */
export function drawRegions(ctx, s, view, { lit = new Set(), skip = null, open = "", only = null, labels: withLabels = true } = {}) {
  const { ox, oy, scale } = view;
  ctx.save();
  const skipped = new Set();
  const labels = []; // the names: drawn after all the regions, side by side where they would cover each other
  for (const { region: r } of stackedAll(s)) {
    if (only && !only.has(r.id)) continue;
    // a region being moved is drawn by the editor; the regions inside it go with it
    if (r.id === skip || skipped.has(parentIdOf(s, r.id))) {
      skipped.add(r.id);
      continue;
    }
    const { cells, box, inner } = regionBoxes(s, r);
    const on = lit.has(r.id);
    const R = (b) => [ox + b.x * scale, oy + b.y * scale, b.w * scale, b.h * scale];
    if (on && r.margin) {
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(r.color, 0.8);
      ctx.strokeRect(...R(cells));
    }
    ctx.setLineDash([]);
    ctx.fillStyle = rgba(r.color, on ? 0.22 : 0.14);
    ctx.fillRect(...R(box));
    if (r.padding) {
      ctx.fillStyle = rgba(r.color, 0.12);
      ctx.fillRect(...R(inner));
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(r.color, 0.9);
      ctx.strokeRect(...R(inner));
      ctx.setLineDash([]);
    }
    // its own columns and rows, inside its content (the region drilled into has them as lines across the canvas)
    if (r.id !== open) innerLines(ctx, s, r, view);
    ctx.lineWidth = on ? 3 : 2;
    ctx.strokeStyle = r.color;
    const [x, y, w, h] = R(box);
    ctx.strokeRect(x, y, w, h);
    if (withLabels && w > 30 && h > 4) labels.push({ r, x, y, w });
  }
  // the names: a tab on the top border of each region, outside it (the corner inside stays free for
  // its contents); a tab that would cover another one moves right
  ctx.font = `600 11px ${FONT}`;
  const placed = [];
  for (const { r, x, y, w } of labels) {
    const pin = r.position === "absolute" ? 13 : 0; // an absolute region: a pin before its name
    const tw = Math.min(ctx.measureText(r.name).width + 10 + pin, w);
    const ty = y - LABEL_H + 1; // its bottom on the border
    let lx = x;
    for (const q of placed) if (Math.abs(q.y - ty) < LABEL_H && lx < q.x + q.w + 2 && lx + tw > q.x) lx = q.x + q.w + 2;
    placed.push({ x: lx, y: ty, w: tw });
    ctx.save();
    ctx.beginPath();
    ctx.rect(lx, ty, Math.max(0, Math.min(tw, x + w - lx)), LABEL_H);
    ctx.clip();
    ctx.fillStyle = r.color;
    ctx.beginPath();
    ctx.roundRect(lx, ty, tw, LABEL_H, [3, 3, 0, 0]);
    ctx.fill();
    ctx.fillStyle = contrast(r.color);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    if (pin) {
      const img = iconImage("pin-angle-fill", contrast(r.color));
      if (img) ctx.drawImage(img, lx + 4, ty + 3, 11, 11);
    }
    ctx.fillText(r.name, lx + 5 + pin, ty + LABEL_H / 2 + 0.5);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * The pins of what is linked to other files: a body container with pages and a form linked to a
 * relational scheme, in the top right corner inside its box (none on a box too small to hold one).
 */
export function drawLinkPins(ctx, s, view, { skip = null } = {}) {
  const { ox, oy, scale } = view;
  const at = (box, color) => {
    const w = box.w * scale;
    const h = box.h * scale;
    if (w < 28 || h < 28) return;
    drawPin(ctx, ox + (box.x + box.w) * scale, oy + box.y * scale, color);
  };
  for (const { region: r } of allRegions(s)) if (r.id !== skip && r.body?.pages?.length) at(regionBoxes(s, r).box, r.color);
  for (const { content: c } of allContents(s)) if (c.id !== skip && c.kind === "form" && c.source === "linked" && c.link?.file) at(contentBoxes(s, c).box, c.color ?? FORM.color);
}

/** The height of a region's name tab, above its border (px of the stage). */
const LABEL_H = 17;

/** A border box a little smaller: the cells it touches are the ones it is on (an edge on a line takes no more). */
function shrinkBack(b) {
  return { x: b.x + 1, y: b.y + 1, w: Math.max(0, b.w - 2), h: Math.max(0, b.h - 2) };
}

/** Regions of one space in drawing order: the flow ones, then the absolute ones (on top). */
function stacked(list) {
  return [...list.filter((r) => r.position !== "absolute"), ...list.filter((r) => r.position === "absolute")];
}

/** Every region in drawing order: each space's flow regions then its absolute ones, each followed by what is inside it. */
function stackedAll(s) {
  const out = [];
  const walk = (node) => {
    for (const r of stacked(node.regions ?? [])) {
      out.push({ region: r });
      walk(r);
    }
  };
  walk(s);
  return out;
}

const IMAGE_ICON = "#aeb6bb";
/** The icon of a media on the canvas and in the tree, by what it stands for. */
export const MEDIA_ICONS = { image: "image", video: "play-btn" };
/** Lorem ipsum, a sentence at a time (the text dialog adds 1, 3 or 10 of them). */
const LOREM = [
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
  "Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
  "Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.",
  "Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.",
  "Curabitur pretium tincidunt lacus, nulla gravida orci a odio.",
  "Nullam varius, turpis et commodo pharetra, est eros bibendum elit, nec luctus magna felis sollicitudin mauris.",
  "Integer in mauris eu nibh euismod gravida.",
  "Duis ac tellus et risus vulputate vehicula.",
  "Donec lobortis risus a elit.",
  "Etiam tempor, orci eu lobortis elementum, nibh tellus molestie nunc, non blandit massa enim nec dui.",
  "Praesent elementum facilisis leo, vel fringilla est ullamcorper eget.",
];
const TEXT_INK = "#e9edf0";
let checker = null;

/** The see-through pattern of a media placeholder: a checkerboard of two faint greys. */
function checkerPattern(ctx) {
  if (!checker) {
    checker = document.createElement("canvas");
    checker.width = checker.height = 16;
    const c = checker.getContext("2d");
    c.fillStyle = "rgba(255,255,255,.10)";
    c.fillRect(0, 0, 16, 16);
    c.fillStyle = "rgba(255,255,255,.04)";
    c.fillRect(0, 0, 8, 8);
    c.fillRect(8, 8, 8, 8);
  }
  return ctx.createPattern(checker, "repeat");
}

/**
 * The lines a text makes in a width, at the font set on ctx (its own line breaks kept): { text, last },
 * `last` for the last line of a paragraph (a justified text leaves it as it is).
 */
function wrapLines(ctx, text, width) {
  const out = [];
  for (const para of String(text).split("\n")) {
    const words = para.split(/(\s+)/);
    let line = "";
    for (const w of words) {
      const next = line + w;
      if (line && ctx.measureText(next.trimEnd()).width > width) {
        out.push({ text: line.trimEnd(), last: false });
        line = w.trimStart();
      } else line = next;
    }
    out.push({ text: line.trimEnd(), last: true });
  }
  return out;
}

/** A justified line: its words spread to fill the width (the space shared between them). */
function fillJustified(ctx, line, x, y, width) {
  const words = line.split(/\s+/).filter(Boolean);
  if (words.length < 2) return ctx.fillText(line, x, y);
  const used = words.reduce((n, w) => n + ctx.measureText(w).width, 0);
  const gap = (width - used) / (words.length - 1);
  let at = x;
  for (const w of words) {
    ctx.fillText(w, at, y);
    at += ctx.measureText(w).width + gap;
  }
}

/**
 * The contents: a media is its box filled with a see-through checkerboard and the icon of an image (or a video) as big
 * as fits; a text is its text, wrapped in its box at its size and alignment. A faint dashed border
 * shows each box (solid when `lit`); `skip`: one being moved (the editor draws it).
 */
export function drawContents(ctx, s, view, { lit = new Set(), skip = null, only = null, errors = null, item = 0 } = {}) {
  const { ox, oy, scale } = view;
  // a repeater fed by a body container: its first text shows, in each item, the label of that page
  const labels = pageTexts(s);
  ctx.save();
  for (const { content: c } of allContents(s)) {
    if (c.id === skip || (only && !only.has(c.id))) continue;
    const { box } = contentBoxes(s, c);
    const x = ox + box.x * scale;
    const y = oy + box.y * scale;
    const w = box.w * scale;
    const h = box.h * scale;
    if (w < 1 || h < 1) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    if (c.kind === "form") {
      drawForm(ctx, s, c, view, errors?.get(c.id));
    } else if (c.kind === "media") {
      ctx.fillStyle = checkerPattern(ctx);
      ctx.fillRect(x, y, w, h);
      // the icon as big as fits, square (its own proportions)
      const side = Math.min(w, h) * 0.9;
      const img = iconImage(MEDIA_ICONS[c.media] ?? "image", IMAGE_ICON);
      if (img) {
        ctx.globalAlpha = 0.7;
        ctx.drawImage(img, x + (w - side) / 2, y + (h - side) / 2, side, side);
        ctx.globalAlpha = 1;
      }
    } else {
      const size = textPx(s, c) * scale;
      ctx.font = `${size}px ${FONT}`;
      ctx.fillStyle = TEXT_INK;
      ctx.textBaseline = "top";
      ctx.textAlign = c.align === "justify" ? "left" : c.align;
      const lines = wrapLines(ctx, labels.get(c.id)?.[item] ?? c.text, w);
      const lh = size * 1.25;
      const total = lines.length * lh;
      let ty = c.valign === "middle" ? y + (h - total) / 2 : c.valign === "bottom" ? y + h - total : y;
      const tx = c.align === "center" ? x + w / 2 : c.align === "right" ? x + w : x;
      for (const line of lines) {
        // justified: every line but the last of a paragraph fills the width
        if (c.align === "justify" && !line.last) fillJustified(ctx, line.text, x, ty + (lh - size) / 2, w);
        else ctx.fillText(line.text, tx, ty + (lh - size) / 2);
        ty += lh;
      }
    }
    ctx.restore();
    const on = lit.has(c.id);
    ctx.save();
    ctx.lineWidth = on ? 2 : 1;
    ctx.strokeStyle = on ? ACCENT : "rgba(233,237,240,.28)";
    if (!on) ctx.setLineDash([4, 3]);
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * A form: lightly tinted in its color; each field its label (above or on the left) and its box with
 * the text, and on the right of the box what its type shows: up / down arrows (number), a clock
 * (datetime), a chevron (dropdown). (Linked: for now drawn as its local fields.)
 */
function drawForm(ctx, s, c, view, error) {
  const { ox, oy, scale } = view;
  const { box } = contentBoxes(s, c);
  const X = (v) => ox + v * scale;
  const Y = (v) => oy + v * scale;
  ctx.fillStyle = rgba(c.color, 0.2);
  ctx.fillRect(X(box.x), Y(box.y), box.w * scale, box.h * scale);
  const font = FIELD_FONT * scale;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  // a linked form whose scheme can't be read: a red band at its top, over the fields
  const BAND = 24; // px of the screen: the fields go down by as much
  const errorBand = () => {
    if (!error) return;
    const h = BAND * scale;
    ctx.fillStyle = "rgba(192,57,43,.92)";
    ctx.fillRect(X(box.x), Y(box.y), box.w * scale, h);
    ctx.font = `600 ${font}px ${FONT}`;
    ctx.fillStyle = "#ffffff";
    ctx.save();
    ctx.beginPath();
    ctx.rect(X(box.x), Y(box.y), box.w * scale, h);
    ctx.clip();
    ctx.fillText(`⚠ ${error}`, X(box.x + 10), Y(box.y) + h / 2);
    ctx.restore();
  };
  const dy = error ? BAND : 0;
  for (const f of formLayout(s, c)) {
    const L = { ...f.label, y: f.label.y + dy };
    const K = { ...f.control, y: f.control.y + dy };
    // the label
    ctx.font = `600 ${font}px ${FONT}`;
    ctx.fillStyle = TEXT_INK;
    const ly = c.label === "left" ? L.y + L.h / 2 : L.y + L.h / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(X(L.x), Y(L.y), L.w * scale, L.h * scale);
    ctx.clip();
    ctx.fillText(f.field.label, X(L.x), Y(ly));
    ctx.restore();
    // the box
    const r = 4 * scale;
    ctx.beginPath();
    ctx.roundRect(X(K.x) + 0.5, Y(K.y) + 0.5, K.w * scale - 1, K.h * scale - 1, r);
    ctx.fillStyle = "rgba(255,255,255,.05)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(c.color, 0.8);
    ctx.stroke();
    // what its type shows on the right (24 px), then the text
    const iw = f.field.type === "text" ? 0 : 28;
    const cx = X(K.x + K.w - 16);
    const cy = Y(K.y + K.h / 2);
    if (f.field.type === "number") {
      const a = 4 * scale;
      ctx.fillStyle = "rgba(233,237,240,.75)";
      ctx.beginPath();
      ctx.moveTo(cx - a, cy - 2 * scale);
      ctx.lineTo(cx + a, cy - 2 * scale);
      ctx.lineTo(cx, cy - 2 * scale - a * 1.2);
      ctx.closePath();
      ctx.moveTo(cx - a, cy + 2 * scale);
      ctx.lineTo(cx + a, cy + 2 * scale);
      ctx.lineTo(cx, cy + 2 * scale + a * 1.2);
      ctx.closePath();
      ctx.fill();
    } else if (f.field.type !== "text") {
      const img = iconImage(f.field.type === "datetime" ? "clock" : "chevron-down", "#c8cfd4");
      const sz = 16 * scale;
      if (img) ctx.drawImage(img, cx - sz / 2, cy - sz / 2, sz, sz);
    }
    if (f.field.text) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(X(K.x + 12), Y(K.y), Math.max(0, (K.w - 24 - iw) * scale), K.h * scale);
      ctx.clip();
      ctx.font = `${font}px ${FONT}`;
      ctx.fillStyle = "rgba(233,237,240,.8)";
      ctx.fillText(f.field.text, X(K.x + 12), cy);
      ctx.restore();
    }
  }
  errorBand();
}

/** A region's own columns and rows, dashed inside its first item (its content, for a region that does not repeat). */
function innerLines(ctx, s, r, view) {
  if (r.columns.length < 2 && r.rows.length < 2) return;
  const { ox, oy, scale } = view;
  const { item } = regionBoxes(s, r);
  const ix = ox + item.x * scale;
  const iy = oy + item.y * scale;
  const iw = item.w * scale;
  const ih = item.h * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ix, iy, iw, ih);
  ctx.clip();
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = rgba(r.color, 0.55);
  ctx.beginPath();
  for (const x of layout(s, "columns", r.id).slice(0, -1)) {
    const X = Math.round(ix + x.end * scale) + 0.5;
    ctx.moveTo(X, iy);
    ctx.lineTo(X, iy + ih);
  }
  for (const x of layout(s, "rows", r.id).slice(0, -1)) {
    const Y = Math.round(iy + x.end * scale) + 0.5;
    ctx.moveTo(ix, Y);
    ctx.lineTo(ix + iw, Y);
  }
  ctx.stroke();
  ctx.restore();
}

/** The ids of what is inside a region, at any depth: its regions and contents, and theirs. */
function insideIds(r) {
  const ids = new Set();
  const walk = (node) => {
    for (const c of node.contents ?? []) ids.add(c.id);
    for (const x of node.regions ?? []) {
      ids.add(x.id);
      walk(x);
    }
  };
  walk(r);
  return ids;
}

/**
 * The repeaters: after their first item (drawn as any region's content), the other items, copies
 * of it a little faded (they are not edited, the first one is), inside the repeater's content, with
 * a dashed line between two items. `only`: just these repeaters (a copy of a repeater inside one).
 */
export function drawRepeats(ctx, s, view, { only = null } = {}) {
  const { ox, oy, scale } = view;
  for (const { region: r } of stackedAll(s)) {
    if (!r.repeat || (only && !only.has(r.id))) continue;
    const { inner, item, items } = regionBoxes(s, r);
    const ix = ox + inner.x * scale;
    const iy = oy + inner.y * scale;
    const iw = inner.w * scale;
    const ih = inner.h * scale;
    const ids = insideIds(r);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ix, iy, iw, ih);
    ctx.clip();
    for (let k = 1; k < items; k++) {
      const dy = k * item.h * scale;
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = rgba(r.color, 0.9);
      ctx.beginPath();
      ctx.moveTo(ix, Math.round(iy + dy) + 0.5);
      ctx.lineTo(ix + iw, Math.round(iy + dy) + 0.5);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(0, dy);
      ctx.globalAlpha = 0.55;
      innerLines(ctx, s, r, view);
      if (ids.size) {
        drawRegions(ctx, s, view, { only: ids, labels: false });
        drawContents(ctx, s, view, { only: ids, item: k });
        drawRepeats(ctx, s, view, { only: ids });
      }
      ctx.restore();
    }
    ctx.restore();
  }
}

/** The id of the region around a region ("" on the screen). */
function parentIdOf(s, id) {
  return allRegions(s).find((x) => x.region.id === id)?.parent?.id ?? "";
}

/** Black or white, whichever reads better on a color. */
function contrast(hex) {
  const n = parseInt(hex.slice(1), 16);
  const l = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return l > 150 ? "#101417" : "#ffffff";
}

/**
 * The scheme as an image: the screen with its regions and contents and the two bars with the sizes.
 * For the AI chat (no `cell`) a PNG at most 1400 px wide or tall, with the lines of the columns and rows; an
 * export at the real size of the screen, PNG or SVG (`format`), without those lines: the screen keeps
 * its dark color (the mockup itself), the rest of the image is transparent (no background to choose).
 */
// ------------------------------------------------------------------ section rows

/**
 * The schemes of the section rows of a page, read from the server into `cache` (file → { key, doc } or
 * { error }), and level by level those of their own sections (up to MAX_DEPTH). Each file is fetched
 * at most once a call; one already in the cache only with `force`.
 */
export async function fetchSections(schema, cache = new Map(), force = false) {
  const done = new Set();
  let level = sectionFiles(schema);
  for (let depth = 0; level.length && depth < MAX_DEPTH; depth++) {
    const next = [];
    for (const f of level) {
      if (done.has(f)) continue;
      done.add(f);
      if (force || !cache.has(f)) {
        const r = await api.get(`/api/scheme?file=${encodeURIComponent(f)}`).catch((e) => ({ error: String(e?.message ?? e) }));
        cache.set(f, r.error || !r.doc ? { error: r.error ?? `${f} can't be read` } : { key: r.file ?? f, doc: r.doc });
      }
      const v = cache.get(f);
      if (v.doc?.type === "interface") next.push(...sectionFiles(v.doc.schema));
    }
    level = next;
  }
  return cache;
}

/** A reader of the sections already fetched, for resolveSections: { key, doc }, or it throws why not. */
export const readFrom = (docs) => (f) => {
  const v = docs.get(f);
  if (!v) throw new Error(`${f}: not read yet`);
  if (v.error) throw new Error(v.error);
  return v;
};

/**
 * The section rows of a flow page: the scheme of each one laid out in it at the page's width (read only,
 * its own sections too), with a tag naming its file; a section that can't be read (or makes a cycle,
 * `errors`): an error over the row.
 */
export function drawSections(ctx, s, view, docs, { errors = new Map(), depth = 0 } = {}) {
  if (!isFlow(s)) return;
  const PW = pageSize(s)[0];
  const { scale } = view;
  for (const x of layout(s, "rows")) {
    if (!x.seg.section) continue;
    const file = x.seg.section.file;
    const X = view.ox;
    const Y = view.oy + x.start * scale;
    const W = PW * scale;
    const H = x.px * scale;
    if (W < 2 || H < 2) continue;
    const got = docs.get(file);
    const doc = got?.doc?.type === "interface" ? got.doc : null;
    const error = got?.error ?? errors.get(file) ?? (got?.doc && !doc ? `${file} is not a wireframe` : null);
    ctx.save();
    ctx.beginPath();
    ctx.rect(X, Y, W, H);
    ctx.clip();
    ctx.fillStyle = BG;
    ctx.fillRect(X, Y, W, H);
    if (doc && !error) {
      const sub = structuredClone(doc.schema);
      sub.viewport = [Math.max(1, PW), Math.max(1, x.px)];
      refit(sub);
      const sv = { ox: X, oy: Y, scale };
      drawRegions(ctx, sub, sv);
      drawContents(ctx, sub, sv);
      drawRepeats(ctx, sub, sv);
      if (depth < MAX_DEPTH) drawSections(ctx, sub, sv, docs, { depth: depth + 1 });
    } else if (!error) {
      ctx.fillStyle = rgba(SECTION_COLOR, 0.08);
      ctx.fillRect(X, Y, W, H);
      ctx.font = `600 12px ${FONT}`;
      ctx.fillStyle = rgba(SECTION_COLOR, 0.95);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`Section · ${file} · loading…`, X + W / 2, Y + H / 2);
    }
    ctx.restore();
    // its border, dashed, and the tag with its file at the top left
    ctx.save();
    ctx.strokeStyle = rgba(SECTION_COLOR, 0.85);
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(X + 0.5, Y + 0.5, W - 1, H - 1);
    ctx.restore();
    // the tag stays inside the section (a narrow page, Xs: its file is cut)
    const tag = `Section · ${file}`;
    ctx.save();
    ctx.beginPath();
    ctx.rect(X, Y, W, H);
    ctx.clip();
    ctx.font = `600 11px ${FONT}`;
    const tw = ctx.measureText(tag).width + 14;
    ctx.fillStyle = rgba(SECTION_COLOR, 0.92);
    ctx.fillRect(X, Y, Math.min(tw, W), 20);
    ctx.fillStyle = contrast(SECTION_COLOR);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(tag, X + 7, Y + 10);
    ctx.restore();
    if (error) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(X, Y, W, H);
      ctx.clip();
      ctx.fillStyle = "rgba(60,10,10,.72)";
      ctx.fillRect(X, Y + 20, W, Math.max(0, H - 20));
      ctx.font = `600 13px ${FONT}`;
      ctx.fillStyle = "#ff8a7e";
      ctx.textAlign = "center";
      ctx.fillText(`⚠ ${file}: ${error}`, X + W / 2, Y + H / 2);
      ctx.restore();
    }
  }
  ctx.textAlign = "left";
}

export async function renderImage(schema, { cell, format = "png" } = {}) {
  const [SW, SH] = pageSize(schema);
  await iconsReady([
    ...allRegions(schema).filter((x) => x.region.position === "absolute").map((x) => ["pin-angle-fill", contrast(x.region.color)]),
    ...Object.values(MEDIA_ICONS).map((n) => [n, IMAGE_ICON]),
    ["clock", "#c8cfd4"], ["chevron-down", "#c8cfd4"],
  ]);
  const scale = cell ? 1 : Math.min(1, 1400 / Math.max(SW, SH));
  const top = BAR + LABEL_H + 2; // the screen starts lower: the names of the regions at its top sit above it
  const W = Math.ceil(BAR + SW * scale + 1);
  const H = Math.ceil(top + SH * scale + 1);
  const img = newImage(W, H, cell ? { format, background: "transparent" } : { background: BG });
  const ctx = img.ctx;
  const view = { ox: BAR, oy: top, scale };
  drawScreen(ctx, schema, view, W, H, { clear: !!cell });
  drawSections(ctx, schema, view, await fetchSections(schema));
  drawRegions(ctx, schema, view);
  drawContents(ctx, schema, view);
  drawRepeats(ctx, schema, view);
  // a flow page: where the screen ends at first (what is seen without scrolling), dashed
  if (isFlow(schema) && screenSize(schema)[1] < SH) {
    const y = Math.round(top + screenSize(schema)[1] * scale) + 0.5;
    ctx.save();
    ctx.strokeStyle = FOLD;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(BAR, y);
    ctx.lineTo(W, y);
    ctx.stroke();
    ctx.restore();
  }
  // the bars, with the sizes (transparent behind them in an export)
  if (!cell) {
    ctx.fillStyle = "#0d1215";
    ctx.fillRect(0, 0, W, BAR);
    ctx.fillRect(0, 0, BAR, H);
  }
  ctx.font = `600 11px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const axis of AXES) {
    for (const x of layout(schema, axis)) {
      const a = (axis === "rows" ? top : BAR) + x.start * scale;
      const len = x.px * scale;
      ctx.fillStyle = x.seg.unit === "px" ? "#f2c6a0" : "#a9c7ec"; // the unit: pastel peach px, pastel blue %
      if (axis === "rows") ctx.fillRect(3, a + 1, BAR - 6, len - 2);
      else ctx.fillRect(a + 1, 3, len - 2, BAR - 6);
      ctx.fillStyle = "#101417";
      const label = sizeText(x.seg);
      if (ctx.measureText(label).width + 6 > len) continue;
      ctx.save();
      if (axis === "rows") {
        ctx.translate(BAR / 2, a + len / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(label, 0, 1);
      } else ctx.fillText(label, a + len / 2, BAR / 2 + 1);
      ctx.restore();
    }
  }
  return img.done();
}
