// The Open dialog (+ Open): a modal in the middle of the page with the tree of the project folder
// (folders and .schema files) at the top. A click on a file selects it, Ctrl+click adds it to the
// selection or takes it out; Open at the bottom right (or Enter, or a double click) opens the selected
// files, or brings their tabs forward (asking first, when a tab has unsaved changes, whether to keep them
// or go back to the file on disk); files
// can be renamed and deleted, folders created, renamed and deleted, all inside the project folder
// (/api/tree, /api/fs/info, /api/fs). Each file row shows its kind and last change, with the icon
// buttons on the right; an open file has its name in cyan. All folders start closed; the two buttons
// before the filter close or open them all, and the open ones and the scroll are kept per project folder.
import { bi } from "./icons.js";
import { api, el, fill } from "./util.js";

const EXT = ".schema";
/** Per project folder: the folders left open and the tree's scroll, kept between one opening and the next. */
const EXPANDED = "schemes.open.expanded";
const SCROLL = "schemes.open.scroll";

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
};

/**
 * `types()`: the kinds of scheme ({ type, title }) for the kind shown on each file row; `onOpened(tab)`:
 * a scheme was opened or brought forward (the page shows that tab).
 */
export function initOpen({ types, onOpened }) {
  const pad = (n) => String(n).padStart(2, "0");
  const when = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const longWhen = (ms) => new Date(ms).toLocaleString("en-GB", { dateStyle: "full", timeStyle: "medium" });
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  /**
   * The folders the user opened (all closed at first), remembered per project folder with the tree's
   * scroll: the dialog opens again as it was left.
   */
  let expanded = new Set();
  let stateKey = null;
  const useProject = (key) => {
    if (key === stateKey) return;
    stateKey = key;
    expanded = new Set(store.get(`${EXPANDED}:${key}`) ?? []);
  };
  const saveExpanded = () => stateKey !== null && store.set(`${EXPANDED}:${stateKey}`, [...expanded]);
  const saveScroll = () => stateKey !== null && parts && store.set(`${SCROLL}:${stateKey}`, parts.tree.scrollTop);
  const isOpenDir = (path) => expanded.has(path);
  /** Every folder of the tree, by path. */
  const allDirs = (entries = data.tree, out = []) => {
    for (const e of entries) if (e.type === "dir") { out.push(e.path); allDirs(e.children ?? [], out); }
    return out;
  };
  /** A renamed folder's open state (and its subfolders') goes with it; a deleted one's goes away. */
  const moveExpanded = (from, to) => {
    for (const p of [...expanded]) {
      if (p !== from && !p.startsWith(`${from}/`)) continue;
      expanded.delete(p);
      if (to !== null) expanded.add(`${to}${p.slice(from.length)}`);
    }
    saveExpanded();
  };

  let modal = null;
  /** The last tree from the server: the project folder, its entries, the open tabs on its files. */
  let data = { root: "", name: "", tree: [], open: [] };
  /** What is being typed in place: { kind: "rename" | "mkdir", path } (mkdir: path = the parent folder, "" the project folder). */
  let editing = null;
  /** The row the keyboard is on (a path). */
  let cursor = null;
  /** The selected files (paths), opened by the Open button: a click selects one, Ctrl+click adds or takes out. */
  let selected = new Set();
  /** Every file of the tree, in the tree's order. */
  const allFiles = (entries = data.tree, out = []) => {
    for (const e of entries) {
      if (e.type === "dir") allFiles(e.children ?? [], out);
      else out.push(e.path);
    }
    return out;
  };
  /** The selection after a rename: a renamed file, or the files of a renamed folder, stay selected. */
  const moveSelected = (from, to) => {
    selected = new Set([...selected].map((p) => (p === from || p.startsWith(`${from}/`) ? `${to}${p.slice(from.length)}` : p)));
  };
  /** A state event arrived while typing: read the tree again once done. */
  let stale = false;
  let parts = null;
  /** True while the tree is redrawn: an input taken off the page may report a blur, which is not a commit. */
  let rendering = false;

  const isOpen = () => !!modal;

  function close() {
    saveScroll();
    modal?.remove();
    modal = null;
    parts = null;
    editing = null;
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onRight, true);
    document.removeEventListener("contextmenu", noMenu, true);
  }

  function status(text, error = false) {
    if (!parts) return;
    parts.status.textContent = text ?? "";
    parts.status.classList.toggle("error", !!error);
  }

  async function load() {
    const r = await api.get("/api/tree");
    if (r.error) {
      data = { root: "", name: "", tree: [], open: [] };
      status(r.error, true);
    } else data = r;
    if (data.root) useProject(data.root);
    const files = new Set(allFiles());
    selected = new Set([...selected].filter((p) => files.has(p)));
    if (parts) {
      parts.path.textContent = data.name;
      parts.path.title = data.root;
    }
    render();
  }

  const openTab = (path) => data.open.find((t) => t.path === path);
  const parentOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
  const kindTitle = (kind) => types().find((t) => t.type === kind)?.title ?? "?";

  /** The rows on screen, in order, as { entry, depth } (the filter keeps the matches and their folders). */
  function visible() {
    const q = parts?.filter.value.trim().toLowerCase() ?? "";
    const rows = [];
    const matches = (e) => (e.type === "file" ? e.path.toLowerCase().includes(q) : e.name.toLowerCase().includes(q) || (e.children ?? []).some(matches));
    const walk = (entries, depth) => {
      for (const e of entries) {
        if (q && !matches(e)) continue;
        rows.push({ entry: e, depth });
        if (e.type === "dir" && (q || isOpenDir(e.path))) {
          if (editing?.kind === "mkdir" && editing.path === e.path) rows.push({ entry: { type: "new", path: e.path }, depth: depth + 1 });
          walk(e.children ?? [], depth + 1);
        }
      }
    };
    if (editing?.kind === "mkdir" && editing.path === "") rows.push({ entry: { type: "new", path: "" }, depth: 0 });
    walk(data.tree, 0);
    return rows;
  }

  function render() {
    if (!parts) return;
    const rows = visible();
    if (cursor && !rows.some((r) => r.entry.path === cursor && r.entry.type !== "new")) cursor = null;
    rendering = true;
    try {
      fill(parts.tree, rows.length
        ? rows.map(row)
        : el("div", { class: "empty" }, !data.root ? "No project folder: the AI chat asks for it first" : parts.filter.value.trim() ? "No file matches" : "No .schema file in the project folder yet"));
    } finally {
      rendering = false;
    }
    const input = parts.tree.querySelector("input");
    if (input) {
      input.focus();
      if (editing?.kind === "rename") input.select();
    }
    parts.tree.querySelector(".row.cursor")?.scrollIntoView({ block: "nearest" });
    const n = selected.size;
    parts.openBtn.disabled = !n;
    parts.openBtn.textContent = n > 1 ? `Open ${n} files` : "Open";
    parts.openBtn.title = n ? `Open ${[...selected].join(", ")} (Enter)` : "Select a file first (Ctrl+click adds more)";
  }

  function row({ entry: e, depth }) {
    const indent = { style: `padding-left:${10 + depth * 18}px` };
    if (e.type === "new") return newFolderRow(e.path, indent);
    const dir = e.type === "dir";
    const shut = dir && !isOpenDir(e.path) && !parts.filter.value.trim();
    const tab = !dir && openTab(e.path);
    const renaming = editing?.kind === "rename" && editing.path === e.path;
    const name = renaming
      ? renameInput(e)
      : el("span", { class: "name", title: tab ? `${e.path} · open in a tab${tab.dirty ? ", with unsaved changes" : ""}` : e.path },
        dir ? e.name : [el("span", { class: "stem" }, e.name.slice(0, -EXT.length)), el("span", { class: "ext" }, EXT)]);
    const act = (icon, title, fn) => el("button", { type: "button", class: "act", title, "aria-label": title, onclick: (ev) => { ev.stopPropagation(); fn(); } }, bi(icon, 14));
    const actions = renaming ? [] : [
      dir ? act("folder-plus", "New folder inside", () => startMkdir(e.path)) : null,
      act("pencil", dir ? "Rename the folder (F2)" : "Rename the file (F2)", () => startRename(e.path)),
      act("trash3", dir ? "Delete the folder and its content (Delete)" : "Delete the file (Delete)", () => askDelete(e)),
    ];
    return el("div", {
      class: `row ${dir ? "dir" : "file"}${cursor === e.path ? " cursor" : ""}${tab ? " is-open" : ""}${selected.has(e.path) ? " selected" : ""}`,
      role: "treeitem", "aria-expanded": dir ? String(!shut) : undefined, "aria-selected": dir ? undefined : String(selected.has(e.path)),
      "data-path": e.path, ...indent,
      onclick: (ev) => {
        if (editing) return;
        cursor = e.path;
        if (dir) return ev.ctrlKey || ev.metaKey ? render() : toggle(e.path);
        pick(e.path, ev.ctrlKey || ev.metaKey);
      },
      ondblclick: () => {
        if (editing || dir) return;
        selected = new Set([e.path]);
        openSelected();
      },
    },
    dir ? el("span", { class: `chev${shut ? "" : " down"}` }, bi("chevron-right", 12)) : el("span", { class: "chev" }),
    el("span", { class: "kind" }, bi(dir ? (shut ? "folder" : "folder2-open") : "file-earmark", 15)),
    name,
    el("span", { class: "spacer" }),
    dir ? null : el("span", { class: "type", title: e.kind ? `${kindTitle(e.kind)} scheme` : "Not a scheme that can be read" }, e.kind ? kindTitle(e.kind) : "?"),
    el("span", { class: "date", title: dir ? null : `Last changed: ${longWhen(e.mtime)}` }, dir ? "" : when(e.mtime)),
    el("span", { class: "acts" }, actions));
  }

  /** Enter or leaving the field confirms, Esc cancels. */
  function fieldKeys(input, finish) {
    input.addEventListener("keydown", (k) => {
      if (k.key === "Enter") { k.preventDefault(); k.stopPropagation(); finish(true); }
      else if (k.key === "Escape") { k.preventDefault(); k.stopPropagation(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("click", (k) => k.stopPropagation());
  }

  function renameInput(e) {
    const dir = e.type === "dir";
    const start = dir ? e.name : e.name.slice(0, -EXT.length);
    const input = el("input", { type: "text", value: start, spellcheck: "false", autocomplete: "off", "aria-label": dir ? "New name of the folder" : "New name of the file" });
    let done = false;
    fieldKeys(input, async (commit) => {
      if (done || rendering) return;
      done = true;
      const value = input.value.trim();
      if (!commit || !value || value === start) return stopEditing();
      await doRename(e, value);
    });
    return el("span", { class: "edit" }, input, dir ? null : el("span", { class: "ext" }, EXT));
  }

  function newFolderRow(parent, indent) {
    const input = el("input", { type: "text", placeholder: "New folder name", spellcheck: "false", autocomplete: "off", "aria-label": "Name of the new folder" });
    let done = false;
    fieldKeys(input, async (commit) => {
      if (done || rendering) return;
      done = true;
      const value = input.value.trim();
      if (!commit || !value) return stopEditing();
      const r = await api.post("/api/fs", { op: "mkdir", dir: parent, name: value });
      if (r.error) {
        status(r.error, true);
        return stopEditing();
      }
      if (parent) expanded.add(parent);
      saveExpanded();
      cursor = r.path;
      status(`Created ${r.path}`);
      editing = null;
      stale = false;
      await load();
      parts?.tree.focus();
    });
    return el("div", { class: "row new", ...indent },
      el("span", { class: "chev" }), el("span", { class: "kind" }, bi("folder", 15)), el("span", { class: "edit" }, input));
  }

  async function stopEditing() {
    editing = null;
    if (stale) {
      stale = false;
      await load();
    } else render();
    parts?.tree.focus();
  }

  function toggle(path) {
    if (expanded.has(path)) expanded.delete(path);
    else expanded.add(path);
    saveExpanded();
    render();
  }

  /** The two buttons before the filter: every folder closed, or every folder open. */
  function setAll(open) {
    expanded = new Set(open ? allDirs() : []);
    saveExpanded();
    if (!open) cursor = null;
    render();
    parts?.tree.focus();
  }

  /**
   * Opens a scheme, or brings its tab forward. A tab with unsaved changes asks first: keep them, or go
   * back to the file as it is on disk (the changes dropped, as Reload from disk).
   */
  /** A click on a file: it alone is selected; with Ctrl (or Cmd) it is added to the selection, or taken out. */
  function pick(path, add) {
    if (!add) selected = new Set([path]);
    else if (selected.has(path)) selected.delete(path);
    else selected.add(path);
    render();
  }

  /**
   * Opens the selected files (in the tree's order), or brings their tabs forward; the last one is shown.
   * A file whose tab has unsaved changes asks first whether to keep them or go back to the file on disk;
   * every question comes before anything is done, and Cancel on one opens nothing.
   */
  async function openSelected() {
    const paths = allFiles().filter((p) => selected.has(p));
    if (!paths.length) return;
    const resets = [];
    for (const path of paths) {
      const tab = openTab(path);
      if (!tab?.dirty) continue;
      const answer = await confirm({
        title: `${path} is already open`,
        lines: [
          "Its tab has unsaved changes.",
          "Go back to the file as it is on disk? The unsaved changes are dropped.",
        ],
        action: "Keep the changes",
        alt: { label: "Back to the original", value: "reset", cls: "danger" },
      });
      if (!answer) return;
      if (answer === "reset") resets.push(tab.tab);
    }
    for (const tab of resets) {
      const r = await api.post("/api/reload", { tab });
      if (r.error) return status(r.error, true);
    }
    let last = null;
    for (const path of paths) {
      const r = await api.post("/api/open", { file: path });
      if (r.error) return status(`${path}: ${r.error}`, true);
      last = r.tab;
    }
    close();
    onOpened(last);
  }

  function startRename(path) {
    cursor = path;
    editing = { kind: "rename", path };
    status("");
    render();
  }

  function startMkdir(parent) {
    if (parent) {
      expanded.add(parent);
      saveExpanded();
    }
    editing = { kind: "mkdir", path: parent };
    status("");
    render();
  }

  const linkersList = (list) => el("ul", {}, list.map((f) => el("li", {}, f)));

  async function doRename(e, value) {
    // the schemes that link to it keep the old path: ask first
    const info = await api.get(`/api/fs/info?path=${encodeURIComponent(e.path)}`);
    if (!info.error && info.linkers.length) {
      const ok = await confirm({
        title: e.type === "dir" ? `Rename the folder ${e.name}?` : `Rename ${e.name}?`,
        lines: [
          info.linkers.length === 1
            ? `This scheme links to ${e.type === "dir" ? "something in it" : "it"}, and its link is not changed:`
            : `These schemes link to ${e.type === "dir" ? "something in it" : "it"}, and their links are not changed:`,
          linkersList(info.linkers),
          info.linkers.length === 1 ? "That link stops working until it is set again." : "Those links stop working until they are set again.",
        ],
        action: "Rename",
      });
      if (!ok) return stopEditing();
    }
    const r = await api.post("/api/fs", { op: "rename", path: e.path, name: value });
    if (r.error) status(r.error, true);
    else {
      moveExpanded(r.from, r.to);
      moveSelected(r.from, r.to);
      cursor = r.to;
      status(`Renamed to ${r.to}`);
    }
    editing = null;
    stale = false;
    await load();
    parts?.tree.focus();
  }

  async function askDelete(e) {
    cursor = e.path;
    render();
    const info = await api.get(`/api/fs/info?path=${encodeURIComponent(e.path)}`);
    if (info.error) return status(info.error, true);
    const dir = e.type === "dir";
    const tabs = data.open.filter((t) => t.path === e.path || t.path.startsWith(`${e.path}/`));
    const dirty = tabs.filter((t) => t.dirty).length;
    const lines = [];
    if (dir) {
      const what = [info.schemes ? plural(info.schemes, ".schema file", ".schema files") : null, info.others ? plural(info.others, "other file", "other files") : null].filter(Boolean);
      lines.push(what.length ? `The folder and everything in it (${what.join(" and ")}) are deleted from the disk.` : "The folder is empty.");
    } else lines.push("The file is deleted from the disk.");
    if (tabs.length) lines.push(`${tabs.length === 1 ? "Its open tab closes" : `${tabs.length} open tabs close`}${dirty ? `, and the unsaved changes of ${plural(dirty, "tab are", "tabs are")} lost` : ""}.`);
    if (info.linkers.length) {
      lines.push(`${info.linkers.length === 1 ? "This scheme links" : "These schemes link"} to ${dir ? "something in it" : "it"}, and the links will lead nowhere:`);
      lines.push(linkersList(info.linkers));
    }
    lines.push(el("strong", {}, "This can't be undone."));
    const ok = await confirm({ title: `Delete ${e.name}?`, lines, action: "Delete", danger: true });
    if (!ok) return;
    const r = await api.post("/api/fs", { op: "delete", path: e.path });
    if (r.error) status(r.error, true);
    else {
      moveExpanded(r.path, null);
      status(`Deleted ${r.path}`);
    }
    await load();
  }

  /**
   * A question over the dialog; resolves true on the action button, false on Cancel (or Esc, a right
   * click, a click beside it), `alt.value` on the optional middle button.
   */
  function confirm({ title, lines, action, danger = false, alt = null }) {
    return new Promise((done) => {
      const finish = (v) => {
        layer.remove();
        if (parts) parts.confirm = null;
        done(v);
        parts?.tree.focus();
      };
      const yes = el("button", { type: "button", class: `btn ${danger ? "danger" : "primary"}`, onclick: () => finish(true) }, action);
      const no = el("button", { type: "button", class: "btn", onclick: () => finish(false) }, "Cancel");
      const other = alt ? el("button", { type: "button", class: `btn ${alt.cls ?? ""}`, onclick: () => finish(alt.value) }, alt.label) : null;
      const layer = el("div", { class: "oconfirm", onclick: (e) => { if (e.target === layer) finish(false); } },
        el("div", { class: `box${danger ? " danger" : ""}`, role: "alertdialog", "aria-modal": "true", "aria-labelledby": "oconfirm-title" },
          el("h3", { id: "oconfirm-title" }, title),
          lines.map((l) => (typeof l === "string" ? el("p", {}, l) : l)),
          el("div", { class: "buttons" }, no, other, yes)));
      parts.confirm = { finish };
      parts.box.append(layer);
      (danger ? no : yes).focus();
    });
  }

  /** A right click anywhere closes, as Cancel (the question first, else the field being typed, else the dialog). */
  function onRight(e) {
    if (e.button !== 2 || !modal) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (parts.confirm) parts.confirm.finish(false);
    else if (editing) {
      const input = parts.tree.querySelector("input");
      input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    } else close();
  }
  const noMenu = (e) => { if (modal) e.preventDefault(); };

  /** Keys while the dialog is open (captured: the editor's shortcuts stay off). */
  function onKey(e) {
    if (!modal) return;
    if (parts.confirm) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); parts.confirm.finish(false); }
      return;
    }
    const inInput = e.target.closest?.("input");
    if (e.key === "Escape") {
      if (editing) return; // the field cancels itself
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (editing) return;
    // a focused button (Tab) takes Enter and Space itself
    if ((e.key === "Enter" || e.key === " ") && e.target.closest?.("button")) return;
    const rows = visible().filter((r) => r.entry.type !== "new");
    const at = rows.findIndex((r) => r.entry.path === cursor);
    const cur = rows[at]?.entry;
    const move = (i) => {
      if (!rows.length) return;
      const to = rows[Math.max(0, Math.min(rows.length - 1, i))].entry;
      cursor = to.path;
      // the keyboard selects the file it lands on, as a click does
      if (to.type === "file") selected = new Set([to.path]);
      render();
      if (!inInput) parts.tree.focus();
    };
    if (e.key === "ArrowDown") { e.preventDefault(); move(at + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(at < 0 ? 0 : at - 1); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (cur?.type === "dir") return toggle(cur.path);
      if (!selected.size) {
        const first = cur ?? rows.find((r) => r.entry.type === "file")?.entry;
        if (!first) return;
        selected = new Set([first.path]);
      }
      openSelected();
    } else if (inInput) {
      return; // typing in the filter
    } else if (e.key === "ArrowRight" && cur?.type === "dir") {
      e.preventDefault();
      if (!isOpenDir(cur.path)) toggle(cur.path);
      else move(at + 1);
    } else if (e.key === "ArrowLeft" && cur) {
      e.preventDefault();
      if (cur.type === "dir" && isOpenDir(cur.path)) toggle(cur.path);
      else if (parentOf(cur.path)) move(rows.findIndex((r) => r.entry.path === parentOf(cur.path)));
    } else if (e.key === "F2" && cur) { e.preventDefault(); startRename(cur.path); }
    else if (e.key === "Delete" && cur) { e.preventDefault(); askDelete(cur); }
  }

  async function open() {
    if (modal) return close();
    const filter = el("input", { type: "text", placeholder: "Filter", spellcheck: "false", autocomplete: "off", "aria-label": "Filter the files" });
    const clear = el("button", { type: "button", class: "x", title: "Clear the filter", "aria-label": "Clear the filter" }, bi("x-lg", 12));
    clear.hidden = true;
    const tree = el("div", { class: "tree", role: "tree", tabindex: "0", "aria-label": "Files of the project folder" });
    const statusEl = el("div", { class: "status", role: "status" });
    const newRoot = el("button", { type: "button", class: "new-folder", title: "New folder in the project folder" }, bi("folder-plus", 14), "New folder");
    const openBtn = el("button", { type: "button", class: "btn primary open-sel", disabled: true, onclick: () => openSelected() }, "Open");
    const shut = el("button", { type: "button", class: "x", title: "Close (Esc)", "aria-label": "Close" }, bi("x-lg", 14));
    const path = el("span", { class: "path" });
    const foldBtn = (ico, title, open) =>
      el("button", { type: "button", class: "x fold", title, "aria-label": title, onclick: () => setAll(open) }, bi(ico, 14));
    const box = el("div", { class: "box", role: "dialog", "aria-modal": "true", "aria-labelledby": "omodal-title" },
      el("div", { class: "head" },
        el("h3", { id: "omodal-title" }, "Open", path),
        el("div", { class: "folds" }, foldBtn("arrows-collapse", "Close every folder", false), foldBtn("arrows-expand", "Open every folder", true)),
        el("div", { class: "filter" }, filter, clear),
        shut),
      tree,
      el("div", { class: "foot" }, newRoot, statusEl, el("span", { class: "hint" }, "Click selects · Ctrl+click adds · F2 rename · Del delete"), openBtn));
    modal = el("div", { id: "open-dialog", class: "omodal", onclick: (e) => { if (e.target === modal && !parts?.confirm) close(); } }, box);
    parts = { filter, tree, status: statusEl, box, path, openBtn, confirm: null };
    document.body.append(modal);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onRight, true);
    document.addEventListener("contextmenu", noMenu, true);
    filter.addEventListener("input", () => {
      clear.hidden = !filter.value;
      cursor = null;
      render();
      const first = visible().find((r) => r.entry.type === "file");
      if (filter.value.trim() && first) {
        cursor = first.entry.path;
        // the first match is selected, so Enter opens it; a selection of several files is kept
        if (selected.size <= 1) selected = new Set([first.entry.path]);
        render();
        filter.focus();
      }
    });
    clear.addEventListener("click", () => {
      filter.value = "";
      clear.hidden = true;
      render();
      filter.focus();
    });
    shut.addEventListener("click", close);
    newRoot.addEventListener("click", () => startMkdir(""));
    tree.addEventListener("scroll", saveScroll);
    editing = null;
    cursor = null;
    selected = new Set();
    filter.focus();
    await load();
    // the tree as it was left: the same folders open, the same scroll
    if (parts) tree.scrollTop = Number(store.get(`${SCROLL}:${stateKey}`)) || 0;
    filter.focus();
  }

  /** The server's state changed (a file saved, a tab opened or closed): read the tree again. */
  function onState() {
    if (!modal) return;
    if (editing || parts.confirm) stale = true;
    else load();
  }

  return { open, close, isOpen, onState };
}
