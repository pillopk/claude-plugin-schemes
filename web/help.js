// The Docs tab: the guide to the editor's interface, in the page only (the server does not know it,
// The AI chat does not see it, it is not saved). A home page with the common parts and one page per scheme
// type (`web/help/<id>.html`, listed in `help/pages.js`), with a column of links on the right. While it
// is shown it covers the canvas and the right column, which stay laid out underneath.
import { biMarkup, loadIcons } from "./icons.js";
import { HOME, PAGES, pageOf } from "./help/pages.js";
import { $, el, fill } from "./util.js";

export const help = { open: false, shown: false, page: HOME };

let changed = () => {};
let openExample = () => {};
const cache = new Map();

/**
 * `onChange` runs after the tab opens, closes, shows or hides (the top bar draws it again);
 * `onExample(name)` opens one of the plugin's examples (the Open buttons of the Examples page).
 */
export function initHelp({ onChange, onExample }) {
  changed = onChange;
  if (onExample) openExample = onExample;
}

/** Opens the tab (if closed) and selects it, on its current page. */
export function openHelp(page = help.page) {
  help.open = true;
  help.shown = true;
  return showPage(page);
}

/** Another tab takes the stage: the Docs tab stays open, not selected. */
export function hideHelp() {
  if (!help.shown) return;
  help.shown = false;
  $("#help").hidden = true;
  changed();
}

export function closeHelp() {
  help.open = false;
  help.shown = false;
  $("#help").hidden = true;
  changed();
}

/** The tab in the top bar, first, before the schemes. */
export function helpTab() {
  return el("div", {
    class: `tab help-tab${help.shown ? " active" : ""}`, role: "tab", title: "The guide to the editor's interface",
    onclick: () => openHelp(),
    onauxclick: (e) => { if (e.button === 1) closeHelp(); },
  },
  el("span", { class: "bi", html: biMarkup("book", 13) }),
  "Docs",
  el("button", { class: "x", title: "Close the guide (the Docs button opens it again)", onclick: (e) => { e.stopPropagation(); closeHelp(); } }, "×"));
}

async function showPage(id) {
  const page = pageOf(id) ?? pageOf(HOME);
  help.page = page.id;
  await loadIcons(); // the tab's and the links' icons
  if (!help.shown) return; // a scheme was chosen meanwhile
  const view = $("#help");
  view.hidden = false;
  changed();
  renderNav();
  const article = $("#help-page");
  let html = cache.get(page.id);
  if (html === undefined) {
    try {
      const r = await fetch(`help/${page.id}.html`);
      html = r.ok ? await r.text() : null;
    } catch {
      html = null;
    }
    if (html !== null) cache.set(page.id, html);
  }
  if (help.page !== page.id) return; // another page was asked for meanwhile
  article.innerHTML = html ?? `<h1>${page.title}</h1><p>This page can't be read: is the Schemes server running?</p>`;
  article.scrollTop = 0;
  for (const i of article.querySelectorAll("[data-bi]")) i.innerHTML = biMarkup(i.dataset.bi, Number(i.dataset.size) || 14);
}

/** The links on the right: Home and Examples (but the page shown), a line, then every scheme but the one shown. */
function renderNav() {
  const link = (p, cls = "") => el("a", {
    href: `#${p.id}`, class: cls,
    onclick: (e) => { e.preventDefault(); showPage(p.id); },
  }, el("span", { class: "bi", html: biMarkup(p.icon, 15) }), p.title);
  const top = PAGES.filter((p) => !p.type && p.id !== help.page);
  fill($("#help-nav"),
    el("div", { class: "help-nav-title" }, "Guide"),
    top.map((p, i) => link(p, i === top.length - 1 ? "home" : "")),
    PAGES.filter((p) => p.type && p.id !== help.page).map((p) => link(p)));
}

// a link inside a page to another page; an Open button of the Examples page
document.addEventListener("click", (e) => {
  const ex = e.target.closest?.("#help-page [data-example]");
  if (ex) return openExample(ex.dataset.example);
  const a = e.target.closest?.("#help-page [data-help]");
  if (!a) return;
  e.preventDefault();
  showPage(a.dataset.help);
});
