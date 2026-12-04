// The Legend tab of the interface scheme: one tree of what is on the screen, the regions and the
// contents together, each space's regions then its contents, what is inside a region indented under
// it. A region: its colored icon (its palette), its name (a click drills down into it), delete. A
// content: its icon and its name (both open its dialog), delete. The data of a form (its Data
// button) take the place of the tree: Local / Linked, and its fields (label, text, type).
import { bi } from "../../icons.js";
import { api, el, fill, toast } from "../../util.js";
import { MEDIA_ICONS } from "./editor.js";
import { FIELD_NAMES, FIELD_TYPES, fieldsFromEntity, findContent, findRegion, pageLabel, findStyle, removeStyle, styled, textPx, textSizeText } from "./model.js";

const FIELD_ICONS = { text: "input-cursor-text", number: "123", datetime: "clock", dropdown: "menu-down" };

export class InterfaceLegend {
  constructor(root, editor, hooks) {
    this.tabName = "Tree"; // the name of its tab in the side column
    this.root = root;
    this.editor = editor;
    this.hooks = hooks;
    this.pending = false;
    // a field being typed: the pane is drawn again once it is left
    root.addEventListener("focusout", () => {
      if (this.pending) setTimeout(() => this.render(), 0);
    });
  }

  get schema() {
    return this.editor.schema;
  }

  render() {
    const s = this.schema;
    if (!s) return fill(this.root);
    const body = this.editor.pagesRegion ? findRegion(s, this.editor.pagesRegion) : null;
    if (body?.body) {
      if (this.root.contains(document.activeElement) && document.activeElement.matches("input, textarea, select")) {
        this.pending = true;
        return;
      }
      this.pending = false;
      return this.renderPages(body);
    }
    const form = this.editor.dataForm ? findContent(s, this.editor.dataForm)?.content : null;
    if (form) {
      if (this.root.contains(document.activeElement) && document.activeElement.matches("input, textarea, select")) {
        this.pending = true;
        return;
      }
      this.pending = false;
      return this.renderData(form);
    }
    const rows = [];
    // `cont`: for each level above, whether its guide line goes on past this row (the element of that
    // level has more siblings below), so a level's line runs unbroken along the children of the ones before
    const walk = (node, depth, cont) => {
      const items = [...(node.regions ?? []).map((r) => ["r", r]), ...(node.contents ?? []).map((c) => ["c", c])];
      items.forEach(([k, x], i) => {
        const guides = cont.map((on, level) => (on ? level : null)).filter((l) => l !== null && l >= 1 && l < depth);
        const row = k === "r" ? this.regionRow(x, depth) : this.contentRow(x, depth);
        row.prepend(...guides.map((l) => el("span", { class: "if-guide", style: `left:${l * 18 - 7}px` })));
        rows.push(row);
        if (k === "r") walk(x, depth + 1, [...cont, i < items.length - 1]);
      });
    };
    walk(s, 0, []);
    fill(this.root, el("section", { class: "lg-sec" },
      el("h4", {}, "Layout"),
      rows.length
        ? el("div", { class: "if-tree" }, rows)
        : el("div", { class: "lg-hint" }, "Drag a region (R), a repeater (P), a media (M), a text (T) or a form (O) from the bar at the bottom over the cells of the screen.")));
    this.refreshMarks();
  }

  fitAll() {}

  refreshMarks() {
    for (const row of this.root.querySelectorAll(".lg-row[data-id]")) {
      row.classList.toggle("on", this.editor.editing?.id === row.dataset.id);
      row.classList.toggle("open", this.editor.fid === row.dataset.id);
    }
    // the style whose tool is on
    for (const row of document.querySelectorAll("#pane-styles .lg-row[data-style]")) row.classList.toggle("on", this.editor.toolStyle === row.dataset.style);
  }

  /**
   * The Styles tab (the shell shows it only when this returns true): one row per style, a click turns
   * on its tool (a new content with it, or a click on one of its kind gives it); hovering a row lights
   * up its contents; the bin deletes it (its contents keep its values).
   */
  renderStyles(root) {
    const s = this.schema;
    const list = s?.styles ?? [];
    if (!list.length) return false;
    fill(root, el("section", { class: "lg-sec" },
      el("h4", {}, "Text styles"),
      list.map((st) => {
        const n = styled(s, st.id).length;
        return el("div", {
          class: `lg-row if-region if-styleRow${this.editor.toolStyle === st.id ? " on" : ""}`, "data-style": st.id,
          title: `Click: edit “${st.name}” (all its texts follow)`,
          // the row: the dialog of the style; its icon: the Text tool with it; the bin: delete
          onclick: (e) => {
            if (e.target.closest(".lg-btn, .if-style-icon")) return;
            this.editor.styleDialog(st.id);
          },
          onmouseenter: () => this.markStyle(st.id),
          onmouseleave: () => this.markStyle(null),
        },
        el("button", {
          type: "button", class: "lg-icon if-region-icon if-style-icon", title: `The Text tool with “${st.name}”: drag a new text, or click a text to give it this style`,
          onclick: () => this.editor.setTool(this.editor.toolStyle === st.id ? null : st.kind, st.id),
        }, bi("fonts", 15)),
        el("div", { class: "if-region-name if-style-name" }, el("span", { style: `font-size:${Math.max(11, Math.min(18, textPx(this.schema, st) * 0.6))}px` }, st.name),
          el("span", { class: "lg-meta" }, ` ${textSizeText(st)} · ${st.align}/${st.valign} · ${n === 1 ? "1 text" : `${n} texts`}`)),
        el("button", {
          type: "button", class: "lg-btn danger if-always", title: "Delete this style (its texts keep its size and alignment)",
          onclick: () => {
            if (this.editor.toolStyle === st.id) this.editor.setTool(null);
            removeStyle(this.schema, st.id);
            this.editor.commit();
          },
        }, bi("trash3", 13)));
      })));
    return true;
  }

  /** The texts of a style light up on the canvas while its row is hovered. */
  markStyle(id) {
    if (this.editor.highlightStyle === id) return;
    this.editor.highlightStyle = id;
    this.editor.render();
  }

  regionRow(r, depth) {
    return el("div", {
      class: "lg-row if-region", "data-id": r.id, style: `--depth:${depth}`,
      onmouseenter: () => this.mark(r.id),
      onmouseleave: () => this.mark(null),
    },
    el("button", {
      type: "button", class: "lg-icon if-region-icon", style: `color:${r.color};border-color:${r.color}`, title: "Name, color, margin and padding",
      onclick: () => this.editor.regionDialog(r.id),
    }, bi(r.repeat ? "view-stacked" : r.position === "absolute" ? "pin-angle-fill" : "bounding-box-circles", 15)),
    el("button", { type: "button", class: "if-region-name", title: `${r.id}${r.position === "absolute" ? " · absolute" : ""} · click to drill down into it`, onclick: () => this.editor.drill(r.id) }, r.name,
      r.margin || r.padding ? el("span", { class: "lg-meta" }, ` m ${r.margin} · p ${r.padding}`) : null),
    r.body ? el("button", { type: "button", class: "lg-btn if-always", title: "Pages: the schemes that go in this body container", onclick: () => this.editor.openPages(r.id) }, bi("files", 13)) : null,
    el("button", { type: "button", class: "lg-btn danger if-always", title: "Delete this region (with the regions inside)", onclick: () => this.editor.deleteRegion(r.id) }, bi("trash3", 13)));
  }

  contentRow(c, depth) {
    return el("div", {
      class: "lg-row if-region if-content", "data-id": c.id, style: `--depth:${depth}`,
      onmouseenter: () => this.mark(c.id),
      onmouseleave: () => this.mark(null),
    },
    el("button", {
      type: "button", class: "lg-icon if-region-icon", title: c.kind === "text" ? "Name, text, size, alignment and margin" : c.kind === "form" ? "Name, color, columns, spacing and labels" : "Name, image or video, and margin",
      onclick: () => this.editor.contentDialog(c.id),
    }, bi(c.kind === "text" ? "fonts" : c.kind === "form" ? "ui-checks-grid" : MEDIA_ICONS[c.media] ?? "image", 15)),
    el("button", { type: "button", class: "if-region-name", title: `${c.id} · click to edit`, onclick: () => this.editor.contentDialog(c.id) }, c.name,
      c.style ? el("span", { class: "lg-meta" }, ` · ${findStyle(this.schema, c.style)?.name ?? ""}`) : null,
      c.margin ? el("span", { class: "lg-meta" }, ` m ${c.margin}`) : null),
    c.kind === "form" ? el("button", { type: "button", class: "lg-btn if-always", title: "Data: its fields", onclick: () => this.editor.openData(c.id) }, bi("database", 13)) : null,
    el("button", { type: "button", class: "lg-btn danger if-always", title: "Delete", onclick: () => this.editor.deleteRegion(c.id) }, bi("trash3", 13)));
  }

  /**
   * The data of a form: back to the tree, Local / Linked, and (Local) its fields one under the other:
   * label, text and type, with delete; "Add field" at the end. Linked does nothing yet.
   */
  renderData(form) {
    const ed = this.editor;
    const cur = () => findContent(this.schema, form.id)?.content;
    const changed = () => {
      ed.hooks.onLive?.(ed.ds);
      ed.render();
    };
    // a change done (a field left, a type chosen, a field added or deleted): the list is drawn again at once
    const commit = () => {
      if (this.root.contains(document.activeElement)) document.activeElement.blur();
      this.pending = false;
      ed.commit();
      this.render();
    };
    const source = el("div", { class: "if-segctl if-data-src", role: "radiogroup" }, ["local", "linked"].map((v) => el("button", {
      type: "button", class: form.source === v ? "on" : "", role: "radio", "aria-checked": String(form.source === v),
      title: v === "local" ? "Its fields are in this scheme" : "Its fields come from a data source (not done yet)",
      onclick: () => {
        const c = cur();
        if (!c || c.source === v) return;
        c.source = v;
        commit();
      },
    }, bi(v === "local" ? "list-ul" : "link-45deg", 13), v === "local" ? "Local" : "Linked")));
    // linked to a relational scheme: on the right, the icon that opens it in the editor (already open: its tab comes to the front)
    const file = form.source === "linked" ? form.link?.file : null;
    const gone = file && ed.linkErrors.get(form.id)?.startsWith("Can't read");
    const openLinked = file ? el("button", {
      type: "button", class: "lg-btn if-always if-data-open", disabled: !!gone, title: gone ? `${file} can't be read` : `Open ${file} in the editor`,
      onclick: async () => {
        const r = await api.post("/api/open-linked", { file });
        if (r.status !== 200) toast(r.error ?? `Can't open ${file}`, true);
      },
    }, bi("box-arrow-up-right", 13)) : null;
    const field = (f, i) => {
      const input = (key, placeholder) => {
        const x = el("input", { type: "text", class: "if-field-in", value: f[key], placeholder, spellcheck: "false", autocomplete: "off" });
        x.addEventListener("input", () => {
          const c = cur();
          if (!c?.fields[i]) return;
          c.fields[i][key] = x.value;
          changed();
        });
        x.addEventListener("change", commit);
        x.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Enter" || e.key === "Escape") x.blur();
        });
        return x;
      };
      const type = el("select", { class: "if-field-type", title: "Type of field" }, FIELD_TYPES.map((t) => el("option", { value: t }, FIELD_NAMES[t])));
      type.value = f.type;
      type.addEventListener("keydown", (e) => e.stopPropagation());
      type.addEventListener("change", () => {
        const c = cur();
        if (!c?.fields[i]) return;
        c.fields[i].type = type.value;
        commit();
      });
      return el("div", { class: "if-field" },
        el("span", { class: "if-field-n", title: FIELD_NAMES[f.type] }, bi(FIELD_ICONS[f.type], 14)),
        el("div", { class: "if-field-body" },
          el("div", { class: "if-field-row" }, input("label", "Label"), type),
          input("text", "Text in the field")),
        el("button", {
          type: "button", class: "lg-btn danger if-always", title: "Delete this field",
          onclick: () => {
            const c = cur();
            if (!c) return;
            c.fields.splice(i, 1);
            commit();
          },
        }, bi("trash3", 13)));
    };
    const add = el("button", {
      type: "button", class: "btn if-field-add",
      onclick: () => {
        const c = cur();
        if (!c) return;
        c.fields.push({ label: `Field ${c.fields.length + 1}`, text: "", type: "text" });
        commit();
        this.root.querySelector(".if-field:last-of-type .if-field-in")?.select();
      },
    }, bi("plus-lg", 12), " Add field");
    fill(this.root, el("section", { class: "lg-sec if-data" },
      el("div", { class: "if-data-head" },
        el("button", { type: "button", class: "btn if-data-back", title: "Back to the tree of the layout", onclick: () => ed.closeData() }, bi("arrow-left", 13), " Tree"),
        el("h4", {}, bi("ui-checks-grid", 13), " ", form.name)),
      el("div", { class: "if-data-src-row" }, source, openLinked),
      form.source === "local"
        ? [el("div", { class: "if-fields" }, form.fields.length ? form.fields.map(field) : el("div", { class: "lg-hint" }, "No field yet")), add]
        : this.linkedData(form, commit)));
  }

  /**
   * The pages of a body container: one item each (its label, editable; its file; preview on / off,
   * one at a time; remove), then a drop-down with the interface schemes of the project folder that
   * adds one (Page-01, Page-02…). A page whose file can't be read is marked.
   */
  renderPages(r) {
    const ed = this.editor;
    const cache = ed.linkCache;
    const cur = () => findRegion(this.schema, r.id);
    const commit = () => {
      if (this.root.contains(document.activeElement)) document.activeElement.blur();
      this.pending = false;
      ed.commit();
      ed.loadPages();
      this.render();
    };
    if (!cache.interfaces) {
      cache.interfaces = "loading";
      api.get("/api/schemes?type=interface").then((x) => {
        cache.interfaces = x.files ?? [];
        this.render();
      }).catch(() => { cache.interfaces = []; this.render(); });
    }
    const files = Array.isArray(cache.interfaces) ? cache.interfaces : [];
    const pages = r.body.pages;
    const item = (p, i) => {
      const label = el("input", { type: "text", class: "if-field-in", value: p.label, spellcheck: "false", autocomplete: "off", placeholder: pageLabel(i + 1) });
      label.addEventListener("input", () => {
        const page = cur()?.body?.pages[i];
        if (!page) return;
        page.label = label.value;
        ed.hooks.onLive?.(ed.ds);
        ed.render();
      });
      label.addEventListener("change", commit);
      label.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter" || e.key === "Escape") label.blur();
      });
      const bad = ed.pageDocs.get(p.file)?.error;
      return el("div", { class: `if-page${p.preview ? " on" : ""}${bad ? " bad" : ""}` },
        el("div", { class: "if-page-body" },
          label,
          el("div", { class: "if-page-file", title: bad ?? p.file }, bad ? bi("exclamation-triangle-fill", 11) : bi("file-earmark", 11), " ", p.file, bad ? " · not found" : "")),
        // the linked file in its own tab (already open: its tab comes to the front)
        el("button", {
          type: "button", class: "lg-btn if-always", disabled: !!bad, title: bad ? `${p.file} can't be reached` : `Open ${p.file} in the editor`,
          onclick: async () => {
            const res = await api.post("/api/open-linked", { file: p.file });
            if (res.status !== 200) toast(res.error ?? `Can't open ${p.file}`, true);
          },
        }, bi("box-arrow-up-right", 13)),
        el("button", {
          type: "button", class: `lg-btn if-always if-page-eye${p.preview ? " on" : ""}`, title: p.preview ? "Preview on: click to turn it off" : "Preview: show this page in the container (one at a time)",
          onclick: () => {
            const list = cur()?.body?.pages;
            if (!list?.[i]) return;
            const on = !list[i].preview;
            list.forEach((x, j) => {
              if (on && j === i) x.preview = true;
              else delete x.preview;
            });
            commit();
          },
        }, bi(p.preview ? "eye-fill" : "eye", 14)),
        el("button", {
          type: "button", class: "lg-btn danger if-always", title: "Remove this page",
          onclick: () => {
            const list = cur()?.body?.pages;
            if (!list) return;
            list.splice(i, 1);
            commit();
          },
        }, bi("trash3", 13)));
    };
    const add = el("select", { class: "if-link-sel", title: "Add a page: an interface scheme of the project folder" },
      el("option", { value: "" }, cache.interfaces === "loading" ? "Loading…" : files.length ? "Add a page…" : "No interface scheme in the folder"),
      files.map((f) => el("option", { value: f.file }, f.file)));
    add.addEventListener("keydown", (e) => e.stopPropagation());
    add.addEventListener("change", () => {
      const c = cur();
      if (!c?.body || !add.value) return;
      // the next Page-NN: after the highest one written
      const n = Math.max(c.body.pages.length, ...c.body.pages.map((x) => Number(/^Page-(\d+)$/.exec(x.label)?.[1] ?? 0))) + 1;
      c.body.pages.push({ label: pageLabel(n), file: add.value });
      commit();
    });
    const missing = pages.filter((p) => ed.pageDocs.get(p.file)?.error).length;
    fill(this.root, el("section", { class: "lg-sec if-data" },
      el("div", { class: "if-data-head" },
        el("button", { type: "button", class: "btn if-data-back", title: "Back to the tree of the layout", onclick: () => ed.closePages() }, bi("arrow-left", 13), " Tree"),
        el("h4", {}, bi("files", 13), " ", r.name)),
      missing ? el("div", { class: "if-link-error" }, bi("exclamation-triangle-fill", 13), ` ${missing === 1 ? "A page can't be read" : `${missing} pages can't be read`}`) : null,
      pages.length ? el("div", { class: "if-fields" }, pages.map(item)) : null,
      el("div", { class: `if-page-add${pages.length ? "" : " first"}` }, add)));
  }

  /**
   * A linked form: the relational scheme of the project folder (a drop-down), then one of its entities
   * (another), Refresh; under a line the fields taken from the entity, not editable: a click shows or
   * hides one. An error when the scheme can't be read (the fields stay the last ones read).
   */
  linkedData(form, commit) {
    const ed = this.editor;
    const cache = ed.linkCache;
    const cur = () => findContent(this.schema, form.id)?.content;
    const link = form.link ?? { file: "", entity: "", fields: [] };
    // what is not read yet: read, then drawn again
    if (!cache.files) {
      cache.files = "loading";
      api.get("/api/relational").then((r) => {
        cache.files = r.files ?? [];
        this.render();
      }).catch(() => { cache.files = []; this.render(); });
    }
    if (link.file && !cache.entities.has(link.file)) {
      cache.entities.set(link.file, "loading");
      api.get(`/api/entities?file=${encodeURIComponent(link.file)}`).then((r) => {
        cache.entities.set(link.file, r.error ? { error: r.error } : r.entities);
        this.render();
      });
    }
    const files = Array.isArray(cache.files) ? cache.files : [];
    const fileSel = el("select", { class: "if-link-sel", title: "A relational scheme of the project folder" },
      el("option", { value: "" }, cache.files === "loading" ? "Loading…" : files.length ? "Choose a relational scheme…" : "No relational scheme in the folder"),
      // the one linked, also when it is no longer in the folder
      link.file && !files.some((f) => f.file === link.file) ? el("option", { value: link.file }, `${link.file} (not found)`) : null,
      files.map((f) => el("option", { value: f.file }, f.file)));
    fileSel.value = link.file;
    fileSel.addEventListener("keydown", (e) => e.stopPropagation());
    fileSel.addEventListener("change", () => {
      const c = cur();
      if (!c) return;
      c.link = { file: fileSel.value, entity: "", fields: [] };
      ed.linkErrors.delete(c.id);
      commit();
    });
    const ents = cache.entities.get(link.file);
    const entList = Array.isArray(ents) ? ents : [];
    const entSel = el("select", { class: "if-link-sel", title: "The entity the fields come from", disabled: !link.file },
      el("option", { value: "" }, ents === "loading" ? "Loading…" : entList.length ? "Choose an entity…" : "No entity"),
      link.entity && !entList.some((e) => e.id === link.entity) ? el("option", { value: link.entity }, `${link.entity} (not found)`) : null,
      entList.map((e) => el("option", { value: e.id }, e.title)));
    entSel.value = link.entity;
    entSel.addEventListener("keydown", (e) => e.stopPropagation());
    entSel.addEventListener("change", () => {
      const c = cur();
      const ent = entList.find((e) => e.id === entSel.value);
      if (!c?.link) return;
      c.link.entity = entSel.value;
      c.link.fields = ent ? fieldsFromEntity(ent, []) : [];
      ed.linkErrors.delete(c.id);
      commit();
    });
    const refresh = el("button", {
      type: "button", class: "btn if-link-refresh", title: "Take the fields again from the scheme", disabled: !link.file,
      onclick: async () => {
        cache.files = null;
        cache.entities.delete(link.file);
        await ed.refreshLinks([form.id]);
        this.render();
      },
    }, bi("arrow-clockwise", 13), " Refresh");
    const error = ed.linkErrors.get(form.id) ?? (ents?.error ? `Can't read ${link.file}` : null);
    const fields = link.fields ?? [];
    const row = (f, i) => el("button", {
      type: "button", class: `if-link-field${f.hidden ? " off" : ""}`, title: f.hidden ? "Hidden: click to show it" : "Click to hide it",
      onclick: () => {
        const c = cur();
        const x = c?.link?.fields?.[i];
        if (!x) return;
        if (x.hidden) delete x.hidden;
        else x.hidden = true;
        commit();
      },
    }, bi(FIELD_ICONS[f.type], 14), el("span", { class: "if-link-label" }, f.label), el("span", { class: "lg-meta" }, FIELD_NAMES[f.type]), bi(f.hidden ? "eye-slash" : "eye", 14));
    return [
      el("label", { class: "lbl if-link-lbl" }, "Scheme"), fileSel,
      el("label", { class: "lbl if-link-lbl" }, "Entity"), el("div", { class: "if-link-row" }, entSel, refresh),
      error ? el("div", { class: "if-link-error" }, bi("exclamation-triangle-fill", 13), " ", error) : null,
      el("div", { class: "if-link-sep" }),
      link.entity
        ? el("div", { class: "if-fields" }, fields.length ? fields.map(row) : el("div", { class: "lg-hint" }, "The entity has no property"))
        : el("div", { class: "lg-hint" }, link.file ? "Choose an entity: its properties become the fields of the form." : "Choose a relational scheme of the folder, then one of its entities."),
    ];
  }

  /** A region lights up on the canvas while its row is hovered. */
  mark(id) {
    if (this.editor.highlight === id) return;
    this.editor.highlight = id;
    this.editor.render();
  }
}
