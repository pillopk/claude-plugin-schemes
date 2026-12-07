# Section rows in a Flow Interface — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A screen row of a Flow Interface page can hold another Interface scheme (a reusable website section), laid out at the page's width, as tall as the section, reserved.

**Architecture:** The row keeps `section: { file }` and its `size` is the last known height, so the shared model (`web/types/interface/model.js`) and the server always know the page height without reading other files. A pure model function `resolveSections(s, read, self)` computes heights and detects cycles from a `read(file)` callback: the server passes a synchronous reader (`session.readScheme`), the editor passes a cache it fills from `/api/scheme` every 5 s. Model functions refuse anything that would put a region or content on a section row.

**Tech Stack:** Node ≥ 20, plain ES modules, no dependencies, no build; tests with `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-07-flow-section-rows-design.md`

## Global Constraints

- No dependencies, no build; the model stays DOM-free (it is imported by the server).
- Documentation and web UI text in English; model/server error messages and `OPS_HELP`/`describe` text in Italian (as the rest of `model.js` and `tools.mjs`).
- Section rows only in a Flow page (`fixed === false`), only among the screen's rows (`s.rows`), never in a region's rows.
- Height: section Flow → `pageSize(section)[1]`; section Fixed (or `fixed: null`) → its own screen height `RATIOS[ratio][1]`. At least `MIN_PX`.
- Width: the section is drawn with `viewport = [page width, row height]` and `refit`, never scaled.
- Nesting limit: `MAX_DEPTH` (12).
- A height change coming from the editor's re-read goes through `this.live()` (unsaved, no undo step).
- Port 47993 is the user's test server: never restart it; automated browser checks run on `node scripts/serve.mjs 47991`.
- Commits are local only; never push.

## Review Focus

1. A row swapped or deleted next to a section row would carry a region onto the section → refused, scheme unchanged (Task 2 tests).
2. A section's file deleted or renamed → height stays the last one, red error on the row, `schemes_read` says `NON RAGGIUNGIBILE` (Task 1 test with a throwing reader, Task 3 server test).
3. A section that is itself a Flow page with section rows → its height uses its sections' current heights; an indirect cycle A → B → C → A is refused (Task 1 tests).
4. Switching a page with sections from Flow to Fixed → the sections are dropped, rows stay (Task 1 test).
5. A section whose scheme never chose Fixed/Flow (`fixed: null`) → treated as Fixed: its screen height (Task 1 test).

---

### Task 1: Model — section rows, their height and their resolution

**Files:**
- Modify: `web/types/interface/model.js` (header comment, `segOf`/`listOf`/`normalize` ~489-533, `setFixed` ~1114, new exports after `pageSize` ~226)
- Test: `tests/interface.test.mjs`

**Interfaces:**
- Produces:
  - `isSection(seg) -> boolean`
  - `sectionHeight(s) -> number` (s = an interface `schema` object)
  - `setSection(s, id, file: string | null) -> row` (null unlinks)
  - `sectionFiles(s) -> string[]` (unique, in row order; `[]` if not flow)
  - `resolveSections(s, read, self = null) -> { changed: boolean, errors: Map<string, string> }` where `read(file) -> { key: string, doc }` (`doc` = a whole scheme file: `{ type, schema, … }`) or throws; `key` is the reader's canonical name for the file; `self` is the page's own key (null when unsaved). Errors are keyed by the row's `section.file`.

- [ ] **Step 1: Write the failing tests** (in `tests/interface.test.mjs`; helper at the top of the new block)

```js
const flowPage = (rows) => normalize({ fixed: false, rows: rows.map((size, i) => ({ id: `row-${i + 1}`, unit: "px", size })) });
const reader = (files) => (f) => {
  if (!(f in files)) throw new Error(`file non raggiungibile: ${f}`);
  return { key: f, doc: { type: "interface", schema: normalize(files[f]) } };
};

test("section rows: kept by normalize on a flow page, height from a flow or fixed section", () => {
  const s = flowPage([240, 240, 240]);
  setSection(s, "row-2", "header.schema");
  assert.deepEqual(normalize(structuredClone(s)).rows[1].section, { file: "header.schema" });
  const files = {
    "header.schema": { fixed: false, rows: [{ id: "row-1", unit: "px", size: 300 }, { id: "row-2", unit: "px", size: 150 }] },
    "hero.schema": { fixed: true, ratio: "9:16" },
    "todo.schema": { fixed: null, ratio: "4:3" },
  };
  const r = resolveSections(s, reader(files), "home.schema");
  assert.equal(r.changed, true);
  assert.equal(s.rows[1].size, 450);
  assert.equal(pageSize(s)[1], 930);
  setSection(s, "row-3", "hero.schema");
  setSection(s, "row-1", "todo.schema");
  resolveSections(s, reader(files), "home.schema");
  assert.equal(s.rows[2].size, 1920, "fixed: its own screen height");
  assert.equal(s.rows[0].size, 960, "fixed not chosen: as fixed");
  assert.equal(resolveSections(s, reader(files), "home.schema").changed, false);
});

test("section rows: nested sections count, cycles are refused, a missing file keeps the height", () => {
  const files = {
    "b.schema": { fixed: false, rows: [{ id: "row-1", unit: "px", size: 100, section: { file: "c.schema" } }, { id: "row-2", unit: "px", size: 50 }] },
    "c.schema": { fixed: false, rows: [{ id: "row-1", unit: "px", size: 400 }] },
    "loop.schema": { fixed: false, rows: [{ id: "row-1", unit: "px", size: 100, section: { file: "a.schema" } }] },
    "a.schema": { fixed: false }, // the page itself, as the reader sees it on disk: the cycle is found by its key
  };
  const a = flowPage([240, 240]);
  setSection(a, "row-1", "b.schema");
  resolveSections(a, reader(files), "a.schema");
  assert.equal(a.rows[0].size, 450, "b = c (400, read now) + 50");
  setSection(a, "row-2", "loop.schema");
  const r = resolveSections(a, reader(files), "a.schema");
  assert.match(r.errors.get("loop.schema"), /circolare/);
  assert.equal(a.rows[1].size, 240, "height kept");
  setSection(a, "row-2", "gone.schema");
  assert.match(resolveSections(a, reader(files), "a.schema").errors.get("gone.schema"), /non raggiungibile/);
  assert.equal(a.rows[1].size, 240);
});

test("section rows: only on an empty screen row of a flow page; fixed drops them", () => {
  const fixed = normalize({ fixed: true });
  assert.throws(() => setSection(fixed, "row-1", "x.schema"), /flow/);
  const s = flowPage([240, 240]);
  const r = addRegion(s, { rows: [1, 1] });
  assert.throws(() => setSection(s, "row-1", "x.schema"), /region o contenuti/);
  assert.throws(() => setSection(s, r.rows[0].id, "x.schema"), /schermo/);
  setSection(s, "row-2", "x.schema");
  assert.deepEqual(sectionFiles(s), ["x.schema"]);
  setSection(s, "row-2", null);
  assert.equal(isSection(s.rows[1]), false);
  setSection(s, "row-2", "x.schema");
  setFixed(s, true);
  assert.ok(s.rows.every((x) => !x.section));
});
```

Add `isSection, resolveSections, sectionFiles, sectionHeight, setFixed, setSection` to the model import of the test file.

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test tests/interface.test.mjs`
Expected: FAIL — `setSection` is not exported.

- [ ] **Step 3: Implement**

- `segOf(v, ids, prefix, { section = false } = {})`: when `section` and `isObj(v.section)` with a non-empty `file` string, the result gets `section: { file: text(String(file), 1000).trim() }` and `unit: "px"`. `listOf` passes the option through; `normalize` passes `{ section: out.fixed === false }` for `s.rows` only.
- `setFixed(s, true)`: delete `section` from every screen row.
- `setSection(s, id, file)`: errors (Italian) — not flow: `"solo una pagina flow ha righe-sezione"`; `id` not in `s.rows`: `"riga dello schermo inesistente: ${id}"`; a flow item of `placed(s)` (regions not absolute, all contents) whose `cells.rows` range covers the row: `"su ${id} ci sono region o contenuti: toglili prima di farne una sezione"`; empty file: `"file mancante"`. `null` deletes `section`.
- `sectionHeight(s)`: `isFlow(s) ? pageSize(s)[1] : (RATIOS[s.ratio] ?? RATIOS["16:9"])[1]`.
- `resolveSections`: the recursion and cycle rule are not implied by the signature:

```js
// the height of a section file: its own sections (read now) first; a cycle throws (e.cycle), a nested
// file that can't be read keeps its saved height
function heightOf(file, read, path, names, depth) {
  if (depth > MAX_DEPTH) throw new Error(`sezioni annidate troppo in profondità (massimo ${MAX_DEPTH})`);
  const { key, doc } = read(file);
  if (path.includes(key)) throw Object.assign(new Error(`inclusione circolare: ${[...names, file].join(" → ")}`), { cycle: true });
  if (doc?.type !== "interface") throw new Error(`${file} non è uno schema interface`);
  const sub = structuredClone(doc.schema);
  if (isFlow(sub)) for (const row of sub.rows) {
    if (!row.section) continue;
    try { row.size = Math.max(MIN_PX, Math.round(heightOf(row.section.file, read, [...path, key], [...names, file], depth + 1))); }
    catch (e) { if (e.cycle) throw e; }
  }
  return sectionHeight(sub);
}
```

  `resolveSections` calls it for each section row with `path = self ? [self] : []`, `names = [self ?? "questa pagina"]`, depth 1; success → `Math.max(MIN_PX, Math.round(h))`, set `size` if different (`changed`), else record `errors.set(row.section.file, e.message)` and keep `size`; `refit(s)` when changed. Not flow → `{ changed: false, errors: new Map() }`.
- Header comment: document `section` on a screen row of a flow page.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/interface.test.mjs`
Expected: PASS (all, old ones included).

- [ ] **Step 5: Commit**

```bash
git add web/types/interface/model.js tests/interface.test.mjs
git commit -m "interface: section rows in a flow page, height from the included scheme"
```

### Task 2: Model — a section row is reserved

**Files:**
- Modify: `web/types/interface/model.js` (`cut` ~932, `moveDivider` ~951, `setSize` ~989, `removeSeg` ~1027, `swapNext` ~1072, `split` ~1138, `addRegion` ~1249, `setRegion` ~1292, `addContent` ~1397, `setContent` ~1418)
- Test: `tests/interface.test.mjs`

**Interfaces:**
- Consumes: `setSection`, `isSection` (Task 1).
- Produces: `sectionClash(s) -> string | null`. Every function listed below throws (Italian message) and leaves `s` exactly as it was when it would put a flow region or a content on a section row.

- [ ] **Step 1: Write the failing tests**

```js
test("section rows are reserved: no region, content, cut, drag or size; swaps and deletes refused when they would cover one", () => {
  const s = flowPage([240, 240, 240]);
  setSection(s, "row-2", "x.schema");
  const before = JSON.stringify(s);
  assert.throws(() => addRegion(s, { rows: [1, 3] }), /sezione/);
  assert.throws(() => addContent(s, "text", { rows: [2, 2] }), /sezione/);
  assert.throws(() => cut(s, "rows", 300), /sezione/);
  assert.throws(() => moveDivider(s, "rows", 1, 600), /sezione/);
  assert.throws(() => setSize(s, "row-2", 100, "px"), /sezione/);
  assert.throws(() => split(s, "rows", [100, 100]), /sezione/);
  assert.equal(JSON.stringify(s), before, "nothing changed");
  const r = addRegion(s, { rows: [1, 1] });
  assert.throws(() => setRegion(s, r.id, { rows: [1, 2] }), /sezione/);
  const t = addContent(s, "text", { rows: [3, 3] });
  assert.throws(() => setContent(s, t.id, { rows: [2, 3] }), /sezione/);
  // a row whose only neighbors are sections, with something on it: refused
  removeRegion(s, r.id);
  setSection(s, "row-1", "y.schema");
  assert.throws(() => removeSeg(s, "row-3"), /sezion/);
  assert.equal(sectionClash(s), null);
});

test("section rows: a swap moves a whole section row; one that would stretch a region over it is refused", () => {
  const s = flowPage([240, 240, 240]);
  const r = addRegion(s, { rows: [3, 3] });
  setSection(s, "row-1", "x.schema");
  swapNext(s, "row-1");
  assert.deepEqual(s.rows.map((x) => x.id), ["row-2", "row-1", "row-3"]);
  assert.deepEqual(findRegion(s, r.id).cells.rows, ["row-3", "row-3"]);
  removeSeg(s, "row-2");
  assert.equal(sectionClash(s), null);
  // a region over rows 1-2 keeps its place in a swap of row 2 with the section below: it would cover it
  const t = flowPage([240, 240, 240]);
  addRegion(t, { rows: [1, 2] });
  setSection(t, "row-3", "x.schema");
  const before = JSON.stringify(t);
  assert.throws(() => swapNext(t, "row-2"), /sezione/);
  assert.equal(JSON.stringify(t), before);
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test tests/interface.test.mjs`
Expected: FAIL — `sectionClash` is not exported.

- [ ] **Step 3: Implement**

- `sectionClash(s)`: on a flow page, the first flow region (not absolute) or content of `placed(s)` whose `cells.rows` index range contains a section row → `` `${item.id} starebbe sulla sezione ${row.id} (${row.section.file}): una riga-sezione è riservata` ``; otherwise `null`.
- A private `guarded(s, fn)`: `structuredClone(s)` first, run `fn`, and if `sectionClash(s)` returns a message, put the snapshot back **in place** (same `s` object: the editor holds it) and throw that message. Wrap the bodies of `addRegion`, `setRegion`, `addContent`, `setContent`, `swapNext`, `removeSeg` with it (only needed when the page has a section row).
- Explicit refusals on a section row (message `` `${id} è una sezione (${file}): la sua altezza è quella dello schema incluso` ``): `cut` on the screen rows when the row under `at` is a section; `moveDivider` and `setSize` in their flow branch when the row is a section; `split` of the screen rows of a flow page that has any section row (`"la pagina ha righe-sezione: usa cut, row e delete"`).
- `removeSeg` on the screen rows of a flow page: `to` = the first of `[prev, next]` that is not a section; if neither is and an item of `placed(s)` covers the row → throw `` `su ${id} ci sono region o contenuti e le righe accanto sono sezioni: toglili prima` ``; if neither is and nothing covers it, `to = prev ?? next`.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/interface.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/types/interface/model.js tests/interface.test.mjs
git commit -m "interface: section rows are reserved"
```

### Task 3: MCP op, schemes_read and the server

**Files:**
- Modify: `web/types/interface/model.js` (`applyOp` ~1601, `OPS_HELP` ~1517, `describe` ~1710)
- Modify: `server/tools.mjs` (`schemes_edit` run ~176, `schemes_read` near the blocks check ~149)
- Modify: `server/http.mjs` (`/api/scheme` ~197)
- Test: `tests/interface.test.mjs`, `tests/server.test.mjs`

**Interfaces:**
- Consumes: `setSection`, `resolveSections`, `sectionFiles` (Task 1).
- Produces: op `{op:"section", id:"row-N", file:"x.schema" | null}`; `GET /api/scheme?file=` → `{ doc, file }` where `file = s.display(abs)` (Task 4 uses `file` as the cache key).

- [ ] **Step 1: Write the failing tests**

In `tests/interface.test.mjs`:

```js
test("op section and describe", () => {
  const { schema } = applyOps(flowPage([240, 240]), [{ op: "section", id: "row-1", file: "header.schema" }]);
  assert.deepEqual(schema.rows[0].section, { file: "header.schema" });
  assert.match(describe(schema), /row-1 .*SEZIONE "header\.schema"/);
  assert.equal(applyOps(schema, [{ op: "section", id: "row-1", file: null }]).schema.rows[0].section, undefined);
});
```

In `tests/server.test.mjs`:

```js
test("section rows: the server reads the section, refuses cycles and missing files", () => {
  const s = make();
  const defs = tools(s, { url: "http://127.0.0.1:1/" });
  const run = (name, args = {}) => defs.find((d) => d.name === name).run(args);
  const p = join(dir, "psec");
  run("schemes_project", { folder: p, create: true });
  const iface = (name, schema) => writeFileSync(join(p, `${name}.schema`), JSON.stringify({ name, type: "interface", version: 1, schema }));
  iface("header", { fixed: false, rows: [{ id: "row-1", unit: "px", size: 300 }, { id: "row-2", unit: "px", size: 150 }] });
  iface("loop", { fixed: false, rows: [{ id: "row-1", unit: "px", size: 100, section: { file: "home.schema" } }] });
  run("schemes_open", { new: true, type: "interface", name: "home" });
  run("schemes_edit", { ops: [{ op: "fixed", fixed: false }, { op: "row" }, { op: "section", id: "row-1", file: "header.schema" }] });
  assert.match(run("schemes_read"), /alta 690 px/);
  run("schemes_save");
  assert.throws(() => run("schemes_edit", { ops: [{ op: "section", id: "row-2", file: "loop.schema" }] }), /circolare/);
  assert.throws(() => run("schemes_edit", { ops: [{ op: "section", id: "row-2", file: "gone.schema" }] }), /raggiungibile/);
  rmSync(join(p, "header.schema"));
  assert.match(run("schemes_read"), /NON RAGGIUNGIBILE/);
  s.close();
});
```

(690 = 450 from the header + the new 240 px row; the first row of a new flow page is as tall as the screen until the section sets it. If `schemes_save` needs a name in this setup, follow the existing "tools: edit, read" test.)

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test tests/interface.test.mjs tests/server.test.mjs`
Expected: FAIL — `op sconosciuta: section`.

- [ ] **Step 3: Implement**

- `applyOp` case `"section"`: `setSection(s, String(op.id ?? ""), op.file === null || op.file === false ? null : String(op.file ?? ""))`; result `` `${id} è la sezione ${JSON.stringify(file)}: riservata, alta quanto lo schema incluso` `` or `` `${id} non è più una sezione` ``.
- `OPS_HELP`: one line for the op (Italian), saying it is only for a screen row of a flow page, that the row then holds nothing else and takes the section's height (flow: its page; fixed: its screen), and that cycles are refused.
- `describe`: in the screen's rows list, a section row reads `… — SEZIONE "file": riservata, alta quanto lo schema incluso`.
- `tools.mjs` `schemes_edit`, for an `interface` tab, after `applyOps`: `resolveSections(r.schema, read, tab.file ?? null)` with `read = (f) => { if (!session.linked(f)) throw new Error(`file non raggiungibile: ${f}`); const x = session.readScheme(f); return { key: x.file, doc: x.doc }; }`. An error on a file named by a `section` op of this call → throw it (the edit is not applied); any other error → push `` `attenzione: ${file}: ${msg} (altezza lasciata com'è)` `` into `results`.
- `schemes_read`, for an `interface` doc: `sectionFiles(schema)` not `fileThere` → a line `` `ATTENZIONE: sezioni NON RAGGIUNGIBILI: …` ``.
- `http.mjs` `/api/scheme`: `const { file: abs, doc } = s.readScheme(file); return json(res, 200, { doc, file: s.display(abs) });`.

- [ ] **Step 4: Run all tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/types/interface/model.js server/tools.mjs server/http.mjs tests/interface.test.mjs tests/server.test.mjs
git commit -m "interface: op section, server reads the section's height"
```

### Task 4: Editor — read the sections and draw them

**Files:**
- Modify: `web/types/interface/editor.js` (constructor ~108, `loadPages` ~791, `render` after `drawBodies` ~1949, `renderImage` ~2752, new module functions near `drawBodies`)
- Modify: `web/app.js` (`hooks` ~30)

**Interfaces:**
- Consumes: `sectionFiles`, `resolveSections`, `refit`, `pageSize`, `layout`, `MAX_DEPTH` (model); `/api/scheme` → `{ doc, file }` (Task 3).
- Produces:
  - hook `ownPath(ds) -> string | null` in `web/app.js`: `app.tabs?.find((t) => t.id === ds.id)?.path ?? null`.
  - `async fetchSections(schema, cache = new Map(), force = false) -> Map<file, { key, doc } | { error }>`: the section files of `schema` and, level by level, of the sections read (up to `MAX_DEPTH`), each fetched once per call (`force`: even if cached).
  - `readFrom(docs) -> (file) => { key, doc }` (throws the cached error, or `` `${f}: not read yet` ``).
  - `drawSections(ctx, s, view, docs, { errors = new Map(), depth = 0 } = {})`.
  - `editor.sectionDocs` (the cache), `editor.sectionErrors` (`Map<file, message>`), `async editor.loadSections(force = false)`.

- [ ] **Step 1: Implement the reading**

`loadSections(force)`: `await fetchSections(this.schema, this.sectionDocs, force)`, check `this.still(ds)`, then `resolveSections(this.schema, readFrom(this.sectionDocs), this.hooks.ownPath?.(ds) ?? null)`; keep `errors` in `this.sectionErrors`; `changed` → `this.live()`, else `this.render()` when the errors changed. `loadPages(force)` ends with `this.loadSections(force)` (so the 5 s interval and the tab open read the sections too). Reset `this.sectionDocs` where `this.pageDocs` is reset (~227).

- [ ] **Step 2: Implement the drawing**

`drawSections`: only for a flow page; for each `layout(s, "rows")` entry whose `seg.section`: the row's rectangle on the canvas (`x = view.ox`, `y = view.oy + start * scale`, width `pageSize(s)[0] * scale`, height `px * scale`), clipped. With a doc: `sub = structuredClone(doc.schema)`, `sub.viewport = [pageSize(s)[0], px]`, `refit(sub)`, then `drawRegions`, `drawContents`, `drawRepeats` and, if `depth < MAX_DEPTH`, `drawSections(…, depth + 1)` at `{ ox: x, oy: y, scale }`; a tag at the top left `Section · ${file}` (styled like the Body Container preview tag, in a `SECTION_COLOR` constant). No doc yet: a faint fill with `Section · ${file} · loading…`. An error (`docs.get(file)?.error` or `errors.get(file)`): the red overlay and `⚠ ${file}: ${message}` like `drawBodies`.
Call it in `render` right after `this.drawBodies(ctx, v)` with `this.sectionDocs` and `{ errors: this.sectionErrors }`, and in `renderImage` after `drawRepeats` with `await fetchSections(schema)`.

- [ ] **Step 3: Check syntax and tests**

Run: `npm run check` then `npm test`
Expected: both pass.

- [ ] **Step 4: Commit**

```bash
git add web/types/interface/editor.js web/app.js
git commit -m "interface editor: read and draw section rows"
```

### Task 5: Editor — the row bar and the Section dialog

**Files:**
- Modify: `web/types/interface/editor.js` (flow branch of the bars ~2138, bar cut in `onDown` ~1656, `onMove` blocked cursor ~1585, `onUp` region-new / region-edit ~1855-1903, flow/absolute toggle ~1103)
- Modify: `web/style.css` (`.if-seg.section`, `.if-sec-file`)

**Interfaces:**
- Consumes: `setSection`, `isSection`, `resolveSections` (model); `fetchSections`, `readFrom`, `ownPath` (Task 4).
- Produces: `editor.sectionDialog(id)`, `editor.unlinkSection(id)`, `editor.openSection(file)`, `editor.sectionRowAt(y) -> seg | null` (y in page px, flow page only).

- [ ] **Step 1: Row bar**

In the flow branch: a section row's segment gets class `if-seg px section` and `data-section="1"`; its `.if-size` shows the height (not a link: no `rowDialog`) and the file name (`.if-sec-file`), and on hover three buttons: open (`box-arrow-up-right` → `openSection(file)`: `api.post("/api/open-linked", { file })`, toast on error), unlink (`link-45deg` → `unlinkSection(id)`: `setSection(…, null)` + `commit`), delete (the existing `remove`). A normal row gets one more button before the trash: `layers`, title "Make it a section: another Interface scheme", → `sectionDialog(id)`. No divider element below a section row (keep `data-index` = the row's real index on the others). The bar's cut click returns at once on a `[data-section]` segment.

- [ ] **Step 2: The Section dialog**

`sectionDialog(id)`: `api.get("/api/schemes?type=interface")`, without `ownPath`; none → toast `"No other Interface scheme in the folder"`. Modal: title `` `Section in ${segName("rows", index)}` ``, a select of the files (`file · name`), the note "The row takes the whole width and the height of the scheme: nothing else can go on it.", ok "Link". On ok: on a `structuredClone` of the schema try `setSection` (model error → toast), `await fetchSections(test, this.sectionDocs, true)`, `resolveSections(test, readFrom(this.sectionDocs), own)`; an error for that file (a cycle, an unreadable file) → toast it and stop; else `setSection` + `resolveSections` on `this.schema` and `this.commit()`.

- [ ] **Step 3: Refusals in the canvas**

Wrap the model calls of `onUp` (region-new: `addRegion`/`addContent`; region-edit: `setContent`/`setRegion`) and of the flow/absolute toggle in `try { … } catch (err) { toast(err.message, true); this.render(); return; }`. In `onMove`, the blocked cursor also when the tool is over the screen (frame `""`) and `sectionRowAt(y)` is a section.

- [ ] **Step 4: Check in the browser**

Run: `node scripts/serve.mjs 47991` (background), open `http://127.0.0.1:47991/`.
Expected: create a Flow Interface `sec-a` (two rows, a region) and save it; a new Flow Interface: the `layers` button on a row → Link `sec-a` → the row shows `sec-a` laid out at full width, height = `sec-a`'s page; dragging its bottom edge does nothing, clicking it does not cut, a Region drag over it shows the blocked cursor and a toast; change `sec-a` in its tab → within 5 s the row's height follows; unlink → a normal row of the same height; Export image shows the section.

- [ ] **Step 5: Commit**

```bash
git add web/types/interface/editor.js web/style.css
git commit -m "interface editor: section rows in the row bar"
```

### Task 6: Documentation

**Files:**
- Modify: `docs/interface.md` (the **Flow page** bullet), `docs/format.md` (interface rows), `CLAUDE.md` (Interface bullet: Flow page), `skills/schemes/SKILL.md` (model: interface, next to Body container)

- [ ] **Step 1: Write the docs**

`docs/interface.md`: a **Section rows** bullet after **Flow page** (what it is for, the `layers` button and dialog, width and height rules, reserved, open / unlink / delete, re-read every 5 s, missing file and cycle errors, in the export). `docs/format.md`: `section: { file }` on a screen row of a flow page, `size` = last known height. `CLAUDE.md`: one line in the Interface bullet with the names (`section`, `setSection`, `resolveSections`, `sectionClash`, `drawSections`, `fetchSections`, op `section`). `SKILL.md`: one line like the Body container one, with op `section`.

- [ ] **Step 2: Verify**

Run: `npm run check` then `npm test`
Expected: both pass.

- [ ] **Step 3: Commit**

```bash
git add docs/interface.md docs/format.md CLAUDE.md skills/schemes/SKILL.md docs/superpowers
git commit -m "docs: section rows in a flow interface"
```
