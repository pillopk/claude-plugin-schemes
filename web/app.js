// The shell: the top bar (chat, one tab per scheme, New, Open), the Save toolbar, the tools, the
// side column (Legend / Description), the link with the server (state, live document, events),
// undo / redo and the keyboard.
import { closeHelp, help, helpTab, hideHelp, initHelp, openHelp } from "./help.js";
import { bi, loadIcons } from "./icons.js";
import { numField } from "./numfield.js";
import { initOpen } from "./open.js";
import { iconBrowser, paletteEl, paletteState } from "./pickers.js";
import { GridEditor, renderImage as renderGridImage } from "./types/grid/editor.js";
import { GridLegend } from "./types/grid/legend.js";
import { RelationalEditor, renderImage as renderRelationalImage } from "./types/relational/editor.js";
import { RelationalLegend } from "./types/relational/legend.js";
import { FlowEditor, renderImage as renderFlowImage } from "./types/flow/editor.js";
import { FlowLegend } from "./types/flow/legend.js";
import { InterfaceEditor, renderImage as renderInterfaceImage } from "./types/interface/editor.js";
import { InterfaceLegend } from "./types/interface/legend.js";
import { SoftwareEditor, renderImage as renderSoftwareImage } from "./types/software/editor.js";
import { SoftwareLegend } from "./types/software/legend.js";
import { $, api, el, fill, mod, toast, typing } from "./util.js";
import { schemeDocs } from "./schema.js";
import { docLabel, MAX_DOCS } from "./types/software/model.js";

const client = `c${Math.random().toString(36).slice(2, 10)}`;
const app = { tabs: [], active: null, root: null, docs: new Map(), identity: null, types: [] };
const HISTORY = 200;

await loadIcons();

const stage = $("#stage");

/** What the editors tell the shell, the same for every kind of scheme. */
const hooks = {
  onCommit: (ds) => commit(ds),
  // a change in progress (typing, dragging): the legend follows, and the server too (the AI chat reads it), without an undo step
  onLive: (ds) => {
    legend.render();
    if (ds) scheduleSync(ds);
  },
  onTool: () => {
    // choosing a tool shows the Legend, where its color / icon is marked (unless the editor keeps the tab shown: a stencil)
    if (editor.tool && !editor.keepPane?.()) showPane("legend");
    renderTools();
    legend.refreshMarks();
    hint();
  },
  onSelection: (ds, info) => api.post("/api/selection", { tab: ds.id, selection: info }),
  pickColor: () => openColorPicker(),
  pickIcon: () => openIconPicker(),
  modal: (opts) => modal(opts),
  confirm: (...a) => confirm(...a),
  schemeColors: () => schemeColors(),
  showPane: (p) => showPane(p),
  // the path of a tab's file as the server writes it (null: never saved): a section row can't include its own page
  ownPath: (ds) => app.tabs?.find((t) => t.id === ds?.id)?.path ?? null,
  pickScheme: (opts) => pickScheme(opts),
};

/** The editor, legend and image of each kind of scheme: made the first time a scheme of that kind is shown. */
const KINDS = {
  grid: { Editor: GridEditor, Legend: GridLegend, renderImage: renderGridImage },
  relational: { Editor: RelationalEditor, Legend: RelationalLegend, renderImage: renderRelationalImage },
  flow: { Editor: FlowEditor, Legend: FlowLegend, renderImage: renderFlowImage },
  interface: { Editor: InterfaceEditor, Legend: InterfaceLegend, renderImage: renderInterfaceImage },
  software: { Editor: SoftwareEditor, Legend: SoftwareLegend, renderImage: renderSoftwareImage },
};
const made = new Map();
function uiFor(type) {
  const t = KINDS[type] ? type : "grid";
  let u = made.get(t);
  if (!u) {
    const ed = new KINDS[t].Editor(stage, hooks);
    wrapEditor(ed);
    const lg = new KINDS[t].Legend($("#pane-legend"), ed, { confirm, modal, colorPanel: (anchor, opts) => legendColorPanel(anchor, opts) });
    // the Styles tab follows the legend: shown only when the scheme has styles (legend.renderStyles)
    const renderLegend = lg.render.bind(lg);
    lg.render = (...a) => {
      renderLegend(...a);
      if (legend === lg) renderStyles();
    };
    u = { type: t, editor: ed, legend: lg, renderImage: KINDS[t].renderImage };
    made.set(t, u);
    ed.setVisible(false);
  }
  return u;
}
let ui = uiFor("grid");
let editor = ui.editor;
let legend = ui.legend;
editor.setVisible(true);

// ---------------------------------------------------------------- documents and history

/** The live state of a tab in the browser. */
function docState(id, r) {
  return { id, version: r.version, dirty: r.dirty, doc: r.doc, history: [JSON.stringify(r.doc.schema)], hpos: 0, view: null, status: "saved" };
}

async function docOf(id) {
  let ds = app.docs.get(id);
  if (ds) return ds;
  const r = await api.get(`/api/doc?tab=${encodeURIComponent(id)}`);
  if (r.error) return null;
  ds = docState(id, r);
  app.docs.set(id, ds);
  return ds;
}

/** A finished change: one step of undo, then the server gets the document. */
function commit(ds) {
  const snap = JSON.stringify(ds.doc.schema);
  if (snap !== ds.history[ds.hpos]) {
    ds.history.splice(ds.hpos + 1);
    ds.history.push(snap);
    if (ds.history.length > HISTORY) ds.history.shift();
    ds.hpos = ds.history.length - 1;
  }
  legend.render();
  scheduleSync(ds);
}

function undo(step) {
  const ds = editor.ds;
  if (!ds) return;
  // an edit in progress (a box, or a relational link) becomes one undo step, then it is undone like any other
  if (editor.editing) editor.finishEdit(true);
  if (editor.linkEdit) editor.finishLinkEdit?.(true);
  const to = ds.hpos + step;
  if (to < 0 || to >= ds.history.length) return;
  ds.hpos = to;
  ds.doc.schema = JSON.parse(ds.history[to]);
  editor.changed();
  legend.render();
  showDescription();
  scheduleSync(ds);
}

function scheduleSync(ds) {
  ds.status = "pending";
  renderTabs();
  clearTimeout(ds.syncTimer);
  ds.syncTimer = setTimeout(() => flushSync(ds), 250);
}

async function flushSync(ds) {
  clearTimeout(ds.syncTimer);
  ds.syncTimer = null;
  const r = await api.post("/api/doc", { tab: ds.id, doc: ds.doc, base: ds.version, client });
  if (r.status === 200) {
    ds.version = Math.max(ds.version, r.version);
    ds.status = ds.syncTimer ? "pending" : "saved";
  } else if (r.status === 409) {
    toast("The scheme changed meanwhile (the AI chat?): reloaded", true);
    ds.status = "saved";
    await reloadDoc(ds, true);
  } else {
    ds.status = "error";
    toast(`Not sent to the server: ${r.error ?? "server unreachable"}`, true);
  }
  renderTabs();
}

/** The server's document replaces ours (the AI chat's edit, a save, a change on disk): one more undo step. */
async function reloadDoc(ds, force = false) {
  const r = await api.get(`/api/doc?tab=${encodeURIComponent(ds.id)}`);
  if (r.error || (!force && r.version <= ds.version)) return;
  clearTimeout(ds.syncTimer);
  ds.syncTimer = null;
  ds.version = r.version;
  ds.dirty = r.dirty;
  const changed = JSON.stringify(r.doc.schema) !== JSON.stringify(ds.doc.schema);
  ds.doc = r.doc;
  if (changed) {
    ds.history.splice(ds.hpos + 1);
    ds.history.push(JSON.stringify(ds.doc.schema));
    ds.hpos = ds.history.length - 1;
  }
  if (editor.ds === ds) {
    editor.changed();
    legend.render();
    showDescription();
  }
  renderTabs();
}

// ---------------------------------------------------------------- state from the server

async function loadState() {
  const s = await api.get("/api/state");
  showIdentity(s.identity);
  app.root = s.root;
  app.tabs = s.tabs;
  app.types = s.types ?? [];
  for (const id of [...app.docs.keys()]) if (!app.tabs.some((t) => t.id === id)) app.docs.delete(id);
  for (const t of app.tabs) {
    const ds = app.docs.get(t.id);
    if (ds) {
      ds.dirty = t.dirty;
      if (t.name !== ds.doc.name) ds.doc.name = t.name;
    }
  }
  if (!app.active || !app.tabs.some((t) => t.id === app.active)) app.active = s.active;
  $("#new-btn").disabled = !app.root;
  $("#open-btn").disabled = !app.root;
  renderProjectBar();
  // the first time the editor opens with no scheme open, the guide is opened (and selected)
  if (!app.started) {
    app.started = true;
    if (!app.tabs.length) openHelp();
  }
  renderTabs();
  await show(app.active);
}

function showIdentity(id) {
  if (!id) return;
  const hue = (id.port * 67) % 360;
  const color = `hsl(${hue} 70% 62%)`;
  document.documentElement.style.setProperty("--chat", color);
  if (app.identity?.port !== id.port) {
    const icon = $('link[rel="icon"]');
    fetch("favicon.svg").then(async (response) => {
      if (!response.ok) return;
      const svg = (await response.text()).replace("#ffb347", color);
      if (app.identity?.port === id.port) icon.href = "data:image/svg+xml," + encodeURIComponent(svg);
    }).catch(() => {}); // Keep the static icon if the request fails.
  }
  app.identity = id;
  fill($("#who"), el("span", { class: "chat" }), el("span", { class: "label" }, id.label), el("span", { class: "port" }, `:${id.port}`));
  document.title = id.version ? `Schemes ${id.version}` : "Schemes";
}

async function show(id) {
  const empty = $("#empty");
  api.tab = id ?? null;
  // an example of the plugin needs no project folder
  if (!app.root && !isExample(id)) {
    setDoc(null);
    fill(empty, el("div", {}, bi("folder2-open", 28), el("strong", {}, "No project folder yet"), "Ask the AI chat to open Schemes (/schemes:open): it asks which folder to work in."));
    empty.hidden = false;
    return;
  }
  if (!id) {
    setDoc(null);
    fill(empty, el("div", {}, bi("grid-3x3", 28), el("strong", {}, "No open scheme"), "Create one with “+ New” or open one with “+ Open”, or ask the AI chat."));
    empty.hidden = false;
    return;
  }
  const ds = await docOf(id);
  if (id !== app.active) return;
  empty.hidden = !!ds;
  if (!ds) {
    fill(empty, el("div", {}, el("strong", {}, "Can't read this scheme")));
    setDoc(null);
    return;
  }
  if (editor.ds !== ds) setDoc(ds);
}

function setDoc(ds) {
  // another kind of scheme: its own editor and legend take the stage
  const type = ds ? (KINDS[ds.doc.type] ? ds.doc.type : "grid") : ui.type;
  if (type !== ui.type) {
    editor.setDoc(null);
    editor.setVisible(false);
    legend.pending = false;
    closePopover();
    ui = uiFor(type);
    editor = ui.editor;
    legend = ui.legend;
    editor.setVisible(true);
  }
  if (editor.ds === ds) return;
  editor.setDoc(ds);
  legend.render();
  showDescription();
  renderTools();
  hint();
}

function renderTabs() {
  fill($("#tabs"), help.open ? helpTab() : null, app.tabs.map((t) => {
    const ds = app.docs.get(t.id);
    const dirty = ds?.dirty ?? t.dirty;
    const status = ds?.status === "pending" || ds?.status === "error" ? ds.status : t.stale ? "stale" : dirty ? "dirty" : "saved";
    const tip = t.example ? `An example of the plugin: you can change it, it can't be saved${dirty ? " — changed" : ""}` : `${t.path ?? "never saved"}${dirty ? " — unsaved changes" : ""}${t.stale ? " — the file changed on disk" : ""}`;
    return el("div", {
      class: `tab${t.id === app.active && !help.shown ? " active" : ""}${dirty ? " is-dirty" : ""}${t.example ? " example" : ""}`, role: "tab", title: tip,
      onclick: () => activate(t.id, true),
      onauxclick: (e) => { if (e.button === 1) closeTab(t); },
    },
    el("span", { class: `dot ${status}` }),
    t.example ? bi("lightbulb", 12) : null,
    t.name,
    el("button", { class: "x", title: "Close", onclick: (e) => { e.stopPropagation(); closeTab(t); } }, "×"));
  }));
  renderStale();
}

/**
 * The active tab's file changed on disk while it has unsaved changes: a bar over the canvas says so,
 * with the two ways out: the file (the changes are lost) or the changes (the next save overwrites it).
 * An example of the plugin has its own bar instead: it can be changed, not saved.
 */
function renderStale() {
  const t = app.tabs.find((x) => x.id === app.active);
  const bar = $("#stale-bar");
  bar.classList.toggle("example", !!t?.example);
  if (t?.example) {
    fill(bar, bi("lightbulb", 14), el("span", { class: "msg" }, el("b", {}, t.name), " is an example of the plugin: change it as you like, it can't be saved."));
    bar.hidden = false;
    return;
  }
  if (!t?.stale) {
    bar.hidden = true;
    return fill(bar);
  }
  const reload = async () => {
    const ok = await confirm(`Reload ${t.path}?`, "Its unsaved changes in this tab will be lost: the file on disk takes their place.", "Reload from disk");
    if (!ok) return;
    const ds = app.docs.get(t.id);
    if (ds) {
      clearTimeout(ds.syncTimer); // what was still to be sent is dropped with the rest
      ds.syncTimer = null;
    }
    const r = await api.post("/api/reload", { tab: t.id });
    if (r.error) toast(r.error, true);
  };
  const keep = async () => {
    const r = await api.post("/api/keep-mine", { tab: t.id });
    if (r.error) toast(r.error, true);
  };
  fill(bar,
    bi("exclamation-triangle-fill", 14),
    el("span", { class: "msg" }, el("b", {}, t.path), " changed on disk, and this tab has unsaved changes."),
    el("button", { type: "button", title: "Drop the unsaved changes and show the file as it is on disk", onclick: reload }, "Reload from disk"),
    el("button", { type: "button", title: "Keep the changes of this tab: saving will overwrite the file", onclick: keep }, "Keep mine"));
  bar.hidden = false;
}

/** A tab of one of the plugin's examples: changed freely, never saved. */
const isExample = (id) => !!app.tabs.find((t) => t.id === id)?.example;

async function closeTab(t) {
  const ds = app.docs.get(t.id);
  if (ds?.syncTimer) await flushSync(ds);
  // an example is never saved: closing it asks nothing
  if (!t.example && (ds?.dirty ?? t.dirty)) {
    const ok = await confirm(`Close ${t.name}?`, "It has unsaved changes: they will be lost.", "Close without saving");
    if (!ok) return;
  }
  api.post("/api/close", { tab: t.id });
}

async function activate(id, tell) {
  if (id === app.active && editor.ds?.id === id && !help.shown) return;
  app.active = id;
  hideHelp();
  renderTabs();
  if (tell) api.post("/api/activate", { tab: id });
  await show(id);
}

// ---------------------------------------------------------------- top bar: New, Open

function closeMenus() {
  for (const m of document.querySelectorAll(".menu")) {
    m.hidden = true;
    fill(m);
  }
  closePopover();
}

async function newScheme(type) {
  closeMenus();
  const r = await api.post("/api/new", { type });
  if (r.status !== 200) return toast(r.error ?? "Can't create the scheme", true);
  app.active = r.tab;
  hideHelp();
  await loadState();
}

$("#new-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  if (app.types.length <= 1) return newScheme(app.types[0]?.type ?? "grid");
  const menu = $("#new-menu");
  if (!menu.hidden) return closeMenus();
  closeMenus();
  fill(menu, el("div", { class: "title" }, "New scheme"), el("div", { class: "list" }, app.types.map((t) => el("button", { type: "button", onclick: () => newScheme(t.type) }, t.title))));
  menu.hidden = false;
});

/** The menu of the project's .schema files (Import legend, a link to another scheme): a filter and a list; `pick(file)` on choice. */
async function fileMenu(menu, query, title, pick) {
  if (!menu.hidden) return closeMenus();
  closeMenus();
  const r = await api.get(`/api/files${query}`);
  const files = (r.files ?? []).sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  const openFile = (f) => {
    closeMenus();
    pick(f);
  };
  const list = el("div", { class: "list" });
  const input = el("input", { type: "text", placeholder: "Filter", spellcheck: "false", autocomplete: "off", "aria-label": "Filter the files" });
  let shown = files;
  const update = () => {
    const q = input.value.trim().toLowerCase();
    shown = q ? files.filter((f) => f.name.toLowerCase().includes(q)) : files;
    fill(list, shown.length
      ? shown.map((f) => {
        const cut = f.name.lastIndexOf("/") + 1;
        // the type of the scheme on the right (its title: Relational, Flowchart…)
        const type = app.types.find((t) => t.type === f.type)?.title ?? "?";
        return el("button", { type: "button", title: f.file, onclick: () => openFile(f.file) },
          el("span", { class: "fpath" }, cut ? el("span", { class: "dir" }, f.name.slice(0, cut)) : null, el("span", { class: "fname" }, f.name.slice(cut))),
          el("span", { class: "ftype", title: f.type ? `${type} scheme` : "Not a scheme that can be read" }, type));
      })
      : [el("div", { class: "empty" }, files.length ? "No file matches" : "No other .schema file in the project folder")]);
  };
  input.addEventListener("input", update);
  input.addEventListener("keydown", (k) => {
    k.stopPropagation();
    if (k.key === "Enter" && shown[0]) openFile(shown[0].file);
    else if (k.key === "Escape") closeMenus();
  });
  fill(menu, el("div", { class: "title", title: r.root }, title ?? ((r.root ?? "").split("/").pop() || "Files")), el("div", { class: "filter" }, input), list);
  update();
  menu.hidden = false;
  input.focus();
}

// + Open: the dialog with the tree of the project folder (web/open.js)
const openDialog = initOpen({
  types: () => app.types,
  onOpened: (tab) => {
    app.active = tab;
    hideHelp();
  },
});
$("#open-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  closeMenus();
  openDialog.open();
});

/**
 * A scheme of the project picked from the same drop-down as + Open, next to `anchor` (a flowchart's
 * subprocess links to it). onPick(path): relative to the project folder.
 */
function pickScheme({ title, anchor, onPick }) {
  const menu = $("#link-menu");
  const st = stage.getBoundingClientRect();
  const a = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(st.width - 430, a.left - st.left))}px`;
  menu.style.top = `${a.bottom - st.top + 6}px`;
  const root = app.root ? `${app.root.replace(/\/$/, "")}/` : null;
  fileMenu(menu, editor.ds ? `?except=${encodeURIComponent(editor.ds.id)}` : "", title, (file) => onPick(root && file.startsWith(root) ? file.slice(root.length) : file));
}

/** Import legend: the colors and icons of another scheme, with their descriptions, join this legend. */
function importLegend() {
  const ds = editor.ds;
  if (!ds) return;
  fileMenu($("#import-menu"), `?except=${encodeURIComponent(ds.id)}`, "Import the legend of…", async (f) => {
    if (ds.syncTimer) await flushSync(ds);
    const r = await api.post("/api/import-legend", { tab: ds.id, file: f });
    if (r.status !== 200) return toast(r.error ?? "Can't import the legend", true);
    showPane("legend");
    const added = r.colors + r.icons;
    toast(added || r.described ? `From ${r.from}: ${r.colors} colors, ${r.icons} icons added${r.described ? `, ${r.described} descriptions filled` : ""}` : `Nothing new in the legend of ${r.from}`);
  });
}

for (const m of document.querySelectorAll(".menu, #popover")) m.addEventListener("pointerdown", (e) => e.stopPropagation());
document.addEventListener("pointerdown", () => closeMenus());

// ---------------------------------------------------------------- Save

async function save() {
  const ds = editor.ds;
  if (!ds) return;
  if (isExample(ds.id)) return toast("Examples can't be saved: start a scheme of your own with + New");
  if (ds.syncTimer) await flushSync(ds);
  const input = el("input", { type: "text", value: ds.doc.name, spellcheck: "false", autocomplete: "off" });
  const where = el("div", { class: "where" });
  const err = el("div", { class: "err" });
  let timer;
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const r = await api.post("/api/target", { tab: ds.id, name: input.value });
      if (r.status !== 200) {
        where.textContent = "";
        err.textContent = r.error ?? "";
        return;
      }
      err.textContent = "";
      fill(where, "→ ", el("code", {}, r.path), r.exists ? el("span", { class: "warn" }, " · already exists") : null);
    }, 120);
  };
  input.addEventListener("input", check);
  check();
  const ok = await modal({
    title: "Save scheme",
    body: [el("label", { class: "lbl" }, "Name"), input, where, err],
    ok: "Save",
    focus: input,
    select: true,
  });
  if (!ok) return;
  let r = await api.post("/api/save", { tab: ds.id, name: input.value });
  if (r.status === 409 && r.exists) {
    const name = input.value.trim().replace(/\.schema$/i, "");
    const again = await confirm("Overwrite?", `“${name}.schema” already exists in this folder. Replace it with this scheme?`, "Overwrite", true);
    if (!again) return;
    r = await api.post("/api/save", { tab: ds.id, name: input.value, overwrite: true });
  }
  if (r.status !== 200) return toast(`Not saved: ${r.error}`, true);
  ds.version = Math.max(ds.version, r.version);
  ds.doc.name = r.name;
  ds.dirty = false;
  toast(`Saved ${r.path}`);
  await loadState();
}

// ---------------------------------------------------------------- Export

const EXPORT_PRESETS = [16, 24, 32, 48, 64];
const MIN_EXPORT_CELL = 16;
let exportCell = 24;
let exportNames = false; // the names of rects and lines in the image: off by default
let exportFormat = "png";

/** A row of choices, one of them on: its value is read with `get()`. */
function choices(list, value) {
  const root = el("div", { class: "presets" });
  let cur = value;
  const show = () => fill(root, list.map(([v, label]) => el("button", { type: "button", class: v === cur ? "on" : "", onclick: () => { cur = v; show(); root.dispatchEvent(new Event("change")); } }, label)));
  show();
  return { root, get: () => cur };
}

/**
 * Export image: asks the name, the format (PNG or SVG), the background (transparent by default, white
 * or black) and the size of a cell in pixels (at least 16), then downloads <name>.png or <name>.svg.
 * The grid is never in the image.
 */
async function exportImage() {
  const ds = editor.ds;
  if (!ds) return;
  const cells = editor.exportCells !== false; // a scheme on a grid of cells: their size in the image
  const input = el("input", { type: "text", value: ds.doc.name, spellcheck: "false", autocomplete: "off" });
  const size = numField({ value: exportCell, min: MIN_EXPORT_CELL, max: 256, step: 1 });
  const where = el("div", { class: "where" });
  const presets = el("div", { class: "presets" });
  const names = el("input", { type: "checkbox", checked: exportNames });
  // a Grid with layers: all of them one over the other, or only the selected one
  const layered = ui.type === "grid" && (ds.doc.schema.layers?.length ?? 0) > 0;
  const onlyLayer = el("input", { type: "checkbox" });
  const format = choices([["png", "PNG"], ["svg", "SVG"]], exportFormat);
  const background = choices([["transparent", "Transparent"], ["white", "White"], ["black", "Black"]], "transparent");
  const showPresets = () => fill(presets, EXPORT_PRESETS.map((p) => el("button", {
    type: "button", class: Number(size.value) === p ? "on" : "",
    onclick: () => { size.value = String(p); showPresets(); },
  }, `${p}`)));
  size.addEventListener("input", showPresets);
  size.addEventListener("keydown", (e) => e.stopPropagation());
  showPresets();
  const fileName = () => `${input.value.trim().replace(/\.(png|svg)$/i, "").replace(/[\/:*?"<>|]+/g, "-") || ds.doc.name}.${format.get()}`;
  const showName = () => fill(where, "↓ ", el("code", {}, fileName()), " · downloaded by the browser");
  input.addEventListener("input", showName);
  format.root.addEventListener("change", showName);
  showName();
  const ok = await modal({
    title: "Export image",
    body: [
      el("label", { class: "lbl" }, "Name"), input, where,
      el("label", { class: "lbl gap" }, "Format ", el("span", { class: "muted" }, "· SVG: vector shapes and text, sharp at any size")), format.root,
      ...(ui.type === "interface" ? [] : [el("label", { class: "lbl gap" }, "Background"), background.root]), // an Interface: the screen has its own color, transparent around it
      cells ? el("div", { class: "row2" }, el("label", { class: "lbl" }, "Cell size"), size.wrap, el("span", { class: "unit" }, `px (at least ${MIN_EXPORT_CELL})`)) : null,
      cells ? presets : el("div", { class: "where" }, "At the real size of the screen"),
      ui.type === "grid" ? el("label", { class: "check" }, names, "Show the names of rectangles and lines") : null,
      layered ? el("label", { class: "check" }, onlyLayer, `Only the selected layer (“${editor.layer.name}”); otherwise all of them, one over the other`) : null,
    ],
    ok: "Download",
    focus: input,
    select: true,
  });
  if (!ok) return;
  const cell = cells ? Math.round(Number(size.value)) : 1;
  if (cells && (!Number.isFinite(cell) || cell < MIN_EXPORT_CELL || cell > 256)) return toast(`The cell size must be between ${MIN_EXPORT_CELL} and 256 px`, true);
  if (cells) exportCell = cell;
  exportNames = names.checked;
  exportFormat = format.get();
  let out;
  try {
    out = await (KINDS[ds.doc.type] ?? KINDS.grid).renderImage(ds.doc.schema, { cell, names: names.checked, format: format.get(), background: background.get(), ...(layered && onlyLayer.checked ? { layer: editor.layer.id } : {}) });
  } catch (e) {
    return toast(`Export failed: ${e.message}`, true);
  }
  // a download, as any file the browser saves (the AI chat's schemes_export writes the file instead)
  const href = out.svg !== undefined ? URL.createObjectURL(new Blob([out.svg], { type: "image/svg+xml" })) : out.png;
  const a = el("a", { href, download: fileName() });
  document.body.append(a);
  a.click();
  a.remove();
  if (out.svg !== undefined) setTimeout(() => URL.revokeObjectURL(href), 10000);
  toast(`Downloaded ${fileName()} (${out.width}×${out.height})`);
}

// ---------------------------------------------------------------- modal

/**
 * A modal dialog: resolves true (ok) or false (cancel, Esc, click outside). `validate()` may return
 * an error message that keeps it open. Enter is OK, except in a field marked data-own-enter (it uses
 * Enter itself) or a textarea.
 */
/**
 * `extra`: more buttons, on the left of the actions ({ label, value, icon?, title? }): a click closes
 * the dialog, which resolves with that value (no validation). `cancel: null`: a choice that must be
 * made, no Cancel button, and Esc, a right click or a click outside do not close it.
 */
function modal({ title, body = [], ok = "OK", cancel = "Cancel", danger = false, focus, select, validate, wide = false, side = false, extra = [] }) {
  const box = $("#modal");
  // side: beside the canvas, without darkening it (a dialog whose changes show live)
  box.classList.toggle("side", side);
  return new Promise((resolve) => {
    const err = el("div", { class: "err" });
    const done = (v) => {
      if (!v && cancel === null) return;
      if (v && validate) {
        const problem = validate();
        if (problem) {
          err.textContent = problem;
          return;
        }
      }
      box.hidden = true;
      fill(box);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onRight, true);
      // the context menu of the right click that closed it comes a moment later: not shown either
      setTimeout(() => document.removeEventListener("contextmenu", noMenu, true), 400);
      resolve(v);
    };
    // a right click anywhere closes the dialog, as Cancel (in every kind of scheme); the canvas under
    // it does not get it (no tool cancelled, no level up)
    const onRight = (e) => {
      if (e.button !== 2) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      done(false);
    };
    const noMenu = (e) => e.preventDefault();
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (e.target.closest?.("[data-own-escape]")) return; // a field that closes itself first (the icon search)
        e.preventDefault();
        e.stopPropagation();
        done(false);
      } else if (e.key === "Enter" && !e.shiftKey) {
        if (e.target.closest?.("[data-own-enter]") || e.target.tagName === "TEXTAREA") return;
        e.preventDefault();
        e.stopPropagation();
        done(true);
      }
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onRight, true);
    document.addEventListener("contextmenu", noMenu, true);
    const okBtn = el("button", { type: "button", class: `btn ${danger ? "danger" : "primary"}`, onclick: () => done(true) }, ok);
    fill(box, el("div", { class: `box${wide ? " wide" : ""}`, role: "dialog", "aria-modal": "true", oninput: () => { err.textContent = ""; } },
      el("h3", {}, title),
      el("div", { class: "mbody" }, body),
      validate ? err : null,
      el("div", { class: "actions" },
        extra.map((x) => el("button", { type: "button", class: "btn extra", title: x.title ?? "", onclick: () => done(x.value) }, x.icon ? bi(x.icon, 14) : null, x.label)),
        cancel === null ? null : el("button", { type: "button", class: "btn", onclick: () => done(false) }, cancel), okBtn)));
    box.onpointerdown = (e) => { if (e.target === box && !side) done(false); };
    box.hidden = false;
    const f = focus ?? okBtn;
    f.focus();
    if (select && f.select) f.select();
  });
}

function confirm(title, text, ok = "OK", danger = true) {
  return modal({ title, body: [el("p", {}, text)], ok, danger });
}

// ---------------------------------------------------------------- toolbars


/** A tool button: its own click opens / closes its drop-up (the press must not close it first). */
function toolButton(tool, title, content, onclick) {
  return el("button", {
    type: "button", class: editor.tool === tool ? "on" : "", title,
    onpointerdown: (e) => { if (e.button === 0) e.stopPropagation(); },
    onclick: (e) => {
      e.stopPropagation();
      if (tool !== "color" && tool !== "icon") closePopover();
      onclick(e);
    },
  }, content);
}

function renderTools() {
  const has = !!editor.ds;
  const fileButton = (title, icon, onclick) => el("button", {
    type: "button", title, disabled: !has,
    onpointerdown: (e) => e.stopPropagation(), // the button toggles its own menu
    onclick: (e) => { e.stopPropagation(); onclick(); },
  }, bi(icon, 15));
  fill($("#file-bar"), el("div", { class: "group" },
    editor.ds && isExample(editor.ds.id)
      ? el("button", { type: "button", title: "Examples can't be saved", disabled: true }, bi("floppy", 15))
      : fileButton("Save (Ctrl+S)", "floppy", () => { closeMenus(); save(); }),
    fileButton("Export image: PNG or SVG (Ctrl+E)", "file-earmark-image", () => { closeMenus(); exportImage(); }),
    editor.legendImport === false ? null : fileButton("Import the legend of another scheme (its colors and icons, with their descriptions)", "journal-arrow-down", () => importLegend())),
  // the select and move tool, the same in every kind of scheme
  has && editor.selectable !== false ? el("div", { class: "group" },
    toolButton("select", "Select and move: drag an area, then drag the icon in its center to move it with everything inside (S)", bi("arrows-move", 15), () => editor.setTool(editor.tool === "select" ? null : "select"))) : null);
  const tools = !has ? null : editor.toolButtons ? editor.toolButtons(toolButton) : gridTools();
  fill($("#tool-bar"), tools?.length ? el("div", { class: "group" }, tools) : null);
  // a bar whose buttons grow in number keeps its right end still: it grows to the left
  $("#tool-bar").classList.toggle("grow-left", !!(has && editor.toolBarGrowsLeft));
  // the zoom bar is the same in every scheme: the fits, apart, left of the zoom: only the height, only
  // the width, all of it (every editor has `fitAxis` and `fit`)
  const fits = has ? el("div", { class: "group" },
    el("button", { type: "button", title: "Fit the height: all of it from top to bottom", onclick: () => editor.fitAxis("y") }, bi("arrows-vertical", 14)),
    el("button", { type: "button", title: "Fit the width: all of it from left to right", onclick: () => editor.fitAxis("x") }, bi("arrows", 14)),
    el("button", { type: "button", title: "Fit all of it (F)", onclick: () => editor.fit() }, bi("arrows-fullscreen", 13))) : null;
  fill($("#zoom-bar"), fits, has ? el("div", { class: "group" },
    el("button", { type: "button", title: "Zoom out (-)", onclick: () => editor.zoomBy(0.8) }, bi("dash-lg", 14)),
    el("button", {
      type: "button", class: "zoom-val has-menu",
      title: `${editor.zoomTitle} · click: the usual sizes · double click: 100%`,
      onpointerdown: (e) => e.stopPropagation(), // the button toggles its own menu
      onclick: (e) => { e.stopPropagation(); zoomMenu(); },
      ondblclick: () => {
        closeMenus();
        editor.zoomTo(1);
      },
    }, zoomText(editor)),
    el("button", { type: "button", title: "Zoom in (+)", onclick: () => editor.zoomBy(1.25) }, bi("plus-lg", 14))) : null);
  fill($("#font-bar"), has && editor.setFontSize ? fontBar() : null);
}

/** The text size of the scheme (editors with `setFontSize`): a number field, the change live while it changes, one undo step when done. */
function fontBar() {
  const [min, max, def] = editor.fontLimits;
  const field = numField({ value: editor.fontSize, min, max, step: 1 });
  const title = `Text size of the scheme, px (${min}-${max}, default ${def}): the other texts follow in proportion`;
  field.title = title;
  field.addEventListener("input", () => {
    const n = Number(field.value);
    if (field.value.trim() !== "" && n >= min && n <= max) editor.setFontSize(n, false);
  });
  field.addEventListener("change", () => {
    const n = Number(field.value);
    editor.setFontSize(field.value.trim() === "" || !Number.isFinite(n) ? editor.fontSize : n, true);
    field.value = String(editor.fontSize);
  });
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === "Escape") field.blur();
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
  });
  return el("div", { class: "group" }, el("span", { class: "font-label", title }, bi("fonts", 16)), field.wrap);
}

/** The drop-up of the zoom value (every editor's `zoomPresets()`): the zooms to pick, the current one marked (the fits are their own buttons). */
function zoomMenu() {
  const menu = $("#zoom-menu");
  if (!menu.hidden) return closeMenus();
  closeMenus();
  const now = editor.ds ? editor.zoomScale() : null;
  const pick = (fn) => () => {
    closeMenus();
    fn();
  };
  fill(menu, el("div", { class: "list" },
    editor.zoomPresets().map((z) => el("button", {
      type: "button", role: "menuitemradio", class: Math.abs((now ?? 0) - z.value) < 1e-3 ? "on" : "", "aria-checked": String(Math.abs((now ?? 0) - z.value) < 1e-3),
      onclick: pick(() => editor.zoomTo(z.value)),
    }, z.label))));
  menu.hidden = false;
}

/** The tools of the grid scheme. */
function gridTools() {
  return [
    toolButton("color", "Color: pick a color, then click or drag on the grid · Ctrl+drag empty rectangle · Shift+drag filled · Alt erases (C)",
      el("span", { class: "tswatch", style: `background:${editor.color}` }), () => openColorPicker()),
    toolButton("icon", "Icon: pick an icon, then click or drag on the grid · Ctrl/Shift+drag rectangles · Alt erases (I)",
      bi(editor.icon, 17), () => openIconPicker()),
    toolButton("rect", "Rectangle: drag between grid crossings (R)", bi("bounding-box", 17), () => editor.setTool(editor.tool === "rect" ? null : "rect")),
    toolButton("line", "Line: drag along a grid line, horizontal or vertical (L)", bi("slash-lg", 17), () => editor.setTool(editor.tool === "line" ? null : "line")),
    toolButton("text", "Text: click a cell to add a text box 4 cells wide; its height follows the text (T)", bi("fonts", 19), () => editor.setTool(editor.tool === "text" ? null : "text")),
  ];
}

/** The zoom as the toolbar shows it: the size of a cell, or the editor's own (a percent). */
function zoomText(ed) {
  return ed.ds ? ed.zoomLabel() : "";
}

/** The shell follows every editor: the zoom value at each frame, the hint and the legend when an edit starts or ends. */
function wrapEditor(ed) {
  // keep the zoom value current without rebuilding the toolbars at every frame
  const drawFrame = ed.draw.bind(ed);
  ed.draw = () => {
    drawFrame();
    const z = $("#zoom-bar .zoom-val");
    if (z && ed.ds && ed === editor) z.textContent = zoomText(ed);
    // the text size, changed by an undo or by the AI chat (not while it is being typed)
    const f = $("#font-bar .nf-input");
    if (f && ed.ds && ed === editor && document.activeElement !== f && f.value !== String(ed.fontSize)) f.value = String(ed.fontSize);
  };
  const startEdit = ed.startEdit.bind(ed);
  ed.startEdit = (...a) => {
    startEdit(...a);
    hint();
    legend.refreshMarks();
  };
  const finishEdit = ed.finishEdit.bind(ed);
  ed.finishEdit = (...a) => {
    finishEdit(...a);
    hint();
    legend.refreshMarks();
  };
}

function hint() {
  const h = $("#hint");
  const t = editor.hintText ? editor.hintText() : gridHint();
  h.textContent = t ?? "";
  h.classList.toggle("show", !!t);
}

function gridHint() {
  const text = {
    color: "Click or drag to paint · Ctrl+drag empty rect · Shift+drag filled rect · Alt erases · right click: done",
    icon: "Click or drag to place the icon · Ctrl / Shift+drag rectangles · Alt erases · right click: done",
    rect: "Drag between two grid crossings · right click: done",
    line: "Drag along a grid line · right click: done",
    text: "Click a cell to add a text box · edit it (pencil) to move it or change its width · right click: done",
    select: editor.selection ? "Drag the left icon to move the area and what is inside, the middle one to copy it; the bin deletes it · right click: drop the area" : "Drag an area between grid crossings · right click: done",
  }[editor.tool];
  const like = editor.template && (editor.tool === "rect" || editor.tool === "line") ? `Drawing more “${editor.template.label}” · ${text}` : text;
  return editor.editing ? "Drag the handles or the center · right click or Enter: done · Ctrl+Z undoes" : like;
}

// ---------------------------------------------------------------- pickers

function closePopover() {
  const p = $("#popover");
  p.hidden = true;
  fill(p);
}

function placePopover(p) {
  p.hidden = false;
  p.style.top = "auto";
  const bar = $("#tool-bar").getBoundingClientRect();
  const st = stage.getBoundingClientRect();
  p.style.left = `${Math.max(8, Math.min(st.width - p.offsetWidth - 8, bar.left - st.left + bar.width / 2 - p.offsetWidth / 2))}px`;
  p.style.bottom = `${st.bottom - bar.top + 8}px`;
}

// ---------------------------------------------------------------- color panel

/** Every color used in the scheme (cells, rects, lines, texts), first seen first. */
function schemeColors() {
  if (editor.usedColors) return editor.usedColors();
  const s = editor.schema;
  return [...new Set([...s.colors.map((c) => c.color), ...s.rects.map((r) => r.color), ...s.lines.map((l) => l.color), ...(s.texts ?? []).map((t) => t.color)])];
}

/**
 * The color panel (color tool, and the shapes of rects / lines / texts in the legend): the system
 * picker, the hex code, the scheme's colors and a drop-down palette. `onPick(color, {commit, close})`;
 * `onAdd` shows a "+" (draw another one like this). `place(panel)` positions it.
 */
function colorPanel({ key, title, color, onPick, onAdd, place }) {
  const p = $("#popover");
  if (!p.hidden && p.dataset.kind === key) return closePopover();
  let current = color;
  const pick = (c, { commit = true, close = true } = {}) => {
    current = c;
    native.value = c;
    swatchBox.style.background = c;
    hexIn.value = c;
    onPick(c, { commit, close });
    if (close) closePopover();
  };
  const native = el("input", { type: "color", value: color });
  const swatchBox = el("label", { class: "native", style: `background:${color}` }, native);
  native.addEventListener("input", () => pick(native.value, { commit: false, close: false }));
  native.addEventListener("change", () => pick(native.value, { commit: true, close: false }));
  const hexIn = el("input", { type: "text", class: "hex", value: color, spellcheck: "false", maxlength: "7" });
  hexIn.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      const v = hexIn.value.trim().replace(/^#?/, "#").toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(v)) pick(v);
      else toast("Use #rrggbb", true);
    } else if (e.key === "Escape") closePopover();
  });
  const sw = (c, cls = "sw") => el("button", { type: "button", class: `${cls}${c === current ? " on" : ""}`, style: `background:${c}`, title: c, onclick: () => pick(c) });
  // the drop-down palette, open or closed as last time
  const palette = paletteEl(sw);
  palette.hidden = !paletteState.open;
  const toggle = el("button", {
    type: "button", class: `btn xl-toggle${paletteState.open ? " on" : ""}`, title: "Predefined colors",
    onclick: () => {
      paletteState.open = !paletteState.open;
      palette.hidden = !paletteState.open;
      toggle.classList.toggle("on", paletteState.open);
      place(p);
    },
  }, bi("palette", 14), bi("caret-down-fill", 10));
  const used = schemeColors();
  fill(p, el("div", { class: "pop-title" }, title,
    onAdd ? el("button", { type: "button", class: "btn primary add-like", title: "Draw another one like this (same color and description)", onclick: () => { closePopover(); onAdd(); } }, bi("plus-lg", 14)) : null),
  el("div", { class: "pop-row" }, swatchBox, hexIn, toggle),
  palette,
  used.length ? [el("div", { class: "pop-sub" }, "In this scheme"), el("div", { class: "swatches" }, used.map((c) => sw(c)))] : null);
  p.dataset.kind = key;
  p.classList.remove("wide");
  place(p);
}

/** The color tool: ready at once with the last color; the panel only changes it. */
function openColorPicker() {
  if (!editor.ds) return;
  if (editor.tool !== "color") editor.setTool("color");
  colorPanel({ key: "color", title: "Color", color: editor.color, place: placePopover, onPick: (c) => editor.setTool("color", c) });
}

/** The color panel of a legend entry, beside the legend, at the height of its shape. */
function legendColorPanel(anchor, opts) {
  colorPanel({
    ...opts,
    place: (p) => {
      p.hidden = false;
      const st = stage.getBoundingClientRect();
      const a = anchor.getBoundingClientRect();
      p.style.bottom = "auto";
      p.style.left = `${st.width - p.offsetWidth - 10}px`;
      p.style.top = `${Math.max(8, Math.min(st.height - p.offsetHeight - 8, a.top - st.top - 12))}px`;
    },
  });
}

function openIconPicker() {
  if (!editor.ds) return;
  const p = $("#popover");
  if (!p.hidden && p.dataset.kind === "icon") return closePopover();
  // the tool is ready at once with the last icon; the drop-up only changes it
  if (editor.tool !== "icon") editor.setTool("icon");
  const pick = (name) => {
    editor.setTool("icon", name);
    closePopover();
  };
  const b = iconBrowser({ selected: editor.icon, used: (editor.usedIcons?.() ?? editor.schema.icons.map((c) => c.icon)), onPick: pick, onEscape: () => closePopover() });
  fill(p, el("div", { class: "pop-title" }, "Icon ", el("span", { class: "muted" }, "Bootstrap Icons")), b.root);
  p.dataset.kind = "icon";
  p.classList.add("wide");
  placePopover(p);
  b.search.focus();
}

$("#popover").addEventListener("transitionend", () => {});
new MutationObserver(() => { if ($("#popover").hidden) $("#popover").classList.remove("wide"); }).observe($("#popover"), { attributes: true, attributeFilter: ["hidden"] });

// ---------------------------------------------------------------- side column

/** The Styles tab: the legend of the kind fills it (renderStyles → are there any?); without styles it is not shown. */
function renderStyles() {
  // the first tab is named by the legend of the kind (the interface's is a tree)
  $('#side-tabs [data-pane="legend"]').textContent = legend.tabName ?? "Legend";
  // the second tab: the text styles of the interface, the stencil of the software scheme…
  $("#side-tabs .styles-tab").textContent = legend.stylesTabName ?? "Styles";
  const pane = $("#pane-styles");
  const has = !!(editor.ds && legend.renderStyles?.(pane));
  if (!has) fill(pane);
  $("#side-tabs .styles-tab").hidden = !has;
  if (!has && !pane.hidden) showPane("legend");
}

function showPane(pane) {
  for (const x of document.querySelectorAll("#side-tabs button")) x.classList.toggle("on", x.dataset.pane === pane);
  $("#pane-legend").hidden = pane !== "legend";
  $("#pane-styles").hidden = pane !== "styles";
  $("#pane-description").hidden = pane !== "description";
  $("#pane-ai").hidden = pane !== "ai";
  if (pane === "legend") legend.fitAll();
  if (pane === "description") {
    docsFiles = null; // the schemes of the folder: read again
    sizeDescription();
    renderDescDocs();
    checkDescDocs();
  }
}
for (const b of document.querySelectorAll("#side-tabs button")) b.addEventListener("click", () => showPane(b.dataset.pane));

const description = $("#description");
function showDescription() {
  description.disabled = !editor.ds;
  const v = editor.ds?.doc.schema.description ?? "";
  if (description.value !== v) description.value = v;
  sizeDescription();
  renderDescDocs();
  showAi();
}

/** The description's box: its fixed height, or taller when the text needs it (the column scrolls). */
function sizeDescription() {
  if ($("#pane-description").hidden) return;
  const pane = $("#pane-description");
  const top = pane.scrollTop;
  description.style.height = "0px";
  description.style.height = `${Math.max(220, description.scrollHeight + 2)}px`;
  pane.scrollTop = top;
}

// ---------------------------------------------------------------- the scheme's links to other files

let docsFiles = null; // the schemes of the project folder (the drop-down): null, "loading" or the list
let missingDescDocs = new Set(); // the linked files the server can't find

/**
 * Under the description: the links of the scheme to other files, each with its name (editable), its
 * file and two buttons (open it in the editor, remove it); a drop-down of the schemes of the project
 * folder adds one. A file the server can't find is marked, with an error on top.
 */
function renderDescDocs() {
  const root = $("#desc-docs");
  if ($("#pane-description").hidden) return;
  if (root.contains(document.activeElement)) return; // a name being typed: drawn again when it is left
  const ds = editor.ds;
  if (!ds) return fill(root);
  const schema = () => (editor.ds === ds ? ds.doc.schema : null);
  const docs = schemeDocs(ds.doc.schema.docs);
  const done = () => {
    if (root.contains(document.activeElement)) document.activeElement.blur();
    commit(ds);
    renderDescDocs();
    checkDescDocs();
  };
  if (docsFiles === null) {
    docsFiles = "loading";
    api.get("/api/schemes").then((x) => { docsFiles = x.files ?? []; renderDescDocs(); }).catch(() => { docsFiles = []; renderDescDocs(); });
  }
  const own = app.tabs?.find((t) => t.id === ds.id)?.path;
  const files = Array.isArray(docsFiles) ? docsFiles.filter((f) => f.file !== own) : [];
  const row = (d, i) => {
    const label = el("input", { type: "text", class: "if-field-in", value: d.label, spellcheck: "false", autocomplete: "off", placeholder: docLabel(d.file) });
    label.addEventListener("input", () => {
      const x = schema()?.docs?.[i];
      if (!x) return;
      x.label = label.value;
      scheduleSync(ds);
    });
    label.addEventListener("change", () => {
      const x = schema()?.docs?.[i];
      if (x && !x.label.trim()) x.label = docLabel(x.file);
      done();
    });
    label.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" || e.key === "Escape") label.blur();
    });
    label.addEventListener("blur", () => setTimeout(renderDescDocs, 0));
    const bad = missingDescDocs.has(d.file);
    return el("div", { class: `if-page${bad ? " bad" : ""}` },
      el("div", { class: "if-page-body" },
        label,
        el("div", { class: "if-page-file", title: bad ? `Not found: ${d.file}` : d.file }, bad ? bi("exclamation-triangle-fill", 11) : bi("file-earmark", 11), " ", d.file, bad ? " · not found" : "")),
      // the file in its own tab (already open: its tab comes to the front)
      el("button", {
        type: "button", class: "lg-btn if-always", disabled: bad, title: bad ? `${d.file} can't be reached` : `Open ${d.file} in the editor`,
        onclick: async () => {
          const r = await api.post("/api/open-linked", { file: d.file });
          if (r.status !== 200) toast(r.error ?? `Can't open ${d.file}`, true);
        },
      }, bi("box-arrow-up-right", 13)),
      el("button", {
        type: "button", class: "lg-btn danger if-always", title: "Remove this link (the file stays)",
        onclick: () => {
          const s = schema();
          if (!s?.docs?.[i]) return;
          s.docs.splice(i, 1);
          if (!s.docs.length) delete s.docs;
          done();
        },
      }, bi("trash3", 13)));
  };
  const add = el("select", { class: "if-link-sel", title: "Add a link: a scheme of the project folder", disabled: docs.length >= MAX_DOCS },
    el("option", { value: "" }, docsFiles === "loading" ? "Loading…" : files.length ? "Add a link…" : "No other scheme in the folder"),
    files.map((f) => el("option", { value: f.file }, `${f.file} · ${f.type}`)));
  add.addEventListener("keydown", (e) => e.stopPropagation());
  add.addEventListener("change", () => {
    const s = schema();
    if (!s || !add.value) return;
    s.docs = [...schemeDocs(s.docs).filter((d) => d.file !== add.value), { label: docLabel(add.value), file: add.value }];
    done();
  });
  const missing = docs.filter((d) => missingDescDocs.has(d.file)).length;
  fill(root,
    el("h4", {}, bi("link-45deg", 13), "Links", el("span", { class: "count" }, "other files of this scheme")),
    missing ? el("div", { class: "if-link-error" }, bi("exclamation-triangle-fill", 13), ` ${missing === 1 ? "A file can't be found" : `${missing} files can't be found`}`) : null,
    docs.length ? el("div", { class: "if-fields" }, docs.map(row)) : el("div", { class: "lg-empty" }, "No link yet: pick a scheme of the project folder below."),
    el("div", { class: "if-page-add" }, add));
}

/** Which linked files of the scheme can't be reached (the server looks; asked now and then while the tab is shown). */
async function checkDescDocs() {
  if ($("#pane-description").hidden || !editor.ds) return;
  const files = [...new Set(schemeDocs(editor.ds.doc.schema.docs).map((d) => d.file))];
  let missing = new Set();
  if (files.length) {
    const r = await api.post("/api/exists", { files });
    if (r.status !== 200) return;
    missing = new Set(files.filter((f) => r.exists?.[f] === false));
  }
  if ([...missing].sort().join("|") !== [...missingDescDocs].sort().join("|")) {
    missingDescDocs = missing;
    renderDescDocs();
  }
}
setInterval(checkDescDocs, 4000);

/** The AI notes of the scheme: the AI chat writes them through MCP (schemes_ai); here they can only be read. */
function showAi() {
  const box = $("#ai-notes");
  const v = editor.ds?.doc.ai ?? "";
  box.textContent = v;
  box.classList.toggle("empty", !v);
  if (!v) box.textContent = editor.ds ? "No notes yet. The AI chat writes here what it needs to remember about this scheme." : "";
  $("#side-tabs .ai-tab").classList.toggle("has", !!v);
}
description.addEventListener("input", () => {
  if (!editor.ds) return;
  editor.ds.doc.schema.description = description.value;
  sizeDescription();
  scheduleSync(editor.ds);
});
description.addEventListener("change", () => editor.ds && commit(editor.ds));
description.addEventListener("keydown", (e) => e.stopPropagation());

// ---------------------------------------------------------------- The AI chat asks for an image

async function onRender(req) {
  try {
    const schema = app.docs.get(req.tab)?.doc.schema ?? req.doc.schema;
    const out = await (KINDS[req.doc?.type] ?? KINDS.grid).renderImage(schema, { cell: req.cell ?? undefined, names: req.names === true, format: req.format, background: req.background, ...(req.layer !== undefined && req.layer !== null ? { layer: req.layer } : {}) });
    await api.post("/api/rendered", { id: req.id, png: out.png, svg: out.svg, width: out.width, height: out.height });
  } catch (e) {
    await api.post("/api/rendered", { id: req.id, error: e.message });
  }
}

// ---------------------------------------------------------------- keyboard

document.addEventListener("keydown", (e) => {
  if (!$("#modal").hidden || openDialog.isOpen()) return;
  if (help.shown) {
    // the guide is not a scheme: the editor's keys do nothing (nor the browser's save page)
    if (mod(e) && (e.code === "KeyS" || e.code === "KeyE")) e.preventDefault();
    return;
  }
  if (mod(e) && e.code === "KeyS") {
    e.preventDefault();
    save();
    return;
  }
  if (mod(e) && e.code === "KeyE") {
    e.preventDefault();
    exportImage();
    return;
  }
  if (typing()) return;
  if (mod(e) && e.code === "KeyZ") {
    e.preventDefault();
    undo(e.shiftKey ? 1 : -1);
    return;
  }
  if (mod(e) && e.code === "KeyY") {
    e.preventDefault();
    undo(1);
    return;
  }
  if (e.key === "Escape" && (!$("#popover").hidden || document.querySelector(".menu:not([hidden])"))) {
    closeMenus();
    return;
  }
  if (editor.onKey(e)) {
    e.preventDefault();
    hint();
  }
});
// right click with a picker open closes only the picker (the tool stays): the next one deselects the tool
stage.addEventListener("pointerdown", (e) => {
  if (e.button !== 2 || $("#popover").hidden) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  closePopover();
}, true);

window.addEventListener("pagehide", () => {
  for (const ds of app.docs.values()) {
    if (!ds.syncTimer) continue;
    clearTimeout(ds.syncTimer);
    fetch("/api/doc", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ tab: ds.id, doc: ds.doc, base: ds.version, client }) });
  }
});

// ---------------------------------------------------------------- events

const events = new EventSource("/api/events");
events.addEventListener("state", () => {
  loadState();
  openDialog.onState();
});

// The connection to the server: lost (the AI chat closed or restarted the plugin, the computer slept),
// the stream comes back by itself; then all is read again, as the events in between are lost.
const conn = { boot: null, chat: null, lost: false, timer: null, since: 0 };
events.addEventListener("error", () => {
  if (conn.lost) return;
  conn.lost = true;
  conn.since = Date.now();
  clearInterval(conn.timer);
  // a reconnection within a moment shows nothing; a longer one says so, and after a while what to do
  conn.timer = setInterval(renderConn, 1000);
});
events.addEventListener("open", async () => {
  const was = conn.lost;
  conn.lost = false;
  clearInterval(conn.timer);
  renderConn();
  const who = await api.get("/api/whoami");
  if (who.error) return;
  const restarted = conn.boot !== null && who.boot !== conn.boot;
  const other = conn.chat !== null && who.chat !== conn.chat;
  conn.boot = who.boot;
  conn.chat = who.chat;
  if (!was) return;
  if (restarted) {
    // another server process: its tabs and versions are its own, nothing of ours is kept
    for (const ds of app.docs.values()) clearTimeout(ds.syncTimer);
    app.docs.clear();
    if (other) toast(`This address now belongs to another chat ("${who.label}"): ask the AI chat for this chat's editor (/schemes:open)`, true);
  }
  await loadState();
  if (!restarted) for (const ds of [...app.docs.values()]) await reloadDoc(ds);
});

/** The band at the bottom while the chat has no project folder: why + New and + Open are off, and what to do. */
function renderProjectBar() {
  const bar = $("#project-bar");
  if (app.root) {
    bar.hidden = true;
    return fill(bar);
  }
  fill(bar,
    bi("folder-x", 22),
    el("div", { class: "msg" },
      el("strong", {}, "No project folder yet: + New and + Open are off."),
      el("span", {}, "The schemes are read from and saved to a folder the AI chat chooses: type ",
        el("code", {}, "/schemes:open"), " in the AI chat, or tell it which folder to use (usually ", el("code", {}, "schemes"), "). The Docs and the examples work meanwhile.")));
  bar.hidden = false;
}

function renderConn() {
  const bar = $("#conn-bar");
  const s = (Date.now() - conn.since) / 1000;
  if (!conn.lost || s < 2) {
    bar.hidden = true;
    return fill(bar);
  }
  fill(bar,
    bi("plug", 14),
    el("span", {}, s < 15
      ? "Not connected to the Schemes server: reconnecting…"
      : "Not connected to the Schemes server. It stops when its AI chat closes: ask the AI chat to open the editor again (/schemes:open)."));
  bar.hidden = false;
}
events.addEventListener("focus", (e) => {
  app.active = JSON.parse(e.data).tab;
  hideHelp();
  loadState();
});
events.addEventListener("doc", (e) => {
  const { tab, version, origin } = JSON.parse(e.data);
  const ds = app.docs.get(tab);
  if (!ds) return;
  if (origin === client) {
    ds.version = Math.max(ds.version, version);
    return;
  }
  if (version > ds.version) reloadDoc(ds);
});
events.addEventListener("render", (e) => onRender(JSON.parse(e.data)));

initHelp({
  onChange: () => { closeMenus(); renderTabs(); },
  // the server opens it (or brings it forward) and sends focus, which shows it and hides the guide
  onExample: async (name) => {
    const r = await api.post("/api/open-example", { name });
    if (r.status !== 200) toast(r.error ?? "Can't open the example", true);
  },
});
$("#docs-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  openHelp();
});

renderTools();
loadState();
export { app, editor };
