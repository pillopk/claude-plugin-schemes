// The Legend tab of the flowchart: the colors of the blocks, each with its description (editable; a
// click on the swatch changes the color of all its blocks), then the kinds of block (a click picks
// that block to place).
import { bi } from "../../icons.js";
import { el, fill } from "../../util.js";
import { KIND_ICONS } from "./editor.js";
import { KIND_NAMES, KINDS, recolor } from "./model.js";

function fit(t) {
  if (!t.offsetParent) return;
  t.style.height = "auto";
  t.style.height = `${t.scrollHeight + 2}px`;
}

export class FlowLegend {
  /** hooks: confirm, modal, colorPanel(anchor, { key, title, color, onPick }) */
  constructor(root, editor, hooks) {
    this.root = root;
    this.editor = editor;
    this.hooks = hooks;
    this.pending = false;
    root.addEventListener("focusout", () => {
      if (this.pending && this.editor.ds) setTimeout(() => this.render(), 0);
    });
  }

  get schema() {
    return this.editor.schema;
  }

  render() {
    if (this.root.contains(document.activeElement) && document.activeElement.matches("textarea")) {
      this.pending = true;
      return;
    }
    this.pending = false;
    const s = this.schema;
    if (!s) return fill(this.root);
    const sections = [];
    sections.push(el("section", { class: "lg-sec" }, el("h4", {}, "Blocks", el("span", { class: "count" }, "drag onto the grid")), KINDS.map((k) => this.kindRow(k))));
    if (s.colors.length) sections.push(el("section", { class: "lg-sec" }, el("h4", {}, "Colors"), s.colors.map((c) => this.colorRow(c))));
    fill(this.root, sections);
    this.refreshMarks();
    this.fitAll();
  }

  fitAll() {
    for (const t of this.root.querySelectorAll("textarea.lg-label")) fit(t);
  }

  refreshMarks() {
    for (const row of this.root.querySelectorAll(".lg-row[data-kind]")) row.classList.toggle("on", this.editor.tool === row.dataset.kind);
  }

  colorRow(c) {
    const swatch = el("button", {
      type: "button", class: "lg-swatch", style: `background:${c.color}`, title: "Change the color of all these blocks",
      onpointerdown: (e) => e.stopPropagation(),
      onclick: () => this.hooks.colorPanel(swatch, {
        key: `flow:${c.color}`,
        title: "Color of these blocks",
        color: c.color,
        onPick: (to, { commit }) => {
          if (to !== c.color) {
            recolor(this.schema, c.color, to);
            swatch.style.background = to;
            this.editor.changed();
          }
          if (commit) this.editor.commit();
          else this.editor.hooks.onLive?.(this.editor.ds);
        },
      }),
    });
    const input = el("textarea", { class: "lg-label", rows: "1", placeholder: c.color, spellcheck: "false" });
    input.value = c.label;
    input.addEventListener("input", () => {
      // the entry of the document shown now (a reload, or a recolor, replaces the objects this row was drawn from)
      (this.schema.colors?.find((x) => x.color === c.color) ?? c).label = input.value;
      fit(input);
      this.editor.hooks.onLive?.(this.editor.ds);
    });
    input.addEventListener("change", () => this.editor.commit());
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") input.blur();
    });
    return el("div", {
      class: "lg-row",
      onmouseenter: () => this.mark(c.color),
      onmouseleave: () => this.mark(null),
    }, swatch, input);
  }

  kindRow(k) {
    const n = this.schema.blocks.filter((b) => b.kind === k).length;
    // dragged onto the grid: a block there (its ghost under the pointer); a click: the tool
    return el("div", { class: "lg-row flow-kind", "data-kind": k, title: `Drag onto the grid, or click and then click the grid: a ${KIND_NAMES[k]} block`, onpointerdown: (e) => this.editor.beginKindDrag(k, e) },
      el("span", { class: "lg-icon" }, bi(KIND_ICONS[k], 16)),
      el("span", { class: "lg-kindname" }, KIND_NAMES[k]),
      el("span", { class: "lg-meta" }, n ? String(n) : ""));
  }

  /** The blocks of a color light up on the canvas while its row is hovered. */
  mark(color) {
    if (this.editor.highlight === color) return;
    this.editor.highlight = color;
    this.editor.render();
  }
}
