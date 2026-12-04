// The Legend tab of the relational scheme: the kinds of property (a color with an icon, or none),
// each with its description (property-N by default), editable. A kind's square can be dragged onto
// an entity: a property of that kind goes there (only its name is asked).
import { bi } from "../../icons.js";
import { el, fill } from "../../util.js";
import { colorField } from "../../pickers.js";
import { iconField, kindSquare, typeField } from "./editor.js";
import { editEntry, entryOf, kindType, propKey, removeEntry, STENCIL, usesOf } from "./model.js";

function fit(t) {
  if (!t.offsetParent) return;
  t.style.height = "auto";
  t.style.height = `${t.scrollHeight + 2}px`;
}

export class RelationalLegend {
  /** hooks: confirm(title, text, okLabel) → Promise<boolean> */
  constructor(root, editor, hooks) {
    this.root = root;
    this.editor = editor;
    this.hooks = hooks;
    this.pending = false;
    this.stylesTabName = "Stencil"; // the second tab of the side column: the fields used most
    root.addEventListener("focusout", () => {
      if (this.pending && this.editor.ds) setTimeout(() => this.render(), 0);
    });
  }

  get schema() {
    return this.editor.schema;
  }

  /** Re-renders, except while a description is being typed (then right after). */
  render() {
    if (this.root.contains(document.activeElement) && document.activeElement.matches("textarea")) {
      this.pending = true;
      return;
    }
    this.pending = false;
    const s = this.schema;
    if (!s) return fill(this.root);
    const sections = [];
    if (s.props.length) {
      sections.push(el("section", { class: "lg-sec" },
        el("h4", {}, "Properties", el("span", { class: "count" }, "drag a square onto an entity")),
        s.props.map((p) => this.kindRow(p))));
    }
    if (!sections.length) {
      sections.push(el("div", { class: "lg-empty" },
        el("strong", {}, "Nothing here yet"),
        "Double-click the grid to add an entity, then add its properties with “Add New”: each kind of property (color and icon) appears here with its description."));
    }
    fill(this.root, sections);
    this.fitAll();
  }

  /** The Stencil tab: the kinds of field used most, in groups, to drag onto an entity (made once: it never changes). */
  renderStyles(root) {
    if (!root.firstElementChild?.classList.contains("rel-stencil")) {
      fill(root, el("div", { class: "rel-stencil" }, STENCIL.map((g) => el("section", { class: "lg-sec" },
        el("h4", {}, g.name, el("span", { class: "count" }, "drag onto an entity")),
        g.items.map((f) => el("div", {
          class: "lg-row rel-field", title: `${f.label}: ${f.type} · ${f.color} · ${f.icon} — drag it onto an entity: a property “${f.field}” of this kind (the name is asked)`,
          onpointerdown: (e) => this.editor.beginLegendDrag(f, e),
        }, kindSquare(f.color, f.icon, 20), el("span", { class: "rel-field-name" }, f.label), el("span", { class: "lg-meta" }, f.type)))))));
    }
    return true;
  }

  fitAll() {
    for (const t of this.root.querySelectorAll("textarea.lg-label")) fit(t);
  }

  refreshMarks() {}

  kindRow(p) {
    const key = propKey(p.color, p.icon);
    const n = usesOf(this.schema, p.color, p.icon).length;
    const square = el("button", {
      type: "button", class: "lg-kind", title: `${p.color}${p.icon ? ` · ${p.icon}` : " · no icon"} — drag it onto an entity to add a property of this kind`,
      onpointerdown: (e) => this.editor.beginLegendDrag(p, e),
    }, kindSquare(p.color, p.icon, 20));
    const input = el("textarea", { class: "lg-label", rows: "1", placeholder: "Description", spellcheck: "false" });
    input.value = p.label;
    input.addEventListener("input", () => {
      // the entry of the document shown now (a reload replaces the objects this row was drawn from)
      (entryOf(this.schema, p.color, p.icon) ?? p).label = input.value;
      fit(input);
      this.editor.hooks.onLive?.(this.editor.ds); // the server gets it while typing (the legend waits for the blur)
    });
    input.addEventListener("change", () => this.editor.commit());
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") input.blur();
    });
    return el("div", {
      class: "lg-row", "data-key": key,
      onmouseenter: () => this.mark(key),
      onmouseleave: () => this.mark(null),
    },
    square,
    input,
    // the data type of the kind (its own, or the one its properties share)
    (() => {
      const kt = kindType(this.schema, p.color, p.icon);
      return kt.type || kt.mixed ? el("span", { class: "lg-meta rel-lgtype", title: kt.mixed ? "Its properties have different data types" : "Data type of this kind" }, kt.type ?? "mixed") : null;
    })(),
    el("button", { type: "button", class: "lg-btn", title: "Edit: title, color, icon, data type (every property of this kind changes too)", onclick: () => this.editKind(p) }, bi("pencil", 13)),
    el("button", {
      type: "button", class: "lg-btn danger", title: "Delete this kind and its properties",
      onclick: async () => {
        const ds = this.editor.ds;
        if (n) {
          const ok = await this.hooks.confirm(`Delete “${p.label}”?`, `${n === 1 ? "There is 1 property" : `There are ${n} properties`} of this kind: ${n === 1 ? "it is" : "they are"} removed with the legend entry.`, "Delete");
          if (!ok || !this.editor.still(ds) || !entryOf(this.schema, p.color, p.icon)) return;
        }
        this.mark(null);
        removeEntry(this.schema, p.color, p.icon);
        this.editor.commit();
      },
    }, bi("trash3", 13)));
  }

  /** The dialog of a kind: its title (description), color, icon and data type; all its properties follow. */
  async editKind(p) {
    const n = usesOf(this.schema, p.color, p.icon).length;
    const title = el("input", { type: "text", spellcheck: "false", autocomplete: "off", value: p.label });
    const color = colorField({ color: p.color, used: this.editor.usedColors() });
    const icon = iconField({ icon: p.icon, used: this.editor.usedIcons() });
    // the data type: the kind's (or the one all its properties share); left as it is, nothing changes
    const kt = kindType(this.schema, p.color, p.icon);
    const type = typeField(kt.type);
    const ds = this.editor.ds;
    const ok = await this.hooks.modal({
      title: "Edit property kind",
      body: [
        el("label", { class: "lbl" }, "Title"), title,
        el("label", { class: "lbl gap" }, "Color"), color.root,
        el("label", { class: "lbl gap" }, "Icon"), icon.root,
        el("label", { class: "lbl gap" }, "Data type ", el("span", { class: "muted" }, kt.mixed ? "(its properties have different types: a type chosen goes to all of them)" : "(optional: it goes to all its properties, and to the new ones)")), type.root,
        el("div", { class: "where" }, n ? `${n === 1 ? "1 property" : `${n} properties`} of this kind change with it.` : "No property of this kind yet."),
      ],
      ok: "Save",
      focus: title,
      select: true,
      wide: true,
      validate: () => {
        if (!title.value.trim()) return "The title is required";
        const tp = type.problem();
        if (tp) return tp;
        const other = entryOf(this.schema, color.get(), icon.get());
        const same = other && other.color === p.color && (other.icon ?? null) === (p.icon ?? null);
        return other && !same ? `“${other.label}” already has this color and icon` : null;
      },
    });
    // looked up again by color and icon: a reload may have replaced the entry while the dialog was open
    if (!ok || !this.editor.still(ds) || !entryOf(this.schema, p.color, p.icon)) return;
    const t = type.get();
    editEntry(this.schema, p.color, p.icon, { color: color.get(), icon: icon.get(), label: title.value.trim(), ...(t !== kt.type ? { type: t } : {}) });
    this.editor.commit();
    this.editor.changed();
  }

  /** The properties of a kind light up on the canvas while its row is hovered. */
  mark(key) {
    if (this.editor.highlight === key) return;
    this.editor.highlight = key;
    this.editor.render();
  }
}
