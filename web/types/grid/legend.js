// The Legend tab of the grid scheme: colors, then icons, then rectangles, then lines. Every
// description can be edited; colors and icons pick their tool, rects and lines change color.
// One legend for all the layers: a color (an icon) has the same description in each of them.
import { bi } from "../../icons.js";
import { el, fill } from "../../util.js";
import { deleteItem, groupItems, layerList, layerOfItem, legendOf, removeEntryAll, setEntryLabel } from "./model.js";
import { measureRows } from "./editor.js";

function fit(t) {
  if (!t.offsetParent) return;
  t.style.height = "auto";
  t.style.height = `${t.scrollHeight + 2}px`;
}

export class GridLegend {
  /** hooks: confirm(title, text, okLabel) → Promise<boolean>; colorPanel(anchor, { key, title, color, onPick, onAdd? }) */
  constructor(root, editor, hooks) {
    this.root = root;
    this.editor = editor;
    this.hooks = hooks;
    this.pending = false;
    root.addEventListener("focusout", () => {
      if (this.pending) setTimeout(() => this.render(), 0);
    });
  }

  /** The whole scheme (all its layers). */
  get schema() {
    return this.editor.root;
  }

  /** Re-renders, except while a description is being typed (then right after). */
  render() {
    if (this.root.contains(document.activeElement) && document.activeElement.matches("textarea")) {
      this.pending = true;
      this.refreshMarks();
      return;
    }
    this.pending = false;
    const root = this.schema;
    if (!root) return fill(this.root);
    // colors and icons with their cells in all the layers; rects, lines and texts of every layer
    const legend = legendOf(root);
    const layers = layerList(root).map((l) => l.data);
    const all = (k) => layers.flatMap((l) => l[k] ?? []);
    const sections = [];
    if (legend.colors.length) sections.push(this.section("Colors", legend.colors.map((c) => this.colorRow(c))));
    if (legend.icons.length) sections.push(this.section("Icons", legend.icons.map((c) => this.iconRow(c))));
    if (all("rects").length) sections.push(this.section("Rectangles", groupItems(all("rects")).map((g) => this.groupRow(g, "rect"))));
    if (all("lines").length) sections.push(this.section("Lines", groupItems(all("lines")).map((g) => this.groupRow(g, "line"))));
    if (all("texts").length) sections.push(this.section("Texts", all("texts").map((t) => this.textRow(t))));
    if (!sections.length) {
      sections.push(el("div", { class: "lg-empty" },
        el("strong", {}, "Nothing here yet"),
        "Paint cells with a color or an icon, draw rectangles and lines: each one appears here, and its description becomes the legend."));
    }
    fill(this.root, sections);
    this.refreshMarks();
    this.fitAll();
  }

  /** Every description as tall as its text (only measurable while the Legend is shown). */
  fitAll() {
    for (const t of this.root.querySelectorAll("textarea.lg-label")) fit(t);
  }

  section(title, rows) {
    return el("section", { class: "lg-sec" }, el("h4", {}, title), rows);
  }

  /** The row of the active tool's color / icon. */
  refreshMarks() {
    const ed = this.editor;
    for (const row of this.root.querySelectorAll(".lg-row")) {
      const on = (row.dataset.kind === "color" && ed.tool === "color" && ed.color === row.dataset.value)
        || (row.dataset.kind === "icon" && ed.tool === "icon" && ed.icon === row.dataset.value)
        || (row.dataset.id && ed.editing?.id === row.dataset.id)
        || (row.dataset.ids && (row.dataset.ids.split(" ").includes(ed.editing?.id)
          || (ed.tool === row.dataset.kind && ed.template?.color === row.dataset.color && ed.template?.label === row.dataset.label)));
      row.classList.toggle("on", !!on);
    }
  }

  /** A description: one line by default, it grows with the text (Enter goes to a new line, Esc leaves). */
  labelInput(get, set, placeholder) {
    const input = el("textarea", { class: "lg-label", rows: "1", placeholder, spellcheck: "false" });
    input.value = get();
    input.addEventListener("input", () => {
      set(input.value);
      fit(input);
      this.editor.render();
      this.editor.hooks.onLive?.(this.editor.ds); // the server gets it while typing (the legend waits for the blur)
    });
    input.addEventListener("change", () => this.editor.commit());
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") input.blur();
    });
    return input;
  }

  async removeEntry(kind, value, what) {
    const n = legendOf(this.schema)[kind === "color" ? "colors" : "icons"].find((e) => e[kind] === value)?.cells ?? 0;
    // nothing on the grid uses it: deleted at once; otherwise the dialog says how many cells
    if (n) {
      const cells = n === 1 ? "There is 1 cell" : `There are ${n} cells`;
      const ok = await this.hooks.confirm(`Delete ${what}?`, `${cells} with this ${kind === "color" ? "color" : "icon"} on the grid: ${n === 1 ? "it loses" : "they lose"} it.`, "Delete");
      if (!ok) return;
    }
    removeEntryAll(this.schema, kind, value);
    if (this.editor.tool === kind && (kind === "color" ? this.editor.color : this.editor.icon) === value) this.editor.setTool(null);
    this.editor.commit();
  }

  colorRow(c) {
    return el("div", { class: "lg-row", "data-kind": "color", "data-value": c.color },
      el("button", { type: "button", class: "lg-swatch", style: `background:${c.color}`, title: `Paint with ${c.color}`, onclick: () => this.editor.setTool("color", c.color) }),
      this.labelInput(() => c.label, (v) => setEntryLabel(this.schema, "color", c.color, v), c.color),
      el("button", { type: "button", class: "lg-btn danger", title: "Delete this color and its cells", onclick: () => this.removeEntry("color", c.color, c.label && c.label !== c.color ? `“${c.label}” (${c.color})` : `the color ${c.color}`) }, bi("trash3", 13)));
  }

  iconRow(c) {
    return el("div", { class: "lg-row", "data-kind": "icon", "data-value": c.icon },
      el("button", { type: "button", class: "lg-icon", title: `Paint with ${c.icon}`, onclick: () => this.editor.setTool("icon", c.icon) }, bi(c.icon, 16)),
      this.labelInput(() => c.label, (v) => setEntryLabel(this.schema, "icon", c.icon, v), c.icon),
      el("button", { type: "button", class: "lg-btn danger", title: "Delete this icon and its cells", onclick: () => this.removeEntry("icon", c.icon, c.label && c.label !== c.icon ? `“${c.label}” (${c.icon})` : `the icon ${c.icon}`) }, bi("trash3", 13)));
  }

  /**
   * A legend entry of rectangles or lines: all those with the same color and description. A click on
   * its shape opens the color panel, whose "+" draws more "like these" (same color and description).
   */
  groupRow(items, kind) {
    const first = items[0];
    const ids = items.map((o) => o.id);
    const chip = el("button", {
      type: "button", class: `lg-chip ${kind}${first.dash ? ` dash-${first.dash}` : ""}`, style: `--c:${first.color}`, title: "Color · + draws another one like this",
      onpointerdown: (e) => e.stopPropagation(), // the panel it opens must not be closed by this press
      onclick: () => this.hooks.colorPanel(chip, {
        key: `${kind}:${ids[0]}`,
        title: kind === "rect" ? "Rectangle color" : "Line color",
        color: first.color,
        onPick: (c, { commit }) => {
          for (const o of items) o.color = c;
          chip.style.setProperty("--c", c);
          this.editor.render();
          if (commit) this.editor.commit();
          else this.editor.hooks.onLive?.(this.editor.ds);
        },
        onAdd: () => this.editor.setTool(kind, { color: first.color, label: first.label, dash: first.dash }),
      }),
    });
    const n = items.length;
    const what = kind === "rect" ? (n === 1 ? "rectangle" : `${n} rectangles`) : n === 1 ? "line" : `${n} lines`;
    return el("div", {
      class: "lg-row", "data-ids": ids.join(" "), "data-kind": kind, "data-color": first.color, "data-label": first.label,
      onmouseenter: () => { this.editor.highlight = new Set(ids); this.editor.render(); },
      onmouseleave: () => { this.editor.highlight = null; this.editor.render(); },
    },
    chip,
    this.labelInput(() => first.label, (v) => { for (const o of items) o.label = v; }, first.id),
    // editing on the grid is for one rect / line: a group has no single one to edit
    n === 1 ? el("button", { type: "button", class: "lg-btn", title: "Move and resize on the grid", onclick: () => this.editor.startEdit(first.id) }, bi("arrows-move", 13)) : null,
    n === 1 && kind === "line" ? el("button", { type: "button", class: "lg-btn", title: "Description, color and line", onclick: () => this.editor.lineSettings(first.id) }, bi("pencil", 13)) : null,
    el("button", {
      type: "button", class: "lg-btn danger", title: "Delete",
      onclick: async () => {
        const on = n === 1 ? `There is 1 ${what}` : `There are ${what}`;
        if (await this.hooks.confirm(`Delete “${first.label || first.id}”?`, `${on} like this on the grid: ${n === 1 ? "it is" : "they are"} removed with the legend entry.`, "Delete")) {
          this.editor.highlight = null;
          // one step of undo for the whole entry
          if (this.editor.editing && ids.includes(this.editor.editing.id)) this.editor.editing = null;
          for (const id of ids) {
            const l = layerOfItem(this.schema, id);
            if (l) deleteItem(l.data, id);
          }
          this.editor.commit();
        }
      },
    }, bi("trash3", 13)));
  }


  /** A text box: color as for rectangles; its description is the text itself (the same as on the canvas). */
  textRow(t) {
    const chip = el("button", {
      type: "button", class: "lg-chip text", style: `--c:${t.color}`, title: "Color",
      onpointerdown: (e) => e.stopPropagation(),
      onclick: () => this.hooks.colorPanel(chip, {
        key: `text:${t.id}`,
        title: "Text color",
        color: t.color,
        onPick: (c, { commit }) => {
          t.color = c;
          chip.style.setProperty("--c", c);
          this.editor.render();
          if (commit) this.editor.commit();
          else this.editor.hooks.onLive?.(this.editor.ds);
        },
      }),
    }, bi("fonts", 14));
    const input = this.labelInput(() => t.text, (v) => {
      t.text = v;
      t.h = measureRows(v, t.w);
    }, "Text");
    return el("div", {
      class: "lg-row", "data-id": t.id,
      onmouseenter: () => { this.editor.highlight = t.id; this.editor.render(); },
      onmouseleave: () => { this.editor.highlight = null; this.editor.render(); },
    },
    chip,
    input,
    el("button", { type: "button", class: "lg-btn", title: "Move and resize on the grid (move, width)", onclick: () => this.editor.startEdit(t.id) }, bi("arrows-move", 13)),
    el("button", {
      type: "button", class: "lg-btn danger", title: "Delete",
      onclick: async () => {
        if (await this.hooks.confirm("Delete this text?", "There is 1 text box like this on the grid: it is removed with the legend entry.", "Delete")) {
          this.editor.highlight = null;
          this.editor.remove(t.id);
        }
      },
    }, bi("trash3", 13)));
  }
}
