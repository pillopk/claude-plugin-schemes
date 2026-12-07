import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { newFile, normalizeFile, serializeFile, validName } from "../web/schema.js";
import { applyOps, areaHolds, boxCells, describe, empty, normalize, paint, segmentCells } from "../web/types/grid/model.js";

test("a new file has the common data and an empty grid schema", () => {
  const f = newFile("grid", "untitled-1");
  assert.equal(f.name, "untitled-1");
  assert.equal(f.type, "grid");
  assert.equal(f.version, 1);
  assert.ok(Date.parse(f.created));
  assert.deepEqual(f.schema, empty());
  assert.deepEqual(normalizeFile(serializeFile(f)), f);
});

test("normalizeFile refuses what it can't read", () => {
  assert.throws(() => normalizeFile("{"), /JSON/);
  assert.throws(() => normalizeFile({ type: "nope" }), /sconosciuto/);
  assert.throws(() => normalizeFile({ type: "grid", version: 99 }), /versione/);
});

test("paint: one color per cell, new colors enter the legend, null erases", () => {
  const s = empty();
  paint(s, "color", "#FF0000", [[0, 0], [1, 0]]);
  paint(s, "color", "#00ff00", [[1, 0]]);
  assert.deepEqual(s.colors.map((c) => [c.color, c.label, c.cells]), [["#ff0000", "#ff0000", [[0, 0]]], ["#00ff00", "#00ff00", [[1, 0]]]]);
  paint(s, "color", null, [[0, 0]]);
  assert.deepEqual(s.colors[0].cells, []);
  paint(s, "icon", "house", [[1, 0]]);
  assert.equal(s.icons[0].icon, "house");
  assert.equal(s.colors[1].cells.length, 1, "an icon does not remove the color");
});

test("box and segment cells", () => {
  assert.equal(boxCells(0, 0, 2, 2).length, 9);
  assert.equal(boxCells(2, 2, 0, 0, false).length, 8);
  assert.deepEqual(segmentCells(0, 0, 3, 0), [[0, 0], [1, 0], [2, 0], [3, 0]]);
  assert.equal(segmentCells(0, 0, 3, 3).length, 4);
});

test("normalize: lines become horizontal or vertical, duplicate cells go", () => {
  const s = normalize({
    colors: [{ color: "#abc", cells: [[0, 0], [0, 0]] }, { color: "#000000", cells: [[0, 0]] }],
    lines: [{ x1: 0, y1: 0, x2: 5, y2: 1 }],
    rects: [{ x: 3, y: 3, w: -2, h: 2 }],
  });
  assert.equal(s.colors[0].color, "#aabbcc");
  assert.deepEqual(s.colors[0].cells, [], "the cell belongs to the last color");
  assert.deepEqual(s.lines[0], { id: "line-1", label: "line-1", x1: 0, y1: 0, x2: 5, y2: 0, color: s.lines[0].color });
  assert.deepEqual([s.rects[0].x, s.rects[0].w], [1, 2]);
  assert.throws(() => normalize({ rects: [{ x: 0, y: 0, w: 0, h: 1 }] }), /almeno/);
});

test("applyOps: all or nothing, ids, labels, remove", () => {
  const s0 = empty();
  const { schema: s, results } = applyOps(s0, [
    { op: "paint", color: "#ff0000", area: { x: 0, y: 0, w: 3, h: 2 }, label: "wall" },
    { op: "icon", icon: "door-open", x: 1, y: 1 },
    { op: "rect", x: 0, y: 0, w: 3, h: 2, label: "room" },
    { op: "line", x1: 0, y1: 4, x2: 6, y2: 4 },
    { op: "move", id: "rect-1", dx: 1, dy: 0 },
    { op: "description", text: "a room" },
  ]);
  assert.equal(results.length, 6);
  assert.equal(s.colors[0].cells.length, 6);
  assert.equal(s.colors[0].label, "wall");
  assert.equal(s.rects[0].id, "rect-1");
  assert.equal(s.rects[0].x, 1);
  assert.equal(s.lines[0].id, "line-1");
  assert.deepEqual(s0, empty(), "the input is not changed");
  assert.throws(() => applyOps(s, [{ op: "paint", color: "#000000", x: 9, y: 9 }, { op: "delete", id: "rect-9" }]), /op 2/);
  assert.throws(() => applyOps(s, [{ op: "icon", icon: "nope", x: 0, y: 0 }], { iconExists: () => false }), /inesistente/);
  const r = applyOps(s, [{ op: "remove", color: "#ff0000" }, { op: "label", id: "line-1", label: "border" }]).schema;
  assert.equal(r.colors.length, 0);
  assert.equal(r.lines[0].label, "border");
});

test("describe: legend, runs, map and description", () => {
  const { schema } = applyOps(empty(), [
    { op: "paint", color: "#ff0000", area: { x: 0, y: 0, w: 3, h: 1 } },
    { op: "icon", icon: "key", x: 2, y: 0, label: "key" },
    { op: "rect", x: 0, y: 0, w: 3, h: 1 },
    { op: "description", text: "Hello" },
  ]);
  const t = describe(schema);
  assert.match(t, /A #ff0000/);
  assert.match(t, /y=0: x 0\.\.2/);
  assert.match(t, /1 key "key"/);
  assert.match(t, /rect-1/);
  assert.match(t, /A A A1/);
  assert.match(t, /DESCRIZIONE:\nHello/);
});

test("describe: says when rows of cells are left out", () => {
  const { schema } = applyOps(empty(), [{ op: "paint", color: "#ff0000", area: { x: 0, y: 0, w: 1, h: 45 } }]);
  const t = describe(schema);
  assert.equal((t.match(/^ {6}y=/gm) ?? []).length, 40);
  assert.match(t, /altre 5 righe non elencate/);
  assert.doesNotMatch(describe(applyOps(empty(), [{ op: "paint", color: "#ff0000", area: { x: 0, y: 0, w: 1, h: 40 } }]).schema), /non elencate/);
});

test("describe: map symbols stay distinct, '?' only beyond them", () => {
  const ops = [];
  for (let i = 0; i < 64; i++) ops.push({ op: "paint", color: `#${(i * 4).toString(16).padStart(2, "0")}0000`, x: i, y: 0 });
  const t = describe(applyOps(empty(), ops).schema);
  const legend = [...t.matchAll(/^ {2}(\S) #[0-9a-f]{6} /gm)].map((m) => m[1]);
  assert.equal(legend.length, 64);
  assert.equal(new Set(legend.slice(0, 62)).size, 62, "62 different letters");
  assert.deepEqual(legend.slice(62), ["?", "?"]);
  assert.match(t, /'\?' = un colore oltre il 62°/);
  assert.doesNotMatch(describe(applyOps(empty(), ops.slice(0, 62)).schema), /'\?' =/);
});

test("validName", () => {
  assert.equal(validName("room.schema"), "room");
  assert.equal(validName("a/b"), undefined);
  assert.equal(validName(" "), undefined);
});

test("text boxes: at least 3 cells wide, height estimated, shared ids, set / move / label", () => {
  const { schema: s } = applyOps(empty(), [
    { op: "text", x: 2, y: 3, text: "una nota" },
    { op: "rect", x: 0, y: 0, w: 1, h: 1 },
    { op: "text", x: 0, y: 9, w: 3, text: "x".repeat(80), color: "#ff0000" },
  ]);
  assert.deepEqual(s.texts.map((t) => [t.id, t.w]), [["text-1", 4], ["text-2", 3]]);
  assert.equal(s.texts[0].h, 1);
  assert.ok(s.texts[1].h > 1, "a long text is taller");
  assert.throws(() => applyOps(s, [{ op: "text", x: 0, y: 0, w: 2 }]), /almeno 3/);
  const r = applyOps(s, [{ op: "set", id: "text-1", w: 6 }, { op: "move", id: "text-1", dx: 1, dy: 1 }, { op: "label", id: "text-1", label: "nuovo testo" }]).schema;
  assert.deepEqual([r.texts[0].x, r.texts[0].y, r.texts[0].w, r.texts[0].text], [3, 4, 6, "nuovo testo"]);
  assert.equal(applyOps(r, [{ op: "delete", id: "text-2" }]).schema.texts.length, 1);
  assert.match(describe(r), /TESTI[\s\S]*text-1: x=3 y=4 largo 6/);
  assert.deepEqual(normalize({ texts: [{ x: 0, y: 0, text: "a", h: 5 }] }).texts[0].h, 5);
});

test("importLegend: colors and icons with descriptions, no cells; existing descriptions kept", async () => {
  const { importLegend } = await import("../web/types/grid/model.js");
  const other = applyOps(empty(), [
    { op: "paint", color: "#ff0000", x: 0, y: 0, label: "muro" },
    { op: "paint", color: "#00ff00", x: 1, y: 0, label: "erba" },
    { op: "icon", icon: "key", x: 0, y: 0, label: "chiave" },
    { op: "rect", x: 0, y: 0, w: 2, h: 2 },
  ]).schema;
  const mine = applyOps(empty(), [{ op: "paint", color: "#ff0000", x: 5, y: 5 }, { op: "paint", color: "#00ff00", x: 6, y: 5, label: "prato" }]).schema;
  const r = importLegend(mine, other);
  assert.deepEqual(r, { colors: 0, icons: 1, described: 1 });
  assert.deepEqual(mine.colors.map((c) => [c.color, c.label, c.cells.length]), [["#ff0000", "muro", 1], ["#00ff00", "prato", 1]]);
  assert.deepEqual(mine.icons, [{ icon: "key", label: "chiave", cells: [] }]);
  assert.equal(mine.rects.length, 0);
});

test("defaults: white rectangles, yellow lines; same color and description = one legend entry", async () => {
  const { groupItems, RECT_COLOR, LINE_COLOR } = await import("../web/types/grid/model.js");
  const { schema: s } = applyOps(empty(), [
    { op: "rect", x: 0, y: 0, w: 1, h: 1, label: "stanza" },
    { op: "line", x1: 0, y1: 3, x2: 2, y2: 3 },
    { op: "rect", x: 3, y: 0, w: 1, h: 1, label: "stanza" },
    { op: "rect", x: 6, y: 0, w: 1, h: 1, label: "stanza", color: "#ff0000" },
  ]);
  assert.equal(s.rects[0].color, RECT_COLOR);
  assert.equal(RECT_COLOR, "#ffffff");
  assert.equal(s.lines[0].color, LINE_COLOR);
  assert.deepEqual(groupItems(s.rects).map((g) => g.map((r) => r.id)), [["rect-1", "rect-2"], ["rect-3"]]);
  assert.match(describe(s), /"stanza" colore #ffffff \(2 rettangoli\)/);
});

test("moveArea / move_area: cells, icons and items wholly inside move; moved cells replace the ones where they land", async () => {
  const { moveArea } = await import("../web/types/grid/model.js");
  const { schema: s } = applyOps(empty(), [
    { op: "paint", color: "#ff0000", area: { x: 0, y: 0, w: 2, h: 2 } },
    { op: "paint", color: "#00ff00", x: 5, y: 0 },
    { op: "icon", icon: "key", x: 1, y: 1 },
    { op: "rect", x: 0, y: 0, w: 2, h: 2 },
    { op: "rect", x: 1, y: 1, w: 4, h: 1 },
    { op: "line", x1: 0, y1: 2, x2: 2, y2: 2 },
    { op: "text", x: 0, y: 0, w: 3, text: "a" },
  ]);
  const r = moveArea(s, { x: 0, y: 0, w: 3, h: 2 }, 5, 0);
  assert.deepEqual(r, { cells: 5, items: 3 });
  assert.deepEqual(s.colors.find((c) => c.color === "#ff0000").cells, [[5, 0], [6, 0], [5, 1], [6, 1]]);
  assert.deepEqual(s.colors.find((c) => c.color === "#00ff00").cells, [], "the green cell at (5,0) is replaced");
  assert.deepEqual(s.icons[0].cells, [[6, 1]]);
  assert.deepEqual([s.rects[0].x, s.rects[1].x], [5, 1], "the rect partly outside stays");
  assert.deepEqual([s.lines[0].x1, s.lines[0].x2], [5, 7]);
  assert.equal(s.texts[0].x, 5);
  const m = applyOps(empty(), [{ op: "paint", color: "#ff0000", x: 0, y: 0 }, { op: "move_area", area: { x: 0, y: 0, w: 1, h: 1 }, dx: 0, dy: 3 }]).schema;
  assert.deepEqual(m.colors[0].cells, [[0, 3]]);
});

test("copyArea: the originals stay, copies land with new ids; copied cells replace the ones where they land", async () => {
  const { copyArea } = await import("../web/types/grid/model.js");
  const { schema: s } = applyOps(empty(), [
    { op: "paint", color: "#ff0000", area: { x: 0, y: 0, w: 2, h: 2 } },
    { op: "paint", color: "#00ff00", x: 5, y: 0 },
    { op: "icon", icon: "key", x: 1, y: 1 },
    { op: "rect", x: 0, y: 0, w: 2, h: 2, label: "stanza" },
    { op: "rect", x: 1, y: 1, w: 4, h: 1 },
    { op: "line", x1: 0, y1: 2, x2: 2, y2: 2 },
    { op: "text", x: 0, y: 0, w: 3, text: "a", pointers: [{ corner: "se", x: 1, y: 1 }, { corner: "ne", x: 9, y: 9 }] },
  ]);
  const r = copyArea(s, { x: 0, y: 0, w: 3, h: 2 }, 5, 0);
  assert.deepEqual(r, { cells: 5, items: 3 });
  assert.deepEqual(s.colors.find((c) => c.color === "#ff0000").cells, [[0, 0], [1, 0], [5, 0], [6, 0], [0, 1], [1, 1], [5, 1], [6, 1]]);
  assert.deepEqual(s.colors.find((c) => c.color === "#00ff00").cells, [], "the green cell at (5,0) is replaced");
  assert.deepEqual(s.icons[0].cells, [[1, 1], [6, 1]]);
  assert.deepEqual(s.rects.map((o) => [o.id, o.x, o.label]), [["rect-1", 0, "stanza"], ["rect-2", 1, "rect-2"], ["rect-3", 5, "stanza"]]);
  assert.deepEqual(s.lines.map((o) => [o.x1, o.x2]), [[0, 2], [5, 7]]);
  assert.deepEqual(s.texts.map((o) => [o.id, o.x, o.text]), [["text-1", 0, "a"], ["text-2", 5, "a"]]);
  assert.deepEqual(s.texts[1].pointers, [{ corner: "ne", x: 9, y: 9 }, { corner: "se", x: 6, y: 1 }], "an arrow inside the area follows the copy");
});

test("text pointers: one per corner, validated, moved with move_area, listed by describe", () => {
  const { schema: s } = applyOps(empty(), [
    { op: "text", x: 0, y: 0, text: "porta", pointers: [{ corner: "se", x: 6, y: 3 }, { corner: "se", x: 7, y: 3 }, { corner: "nw", x: -2, y: -1 }] },
  ]);
  assert.deepEqual(s.texts[0].pointers, [{ corner: "nw", x: -2, y: -1 }, { corner: "se", x: 7, y: 3 }]);
  assert.throws(() => applyOps(s, [{ op: "set", id: "text-1", pointers: [{ corner: "up", x: 0, y: 0 }] }]), /corner/);
  assert.match(describe(s), /freccia dallo spigolo in basso a destra alla cella \(7, 3\)/);
  const moved = applyOps(s, [{ op: "move_area", area: { x: 6, y: 2, w: 3, h: 3 }, dx: 0, dy: 2 }]).schema;
  assert.deepEqual(moved.texts[0].pointers[1], { corner: "se", x: 7, y: 5 }, "the dot inside the area moves, the text does not");
  assert.equal(moved.texts[0].x, 0);
  const none = applyOps(s, [{ op: "set", id: "text-1", pointers: [] }]).schema;
  assert.equal(none.texts[0].pointers, undefined);
});

test("the test scheme examples/office-floor.schema stays valid: rooms, escape route, emergency exits, stairs and safety equipment", () => {
  const f = normalizeFile(readFileSync(new URL("../examples/office-floor.schema", import.meta.url), "utf8"));
  assert.equal(f.type, "grid");
  const s = f.schema;
  assert.deepEqual(s.colors.map((c) => c.label), ["Floor", "Wall", "Escape route", "Stairwell", "Restricted area"]);
  const icon = Object.fromEntries(s.icons.map((i) => [i.label, i.cells]));
  for (const l of ["Emergency exit", "Fire extinguisher", "First aid kit", "Fire door (keep closed)", "Desk"]) assert.ok(icon[l], l);
  // the emergency exits sit in the outer wall, at the two ends of the corridor (the escape route)
  const route = new Set(s.colors.find((c) => c.label === "Escape route").cells.map(String));
  assert.deepEqual(icon["Emergency exit"], [[0, 7], [27, 8]]);
  for (const c of icon["Emergency exit"]) assert.ok(route.has(String(c)));
  assert.deepEqual(s.rects.map((r) => r.label).sort(), ["Kitchen", "Manager's office", "Meeting room", "Open space", "Restrooms", "Server room", "Stairs", "Storage"]);
  assert.equal(s.texts.length, 1);
});

test("delete_area: cells, and the rects, lines and texts wholly inside", () => {
  let s = applyOps(empty(), [
    { op: "paint", color: "#ff0000", area: { x: 0, y: 0, w: 4, h: 4 } },
    { op: "rect", x: 1, y: 1, w: 2, h: 2 },
    { op: "rect", x: 3, y: 3, w: 4, h: 4 },
    { op: "line", x1: 0, y1: 1, x2: 2, y2: 1 },
    { op: "text", x: 0, y: 0, text: "hi", w: 3 },
  ]).schema;
  const r = applyOps(s, [{ op: "delete_area", area: { x: 0, y: 0, w: 3, h: 3 } }]);
  s = r.schema;
  assert.match(r.results[0], /9 celle e 3 elementi/);
  assert.equal(s.colors[0].cells.length, 7);
  assert.deepEqual(s.rects.map((x) => x.x), [3]);
  assert.deepEqual([s.lines.length, s.texts.length], [0, 0]);
});

test("areaHolds: a colored cell, an icon, or a rect, line or text wholly inside", () => {
  const s = empty();
  paint(s, "color", "#ff0000", [[2, 2]]);
  assert.equal(areaHolds(s, { x: 2, y: 2, w: 1, h: 1 }), true);
  assert.equal(areaHolds(s, { x: 3, y: 3, w: 4, h: 4 }), false);
  const t = applyOps(empty(), [{ op: "rect", x: 10, y: 10, w: 3, h: 2 }]).schema;
  assert.equal(areaHolds(t, { x: 10, y: 10, w: 3, h: 2 }), true);
  assert.equal(areaHolds(t, { x: 10, y: 10, w: 2, h: 2 }), false); // only part of it
});

test("lines: solid or one of three dashes, kept in the file only when dashed", () => {
  let s = normalize({ lines: [{ x1: 0, y1: 0, x2: 4, y2: 0, dash: "dotted" }, { x1: 0, y1: 1, x2: 4, y2: 1, dash: "wavy" }] });
  assert.equal(s.lines[0].dash, "dotted");
  assert.equal(s.lines[1].dash, undefined); // unknown in a file: solid
  ({ schema: s } = applyOps(s, [{ op: "line", x1: 0, y1: 2, x2: 0, y2: 6, dash: "dashdot" }, { op: "set", id: s.lines[0].id, dash: "solid" }]));
  assert.equal(s.lines[0].dash, undefined);
  assert.equal(s.lines[2].dash, "dashdot");
  assert.match(describe(s), /tratto-punto/);
  assert.throws(() => applyOps(s, [{ op: "set", id: s.lines[2].id, dash: "wavy" }]), /tratto non valido/);
});
