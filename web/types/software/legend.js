// The Legend tab of the software scheme: the looks of the objects (service-1, application-1…: color, font
// size, icon and shape together): a click on the picture is the tool that places objects with that
// look (or drag it onto the grid), a click on the name edits the look of all its objects. The Stencil
// tab (the shell's second tab): the kinds of object, services and parts of the application, dragged
// onto the grid or clicked. Links (of an object, a link or a group): its links to other documents
// take the place of the legend until ← Legend.
import { bi } from "../../icons.js";
import { numField } from "../../numfield.js";
import { colorField } from "../../pickers.js";
import { api, el, fill, toast } from "../../util.js";
import { iconPick, lookPreview, shapePicker } from "./editor.js";
import { docLabel, editEntry, entryOf, findGroup, findLink, findNode, itemName, KIND_COLORS, MAX_DOCS, KIND_GROUPS, KIND_ICONS, KIND_NAMES, KIND_SHAPES, lookKey, MAX_SIZE, MIN_SIZE, removeEntry, SHAPE_NAMES, usesOf } from "./model.js";

export class SoftwareLegend {
  /** hooks: confirm, modal */
  constructor(root, editor, hooks) {
    this.root = root;
    this.editor = editor;
    this.hooks = hooks;
    this.pending = false;
    this.stylesTabName = "Stencil"; // the second tab of the side column
    this.stencil = null;
  }

  get schema() {
    return this.editor.schema;
  }

  render() {
    const s = this.schema;
    if (!s) return fill(this.root);
    const item = this.editor.docsItem ? this.editor.elementOf(this.editor.docsItem) : null;
    if (item) {
      // not while a label is being typed: the field would lose the focus (done when it is left)
      if (this.root.contains(document.activeElement) && document.activeElement.matches("input, textarea, select")) {
        this.pending = true;
        return;
      }
      this.pending = false;
      return this.renderDocs(item);
    }
    this.pending = false;
    const sections = [];
    sections.push(el("section", { class: "lg-sec" },
      el("h4", {}, "Objects", el("span", { class: "count" }, "picture: place · name: edit")),
      s.legend.length
        ? s.legend.map((e) => this.entryRow(e))
        : el("div", { class: "lg-empty sw-lg-empty" }, "Each look of object (color, font size, icon and shape) gets an entry here: service-1, service-2… for the services, application-1, application-2… for the parts of the application. Drag a kind from the Stencil tab onto the grid to start.")));
    fill(this.root, sections);
    this.refreshMarks();
  }

  fitAll() {}

  /** The Stencil tab: the kinds of object in their two groups (made once: it never changes). */
  renderStyles(root) {
    if (!root.firstElementChild?.classList.contains("sw-stencil")) {
      fill(root, el("div", { class: "sw-stencil" }, KIND_GROUPS.map((g) => el("section", { class: "lg-sec" },
        el("h4", {}, g.name, el("span", { class: "count" }, "drag onto the grid · or click")),
        el("div", { class: "sw-kinds" }, g.kinds.map((k) => this.kindTile(k)))))));
    }
    this.stencil = root;
    this.refreshMarks();
    return true;
  }

  refreshMarks() {
    const t = this.editor.tool;
    for (const r of [this.root, this.stencil]) for (const row of r?.querySelectorAll("[data-tool]") ?? []) row.classList.toggle("on", t === row.dataset.tool);
  }

  entryRow(e) {
    const n = usesOf(this.schema, e).length;
    const tool = `look:${lookKey(e)}`;
    return el("div", {
      class: "lg-row sw-entry", "data-tool": tool,
      onmouseenter: () => this.mark(lookKey(e)),
      onmouseleave: () => this.mark(null),
    },
    el("button", {
      type: "button", class: "sw-entry-look", title: `${SHAPE_NAMES[e.shape]} · ${e.color} · ${e.size}px${e.icon ? ` · ${e.icon}` : ""} — click: place objects like these (or drag onto the grid)`,
      onpointerdown: (ev) => this.editor.beginPlaceDrag(tool, ev),
    }, lookPreview(e, 40, 26)),
    el("button", { type: "button", class: "sw-entry-name", title: "Edit: name, color, font size, icon, shape (all its objects change)", onclick: () => this.editEntry(e) }, e.label),
    el("span", { class: "lg-meta", title: `${n} object${n === 1 ? "" : "s"} with this look` }, String(n)),
    el("button", {
      type: "button", class: "lg-btn danger", title: "Delete this entry and its objects",
      onclick: async () => {
        const ds = this.editor.ds;
        const count = usesOf(this.schema, e).length;
        if (count) {
          const ok = await this.hooks.confirm(`Delete “${e.label}”?`, `${count === 1 ? "1 object has" : `${count} objects have`} this look: ${count === 1 ? "it is" : "they are"} deleted with the entry, with ${count === 1 ? "its" : "their"} links.`, `Delete ${count === 1 ? "1 object" : `${count} objects`}`);
          if (!ok || !this.editor.still(ds)) return;
        }
        const cur = entryOf(this.schema, e);
        if (!cur) return;
        this.mark(null);
        removeEntry(this.schema, cur);
        if (this.editor.tool === tool) this.editor.setTool(null);
        this.editor.commit();
        this.editor.changed();
      },
    }, bi("trash3", 13)));
  }

  /**
   * The links of an element to other documents: each with its name (editable), its file and two
   * buttons (open it in the editor, remove it); below, the drop-down of the schemes of the project
   * folder adds one. A file the server can't find is marked, with an error on top.
   */
  renderDocs(item) {
    const ed = this.editor;
    const id = item.id;
    const cur = () => ed.elementOf(id);
    const commit = () => {
      if (this.root.contains(document.activeElement)) document.activeElement.blur();
      this.pending = false;
      ed.commit();
      ed.checkDocs();
      this.render();
    };
    if (!ed.docsCache) {
      ed.docsCache = "loading";
      api.get("/api/schemes").then((x) => {
        ed.docsCache = x.files ?? [];
        this.render();
      }).catch(() => { ed.docsCache = []; this.render(); });
    }
    const files = Array.isArray(ed.docsCache) ? ed.docsCache : [];
    const docs = item.docs ?? [];
    const row = (d, i) => {
      const label = el("input", { type: "text", class: "if-field-in", value: d.label, spellcheck: "false", autocomplete: "off", placeholder: docLabel(d.file) });
      label.addEventListener("input", () => {
        const x = cur()?.docs?.[i];
        if (!x) return;
        x.label = label.value;
        ed.hooks.onLive?.(ed.ds);
      });
      label.addEventListener("change", commit);
      label.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter" || e.key === "Escape") label.blur();
      });
      label.addEventListener("blur", () => this.pending && this.render());
      const bad = ed.missingDocs.has(d.file);
      return el("div", { class: `if-page${bad ? " bad" : ""}` },
        el("div", { class: "if-page-body" },
          label,
          el("div", { class: "if-page-file", title: bad ? `Not found: ${d.file}` : d.file }, bad ? bi("exclamation-triangle-fill", 11) : bi("file-earmark", 11), " ", d.file, bad ? " · not found" : "")),
        // the document in its own tab (already open: its tab comes to the front)
        el("button", {
          type: "button", class: "lg-btn if-always", disabled: bad, title: bad ? `${d.file} can't be reached` : `Open ${d.file} in the editor`,
          onclick: async () => {
            const r = await api.post("/api/open-linked", { file: d.file });
            if (r.status !== 200) toast(r.error ?? `Can't open ${d.file}`, true);
          },
        }, bi("box-arrow-up-right", 13)),
        el("button", {
          type: "button", class: "lg-btn danger if-always", title: "Remove this link (the document stays)",
          onclick: () => {
            const c = cur();
            if (!c?.docs?.[i]) return;
            c.docs.splice(i, 1);
            if (!c.docs.length) delete c.docs;
            commit();
          },
        }, bi("trash3", 13)));
    };
    const add = el("select", { class: "if-link-sel", title: "Add a link: a scheme of the project folder", disabled: docs.length >= MAX_DOCS },
      el("option", { value: "" }, ed.docsCache === "loading" ? "Loading…" : files.length ? "Add a link…" : "No scheme in the folder"),
      files.map((f) => el("option", { value: f.file }, `${f.file} · ${f.type}`)));
    add.addEventListener("keydown", (e) => e.stopPropagation());
    add.addEventListener("change", () => {
      const c = cur();
      if (!c || !add.value) return;
      c.docs = [...(c.docs ?? []), { label: docLabel(add.value), file: add.value }];
      commit();
    });
    const missing = docs.filter((d) => ed.missingDocs.has(d.file)).length;
    const kind = findNode(this.schema, id) ? "box" : findLink(this.schema, id) ? "arrow-right" : findGroup(this.schema, id) ? "bounding-box" : "link-45deg";
    fill(this.root, el("section", { class: "lg-sec if-data" },
      el("div", { class: "if-data-head" },
        el("button", { type: "button", class: "btn if-data-back", title: "Back to the legend", onclick: () => ed.closeDocs() }, bi("arrow-left", 13), " Legend"),
        el("h4", { title: `${id}: links to other documents` }, bi(kind, 13), " ", itemName(this.schema, id))),
      missing ? el("div", { class: "if-link-error" }, bi("exclamation-triangle-fill", 13), ` ${missing === 1 ? "A document can't be found" : `${missing} documents can't be found`}`) : null,
      docs.length ? el("div", { class: "if-fields" }, docs.map(row)) : el("div", { class: "lg-empty" }, "No link yet: pick a scheme of the project folder below."),
      el("div", { class: "if-page-add" }, add)));
  }

  kindTile(k) {
    const tool = `kind:${k}`;
    return el("div", {
      class: "sw-kind", "data-tool": tool, title: `${KIND_NAMES[k]}: drag onto the grid, or click and then click the grid`,
      onpointerdown: (ev) => this.editor.beginPlaceDrag(tool, ev),
    }, lookPreview({ shape: KIND_SHAPES[k], color: KIND_COLORS[k], icon: KIND_ICONS[k] }, 30, 20), el("span", { class: "sw-kind-name" }, KIND_NAMES[k]));
  }

  /** The dialog of an entry: its name and look; all its objects follow. */
  async editEntry(e) {
    const n = usesOf(this.schema, e).length;
    const name = el("input", { type: "text", spellcheck: "false", autocomplete: "off", value: e.label });
    const shapes = shapePicker(e.shape);
    const color = colorField({ color: e.color, used: this.editor.usedColors() });
    const icon = iconPick({ icon: e.icon, used: this.editor.usedIcons() });
    const size = numField({ value: e.size, min: MIN_SIZE, max: MAX_SIZE, step: 1, width: 52 });
    size.addEventListener("keydown", (ev) => ev.stopPropagation());
    const look = () => ({ color: color.get(), size: Number(size.value), icon: icon.get(), shape: shapes.get() });
    const ds = this.editor.ds;
    const ok = await this.hooks.modal({
      title: "Edit legend entry",
      wide: true,
      body: [
        el("div", { class: "sw-row" },
          el("div", { class: "sw-col grow" }, el("label", { class: "lbl" }, "Name"), name),
          el("div", { class: "sw-col" }, el("label", { class: "lbl" }, "Font size"), el("div", { class: "if-inline" }, size.wrap, el("span", { class: "unit" }, "px")))),
        el("label", { class: "lbl gap" }, "Shape"), shapes.root,
        el("label", { class: "lbl gap" }, "Icon ", el("span", { class: "muted" }, "(optional, on the left)")), icon.root,
        el("label", { class: "lbl gap" }, "Color"), color.root,
        el("div", { class: "where" }, n ? `${n === 1 ? "1 object" : `${n} objects`} on the canvas change with it.` : "No object with this look on the canvas."),
      ],
      ok: "Save",
      focus: name,
      select: true,
      validate: () => {
        if (!name.value.trim()) return "The name is required";
        const v = Number(size.value);
        if (size.value === "" || v < MIN_SIZE || v > MAX_SIZE) return `Font size: from ${MIN_SIZE} to ${MAX_SIZE} px`;
        const other = entryOf(this.schema, look());
        return other && lookKey(other) !== lookKey(e) ? `“${other.label}” already has this look` : null;
      },
    });
    // looked up again by its look: a reload may have replaced the entry while the dialog was open
    const cur = ok && this.editor.still(ds) ? entryOf(this.schema, e) : null;
    if (!cur) return;
    const wasTool = this.editor.tool === `look:${lookKey(cur)}`;
    try {
      editEntry(this.schema, cur, { ...look(), label: name.value.trim() });
    } catch (err) {
      this.hooks.confirm("Can't change the entry", err.message, "OK", false);
      return;
    }
    if (wasTool) this.editor.tool = `look:${lookKey(cur)}`;
    this.editor.commit();
    this.editor.changed();
  }

  /** The objects of a look light up on the canvas while its row is hovered. */
  mark(key) {
    if (this.editor.highlight === key) return;
    this.editor.highlight = key;
    this.editor.render();
  }
}
