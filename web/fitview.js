// The fits of the zoom bar for the schemes drawn on a grid of cells (Grid, Relational, Flowchart,
// Architecture): all of it, only the width or only the height. No DOM: the tests use it too.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * The view ({cell, ox, oy}: px per cell and origin) that fits the bounds `b` (cells) in a canvas of
 * `rect` (px; 80 and 140 px left free for the bars). `axis` "x" fits the width only, "y" the height
 * only, none both. Along the fitted axis the content is centered; along the other it is centered when
 * it fits, otherwise the cell in the middle of the canvas stays there. `cap`: the largest cell a fit
 * gives (the zoom can still go up to `max`). No bounds (an empty scheme): the starting view.
 */
export function fitCells(view, b, rect, { axis = null, min = 8, max = 128, cap = max } = {}) {
  if (!b) return { cell: 32, ox: 64, oy: 96 };
  const room = { x: rect.width - 80, y: rect.height - 140 };
  const kx = room.x / Math.max(1, b.w);
  const ky = room.y / Math.max(1, b.h);
  const cell = Math.min(clamp(Math.floor(axis === "x" ? kx : axis === "y" ? ky : Math.min(kx, ky)), min, max), cap);
  const place = (a) => {
    const [p, len, o, size] = a === "x" ? [b.x, b.w, view.ox, rect.width] : [b.y, b.h, view.oy, rect.height];
    const mid = size / 2;
    if (!axis || axis === a || len * cell <= room[a] || !view.cell) return Math.round(mid - (p + len / 2) * cell);
    return Math.round(mid - ((mid - o) / view.cell) * cell);
  };
  return { cell, ox: place("x"), oy: place("y") };
}

// ------------------------------------------------------------------ zoom in percent

/** 100% = a cell of 32 px (the size the boxes are laid out at): 8 to 128 px are 25% to 400%. */
export const BASE_CELL = 32;
export const ZOOM_SIZES = [0.25, 0.5, 0.75, 1, 1.5, 2, 4];
export const zoomTitle = "Zoom (25%-400%)";

/** The sizes of the menu on the zoom value, the same in every scheme (the Wireframe's too). */
export const zoomPresets = () => ZOOM_SIZES.map((v) => ({ value: v, label: `${v * 100}%` }));

/**
 * The zoom bar's percent zoom for an editor drawn on a grid of cells (its `ds.view.cell` and
 * `zoomAt(x, y, cell)`): `zoomPresets()`, `zoomTo(scale)` around the middle of the canvas,
 * `zoomLabel()`, `zoomScale()` and `zoomTitle`.
 */
export function percentZoom(Editor) {
  const scaleOf = (ed) => (ed.ds?.view?.cell ?? BASE_CELL) / BASE_CELL;
  Object.assign(Editor.prototype, {
    zoomTitle,
    zoomPresets,
    zoomScale() {
      return scaleOf(this);
    },
    zoomLabel() {
      return `${Math.round(scaleOf(this) * 100)}%`;
    },
    zoomTo(scale) {
      if (!this.ds) return;
      const r = this.stage.getBoundingClientRect();
      this.zoomAt(r.width / 2, r.height / 2, BASE_CELL * scale);
    },
  });
}
