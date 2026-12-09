// The zoom bar is the same in every scheme: fit the height, fit the width, fit all.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fitCells, zoomTitle } from "../web/fitview.js";
import { GridEditor } from "../web/types/grid/editor.js";
import { RelationalEditor } from "../web/types/relational/editor.js";
import { FlowEditor } from "../web/types/flow/editor.js";
import { SoftwareEditor } from "../web/types/software/editor.js";
import { InterfaceEditor } from "../web/types/interface/editor.js";

const rect = { width: 1080, height: 640 }; // room: 1000 × 500 (80 and 140 px kept free for the bars)

test("fit: every editor fits all, only the height and only the width", () => {
  for (const E of [GridEditor, RelationalEditor, FlowEditor, SoftwareEditor, InterfaceEditor]) {
    assert.equal(typeof E.prototype.fit, "function", E.name);
    assert.equal(typeof E.prototype.fitAxis, "function", `${E.name}: fitAxis`);
  }
});

test("fit: all of it, centered", () => {
  const v = fitCells({ cell: 32, ox: 0, oy: 0 }, { x: 0, y: 0, w: 50, h: 10 }, rect);
  assert.deepEqual(v, { cell: 20, ox: 40, oy: 220 }, "the width decides: 1000 / 50");
  assert.deepEqual(fitCells({ cell: 32, ox: 0, oy: 0 }, null, rect), { cell: 32, ox: 64, oy: 96 }, "an empty scheme");
});

test("fit: only the width; the height centered when it fits, otherwise its middle stays", () => {
  const wide = fitCells({ cell: 32, ox: 0, oy: 0 }, { x: 0, y: 0, w: 100, h: 10 }, rect, { axis: "x" });
  assert.deepEqual(wide, { cell: 10, ox: 40, oy: 270 });
  // 20 × 200 cells: the width gives 50 px a cell, the height (10000 px) does not fit and stays where it was
  const tall = fitCells({ cell: 20, ox: 0, oy: -1000 }, { x: 0, y: 0, w: 20, h: 200 }, rect, { axis: "x" });
  assert.equal(tall.cell, 50);
  assert.equal(tall.ox, 40);
  assert.equal(tall.oy, 320 - ((320 + 1000) / 20) * 50, "the row in the middle of the canvas stays in the middle");
});

test("fit: only the height; the limits of the zoom and the cap hold", () => {
  const v = fitCells({ cell: 32, ox: 0, oy: 0 }, { x: 4, y: 2, w: 10, h: 100 }, rect, { axis: "y" });
  assert.deepEqual(v, { cell: 8, ox: Math.round(540 - 9 * 8), oy: Math.round(320 - 52 * 8) }, "500 / 100 = 5, at least 8");
  assert.equal(fitCells({ cell: 32, ox: 0, oy: 0 }, { x: 0, y: 0, w: 2, h: 2 }, rect, { axis: "y", cap: 48 }).cell, 48);
  assert.equal(fitCells({ cell: 32, ox: 0, oy: 0 }, { x: 0, y: 0, w: 2, h: 2 }, rect, { axis: "y" }).cell, 128);
});

test("zoom: a percentage in every editor, with the same sizes in its menu; 100% = a cell of 32 px", () => {
  const sizes = ["25%", "50%", "75%", "100%", "150%", "200%", "400%"];
  for (const E of [GridEditor, RelationalEditor, FlowEditor, SoftwareEditor, InterfaceEditor]) {
    for (const m of ["zoomPresets", "zoomTo", "zoomLabel", "zoomScale"]) assert.equal(typeof E.prototype[m], "function", `${E.name}.${m}`);
    assert.deepEqual(E.prototype.zoomPresets.call({}).map((z) => z.label), sizes, E.name);
  }
  for (const E of [GridEditor, RelationalEditor, FlowEditor, SoftwareEditor]) {
    const at = [];
    const fake = (cell) => ({ ds: { view: { cell, ox: 0, oy: 0 } }, stage: { getBoundingClientRect: () => ({ width: 1000, height: 600 }) }, zoomAt: (...a) => at.push(a) });
    assert.equal(E.prototype.zoomLabel.call(fake(32)), "100%", E.name);
    assert.equal(E.prototype.zoomLabel.call(fake(8)), "25%", E.name);
    assert.equal(E.prototype.zoomLabel.call(fake(48)), "150%", E.name);
    assert.equal(E.prototype.zoomScale.call(fake(64)), 2, E.name);
    E.prototype.zoomTo.call(fake(32), 2);
    assert.deepEqual(at.pop(), [500, 300, 64], `${E.name}: around the middle of the canvas`);
    assert.equal(zoomTitle, "Zoom (25%-400%)");
  }
  assert.equal(InterfaceEditor.prototype.zoomScale.call({ ds: { view: { scale: 0.5 } } }), 0.5);
});
