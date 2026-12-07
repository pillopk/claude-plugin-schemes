// The exported images of every kind of scheme: PNG (a canvas) or SVG, on a transparent, white or black
// background, without the grid. The renderers draw with the Canvas 2D calls they always used; for an
// SVG they draw on SvgContext, which records those calls as SVG elements (vector shapes, real text,
// the icons inlined as SVG), so one drawing code makes both formats.

export const FORMATS = ["png", "svg"];
export const BACKGROUNDS = ["transparent", "white", "black"];

/** The page color of a background: "white", "black", a "#rrggbb", or null (transparent). */
export function pageColor(background) {
  if (background === "white") return "#ffffff";
  if (background === "black") return "#000000";
  return typeof background === "string" && background.startsWith("#") ? background : null;
}

const luminance = (hex) => {
  const n = parseInt(hex.slice(1, 7), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

/**
 * A color drawn straight on the page (arrows, links, their labels, the grid scheme's rectangles and
 * lines), readable on it: on a white page the very light ones (the default light grey, white) turn dark
 * grey; on a black or transparent page every color stays as in the editor.
 */
export function inkOn(color, background) {
  if (pageColor(background) !== "#ffffff" || typeof color !== "string" || !/^#[0-9a-f]{6}/i.test(color)) return color;
  return luminance(color) > 0.72 ? "#4b555d" : color;
}

/** A Path2D that SvgContext can read back (its SVG path data). */
export function path2d(d) {
  const p = new Path2D(d);
  p.svgD = d;
  return p;
}

/** A 2D context only to measure texts, for the layout done before the image's size is known. */
export function measureContext() {
  return document.createElement("canvas").getContext("2d");
}

/**
 * The box [x0, y0, x1, y1] of an SVG path of absolute M, L, Q, C (and Z) commands, its curves at their
 * true extremes (not their control points); null for an empty path.
 */
export function pathBox(d) {
  const t = String(d).match(/[MLQCZ]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  let box = null;
  const add = (p) => {
    box = box ? [Math.min(box[0], p[0]), Math.min(box[1], p[1]), Math.max(box[2], p[0]), Math.max(box[3], p[1])] : [p[0], p[1], p[0], p[1]];
  };
  // the points of a Bézier curve (2 or 3 degrees) at the t where one coordinate stops and turns
  const at = (P, s) => [0, 1].map((ax) => P.length === 3
    ? (1 - s) ** 2 * P[0][ax] + 2 * (1 - s) * s * P[1][ax] + s * s * P[2][ax]
    : (1 - s) ** 3 * P[0][ax] + 3 * (1 - s) ** 2 * s * P[1][ax] + 3 * (1 - s) * s * s * P[2][ax] + s ** 3 * P[3][ax]);
  const turns = (P) => {
    for (const ax of [0, 1]) {
      const [p0, p1, p2, p3] = P.map((p) => p[ax]);
      let roots = [];
      if (P.length === 3) {
        const den = p0 - 2 * p1 + p2;
        if (den) roots = [(p0 - p1) / den];
      } else {
        const a = -p0 + 3 * p1 - 3 * p2 + p3;
        const b = 2 * (p0 - 2 * p1 + p2);
        const c = p1 - p0;
        if (Math.abs(a) < 1e-12) roots = b ? [-c / b] : [];
        else {
          const disc = b * b - 4 * a * c;
          if (disc >= 0) roots = [(-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a)];
        }
      }
      for (const s of roots) if (s > 0 && s < 1) add(at(P, s));
    }
  };
  let cmd = "M";
  let cur = [0, 0];
  let i = 0;
  const pt = () => [Number(t[i++]), Number(t[i++])];
  while (i < t.length) {
    if (/[A-Z]/.test(t[i])) cmd = t[i++];
    if (cmd === "Z") {
      cmd = "M";
      continue;
    }
    if (i + 1 >= t.length) break;
    if (cmd === "Q" || cmd === "C") {
      const P = [cur];
      for (let n = cmd === "Q" ? 2 : 3; n > 0; n--) P.push(pt());
      turns(P);
      cur = P[P.length - 1];
    } else cur = pt();
    add(cur);
  }
  return box;
}

/**
 * Bounds in cells ({x, y, w, h}) grown to hold every box of `boxes` ([x0, y0, x1, y1], `unit` px per cell,
 * cell 0 at 0 px): what is drawn outside the elements, like the links' curves and their texts.
 */
export function growBounds(b, boxes, unit) {
  let [x0, y0, x1, y1] = [b.x, b.y, b.x + b.w, b.y + b.h];
  for (const q of boxes) {
    if (!q || !q.every(Number.isFinite)) continue;
    x0 = Math.min(x0, Math.floor(q[0] / unit));
    y0 = Math.min(y0, Math.floor(q[1] / unit));
    x1 = Math.max(x1, Math.ceil(q[2] / unit));
    y1 = Math.max(y1, Math.ceil(q[3] / unit));
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** A box grown by `p` on every side. */
export const padBox = (q, p) => (q ? [q[0] - p, q[1] - p, q[2] + p, q[3] + p] : null);

/**
 * A blank image W×H to draw on: { ctx, done() }. done() gives { png, width, height } (a data URL) or
 * { svg, width, height } (the SVG text). background: "transparent" (default), "white", "black" or a color.
 */
export function newImage(W, H, { format = "png", background = "transparent" } = {}) {
  if (W > 16000 || H > 16000) throw new Error(`immagine troppo grande (${W}×${H} px): usa celle più piccole`);
  const page = pageColor(background);
  if (format === "svg") {
    const ctx = new SvgContext(W, H, page);
    return { ctx, done: () => ({ svg: ctx.toString(), width: W, height: H }) };
  }
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (page) {
    ctx.fillStyle = page;
    ctx.fillRect(0, 0, W, H);
  }
  return { ctx, done: () => ({ png: canvas.toDataURL("image/png"), width: W, height: H }) };
}

// ------------------------------------------------------------------ SVG

const num = (n) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};
const escXml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const ALIGN = { left: "start", start: "start", center: "middle", right: "end", end: "end" };
const BASELINE = { top: "text-before-edge", hanging: "hanging", middle: "central", bottom: "text-after-edge", ideographic: "ideographic" };

/** A canvas color as SVG paint: [color, opacity] ("#rrggbbaa" and rgba() split in two). */
function paintOf(c) {
  if (typeof c !== "string") return ["none", 1];
  const s = c.trim();
  let m = /^#([0-9a-f]{6})([0-9a-f]{2})$/i.exec(s);
  if (m) return [`#${m[1]}`, parseInt(m[2], 16) / 255];
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  if (m) return [`#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`, parseInt(m[4] + m[4], 16) / 255];
  m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i.exec(s);
  if (m) return [`rgb(${m[1]},${m[2]},${m[3]})`, Number(m[4])];
  if (s === "transparent") return ["none", 1];
  return [s, 1];
}

/**
 * The Canvas 2D calls the renderers use, recorded as SVG. Paths are kept in page coordinates (each
 * point transformed when it is added, as a canvas does); texts, images and Path2D shapes carry the
 * transform as an attribute.
 */
class SvgContext {
  constructor(W, H, page) {
    this.W = W;
    this.H = H;
    this.page = page;
    this.out = [];
    this.defs = [];
    this.ids = 0;
    this.stack = [];
    this.path = [];
    this.at = null; // the current point (page coordinates), for arcs joined to the path
    this.s = {
      fillStyle: "#000000", strokeStyle: "#000000", lineWidth: 1, font: "10px sans-serif", textAlign: "start", textBaseline: "alphabetic",
      globalAlpha: 1, lineJoin: "miter", lineCap: "butt", shadowBlur: 0, shadowColor: "transparent", miterLimit: 10, lineDashOffset: 0,
      dash: [], m: [1, 0, 0, 1, 0, 0], clip: null,
    };
    this.measurer = document.createElement("canvas").getContext("2d");
    this.canvas = { width: W, height: H };
  }

  // state
  save() {
    this.stack.push({ ...this.s, dash: [...this.s.dash], m: [...this.s.m] });
  }
  restore() {
    if (this.stack.length) this.s = this.stack.pop();
  }
  setLineDash(d) {
    this.s.dash = Array.isArray(d) ? d.filter((x) => Number.isFinite(x) && x >= 0) : [];
  }
  getLineDash() {
    return [...this.s.dash];
  }

  // transforms
  transform(a, b, c, d, e, f) {
    this.s.m = mul(this.s.m, [a, b, c, d, e, f]);
  }
  setTransform(a, b, c, d, e, f) {
    this.s.m = typeof a === "object" && a ? [a.a, a.b, a.c, a.d, a.e, a.f] : [a, b, c, d, e, f];
  }
  resetTransform() {
    this.s.m = [1, 0, 0, 1, 0, 0];
  }
  translate(x, y) {
    this.transform(1, 0, 0, 1, x, y);
  }
  scale(x, y) {
    this.transform(x, 0, 0, y, 0, 0);
  }
  rotate(a) {
    this.transform(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0);
  }
  pt(x, y) {
    const m = this.s.m;
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }
  /** How much the current transform enlarges a length (line widths, dashes). */
  get k() {
    const m = this.s.m;
    return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  }

  // paths (page coordinates)
  beginPath() {
    this.path = [];
    this.at = null;
  }
  moveTo(x, y) {
    const [a, b] = this.pt(x, y);
    this.path.push(`M${num(a)} ${num(b)}`);
    this.at = [a, b];
  }
  lineTo(x, y) {
    if (!this.at) return this.moveTo(x, y);
    const [a, b] = this.pt(x, y);
    this.path.push(`L${num(a)} ${num(b)}`);
    this.at = [a, b];
  }
  bezierCurveTo(x1, y1, x2, y2, x, y) {
    if (!this.at) this.moveTo(x1, y1);
    const p = [this.pt(x1, y1), this.pt(x2, y2), this.pt(x, y)];
    this.path.push(`C${p.map(([a, b]) => `${num(a)} ${num(b)}`).join(" ")}`);
    this.at = p[2];
  }
  quadraticCurveTo(x1, y1, x, y) {
    if (!this.at) this.moveTo(x1, y1);
    const p = [this.pt(x1, y1), this.pt(x, y)];
    this.path.push(`Q${p.map(([a, b]) => `${num(a)} ${num(b)}`).join(" ")}`);
    this.at = p[1];
  }
  closePath() {
    if (this.path.length) this.path.push("Z");
  }
  rect(x, y, w, h) {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
    this.moveTo(x, y);
  }
  /** An arc as Bézier pieces of at most 90° (so it follows any transform). */
  arc(cx, cy, r, a0, a1, ccw = false) {
    const TAU = Math.PI * 2;
    let sweep = a1 - a0;
    if (!ccw) sweep = sweep >= TAU ? TAU : ((sweep % TAU) + TAU) % TAU;
    else sweep = -sweep >= TAU ? -TAU : -((((-sweep) % TAU) + TAU) % TAU);
    const start = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)];
    if (this.at) this.lineTo(...start);
    else this.moveTo(...start);
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
    const d = sweep / n;
    const k = (4 / 3) * Math.tan(d / 4);
    for (let i = 0; i < n; i++) {
      const t0 = a0 + i * d;
      const t1 = t0 + d;
      const p0 = [cx + r * Math.cos(t0), cy + r * Math.sin(t0)];
      const p3 = [cx + r * Math.cos(t1), cy + r * Math.sin(t1)];
      this.bezierCurveTo(p0[0] - k * r * Math.sin(t0), p0[1] + k * r * Math.cos(t0), p3[0] + k * r * Math.sin(t1), p3[1] - k * r * Math.cos(t1), p3[0], p3[1]);
    }
  }
  roundRect(x, y, w, h, radii = 0) {
    const list = Array.isArray(radii) ? radii : [radii];
    const R = (v) => Math.max(0, Math.min(Number(typeof v === "object" ? v?.x : v) || 0, Math.abs(w) / 2, Math.abs(h) / 2));
    // 1 value: all; 2: tl+br, tr+bl; 3: tl, tr+bl, br; 4: tl, tr, br, bl
    const [tl, tr, br, bl] = list.length >= 4 ? list.slice(0, 4).map(R) : list.length === 3 ? [R(list[0]), R(list[1]), R(list[2]), R(list[1])] : list.length === 2 ? [R(list[0]), R(list[1]), R(list[0]), R(list[1])] : [R(list[0]), R(list[0]), R(list[0]), R(list[0])];
    const H = Math.PI / 2;
    this.moveTo(x + tl, y);
    this.lineTo(x + w - tr, y);
    if (tr) this.arc(x + w - tr, y + tr, tr, -H, 0);
    this.lineTo(x + w, y + h - br);
    if (br) this.arc(x + w - br, y + h - br, br, 0, H);
    this.lineTo(x + bl, y + h);
    if (bl) this.arc(x + bl, y + h - bl, bl, H, Math.PI);
    this.lineTo(x, y + tl);
    if (tl) this.arc(x + tl, y + tl, tl, Math.PI, Math.PI * 1.5);
    this.closePath();
    this.moveTo(x, y);
  }

  // painting
  /** The attribute every element shares: the opacity. */
  common() {
    return this.s.globalAlpha < 1 ? ` opacity="${num(this.s.globalAlpha)}"` : "";
  }
  /**
   * An element, with the current clip. The clip goes on a <g> around it: on an element with a
   * transform, SVG would read the clip path (page coordinates) in the transformed space.
   */
  emit(el) {
    this.out.push({ el, clip: this.s.clip });
  }
  fillAttrs() {
    const f = this.s.fillStyle;
    if (f && typeof f === "object" && f.svgPattern) return ` fill="url(#${this.patternId(f)})"`;
    const [c, o] = paintOf(f);
    return ` fill="${escXml(c)}"${o < 1 ? ` fill-opacity="${num(o)}"` : ""}`;
  }
  strokeAttrs(k) {
    const [c, o] = paintOf(this.s.strokeStyle);
    let a = ` fill="none" stroke="${escXml(c)}"${o < 1 ? ` stroke-opacity="${num(o)}"` : ""} stroke-width="${num(this.s.lineWidth * k)}"`;
    if (this.s.lineJoin !== "miter") a += ` stroke-linejoin="${this.s.lineJoin}"`;
    if (this.s.lineCap !== "butt") a += ` stroke-linecap="${this.s.lineCap}"`;
    if (this.s.dash.length) a += ` stroke-dasharray="${this.s.dash.map((x) => num(x * k)).join(" ")}"`;
    return a;
  }
  /** The element of a path: our own path (page coordinates), or a Path2D (user coordinates + transform). */
  pathEl(p, rule, attrs, userSpace) {
    const rr = rule === "evenodd" ? ` fill-rule="evenodd"` : "";
    if (p && p.svgD !== undefined) {
      const m = this.s.m;
      return `<path d="${escXml(p.svgD)}" transform="matrix(${m.map(num).join(" ")})"${rr}${userSpace}${this.common()}/>`;
    }
    const d = this.path.join("");
    if (!d) return "";
    return `<path d="${d}"${rr}${attrs}${this.common()}/>`;
  }
  fill(a, b) {
    const p = a && typeof a === "object" ? a : null;
    const rule = p ? b : a;
    const fa = this.fillAttrs();
    const el = this.pathEl(p, rule, fa, fa);
    if (el) this.emit(el);
  }
  stroke(p) {
    const el = p && typeof p === "object" ? this.pathEl(p, null, "", this.strokeAttrs(1)) : this.pathEl(null, null, this.strokeAttrs(this.k), "");
    if (el) this.emit(el);
  }
  clip(a, b) {
    const p = a && typeof a === "object" ? a : null;
    const rule = (p ? b : a) === "evenodd" ? "evenodd" : "nonzero";
    const id = `c${++this.ids}`;
    const inner = p?.svgD !== undefined ? `<path d="${escXml(p.svgD)}" transform="matrix(${this.s.m.map(num).join(" ")})" clip-rule="${rule}"/>` : `<path d="${this.path.join("")}" clip-rule="${rule}"/>`;
    this.defs.push(`<clipPath id="${id}"${this.s.clip ? ` clip-path="url(#${this.s.clip})"` : ""}>${inner}</clipPath>`);
    this.s.clip = id;
  }
  rectPath(x, y, w, h) {
    const keep = [this.path, this.at];
    this.beginPath();
    this.rect(x, y, w, h);
    const d = this.path.join("");
    [this.path, this.at] = keep;
    return d;
  }
  fillRect(x, y, w, h) {
    this.emit(`<path d="${this.rectPath(x, y, w, h)}"${this.fillAttrs()}${this.common()}/>`);
  }
  strokeRect(x, y, w, h) {
    this.emit(`<path d="${this.rectPath(x, y, w, h)}"${this.strokeAttrs(this.k)}${this.common()}/>`);
  }
  clearRect() {}

  // text
  measureText(t) {
    this.measurer.font = this.s.font;
    this.measurer.textBaseline = this.s.textBaseline;
    return this.measurer.measureText(t);
  }
  textEl(t, x, y, paint) {
    const m = this.s.m;
    const anchor = ALIGN[this.s.textAlign] ?? "start";
    // SVG's dominant-baseline does not sit where the canvas puts textBaseline: the text goes on its
    // alphabetic baseline, measured by the canvas (the attribute only where the browser cannot say)
    this.measurer.font = this.s.font;
    this.measurer.textBaseline = this.s.textBaseline;
    const shift = this.measurer.measureText(t).alphabeticBaseline;
    const base = Number.isFinite(shift) ? null : BASELINE[this.s.textBaseline];
    if (Number.isFinite(shift)) y -= shift;
    return `<text x="${num(x)}" y="${num(y)}" transform="matrix(${m.map(num).join(" ")})" style="font:${escXml(this.s.font)};white-space:pre"${anchor !== "start" ? ` text-anchor="${anchor}"` : ""}${base ? ` dominant-baseline="${base}"` : ""}${paint}${this.common()}>${escXml(t)}</text>`;
  }
  fillText(t, x, y) {
    this.emit(this.textEl(t, x, y, this.fillAttrs()));
  }
  strokeText(t, x, y) {
    this.emit(this.textEl(t, x, y, this.strokeAttrs(1)));
  }

  // images
  drawImage(img, ...a) {
    let [x, y, w, h] = a.length >= 8 ? a.slice(4, 8) : a;
    w ??= img.width;
    h ??= img.height;
    const m = this.s.m;
    const src = img.src ?? (typeof img.toDataURL === "function" ? img.toDataURL("image/png") : "");
    const tf = `transform="matrix(${m.map(num).join(" ")})"`;
    // an icon (an SVG data URL) goes in as vector shapes
    if (src.startsWith("data:image/svg+xml")) {
      const text = decodeURIComponent(src.slice(src.indexOf(",") + 1));
      const doc = new DOMParser().parseFromString(text, "image/svg+xml");
      const root = doc.documentElement;
      if (root?.nodeName === "svg") {
        root.setAttribute("x", num(x));
        root.setAttribute("y", num(y));
        root.setAttribute("width", num(w));
        root.setAttribute("height", num(h));
        root.removeAttribute("xmlns");
        return this.emit(`<g ${tf}${this.common()}>${new XMLSerializer().serializeToString(root).replace(/ xmlns="[^"]*"/, "")}</g>`);
      }
    }
    if (src) this.emit(`<image href="${escXml(src)}" x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" ${tf}${this.common()}/>`);
  }
  createPattern(image) {
    return { svgPattern: true, image };
  }
  patternId(p) {
    const id = `p${++this.ids}`;
    const src = p.image.src ?? p.image.toDataURL("image/png");
    const m = this.s.m;
    this.defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${p.image.width}" height="${p.image.height}" patternTransform="matrix(${m.map(num).join(" ")})"><image href="${escXml(src)}" width="${p.image.width}" height="${p.image.height}"/></pattern>`);
    return id;
  }

  toString() {
    const bg = this.page ? `<rect width="${this.W}" height="${this.H}" fill="${this.page}"/>` : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.W}" height="${this.H}" viewBox="0 0 ${this.W} ${this.H}">` +
      `${this.defs.length ? `<defs>${this.defs.join("")}</defs>` : ""}${bg}${this.body()}</svg>`;
  }
  /** The elements, those in a row with the same clip in one <g>. */
  body() {
    let out = "";
    for (let i = 0; i < this.out.length; ) {
      const clip = this.out[i].clip;
      let run = "";
      for (; i < this.out.length && this.out[i].clip === clip; i++) run += this.out[i].el;
      out += clip ? `<g clip-path="url(#${clip})">${run}</g>` : run;
    }
    return out;
  }
}

// the state as properties, as on a canvas context
for (const k of ["fillStyle", "strokeStyle", "lineWidth", "font", "textAlign", "textBaseline", "globalAlpha", "lineJoin", "lineCap", "shadowBlur", "shadowColor", "miterLimit", "lineDashOffset"]) {
  Object.defineProperty(SvgContext.prototype, k, {
    get() {
      return this.s[k];
    },
    set(v) {
      this.s[k] = v;
    },
  });
}
