// The pin of an element linked to other files (a flowchart's subprocess, an interface form linked to a
// relational scheme or body container with pages, a software object, link or group with links to other
// documents): a small dot of the element's color with a pin, in the top right corner inside the
// element's shape. Only on the canvas of the editor, and only when the element is linked to something.
import { biMarkup, bi, iconImage } from "./icons.js";
import { el } from "./util.js";

export const PIN_ICON = "pin-fill";
export const PIN_BG = "#f2f4f5"; // an element without a color
export const PIN_D = 16; // its diameter, px (at the reference size of the element)
export const PIN_INSET = 4; // its room from the corner, px

/** The pin's color on a dot of `bg`: dark on a light color, white on a dark one. */
export function pinInk(bg) {
  const m = /^#([0-9a-f]{6})$/i.exec(bg ?? "");
  if (!m) return "#1b2329";
  const n = parseInt(m[1], 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#1b2329" : "#ffffff";
}

/** The pin as an element of `color`, absolutely placed by the CSS (.link-pin) in its positioned parent. */
export function pinEl(color = PIN_BG, size = PIN_D) {
  return el("span", { class: "link-pin", style: `--pin:${size}px;--pin-bg:${color};--pin-ink:${pinInk(color)}` }, bi(PIN_ICON, Math.round(size * 0.62)));
}

/** The pin drawn on a canvas, in the top right corner inside the box whose right and top edges are given. */
export function drawPin(ctx, right, top, color = PIN_BG, d = PIN_D) {
  const r = d / 2;
  const cx = right - PIN_INSET - r;
  const cy = top + PIN_INSET + r;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(0,0,0,.45)";
  ctx.stroke();
  const img = iconImage(PIN_ICON, pinInk(color));
  const s = d * 0.62;
  if (img) ctx.drawImage(img, cx - s / 2, cy - s / 2, s, s);
  ctx.restore();
}

/** The pin as SVG markup of `color`, centred on (cx, cy) (a link of a software scheme). */
export function pinSvg(cx, cy, color = PIN_BG, d = PIN_D) {
  const s = d * 0.62;
  const icon = biMarkup(PIN_ICON, s).replace("<svg ", `<svg x="${cx - s / 2}" y="${cy - s / 2}" color="${pinInk(color)}" `);
  return `<g class="link-pin-svg"><circle cx="${cx}" cy="${cy}" r="${d / 2}" fill="${color}" stroke="rgba(0,0,0,.45)" stroke-width="1"/>${icon}</g>`;
}
