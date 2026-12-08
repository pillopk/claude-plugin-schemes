import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { newFile, normalizeFile } from "../web/schema.js";
import { addContent, addStyle, allContents, contentBoxes, findContent, removeContent, removeStyle, setContent, setStyle, styled } from "../web/types/interface/model.js";
import { addRegion, allRegions, applyOps, cut, cutAt, describe, empty, everyId, findRegion, findSeg, frameOf, layout, moveDivider, normalize, pageSize, pathTo, RATIO_NAMES, remBase, screenSize, textPx, textSizeText, regionBoxes, removeRegion, removeSeg, setRatio, setRegion, setSize, setUnit, split, swapNext, touched } from "../web/types/interface/model.js";
import { isSection, resolveSections, sectionClash, sectionFiles, sectionHeight, setFixed, setSection } from "../web/types/interface/model.js";

const px = (s, axis) => layout(s, axis).map((x) => Math.round(x.px));

test("a new interface: 16:9, one column and one row of 100%, fixed or flow not chosen yet", () => {
  const f = newFile("interface", "home");
  assert.equal(f.type, "interface");
  assert.equal(f.schema.ratio, "16:9");
  assert.equal(f.schema.fixed, null);
  assert.deepEqual(f.schema.columns, [{ id: "col-1", unit: "%", size: 100 }]);
  assert.deepEqual(f.schema.rows, [{ id: "row-1", unit: "%", size: 100 }]);
  assert.deepEqual(normalizeFile(JSON.parse(JSON.stringify(f))).schema, f.schema);
});

test("a cut splits a column in two whole percents; px pieces snap to 10 px", () => {
  const s = empty();
  const c = cutAt(s, "columns", 1920 * 0.593);
  assert.equal(c.first, 59);
  cut(s, "columns", 1920 * 0.593);
  assert.deepEqual(s.columns.map((x) => x.size), [59, 41]);
  assert.equal(s.columns[1].id, "col-2");
  // free: tenths of a percent
  cut(s, "columns", 1920 * 0.123, { free: true });
  assert.deepEqual(s.columns.map((x) => x.size), [12.3, 46.7, 41]);
  // too near an end: nothing
  assert.equal(cutAt(s, "columns", 2), null);
  assert.throws(() => cut(s, "columns", 2), /almeno/);
  const r = empty();
  r.rows = [{ id: "row-1", unit: "px", size: 1080 }];
  cut(r, "rows", 84);
  assert.deepEqual(r.rows.map((x) => [x.unit, x.size]), [["px", 80], ["px", 1000]]);
});

test("another ratio: the px sizes stay, the percent ones adapt", () => {
  const s = empty();
  cut(s, "columns", 960);
  setSize(s, "col-1", 300, "px");
  assert.deepEqual(px(s, "columns"), [300, 1620]);
  setRatio(s, "9:16");
  assert.deepEqual(px(s, "columns"), [300, 780]);
  assert.equal(s.columns[0].size, 300);
  setRatio(s, "4:3");
  assert.deepEqual(px(s, "columns"), [300, 980]);
  // percent only: they keep their percents
  const t = empty();
  cut(t, "rows", 270);
  setRatio(t, "1:1");
  assert.deepEqual(t.rows.map((x) => x.size), [25, 75]);
  assert.deepEqual(px(t, "rows"), [320, 960]);
});

test("a divider moves: the two sizes change, their sum stays", () => {
  const s = empty();
  cut(s, "columns", 960);
  cut(s, "columns", 1440);
  assert.deepEqual(s.columns.map((x) => x.size), [50, 25, 25]);
  moveDivider(s, "columns", 1, 1920 * 0.8);
  assert.deepEqual(s.columns.map((x) => x.size), [50, 30, 20]);
  // it can't go past the next divider
  moveDivider(s, "columns", 0, 5000);
  assert.ok(layout(s, "columns")[1].px >= 8);
  assert.deepEqual(px(s, "columns").reduce((a, b) => a + b), 1920);
});

test("a size set in a unit: the next one takes the rest in its own; delete gives the space to the previous", () => {
  const s = empty();
  cut(s, "rows", 540);
  setSize(s, "row-1", 120, "px");
  assert.deepEqual(s.rows.map((x) => [x.unit, x.size]), [["px", 120], ["%", 88.89]]);
  assert.throws(() => setSize(s, "row-1", 1078, "px"), /troppo grande/);
  assert.throws(() => setSize(s, "row-1", 2, "px"), /troppo piccola/);
  cut(s, "rows", 900); // row-2 starts at 120: its first piece is a whole percent, 72% (778 px)
  assert.deepEqual(s.rows.map((x) => x.size), [120, 72, 16.89]);
  removeSeg(s, "row-1");
  assert.equal(s.rows[0].id, "row-2");
  assert.deepEqual(px(s, "rows"), [898, 182]);
  removeSeg(s, s.rows[1].id);
  assert.deepEqual(s.rows, [{ id: "row-2", unit: "%", size: 100 }]);
  assert.throws(() => removeSeg(s, "row-2"), /unica/);
  // a neighbor in percent first: a fixed one stays fixed
  const c = empty();
  cut(c, "columns", 480);
  cut(c, "columns", 1440);
  setSize(c, "col-1", 300, "px");
  removeSeg(c, "col-2");
  assert.deepEqual(c.columns.map((x) => [x.id, x.unit, x.size]), [["col-1", "px", 300], ["col-3", "%", 84.38]]);
});

test("normalize: sizes that don't fill the screen are fitted, bad values refused", () => {
  const s = normalize({ ratio: "4/3", fixed: true, columns: [{ id: "a", unit: "px", size: 200 }, { unit: "%", size: 30 }, { id: "a", unit: "%", size: 30 }] });
  assert.equal(s.ratio, "4:3");
  assert.equal(s.fixed, true);
  assert.deepEqual(s.columns.map((x) => x.id), ["a", "col-1", "col-2"]);
  assert.deepEqual(px(s, "columns").reduce((a, b) => a + b), 1280);
  assert.equal(s.columns[0].size, 200);
  assert.equal(s.columns[1].size, s.columns[2].size);
  assert.throws(() => normalize({ ratio: "21:9" }), /rapporto/);
  assert.throws(() => normalize({ rows: [{ unit: "%", size: -1 }] }), /misura/);
});

test("MCP ops: ratio, fixed, cut, size, split, delete, clear, and the text for Claude", () => {
  const r = applyOps(empty(), [
    { op: "split", axis: "rows", sizes: ["80px", "*", "60px"] },
    { op: "cut", axis: "columns", at: 25, unit: "%" },
    { op: "size", id: "col-2", size: 400, unit: "px" },
    { op: "fixed", fixed: true },
    { op: "ratio", ratio: "1:1" },
  ]);
  const s = r.schema;
  assert.deepEqual(s.rows.map((x) => x.id), ["row-1", "row-2", "row-3"]);
  assert.deepEqual(px(s, "rows"), [80, 1140, 60]);
  assert.deepEqual(px(s, "columns"), [880, 400]);
  assert.equal(s.fixed, true);
  const text = describe(s);
  assert.match(text, /1280×1280/);
  assert.match(text, /finita/);
  assert.match(text, /row-1 80px \(6\.25%\), da 0 a 80 px/);
  assert.throws(() => applyOps(s, [{ op: "split", axis: "columns", sizes: ["50%", "40%"] }]), /\*/);
  const d = applyOps(s, [{ op: "delete", id: "row-3" }, { op: "clear" }]).schema;
  assert.equal(d.rows.length, 1);
  assert.equal(d.ratio, "1:1");
});

test("regions: over a group of cells, with margin and padding, following the columns and rows", () => {
  const s = empty();
  cut(s, "columns", 480);
  cut(s, "columns", 1440);
  cut(s, "rows", 270);
  // a drag from x 500 to 900 touches only the middle column; an edge on a line takes no cell beyond it
  assert.deepEqual(touched(s, "columns", 500, 900), [1, 1]);
  assert.deepEqual(touched(s, "columns", 480, 1440), [1, 1]);
  assert.deepEqual(touched(s, "columns", 470, 1450), [0, 2]);
  const r = addRegion(s, { cols: [2], rows: [2] });
  assert.deepEqual([r.id, r.name, r.color, r.cells.cols, r.cells.rows, r.margin, r.padding], ["region-1", "region-1", "#4c9aff", ["col-2", "col-2"], ["row-2", "row-2"], 0, 0]);
  assert.equal(addRegion(s, { cols: ["col-1", "col-2"], rows: [1] }).color, "#2ecc71", "the next free color");
  setRegion(s, "region-1", { margin: 10, padding: 20, name: "Content" });
  const b = regionBoxes(s, r);
  assert.deepEqual(b.cells, { x: 480, y: 270, w: 960, h: 810 });
  assert.deepEqual(b.box, { x: 490, y: 280, w: 940, h: 790 });
  assert.deepEqual(b.inner, { x: 510, y: 300, w: 900, h: 750 });
  // a cut of its column: it keeps its area; a column deleted under it: it takes the neighbor
  cut(s, "columns", 960);
  assert.deepEqual(r.cells.cols, ["col-2", "col-6"]);
  assert.deepEqual(regionBoxes(s, r).cells.w, 960);
  removeSeg(s, "col-2");
  assert.deepEqual(r.cells.cols, ["col-1", "col-6"]);
  // ids are shared with the columns and rows; a region on columns that are gone is dropped
  assert.throws(() => addRegion(s, { id: "col-1", cols: [1], rows: [1] }), /già usato/);
  const n = normalize({ columns: [{ id: "a", unit: "%", size: 100 }], regions: [{ id: "x", cols: ["a"], rows: ["row-1"] }, { cols: ["gone"], rows: ["row-1"] }] });
  assert.deepEqual(n.regions.map((x) => [x.id, x.cells.cols, x.cells.rows]), [["x", ["a", "a"], ["row-1", "row-1"]]]);
  // split keeps the regions at their positions
  split(s, "columns", ["50%", "*"]);
  assert.deepEqual(r.cells.cols, ["col-1", "col-6"]);
});

test("MCP ops on regions, and the text for Claude", () => {
  const r = applyOps(empty(), [
    { op: "split", axis: "rows", sizes: ["80px", "*"] },
    { op: "region", cols: [1], rows: [1], name: "Header", color: "#e74c3c", padding: 12 },
    { op: "region", cols: [1], rows: [2], name: "Body", margin: 8 },
    { op: "set", id: "region-2", rows: [1, 2] },
  ]);
  const s = r.schema;
  assert.deepEqual(s.regions.map((x) => [x.id, x.name, x.color]), [["region-1", "Header", "#e74c3c"], ["region-2", "Body", "#4c9aff"]]);
  assert.deepEqual(s.regions[1].cells.rows, ["row-1", "row-2"]);
  const text = describe(s);
  assert.match(text, /region-1 "Header" colore #e74c3c, colonne col-1, righe row-1, bordo da \(0, 0\) 1920×80 px, margin 0, padding 12/);
  const d = applyOps(s, [{ op: "delete", id: "region-1" }]).schema;
  assert.deepEqual(d.regions.map((x) => x.id), ["region-2"]);
  assert.throws(() => applyOps(s, [{ op: "region", cols: [3], rows: [1] }]), /colonna 3 inesistente/);
  assert.equal(applyOps(s, [{ op: "clear" }]).schema.regions.length, 0);
});

test("a column or row from px to percent and back keeps its size on this screen", () => {
  const s = empty();
  cut(s, "columns", 480);
  setUnit(s, "col-1");
  assert.deepEqual([s.columns[0].unit, s.columns[0].size], ["px", 480]);
  setRatio(s, "4:3");
  assert.equal(layout(s, "columns")[0].px, 480);
  setUnit(s, "col-1");
  assert.deepEqual([s.columns[0].unit, s.columns[0].size], ["%", 37.5]);
  const r = applyOps(s, [{ op: "unit", id: "row-1", unit: "px" }]).schema;
  assert.deepEqual(r.rows, [{ id: "row-1", unit: "px", size: 960 }]);
  assert.throws(() => setUnit(s, "col-1", "em"), /unità/);
});

test("regions inside regions: each region is split into its own columns and rows", () => {
  const s = empty();
  cut(s, "columns", 480);
  const side = addRegion(s, { cols: [1], rows: [1], padding: 20 });
  // its content: the cells less the padding, one column and one row of 100%
  const F = frameOf(s, side.id);
  assert.deepEqual([F.x, F.y, F.w, F.h], [20, 20, 440, 1040]);
  assert.equal(side.columns.length, 1);
  assert.equal(side.rows.length, 1);
  // its own rows: cut at 100 px from its top edge, a region inside on the second one
  cut(s, "rows", 100, { frame: side.id });
  assert.deepEqual(layout(s, "rows", side.id).map((x) => Math.round(x.px)), [104, 936]);
  const menu = addRegion(s, { in: side.id, cols: [1], rows: [2] });
  assert.deepEqual(regionBoxes(s, menu).box, { x: 20, y: 124, w: 440, h: 936 });
  assert.deepEqual(touched(s, "rows", 130, 200, side.id), [1, 1]);
  // the parent column grows: the region's content follows, its percent rows adapt
  setSize(s, s.columns[0].id, 960, "px");
  assert.equal(frameOf(s, side.id).w, 920);
  assert.deepEqual(regionBoxes(s, menu).box.w, 920);
  // ids are unique in the whole scheme; deleting the outer region takes the inner one with it
  assert.equal(everyId(s).size, new Set([...everyId(s)]).size);
  assert.equal(findSeg(s, side.rows[1].id).frame, side.id);
  assert.deepEqual(pathTo(s, menu.id).map((r) => r.id), [side.id, menu.id]);
  const copy = normalize(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(copy, s);
  removeRegion(s, side.id);
  assert.equal(findRegion(s, menu.id), null);
});

test("MCP ops inside a region, and the old file format", () => {
  const r = applyOps(empty(), [
    { op: "region", cols: [1], rows: [1], name: "Page" },
    { op: "split", axis: "rows", sizes: ["80px", "*"], in: "region-1" },
    { op: "region", in: "region-1", cols: [1], rows: [1], name: "Header" },
    { op: "cut", axis: "columns", at: 30, unit: "%", in: "region-1" },
  ]);
  const page = r.schema.regions[0];
  assert.equal(page.rows.length, 2);
  assert.equal(page.regions[0].name, "Header");
  assert.match(describe(r.schema), /region-2 "Header"/);
  assert.match(r.results[3], /dentro region-1/);
  assert.throws(() => applyOps(r.schema, [{ op: "region", in: "region-9", cols: [1], rows: [1] }]), /inesistente/);
  // the first files: cols and rows on the region itself
  const old = normalize({ regions: [{ id: "a", cols: ["col-1"], rows: ["row-1"] }] });
  assert.deepEqual(old.regions[0].cells, { cols: ["col-1", "col-1"], rows: ["row-1", "row-1"] });
  assert.equal(old.regions[0].rows.length, 1);
});

test("swap: two columns change places, each with its size and its regions", () => {
  const s = empty();
  cut(s, "columns", 480);
  cut(s, "columns", 1440);
  setSize(s, "col-1", 300, "px");
  const one = addRegion(s, { cols: [1], rows: [1] });
  const both = addRegion(s, { cols: [1, 2], rows: [1] });
  const across = addRegion(s, { cols: [2, 3], rows: [1] });
  swapNext(s, "col-1");
  assert.deepEqual(s.columns.map((x) => [x.id, x.unit]), [["col-2", "%"], ["col-1", "px"], ["col-3", "%"]]);
  assert.equal(layout(s, "columns")[1].px, 300);
  // on one of them: it moves with it; on both: still on both; across the edge of the pair: the same place
  assert.deepEqual(regionBoxes(s, one).cells.x, layout(s, "columns")[1].start);
  assert.deepEqual(both.cells.cols, ["col-2", "col-1"]);
  assert.deepEqual(across.cells.cols, ["col-1", "col-3"]);
  assert.throws(() => swapNext(s, "col-3"), /ultima/);
  const r = applyOps(s, [{ op: "swap", id: "col-2" }]).schema;
  assert.deepEqual(r.columns.map((x) => x.id), ["col-1", "col-2", "col-3"]);
});

test("a size set with the neighbor that takes the rest named", () => {
  const s = empty();
  cut(s, "columns", 480);
  cut(s, "columns", 1440);
  // the middle column set from the divider before it: the first one takes the rest, not the third
  setSize(s, "col-2", 40, "%", "col-1");
  assert.deepEqual(s.columns.map((x) => x.size), [35, 40, 25]);
  assert.throws(() => setSize(s, "col-2", 40, "%", "col-2"), /non è un'altra/);
  const r = applyOps(s, [{ op: "size", id: "col-3", size: 480, unit: "px", with: "col-2" }]).schema;
  assert.deepEqual(r.columns.map((x) => [x.unit, x.size]), [["%", 35], ["%", 40], ["px", 480]]);
});

test("absolute regions: a free rectangle inside the parent, kept inside, back to flow on the cells", () => {
  const s = empty();
  cut(s, "columns", 960);
  const r = addRegion(s, { cols: [2], rows: [1], margin: 20, padding: 10 });
  assert.equal(r.position, "flow");
  // to absolute: it starts where it is (the border, margin included)
  setRegion(s, r.id, { position: "absolute" });
  assert.deepEqual(r.rect, { x: 980, y: 20, w: 920, h: 1040 });
  assert.deepEqual(regionBoxes(s, r).box, { x: 980, y: 20, w: 920, h: 1040 });
  // moved and sized: always inside the screen
  setRegion(s, r.id, { x: 1700, y: 100, w: 400, h: 300 });
  assert.deepEqual(r.rect, { x: 1520, y: 100, w: 400, h: 300 });
  setRatio(s, "9:16");
  assert.deepEqual(r.rect, { x: 680, y: 100, w: 400, h: 300 });
  // its content is a space like any other
  const child = addRegion(s, { in: r.id, cols: [1], rows: [1] });
  assert.deepEqual(regionBoxes(s, child).box, { x: 690, y: 110, w: 380, h: 280 });
  // the columns under it can go: it stays
  removeSeg(s, "col-2");
  assert.ok(findRegion(s, r.id));
  const copy = normalize(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(copy.regions[0].rect, r.rect);
  // back to flow: the cells its rectangle touches
  setRegion(s, r.id, { position: "flow" });
  assert.equal(r.rect, undefined);
  assert.deepEqual(r.cells, { cols: ["col-1", "col-1"], rows: ["row-1", "row-1"] });
  assert.throws(() => setRegion(s, r.id, { x: 10 }), /non è absolute/);
  // MCP: created absolute, and the text for Claude
  const m = applyOps(empty(), [{ op: "region", cols: [1], rows: [1], name: "Popup", position: "absolute", x: 660, y: 240, w: 600, h: 400 }]).schema;
  assert.deepEqual(m.regions[0].rect, { x: 660, y: 240, w: 600, h: 400 });
  assert.match(describe(m), /absolute \(non sulle celle\) a x=660 y=240 600×400 px/);
  assert.throws(() => normalize({ regions: [{ cells: { cols: ["col-1"], rows: ["row-1"] }, position: "fixed" }] }), /position/);
});

test("contents: a media and a text on the cells, with a margin, following the columns", () => {
  const s = empty();
  cut(s, "columns", 480);
  const img = addContent(s, "media", { cols: [1], rows: [1], margin: 16 });
  assert.deepEqual([img.id, img.kind, img.media, img.name, img.margin], ["media-1", "media", "image", "media-1", 16]);
  assert.deepEqual(contentBoxes(s, img).box, { x: 16, y: 16, w: 448, h: 1048 });
  const r = addRegion(s, { cols: [2], rows: [1], padding: 20 });
  const txt = addContent(s, "text", { in: r.id, cols: [1], rows: [1], name: "Intro" });
  // a new text: 1rem (16px on the desktop's base)
  assert.deepEqual([txt.id, txt.text, txt.size, txt.unit, txt.align, txt.valign, txt.margin], ["text-1", "Text", 1, "rem", "left", "top", 0]);
  // inside the region's content (its padding), no padding of its own
  assert.deepEqual(contentBoxes(s, txt).box, { x: 500, y: 20, w: 1400, h: 1040 });
  setContent(s, txt.id, { text: "Hello", size: 40, align: "center", valign: "middle", margin: 10 });
  assert.deepEqual([txt.text, txt.size, txt.unit, txt.align, txt.valign], ["Hello", 40, "px", "center", "middle"]);
  setContent(s, txt.id, { align: "justify" });
  assert.equal(txt.align, "justify");
  assert.throws(() => setContent(s, txt.id, { align: "middle" }), /align/);
  // a cut of its column: it keeps its area; the column goes: it takes the neighbor
  cut(s, "columns", 240);
  assert.equal(img.cells.cols[0], "col-1");
  assert.equal(img.cells.cols[1], s.columns[1].id, "it ends on the second piece of the column cut");
  assert.deepEqual(contentBoxes(s, img).cells.w, 480);
  // ids unique in the scheme; the file keeps them; deleting the region takes its contents
  assert.equal(findContent(s, "text-1").frame, r.id);
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(s))), s);
  removeRegion(s, r.id);
  assert.deepEqual(allContents(s).map((x) => x.content.id), ["media-1"]);
  removeContent(s, "media-1");
  assert.equal(allContents(s).length, 0);
});

test("MCP ops on contents, and the text for Claude", () => {
  const r = applyOps(empty(), [
    { op: "split", axis: "rows", sizes: ["100px", "*"] },
    { op: "text", cols: [1], rows: [1], name: "Title", text: "Welcome", size: 48, align: "center", valign: "middle" },
    { op: "media", cols: [1], rows: [2], margin: 24, media: "video" },
    { op: "set", id: "text-1", text: "Hello" },
  ]);
  const s = r.schema;
  assert.deepEqual(s.contents.map((c) => [c.id, c.kind]), [["text-1", "text"], ["media-1", "media"]]);
  assert.match(describe(s), /text-1 text "Title" sullo schermo, .*48px, allineato center\/middle: "Hello"/);
  assert.match(describe(s), /media-1 media "media-1" sullo schermo, un video \(segnaposto\), .*margin 24/);
  assert.equal(applyOps(s, [{ op: "delete", id: "media-1" }]).schema.contents.length, 1);
  assert.throws(() => normalize({ contents: [{ kind: "video", cells: { cols: ["col-1"], rows: ["row-1"] } }] }), /tipo di contenuto/);
});

test("text styles: made from a text, linked, a change goes to every text of the style", () => {
  const s = empty();
  cut(s, "rows", 270);
  const a = addContent(s, "text", { cols: [1], rows: [1], size: 40, align: "center" });
  const st = addStyle(s, { name: "Heading", from: a.id });
  assert.deepEqual([st.id, st.name, st.kind, st.size, st.align, st.valign, a.style], ["style-1", "Heading", "text", 40, "center", "top", "style-1"]);
  // a new text with the style has its values and stays linked
  const b = addContent(s, "text", { cols: [1], rows: [2], style: st.id });
  assert.deepEqual([b.size, b.align, b.style], [40, "center", "style-1"]);
  // a change of a linked text changes the style and the other texts
  setContent(s, b.id, { size: 32, valign: "middle" });
  assert.deepEqual([st.size, st.valign, a.size, a.valign], [32, "middle", 32, "middle"]);
  setStyle(s, st.id, { align: "right", name: "Title" });
  assert.deepEqual([a.align, b.align, st.name], ["right", "right", "Title"]);
  // a text given the style takes it; unlinked, it keeps the values
  const c = addContent(s, "text", { cols: [1], rows: [2], size: 12 });
  setContent(s, c.id, { style: st.id });
  assert.equal(c.size, 32);
  setContent(s, c.id, { style: null });
  setContent(s, c.id, { size: 20 });
  assert.deepEqual([c.style, c.size, st.size], [undefined, 20, 32]);
  assert.deepEqual(styled(s, st.id).map((x) => x.id), [a.id, b.id]);
  // the file keeps the links; a link to a style that is gone is dropped
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(s))), s);
  const n = normalize({ contents: [{ kind: "text", cells: { cols: ["col-1"], rows: ["row-1"] }, style: "style-9", size: 30 }] });
  assert.deepEqual([n.contents[0].style, n.contents[0].size], [undefined, 30]);
  // deleting the style: the texts keep its values
  removeStyle(s, st.id);
  assert.deepEqual([a.style, a.size, a.align], [undefined, 32, "right"]);
});

test("MCP ops on styles", () => {
  const r = applyOps(empty(), [
    { op: "text", cols: [1], rows: [1], name: "Title", size: 40 },
    { op: "style", name: "Heading", from: "text-1" },
    { op: "text", cols: [1], rows: [1], name: "Other", style: "style-1" },
    { op: "set", id: "style-1", size: 36 },
  ]);
  assert.deepEqual(r.schema.contents.map((c) => [c.id, c.size, c.style]), [["text-1", 36, "style-1"], ["text-2", 36, "style-1"]]);
  assert.match(describe(r.schema), /style-1 "Heading" text 36px, left\/top, text-1, text-2/);
  const d = applyOps(r.schema, [{ op: "delete", id: "style-1" }]).schema;
  assert.equal(d.styles.length, 0);
  assert.equal(d.contents[0].style, undefined);
});

test("repeaters: the content split into items, the first one is the frame, never absolute", () => {
  const s = empty();
  const r = addRegion(s, { cols: [1], rows: [1], padding: 20, repeat: true });
  assert.deepEqual(r.repeat, { by: "count", count: 3, height: 120 });
  const q = regionBoxes(s, r);
  assert.deepEqual([q.items, Math.round(q.item.h), q.item.y], [3, 347, 20]);
  // the first item is the frame of its columns, rows, regions and contents
  const F = frameOf(s, r.id);
  assert.deepEqual([F.x, F.y, F.w, Math.round(F.h)], [20, 20, 1880, 347]);
  cut(s, "rows", 100, { frame: r.id });
  const t = addContent(s, "text", { in: r.id, cols: [1], rows: [2] });
  assert.equal(Math.round(contentBoxes(s, t).box.y), 121, "29% of the item (a whole percent), under its padding");
  // by height: as many as fit, the last one cut; the item keeps its height
  setRegion(s, r.id, { repeat: { by: "height", height: 400 } });
  const h = regionBoxes(s, r);
  assert.deepEqual([h.items, h.item.h], [3, 400]);
  assert.equal(frameOf(s, r.id).h, 400);
  setRegion(s, r.id, { repeat: { by: "count" } });
  assert.equal(regionBoxes(s, r).items, 3, "the count is kept while by height");
  // never absolute
  assert.throws(() => setRegion(s, r.id, { position: "absolute" }), /repeater/);
  assert.equal(normalize({ regions: [{ cells: { cols: ["col-1"], rows: ["row-1"] }, position: "absolute", rect: { x: 0, y: 0, w: 100, h: 100 }, repeat: { count: 2 } }] }).regions[0].position, "flow");
  assert.throws(() => setRegion(s, r.id, { repeat: { count: 0 } }), /count/);
  assert.throws(() => addRegion(s, { cols: [1], rows: [1] }) && setRegion(s, "region-2", { repeat: { count: 2 } }), /non è un repeater/);
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(s))), s);
  // MCP and the text for Claude
  const m = applyOps(empty(), [{ op: "region", cols: [1], rows: [1], name: "Cards", repeat: { by: "height", height: 300 } }]).schema;
  assert.match(describe(m), /REPEATER: item alti 300 px, ne stanno 4 \(l'ultimo tagliato\)/);
});

test("media: an image or a video (only its icon), and the first files' images", () => {
  const s = empty();
  const m = addContent(s, "media", { cols: [1], rows: [1] });
  assert.equal(m.media, "image");
  setContent(s, m.id, { media: "video" });
  assert.equal(m.media, "video");
  assert.throws(() => setContent(s, m.id, { media: "audio" }), /media/);
  // an "image" from the first files, or an op: a media of an image, its id kept
  const old = normalize({ contents: [{ id: "image-1", kind: "image", cells: { cols: ["col-1"], rows: ["row-1"] } }] });
  assert.deepEqual([old.contents[0].id, old.contents[0].kind, old.contents[0].media], ["image-1", "media", "image"]);
  const r = applyOps(empty(), [{ op: "image", cols: [1], rows: [1] }]).schema;
  assert.deepEqual([r.contents[0].id, r.contents[0].kind], ["media-1", "media"]);
});

test("a flow page: rows in px, each with its own height, the page as tall as they are", () => {
  const s = applyOps(empty(), [{ op: "fixed", fixed: false }]).schema;
  assert.deepEqual(s.rows, [{ id: "row-1", unit: "px", size: 1080 }]);
  assert.deepEqual(pageSize(s), [1920, 1080]);
  // a row added at the bottom: 240 px by default, the page grows
  const t = applyOps(s, [{ op: "row" }, { op: "row", size: 500 }]).schema;
  assert.deepEqual(t.rows.map((x) => x.size), [1080, 240, 500]);
  assert.deepEqual(pageSize(t), [1920, 1820]);
  // a row's size changes only that row; its bottom edge dragged too
  const u = applyOps(t, [{ op: "size", id: "row-2", size: 300 }]).schema;
  assert.deepEqual(u.rows.map((x) => x.size), [1080, 300, 500]);
  moveDivider(u, "rows", 2, 1080 + 300 + 640);
  assert.deepEqual(u.rows.map((x) => x.size), [1080, 300, 640]);
  assert.throws(() => applyOps(u, [{ op: "unit", id: "row-1" }]), /in px/);
  // a cut keeps the page's height; a delete shortens it, its regions go to a neighbor
  const v = applyOps(u, [{ op: "cut", axis: "rows", at: 500 }, { op: "region", cols: [1], rows: [3, 4], name: "Body" }, { op: "delete", id: "row-2" }]).schema;
  assert.deepEqual(v.rows.map((x) => `${x.id} ${x.size}`), ["row-1 500", "row-4 580", "row-3 640"]);
  assert.deepEqual(v.regions[0].cells.rows, ["row-4", "row-3"]);
  assert.match(describe(v), /flow: una pagina a scorrimento \(sito web\) alta 1720 px/);
  // back to fixed: the rows fill the screen again; old files with fixed false are flow pages
  assert.equal(pageSize(applyOps(v, [{ op: "fixed", fixed: true }]).schema)[1], 1080);
  const old = normalize({ fixed: false, rows: [{ unit: "%", size: 25 }, { unit: "%", size: 75 }] });
  assert.deepEqual(old.rows.map((x) => `${x.unit} ${x.size}`), ["px 270", "px 810"]);
  assert.throws(() => applyOps(empty(), [{ op: "row" }]), /solo una pagina flow/);
  // split: px, % of the screen, "*" = the rest of the screen
  assert.deepEqual(applyOps(s, [{ op: "split", axis: "rows", sizes: ["80px", "50%", "*", "400px"] }]).schema.rows.map((x) => x.size), [80, 540, 60, 400]);
});

test("formats and rem: the four screens, texts in rem (1rem = 16px) or px", () => {
  const s = empty();
  assert.equal(s.rem, undefined);
  const t = applyOps(s, [
    { op: "text", cols: [1], rows: [1], name: "Title", size: 1.5, unit: "rem" },
    { op: "text", cols: [1], rows: [1], name: "Note", size: 12 },
    { op: "ratio", ratio: "9:16" },
  ]).schema;
  assert.deepEqual(screenSize(t), [1080, 1920]);
  assert.equal(remBase(t), 16);
  assert.deepEqual(t.contents.map((c) => `${textSizeText(c)} = ${textPx(t, c)}px`), ["1.5rem = 24px", "12px = 12px"]);
  assert.match(describe(t), /Schermata 9:16 di 1080×1920 px, /);
  assert.match(describe(t), /1\.5rem \(24px\)/);
  // only the unit: the same size in the other one
  const u = applyOps(t, [{ op: "set", id: "text-2", unit: "rem" }, { op: "set", id: "text-1", unit: "px" }]).schema;
  assert.deepEqual(u.contents.map((c) => textSizeText(c)), ["24px", "0.75rem"]);
  // the first files: sizes in px; a base per format of an older file is dropped
  const old = normalize({ contents: [{ kind: "text", cells: { cols: ["col-1"], rows: ["row-1"] }, size: 24 }], rem: { mobile: 14 } });
  assert.deepEqual([old.contents[0].size, old.contents[0].unit, old.rem], [24, "px", undefined]);
  assert.throws(() => applyOps(s, [{ op: "rem", base: 14 }]), /op sconosciuta/);
  // only four screens; the phones of older files become 9:16 and 16:9
  assert.deepEqual(RATIO_NAMES, ["9:16", "16:9", "4:3", "1:1"]);
  assert.deepEqual([normalize({ ratio: "mobile" }).ratio, normalize({ ratio: "mobile-landscape" }).ratio], ["9:16", "16:9"]);
  assert.deepEqual(screenSize(applyOps(s, [{ op: "ratio", ratio: "mobile-landscape" }]).schema), [1920, 1080]);
  assert.throws(() => applyOps(s, [{ op: "ratio", ratio: "21:9" }]), /rapporto non valido: 21:9 \(9:16, 16:9, 4:3, 1:1\)/);
  // a style keeps the unit, and its texts with it
  const v = applyOps(empty(), [{ op: "text", cols: [1], rows: [1] }, { op: "style", name: "Body", from: "text-1" }, { op: "set", id: "style-1", size: 1.125, unit: "rem" }]).schema;
  assert.deepEqual([v.styles[0].size, v.styles[0].unit, v.contents[0].size, v.contents[0].unit], [1.125, "rem", 1.125, "rem"]);
});

test("the test scheme examples/application.schema stays valid: a fixed screen, sidebar, header and body", () => {
  const f = normalizeFile(readFileSync(new URL("../examples/application.schema", import.meta.url), "utf8"));
  assert.equal(f.type, "interface");
  assert.equal(f.schema.fixed, true);
  assert.equal(f.schema.ratio, "16:9");
  const names = allRegions(f.schema).map((x) => x.region.name);
  for (const n of ["Sidebar", "Menu", "Settings", "Header", "Body"]) assert.ok(names.includes(n), n);
  // the menu: a repeater, fed by the body container's pages (one item each) or with its own count
  const menu = allRegions(f.schema).find((x) => x.region.name === "Menu").region;
  const body = menu.repeat.source ? findRegion(f.schema, menu.repeat.source) : null;
  if (menu.repeat.source) {
    assert.ok(body?.body, "the menu's source is a body container");
    assert.equal(menu.repeat.count, Math.max(1, body.body.pages.length));
  } else assert.ok(menu.repeat.count >= 1);
  assert.deepEqual(allContents(f.schema).filter((x) => x.content.style).map((x) => x.content.name), ["Menu title", "Settings label"]);
});

test("a form: columns, spacing, labels, local / linked, fields with their type, laid out", async () => {
  const { formLayout } = await import("../web/types/interface/model.js");
  const s = applyOps(empty(), [
    { op: "fixed", fixed: true },
    { op: "form", cols: [1], rows: [1], name: "Customer", columns: 2, gapX: 20, gapY: 10, fields: [{ label: "Name", text: "Mario" }, { label: "Age", type: "number" }, { label: "Born", type: "datetime" }] },
  ]).schema;
  const c = s.contents[0];
  assert.deepEqual([c.id, c.kind, c.columns, c.gapX, c.gapY, c.label, c.source, c.color], ["form-1", "form", 2, 20, 10, "top", "local", "#4c9aff"]);
  assert.deepEqual(c.fields.map((f) => f.type), ["text", "number", "datetime"]);
  // two a row: 1920 less 2×16 of padding, less 20 between them
  const L = formLayout(s, c);
  assert.deepEqual(L.map((x) => [x.control.x, x.control.y, x.control.w]), [[16, 40, 934], [970, 40, 934], [16, 114, 934]]);
  // labels on the left: the box after the label, the rows only as tall as a box
  const t = applyOps(s, [{ op: "set", id: "form-1", label: "left", columns: 1, fields: [{ label: "A", type: "dropdown" }, { label: "B" }] }]).schema;
  const M = formLayout(t, t.contents[0]);
  assert.deepEqual(M.map((x) => [x.label.x, x.control.x, x.control.y]), [[16, 216, 16], [16, 216, 66]]);
  assert.match(describe(t), /una form colore #4c9aff, 1 colonna di campi, .*etichette a sinistra/);
  assert.match(describe(s), /campi: 1\. "Name" text \(testo "Mario"\); 2\. "Age" number; 3\. "Born" datetime/);
  assert.throws(() => applyOps(s, [{ op: "set", id: "form-1", fields: [{ label: "X", type: "date" }] }]), /tipo di campo/);
  assert.throws(() => applyOps(s, [{ op: "set", id: "form-1", columns: 0 }]), /columns/);
  // a new form: four fields filled in, two texts, a date and a dropdown
  const n = applyOps(empty(), [{ op: "form", cols: [1], rows: [1] }]).schema.contents[0];
  assert.deepEqual(n.fields.map((f) => `${f.label}=${f.text} ${f.type}`), ["First name=Mario text", "Last name=Rossi text", "Birth date=01/01/1990 datetime", "Country=Italy dropdown"]);
});

test("a linked form: its fields from an entity of a relational scheme, each shown or hidden", async () => {
  const { fieldsFromEntity, fieldTypeOf, formLayout, shownFields } = await import("../web/types/interface/model.js");
  const entity = { properties: [
    { id: "p1", name: "id", type: "int", fk: false },
    { id: "p2", name: "name", type: "string(100)", fk: false },
    { id: "p3", name: "country_id", type: "int", fk: true },
    { id: "p4", name: "born", type: "date?", fk: false },
    { id: "p5", name: "active", type: "bool", fk: false },
    { id: "p6", name: "note", type: null, fk: false },
  ] };
  assert.deepEqual(entity.properties.map(fieldTypeOf), ["number", "text", "dropdown", "datetime", "dropdown", "text"]);
  const fields = fieldsFromEntity(entity);
  assert.deepEqual(fields.map((f) => `${f.label} ${f.type} ${f.prop}`), ["id number p1", "name text p2", "country_id dropdown p3", "born datetime p4", "active dropdown p5", "note text p6"]);
  // hidden and texts stay with their property on a refresh; a property gone goes
  fields[0].hidden = true;
  fields[1].text = "Mario";
  const again = fieldsFromEntity({ properties: entity.properties.slice(0, 3).reverse() }, fields);
  assert.deepEqual(again.map((f) => `${f.label}${f.hidden ? " (hidden)" : ""} ${f.text}`), ["country_id ", "name Mario", "id (hidden) "]);
  // in the scheme: link {file, entity, fields}; only the visible ones are drawn; the local fields stay
  const s = applyOps(empty(), [
    { op: "fixed", fixed: true },
    { op: "form", cols: [1], rows: [1], source: "linked", link: { file: "master-data.schema", entity: "customer", fields: again } },
  ]).schema;
  const c = s.contents[0];
  assert.deepEqual([c.link.file, c.link.entity, c.link.fields.length, c.fields.length], ["master-data.schema", "customer", 3, 4]);
  assert.deepEqual(shownFields(c).map((f) => f.label), ["country_id", "name"]);
  assert.equal(formLayout(s, c).length, 2);
  assert.match(describe(s), /campi presi dall'entity customer dello schema "master-data\.schema": 1\. "country_id" dropdown; 2\. "name" text \(nascosti: id\)/);
  // back to local: its own fields again
  const l = applyOps(s, [{ op: "set", id: "form-1", source: "local" }]).schema.contents[0];
  assert.equal(shownFields(l).length, 4);
});

test("the test scheme examples/application-form-1.schema stays valid: a header and a container with a local form of ten fields", () => {
  const f = normalizeFile(readFileSync(new URL("../examples/application-form-1.schema", import.meta.url), "utf8"));
  assert.equal(f.schema.fixed, true);
  const names = allRegions(f.schema).map((x) => x.region.name);
  for (const n of ["Header", "Container"]) assert.ok(names.includes(n), n);
  const form = allContents(f.schema).find((x) => x.content.kind === "form");
  assert.equal(form.frame, allRegions(f.schema).find((x) => x.region.name === "Container").region.id);
  assert.equal(form.content.source, "local");
  assert.equal(form.content.fields.length, 10);
  assert.deepEqual([...new Set(form.content.fields.map((x) => x.type))].sort(), ["datetime", "dropdown", "number", "text"]);
});

test("the test schemes application-form-2 and -3: forms linked to entities of master-data.schema", async () => {
  const { shownFields } = await import("../web/types/interface/model.js");
  for (const [n, entity, title] of [[2, "supplier", "New supplier"], [3, "product", "New product"]]) {
    const f = normalizeFile(readFileSync(new URL(`../examples/application-form-${n}.schema`, import.meta.url), "utf8"));
    assert.equal(f.name, `application-form-${n}`);
    const form = allContents(f.schema).find((x) => x.content.kind === "form").content;
    assert.deepEqual([form.source, form.link.file, form.link.entity], ["linked", "master-data.schema", entity]);
    assert.ok(shownFields(form).length > 3);
    assert.ok(form.link.fields.some((x) => x.hidden));
    assert.equal(allContents(f.schema).find((x) => x.content.name === "Title").content.text, title);
  }
});

test("the test scheme examples/site-home.schema stays valid: a flow page with its header, partner strip and footer, and three section rows as tall as their sections", () => {
  const load = (file) => normalizeFile(readFileSync(new URL(`../examples/${file}`, import.meta.url), "utf8"));
  const f = load("site-home.schema");
  const files = ["site-hero.schema", "site-features.schema", "site-cards.schema"];
  assert.equal(f.schema.fixed, false);
  assert.deepEqual(sectionFiles(f.schema), files);
  assert.deepEqual(f.schema.rows.map(isSection), [false, true, true, false, true, false]);
  assert.deepEqual(f.schema.regions.map((r) => [r.name, r.cells.rows[0]]), [["Header", "row-1"], ["Partner", "row-4"], ["Footer", "row-6"]]);
  assert.deepEqual(allContents(f.schema).filter((x) => x.content.kind === "text").map((x) => x.content.text), ["Home", "Services", "Work", "Contact", "A sentence about a technology partner and what the partnership brings to clients.", "hello@example.com", "Back to top ↑"]);
  assert.equal(sectionClash(f.schema), null);
  for (const file of files) {
    const d = load(file);
    assert.equal(d.type, "interface", file);
    assert.equal(d.schema.fixed, false, file);
    assert.equal(f.schema.rows.find((r) => r.section?.file === file).size, sectionHeight(d.schema), file);
  }
  const r = resolveSections(f.schema, (file) => ({ key: file, doc: load(file) }), "site-home.schema");
  assert.equal(r.changed, false);
  assert.equal(r.errors.size, 0);
  assert.match(describe(f.schema), /alta 3616 px/);
});

test("a body container: no contents of its own, pages (other interface schemes), one in preview", async () => {
  const { isBody, previewPage, screenSize } = await import("../web/types/interface/model.js");
  let s = applyOps(empty(), [{ op: "fixed", fixed: true }, { op: "region", cols: [1], rows: [1], name: "Body", padding: 16 }]).schema;
  s = applyOps(s, [{ op: "set", id: "region-1", body: true }]).schema;
  const r = () => s.regions[0];
  assert.deepEqual(r().body, { pages: [] });
  assert.ok(isBody(s, "region-1"));
  assert.throws(() => applyOps(s, [{ op: "text", in: "region-1", cols: [1], rows: [1] }]), /body container/);
  assert.throws(() => applyOps(s, [{ op: "region", in: "region-1", cols: [1], rows: [1] }]), /body container/);
  s = applyOps(s, [{ op: "set", id: "region-1", pages: [{ file: "home.schema" }, { label: "Orders", file: "orders.schema" }], preview: 2 }]).schema;
  assert.deepEqual(r().body.pages, [{ label: "Page-01", file: "home.schema" }, { label: "Orders", file: "orders.schema", preview: true }]);
  assert.equal(previewPage(r()).file, "orders.schema");
  assert.match(describe(s), /BODY CONTAINER .*1\. "Page-01" = "home\.schema"; 2\. "Orders" = "orders\.schema" \(in anteprima\)/);
  // one preview at a time; off with null
  s = applyOps(s, [{ op: "set", id: "region-1", preview: "home.schema" }]).schema;
  assert.deepEqual(r().body.pages.map((p) => !!p.preview), [true, false]);
  assert.equal(previewPage(applyOps(s, [{ op: "set", id: "region-1", preview: null }]).schema.regions[0]), null);
  // off: the pages are lost
  s = applyOps(s, [{ op: "set", id: "region-1", body: false }]).schema;
  assert.equal(r().body, undefined);
  // only an empty region becomes one
  const t = applyOps(empty(), [{ op: "region", cols: [1], rows: [1] }, { op: "text", in: "region-1", cols: [1], rows: [1] }]).schema;
  assert.throws(() => applyOps(t, [{ op: "set", id: "region-1", body: true }]), /non è vuota/);
  // a page laid out in the container: the viewport stands for the screen
  const page = applyOps(empty(), [{ op: "fixed", fixed: true }, { op: "split", axis: "columns", sizes: ["200px", "*"] }]).schema;
  page.viewport = [800, 600];
  assert.deepEqual(screenSize(page), [800, 600]);
});

test("a repeater fed by a body container: one item a page, its first text the page's label", async () => {
  const { pageTexts, firstText } = await import("../web/types/interface/model.js");
  let s = applyOps(empty(), [
    { op: "fixed", fixed: true },
    { op: "split", axis: "columns", sizes: ["300px", "*"] },
    { op: "region", cols: [1], rows: [1], name: "Menu", repeat: { by: "count", count: 6 } },
    { op: "region", cols: [2], rows: [1], name: "Body" },
  ]).schema;
  s = applyOps(s, [
    { op: "text", in: "region-1", cols: [1], rows: [1], name: "Menu title", text: "Menu item" },
    { op: "set", id: "region-2", body: true },
    { op: "set", id: "region-2", pages: [{ label: "Home", file: "home.schema" }, { label: "Orders", file: "orders.schema" }, { file: "x.schema" }] },
    { op: "set", id: "region-1", repeat: { source: "region-2" } },
  ]).schema;
  const menu = s.regions[0];
  assert.deepEqual(menu.repeat, { by: "count", count: 3, height: 120, source: "region-2" });
  assert.equal(regionBoxes(s, menu).items, 3);
  assert.equal(firstText(menu).name, "Menu title");
  assert.deepEqual(pageTexts(s).get(firstText(menu).id), ["Home", "Orders", "Page-03"]);
  assert.match(describe(s), /un item per ogni pagina del body container region-2 "Body"/);
  // a page more: an item more; no longer a body container: the link goes, the count stays
  s = applyOps(s, [{ op: "set", id: "region-2", pages: [{ file: "a.schema" }, { file: "b.schema" }, { file: "c.schema" }, { file: "d.schema" }] }]).schema;
  assert.equal(s.regions[0].repeat.count, 4);
  s = applyOps(s, [{ op: "set", id: "region-2", body: false }]).schema;
  assert.deepEqual(s.regions[0].repeat, { by: "count", count: 4, height: 120 });
});

// ------------------------------------------------------------------ section rows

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
  assert.equal(sectionHeight(normalize(files["header.schema"])), 450);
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

test("section rows are reserved: no region, content, cut, drag or size; deletes refused when they would cover one", () => {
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

test("op section and describe", () => {
  const { schema } = applyOps(flowPage([240, 240]), [{ op: "section", id: "row-1", file: "header.schema" }]);
  assert.deepEqual(schema.rows[0].section, { file: "header.schema" });
  assert.match(describe(schema), /row-1 .*SEZIONE "header\.schema"/);
  assert.equal(applyOps(schema, [{ op: "section", id: "row-1", file: null }]).schema.rows[0].section, undefined);
});

test("section rows: a clash already in the file does not block other edits, only new clashes are refused", () => {
  const s = normalize({ fixed: false, rows: [{ id: "row-1", unit: "px", size: 240, section: { file: "x.schema" } }, { id: "row-2", unit: "px", size: 240 }],
    regions: [{ id: "region-1", name: "old", cells: { cols: ["col-1", "col-1"], rows: ["row-1", "row-1"] } }] });
  assert.match(sectionClash(s), /region-1/);
  const r = addRegion(s, { rows: [2, 2] });
  assert.ok(findRegion(s, r.id), "an edit elsewhere goes through");
  assert.ok(applyOps(s, [{ op: "region", rows: [2, 2] }]).schema);
  assert.throws(() => addRegion(s, { rows: [1, 2] }), /sezione/, "a new item on the section is still refused");
});

test("a flow page has a width, not a screen: Xs 375 to HD 1920 (Bootstrap's containers), the part seen at once 1080 px tall (Xs 812)", async () => {
  const { WIDTHS, WIDTH_NAMES, setWidth } = await import("../web/types/interface/model.js");
  assert.deepEqual(WIDTH_NAMES, ["xs", "sm", "md", "lg", "xl", "xxl", "hd"]);
  assert.deepEqual(WIDTH_NAMES.map((w) => WIDTHS[w].px), [375, 540, 720, 960, 1140, 1320, 1920]);
  assert.deepEqual(WIDTH_NAMES.map((w) => WIDTHS[w].label), ["Xs", "Sm", "Md", "Lg", "Xl", "XXL", "HD"]);
  let s = applyOps(empty(), [{ op: "fixed", fixed: false }, { op: "split", axis: "columns", sizes: ["400px", "*"] }]).schema;
  assert.equal(s.width, undefined, "no width written: HD");
  assert.deepEqual(screenSize(s), [1920, 1080]);
  // another width: the columns in px stay, those in % take the rest
  const r = applyOps(s, [{ op: "width", width: "md" }]);
  s = r.schema;
  assert.match(r.results[0], /Md.*720 px/);
  assert.equal(s.width, "md");
  assert.deepEqual(screenSize(s), [720, 1080]);
  assert.deepEqual(px(s, "columns"), [400, 320]);
  setWidth(s, "XS");
  assert.deepEqual(screenSize(s), [375, 812]);
  assert.throws(() => setWidth(s, "huge"), /larghezza non valida/);
  assert.match(describe(s), /Pagina flow larga Xs: 375 px/);
  // the ratio is the fixed screen's: on a flow page it changes nothing until it is fixed again
  setRatio(s, "9:16");
  assert.deepEqual(screenSize(s), [375, 812]);
  setFixed(s, true);
  assert.deepEqual(screenSize(s), [1080, 1920]);
  // kept in the file, refused when unknown
  assert.equal(normalize({ ...s, fixed: false }).width, "xs");
  assert.throws(() => normalize({ fixed: false, width: "huge" }), /larghezza non valida/);
});
