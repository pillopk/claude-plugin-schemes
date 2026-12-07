// Pickers shared by every kind of scheme: the spreadsheet-like color palette, a color field for
// dialogs, and the icon browser (search, groups, grid) of the Bootstrap Icons.
import { bi, iconNames } from "./icons.js";
import { el, fill, toast } from "./util.js";
import { dashAttr, LINE_STYLE_NAMES, LINE_STYLES } from "./linestyle.js";

// ---------------------------------------------------------------- colors

/**
 * The fill palette of a spreadsheet: theme colors with their tints and shades, then standard colors.
 * One white scale and one blue (the spreadsheet has two of each): a red and a purple instead.
 */
export const THEME = ["#ffffff", "#000000", "#c0504d", "#44546a", "#4472c4", "#ed7d31", "#a5a5a5", "#ffc000", "#8064a2", "#70ad47"];
export const STANDARD = ["#c00000", "#ff0000", "#ffc000", "#ffff00", "#92d050", "#00b050", "#00b0f0", "#0070c0", "#002060", "#7030a0"];

const mix = (hex, to, t) => {
  const a = parseInt(hex.slice(1), 16);
  const ch = (shift) => Math.round(((a >> shift) & 255) * (1 - t) + to * t);
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
};

/** The five tints / shades under a theme color, as in the spreadsheet's palette. */
function shades(hex) {
  if (hex === "#ffffff") return [0.05, 0.15, 0.25, 0.35, 0.5].map((t) => mix(hex, 0, t));
  if (hex === "#000000") return [0.5, 0.35, 0.25, 0.15, 0.05].map((t) => mix(hex, 255, t));
  return [[255, 0.8], [255, 0.6], [255, 0.4], [0, 0.25], [0, 0.5]].map(([to, t]) => mix(hex, to, t));
}

/** The predefined colors (theme, tints and shades, standard): `sw(color, cls)` makes each button. */
export function paletteEl(sw) {
  return el("div", { class: "xl-palette" },
    el("div", { class: "pop-sub" }, "Theme colors"),
    el("div", { class: "xl-grid" }, THEME.map((c) => sw(c, "xl"))),
    el("div", { class: "xl-grid shades" }, [0, 1, 2, 3, 4].flatMap((row) => THEME.map((c) => sw(shades(c)[row], "xl")))),
    el("div", { class: "pop-sub" }, "Standard colors"),
    el("div", { class: "xl-grid" }, STANDARD.map((c) => sw(c, "xl"))));
}

/** Whether the predefined colors are shown, the same in the color panel and in the dialogs. */
export const paletteState = { open: false };

/**
 * A color field for a dialog: the system picker, the hex code, the colors already in the scheme and
 * the drop-down of predefined colors. `onChange(color)`; `get()` gives the color chosen.
 */
export function colorField({ color, used = [], onChange = () => {} }) {
  let current = color;
  const buttons = [];
  const mark = () => {
    for (const b of buttons) b.classList.toggle("on", b.dataset.c === current);
  };
  const set = (c) => {
    current = c;
    native.value = c;
    swatchBox.style.background = c;
    hexIn.value = c;
    mark();
    onChange(c);
  };
  const native = el("input", { type: "color", value: color });
  const swatchBox = el("label", { class: "native", style: `background:${color}`, title: "Pick any color" }, native);
  native.addEventListener("input", () => set(native.value));
  const hexIn = el("input", { type: "text", class: "hex", value: color, spellcheck: "false", maxlength: "7", "data-own-enter": "" });
  const readHex = () => {
    const v = hexIn.value.trim().replace(/^#?/, "#").toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(v)) set(v);
    else {
      hexIn.value = current;
      toast("Use #rrggbb", true);
    }
  };
  hexIn.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      readHex();
    }
  });
  hexIn.addEventListener("change", readHex);
  const sw = (c, cls = "sw") => {
    const b = el("button", { type: "button", class: `${cls}${c === current ? " on" : ""}`, style: `background:${c}`, title: c, "data-c": c, onclick: () => set(c) });
    buttons.push(b);
    return b;
  };
  const palette = paletteEl(sw);
  palette.hidden = !paletteState.open;
  const toggle = el("button", {
    type: "button", class: `btn xl-toggle${paletteState.open ? " on" : ""}`, title: "Predefined colors",
    onclick: () => {
      paletteState.open = !paletteState.open;
      palette.hidden = !paletteState.open;
      toggle.classList.toggle("on", paletteState.open);
    },
  }, bi("palette", 14), bi("caret-down-fill", 10));
  const root = el("div", { class: "cfield" },
    el("div", { class: "pop-row" }, swatchBox, hexIn, toggle),
    used.length ? [el("div", { class: "pop-sub" }, "In this scheme"), el("div", { class: "swatches" }, used.map((c) => sw(c)))] : null,
    palette);
  return { root, get: () => current, set };
}

// ---------------------------------------------------------------- icons

/** Groups of icons by name, for the chips of the icon browser. */
const ICON_GROUPS = [
  ["All", () => true],
  ["Arrows", /arrow|chevron|caret|^reply|^forward|^skip|^shift/],
  ["Numbers", /^\d|^123|percent|^hash|^plus|^dash|^x-|^slash/],
  ["Shapes", /^(circle|square|triangle|diamond|hexagon|octagon|pentagon|heart|star|record|app|bounding|border|grid|bricks|border)(-|$)/],
  ["People", /person|people|emoji|^hand-|^eye/],
  ["Places", /house|building|shop|hospital|bank|^door|signpost|^geo|^map|^pin|compass|flag|^shop|^bricks/],
  ["Objects", /key|lock|box|bag|cart|gift|tools|wrench|hammer|screwdriver|^bucket|^trash|^lamp|^lightbulb|^cup|^backpack|^briefcase|^umbrella|^magnet|^bandaid|^capsule|^gem/],
  ["Nature", /cloud|sun|moon|snow|tree|flower|droplet|fire|wind|lightning|water|tsunami|tornado|hurricane|rainbow|thermometer|^bug|feather|^egg/],
  ["Transport", /car-|^car$|bus|truck|train|bicycle|airplane|scooter|rocket|boat|fuel|ev-|taxi|sign-/],
  ["Signs", /exclamation|question|check|^x$|^x-|^info|^ban|^stop|^sign|^shield|^cone|^radioactive|^yin|^peace|^sign-/],
  ["Devices", /phone|laptop|display|^tv|printer|keyboard|mouse|cpu|router|camera|speaker|headphones|^pc|^usb|^battery|^plug|^power|^wifi|^controller|^joystick|^watch/],
  ["Files", /file|folder|journal|book|clipboard|^card|^archive|^envelope|^inbox/],
].map(([name, re]) => ({ name, test: typeof re === "function" ? re : (n) => re.test(n) }));

/** The icon browser's filter, kept when it closes and reopens (and across reloads). */
const iconFilter = (() => {
  try {
    const f = JSON.parse(localStorage.getItem("schemes.iconFilter") ?? "{}");
    return { group: typeof f.group === "string" ? f.group : "All", query: typeof f.query === "string" ? f.query : "" };
  } catch {
    return { group: "All", query: "" };
  }
})();
function saveIconFilter() {
  try {
    localStorage.setItem("schemes.iconFilter", JSON.stringify(iconFilter));
  } catch {
    // private mode: the filter is kept only until the page reloads
  }
}

/**
 * The icon browser: a search, the icons used in the scheme, groups and the grid of icons.
 * `onPick(name)`; `none` adds a "No icon" choice (onPick(null)). Returns { root, search }.
 */
export function iconBrowser({ selected, used = [], onPick, none = false, onEscape }) {
  const all = iconNames();
  const grid = el("div", { class: "icon-grid" });
  const groups = el("div", { class: "icon-groups" });
  // in the grid of all the icons, those already in the scheme have their own background (not in the
  // row "In this scheme": there they all are)
  const inScheme = new Set(used);
  const cell = (name, mark = true) => el("button", {
    type: "button", class: [name === selected ? "on" : "", mark && inScheme.has(name) ? "used" : ""].filter(Boolean).join(" "),
    title: mark && inScheme.has(name) ? `${name} · already in this scheme` : name, onclick: () => onPick(name),
  }, bi(name, 18));
  const search = el("input", { type: "text", value: iconFilter.query, placeholder: `Search ${all.length} icons (e.g. door, key, arrow)`, spellcheck: "false", autocomplete: "off", "data-own-enter": "", "data-own-escape": onEscape ? "" : undefined });
  let typed = search.value;
  const update = () => {
    iconFilter.query = search.value;
    saveIconFilter();
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const group = ICON_GROUPS.find((g) => g.name === iconFilter.group) ?? ICON_GROUPS[0];
    const hits = all.filter((n) => group.test(n) && words.every((w) => n.includes(w)));
    fill(groups, ICON_GROUPS.map((g) => el("button", {
      type: "button", class: `chip${g === group ? " on" : ""}`,
      onclick: () => {
        iconFilter.group = g.name;
        // a group other than All shows the whole group: the search is cleared
        if (g.name !== "All") {
          search.value = "";
          typed = "";
        }
        update();
        grid.scrollTop = 0;
      },
    }, g.name)), el("span", { class: "found" }, `${hits.length}${hits.length > 300 ? " · first 300" : ""}`));
    fill(grid, hits.length ? hits.slice(0, 300).map((n) => cell(n)) : [el("div", { class: "none" }, "No icon matches")]);
  };
  // the last search is kept, selected: typing replaces it
  search.addEventListener("focus", () => search.select());
  // starting to type searches all the icons (a group can still be picked afterwards)
  search.addEventListener("input", () => {
    if (!typed.trim() && search.value.trim()) iconFilter.group = "All";
    typed = search.value;
    update();
    grid.scrollTop = 0;
  });
  search.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") onEscape?.(e);
    if (e.key === "Enter") {
      e.preventDefault();
      const first = grid.querySelector("button");
      if (first) onPick(first.title);
    }
  });
  const clear = el("button", {
    type: "button", class: "btn clear", title: "Clear the search and show all the icons",
    onclick: () => {
      // empty search, group back to All
      search.value = "";
      typed = "";
      iconFilter.group = "All";
      update();
      grid.scrollTop = 0;
      search.focus();
    },
  }, bi("x-lg", 13));
  const noneBtn = none ? el("button", { type: "button", class: `btn no-icon${selected ? "" : " on"}`, title: "No icon", onclick: () => onPick(null) }, "No icon") : null;
  const root = el("div", { class: "icon-browser" },
    el("div", { class: "pop-row search-row" }, search, clear, noneBtn),
    used.length ? [el("div", { class: "pop-sub" }, "In this scheme"), el("div", { class: "icon-grid small" }, used.map((n) => cell(n, false)))] : null,
    groups, grid);
  update();
  return { root, search };
}

/**
 * The style of a line in a dialog: four buttons (solid and three dashes), each drawing its line.
 * value: "solid" or a dash (undefined = solid). Returns { root, get } (get: "solid" or the dash).
 */
export function lineStyleField(value) {
  const root = el("div", { class: "presets line-styles", role: "radiogroup" });
  let cur = LINE_STYLES.includes(value) ? value : "solid";
  const show = () => fill(root, LINE_STYLES.map((v) => {
    const b = el("button", {
      type: "button", class: v === cur ? "on" : "", title: LINE_STYLE_NAMES[v], "aria-label": LINE_STYLE_NAMES[v], role: "radio", "aria-checked": String(v === cur),
      onclick: () => {
        cur = v;
        show();
        root.dispatchEvent(new Event("change"));
      },
    });
    b.innerHTML = `<svg width="56" height="10" viewBox="0 0 56 10" aria-hidden="true"><line x1="2" y1="5" x2="54" y2="5" stroke="currentColor" stroke-width="2"${dashAttr(v, 2)}/></svg>`;
    return b;
  }));
  show();
  return { root, get: () => cur };
}
