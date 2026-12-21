// Small DOM helpers, the API client, toasts.

export const $ = (q, root = document) => root.querySelector(q);

/** el("div", {class, onclick, ...}, ...children) */
export function el(tag, attrs = {}, ...children) {
  const svg = attrs.svg;
  const e = svg ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "svg" || v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
    else if (k === "html") e.innerHTML = v;
    else if (k === "value" && "value" in e) e.value = v;
    else if (k === "checked") e.checked = !!v;
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

export function fill(parent, ...children) {
  parent.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return parent;
}

/**
 * The server's API. `api.tab` is the scheme shown (set by app.js): every request names it, so the
 * links of an example of the plugin are read from the examples folder, not from the project folder.
 */
export const api = {
  tab: null,
  headers(more = {}) {
    return api.tab ? { ...more, "x-schemes-tab": api.tab } : more;
  },
  async get(path) {
    const r = await fetch(path, { cache: "no-store", headers: api.headers() });
    return r.json();
  },
  async post(path, data) {
    const r = await fetch(path, { method: "POST", headers: api.headers({ "content-type": "application/json" }), body: JSON.stringify(data) });
    const body = await r.json().catch(() => ({}));
    return { status: r.status, ...body };
  },
};

let toastTimer;
export function toast(text, error = false) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.toggle("err", error);
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), error ? 4500 : 2200);
}

export const isMac = /Mac/.test(globalThis.navigator?.platform ?? ""); // no navigator in Node 20 (tests)
export const mod = (e) => (isMac ? e.metaKey : e.ctrlKey);

/** Is the keyboard focus in a field (keys must not reach the canvas shortcuts)? */
export function typing() {
  const a = document.activeElement;
  return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable);
}
