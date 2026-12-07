import { test } from "node:test";
import assert from "node:assert/strict";
import { growBounds, padBox, pathBox } from "../web/image.js";

const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} vs ${b}`));

test("pathBox: straight lines", () => {
  assert.deepEqual(pathBox("M10,20 L30,5 L-4,8"), [-4, 5, 30, 20]);
  assert.equal(pathBox(""), null);
});

test("pathBox: a cubic loop goes out to its true extreme, not its control points", () => {
  // both ends on the right side, control points 100 to the right: the curve reaches 75 (3/4 of the way)
  near(pathBox("M0,0 C100,0 100,50 0,50"), [0, 0, 75, 50]);
});

test("pathBox: quadratic corners and exponents", () => {
  near(pathBox("M0,0 L10,0 Q20,0 20,10 L20,20"), [0, 0, 20, 20]);
  near(pathBox("M0,0 Q10,20 20,0"), [0, 0, 20, 10]);
  near(pathBox("M1e-7,0 L5,5"), [1e-7, 0, 5, 5]);
});

test("growBounds: cells hold the boxes, rounded outwards", () => {
  const b = { x: 2, y: 2, w: 4, h: 3 };
  assert.deepEqual(growBounds(b, [], 32), b);
  assert.deepEqual(growBounds(b, [[100, 70, 250, 90]], 32), { x: 2, y: 2, w: 6, h: 3 });
  assert.deepEqual(growBounds(b, [[-10, 70, 100, 200], null], 32), { x: -1, y: 2, w: 7, h: 5 });
  assert.deepEqual(padBox([0, 0, 10, 10], 2), [-2, -2, 12, 12]);
});
