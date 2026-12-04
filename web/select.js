// Select and move for the schemes made of boxes on the grid (relational: entities, flow: blocks), as in
// the grid scheme: drag an area between grid crossings, then drag the icon in its center to move the
// area with every box wholly inside it.
import { bi } from "./icons.js";
import { el } from "./util.js";

/** Is the box (x, y, w, h, in cells) wholly inside the area? */
export function inside(sel, b) {
  return b.x >= sel.x && b.y >= sel.y && b.x + b.w <= sel.x + sel.w && b.y + b.h <= sel.y + sel.h;
}

/** The area between two grid crossings, or null when it has no width or no height. */
export function areaOf(a, b) {
  if (a[0] === b[0] || a[1] === b[1]) return null;
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
}

/**
 * The overlay of an area: dashed outline, its size, and (a done area) the icon in its center that moves
 * it. view = { ox, oy, cell }.
 */
export function areaEls(sel, { ox, oy, cell }, { handle = true, moving = false } = {}) {
  const left = sel.x * cell + ox;
  const top = sel.y * cell + oy;
  const out = [
    el("div", { class: "sel-area", style: `left:${left}px;top:${top}px;width:${sel.w * cell}px;height:${sel.h * cell}px` }),
    el("div", { class: `size above${moving ? " live" : ""}`, style: `left:${left + (sel.w * cell) / 2}px;top:${top}px` }, `${sel.w}×${sel.h}`),
  ];
  if (handle) {
    out.push(el("div", { class: "handle-move", "data-h": "selmove", title: "Drag to move the area with everything inside", style: `left:${left + (sel.w * cell) / 2}px;top:${top + (sel.h * cell) / 2}px` }, bi("arrows-move", 15)));
  }
  return out;
}
