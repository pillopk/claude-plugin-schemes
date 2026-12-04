// Bootstrap Icons (MIT, vendor/bootstrap-icons.svg): read once from the sprite, used inline in
// the interface and as images on the canvas (any color).
let symbols = null;
let loading = null;

export function loadIcons() {
  loading ??= fetch("vendor/bootstrap-icons.svg")
    .then((r) => r.text())
    .then((text) => {
      const doc = new DOMParser().parseFromString(text, "image/svg+xml");
      symbols = new Map();
      for (const s of doc.querySelectorAll("symbol")) symbols.set(s.id, { vb: s.getAttribute("viewBox") || "0 0 16 16", inner: s.innerHTML });
      return symbols;
    });
  return loading;
}

export const iconNames = () => (symbols ? [...symbols.keys()] : []);
export const hasIcon = (name) => !!symbols?.has(name);

/** The markup of an icon, colored with currentColor. */
export function biMarkup(name, size = 16) {
  const s = symbols?.get(name);
  if (!s) return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true"></svg>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${s.vb}" fill="currentColor" aria-hidden="true">${s.inner}</svg>`;
}

/**
 * A CSS cursor drawn with an icon: white with a dark outline so it reads on any color.
 * (hx, hy) is the hot spot in px of the 24 px image; `fallback` is used until the icons load.
 */
export function iconCursor(name, hx, hy, fallback = "default") {
  const s = symbols?.get(name);
  if (!s) return fallback;
  const shadow = [[-0.7, 0], [0.7, 0], [0, -0.7], [0, 0.7]].map(([x, y]) => `<g fill="#000" transform="translate(${x} ${y})">${s.inner}</g>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="-1 -1 18 18">${shadow}<g fill="#fff">${s.inner}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hx} ${hy}, ${fallback}`;
}

/** An icon as an inline element. */
export function bi(name, size = 16, cls = "bi") {
  const span = document.createElement("span");
  span.className = cls;
  span.innerHTML = biMarkup(name, size);
  return span;
}

const images = new Map();
let onLoaded = () => {};
export function onIconLoaded(fn) {
  onLoaded = fn;
}

/** The icon as an image for the canvas (null until it is decoded; then onIconLoaded's callback runs). */
export function iconImage(name, color) {
  const k = `${name}|${color}`;
  let e = images.get(k);
  if (!e) {
    const s = symbols?.get(name);
    if (!s) return null;
    const img = new Image();
    e = { img, ok: false };
    images.set(k, e);
    img.onload = () => {
      e.ok = true;
      onLoaded();
    };
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="${s.vb}" fill="${color}">${s.inner}</svg>`;
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
  return e.ok ? e.img : null;
}

/** Waits until these icons (in these colors) are decoded, for an image drawn at once. */
export async function iconsReady(pairs) {
  await loadIcons();
  await Promise.all(pairs.map(([name, color]) => {
    iconImage(name, color);
    const e = images.get(`${name}|${color}`);
    if (!e || e.ok) return null;
    return e.img.decode().then(() => { e.ok = true; }).catch(() => {});
  }));
}
