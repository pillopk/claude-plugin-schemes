// The "interface" scheme: the layout of a screen, split into columns and rows, with regions over
// groups of cells; each region is split again into its own columns and rows, and holds regions in
// turn. Shared by the editor (browser) and the server (MCP edits, text description): no DOM.
//
// schema = {
//   description: "",
//   ratio: the screen: "9:16" (1080×1920), "16:9" (1920×1080, the default), "4:3" (1280×960), "1:1" (1280×1280)
//          (the old phone screens "mobile" and "mobile-landscape" are read as "9:16" and "16:9")
//   fixed: null,                              true: a finished screen (a window form, "fixed"); false: a page
//                                             that scrolls (a web site, "flow"); null: not chosen yet (the editor asks)
//   columns: [{ id: "col-1", unit: "%" | "px", size }],   left to right
//   rows:    [{ id: "row-1", unit: "%" | "px", size, section? }],   top to bottom (section: { file }, a flow
//            page's screen row holding another interface scheme: see "section rows")
//   regions: [region]
//   contents: [content]
//   styles: [{ id: "style-1", name, kind: "text", size, align, valign }]
// }
// region = { id: "region-1", name, color, cells: { cols: [fromId, toId], rows: [fromId, toId] }, margin, padding,
//            position: "flow" | "absolute", rect?: { x, y, w, h }, columns, rows, regions, contents,
//            repeat?: { by: "count" | "height", count, height }, body?: { pages: [{ label, file, preview? }] } }
// A region with `body` is a body container: it holds no contents of its own but pages, other
// interface schemes of the project folder (file), each with a label; the one with `preview` is drawn
// inside it (the editor reads it; it can't be changed there).
// A region with `repeat` is a repeater: always flow, its content is split vertically into items, all
// the same: `count` of them (by: "count"), or as many items `height` px tall as fit, the last one cut
// (by: "height"). Its columns, rows, regions and contents are those of the first item; the others
// are copies of it.
// content = { id: "media-1" | "text-1" | "form-1", kind: "media" | "text" | "form", name, cells: { cols, rows }, margin, media?: "image" | "video",
//             text?, size?, unit?: "rem" | "px", align?: "left" | "center" | "right" | "justify", valign?: "top" | "middle" | "bottom", style? }
// A form (kind "form") has color, columns (how many fields side by side), gapX / gapY (px between the
// fields), label ("top" | "left": where a field's label is), source ("local": its fields are in the
// scheme; "linked": they come from an entity of a relational scheme) and fields: [{ label, text, type }],
// type "text" | "number" | "datetime" | "dropdown" (a box with the text, and an icon on the right).
// A linked form has `link`: { file (the relational scheme, from the project folder), entity (its id),
// fields: [{ label, text, type, prop, hidden? }] } — the fields taken from the entity's properties
// (kept in the file; the editor takes them again from the scheme when it opens it, or on Refresh),
// each one shown or not (hidden). Its own `fields` stay for when it is local again.
// A style is a named set of a kind of content's properties (for a text: size and alignment). A content
// with `style` stays linked to it: it has the style's values, and a change of them (in any of its
// contents, or in the style) changes the style and every content linked to it.
// The contents of a frame (the screen or a region) sit on its cells like a flow region: they take the
// whole group of cells less their margin (no padding). A media is a placeholder for now (an image or
// a video: only its icon tells); a text has
// what it says (`text`, shown on the canvas), its size in px and how it is aligned; `name` is its name
// in the legend.
//
// A "frame" is the screen or a region: something split into columns and rows, with regions on its
// cells. A region covers the cells of its parent frame from the column cells.cols[0] to cells.cols[1]
// and from the row cells.rows[0] to cells.rows[1], both included. It is drawn inside that group less
// its margin (px); inside its border, less its padding (px), is its content: the frame of its own
// columns, rows and regions.
// A region "absolute" is not on cells: its border is `rect`, in px from the top left corner of its
// parent's content, and it always stays inside it (moved, then shrunk, when the parent gets smaller);
// its margin does not count. It keeps `cells`, the ones it goes back to when it is "flow" again.
// A size in "%" is a share of the whole width (columns) or height (rows) of its frame; in "px" it is
// fixed. The sizes of a list always fill the frame: when the frame changes (another ratio, a column
// of the parent resized…), the sizes in pixels stay and those in percent share what is left.
// Ids (col-N, row-N, region-N) are unique in the whole scheme.
// A "flow" page (fixed: false) is as tall as its rows: the rows of the screen are all in px, each one
// keeps its height (no other one takes the difference), and the page grows or shrinks with them; the
// screen (the ratio) is the part of it seen at once. Its columns, and the regions inside, are as in a
// fixed screen.

export const TYPE = "interface";
export const TITLE = "Wireframe";
/** The start of the names of new ones: wireframe-1, wireframe-2… */
export const NAME = "wireframe";
/** No heights measured by the editor. */
export const MEASURED = [];

/** The screens, in the order of the toolbar: name → [width, height] in px. */
export const RATIOS = { "9:16": [1080, 1920], "16:9": [1920, 1080], "4:3": [1280, 960], "1:1": [1280, 1280] };
export const RATIO_NAMES = Object.keys(RATIOS);
/** The phone screens of older files, and the screen they become. */
const OLD_RATIOS = { mobile: "9:16", "mobile-landscape": "16:9" };

/** "16/9", " 16:9 ", "mobile"… → the name of a screen. Throws a readable error. */
function ratioName(v) {
  const r = String(v ?? "").replace("/", ":").replace(/\s/g, "").toLowerCase();
  const name = OLD_RATIOS[r] ?? r;
  if (!RATIOS[name]) throw new Error(`rapporto non valido: ${v} (${RATIO_NAMES.join(", ")})`);
  return name;
}
/**
 * The widths of a flow page (a web site), in the order of the toolbar: the max-widths of Bootstrap 5's
 * container, a phone (Xs) and a full HD screen (HD, the default). `fold`: the height of the part of the
 * page seen at once.
 */
export const WIDTHS = {
  xs: { label: "Xs", px: 375, fold: 812, tip: "a phone; in Bootstrap, under 576 px the container takes the whole width" },
  sm: { label: "Sm", px: 540, fold: 1080, tip: "Bootstrap's container from 576 px" },
  md: { label: "Md", px: 720, fold: 1080, tip: "Bootstrap's container from 768 px" },
  lg: { label: "Lg", px: 960, fold: 1080, tip: "Bootstrap's container from 992 px" },
  xl: { label: "Xl", px: 1140, fold: 1080, tip: "Bootstrap's container from 1200 px" },
  xxl: { label: "XXL", px: 1320, fold: 1080, tip: "Bootstrap's container from 1400 px" },
  hd: { label: "HD", px: 1920, fold: 1080, tip: "full HD: the whole width of a 1920×1080 screen" },
};
export const WIDTH_NAMES = Object.keys(WIDTHS);
/** A flow page without a width: HD. */
export const DEFAULT_WIDTH = "hd";

/** "Md", " md "… → the name of a width. Throws a readable error. */
function widthName(v) {
  const w = String(v ?? "").trim().toLowerCase();
  if (!WIDTHS[w]) throw new Error(`larghezza non valida: ${v} (${WIDTH_NAMES.join(", ")})`);
  return w;
}

/** The width of a flow page: { label, px, fold, tip }. */
export const widthOf = (s) => WIDTHS[s.width] ?? WIDTHS[DEFAULT_WIDTH];

/** 1rem in px, on every screen. */
export const REM_BASE = 16;
export const AXES = ["columns", "rows"];
/** The smallest column or row, in px of the screen. */
export const MIN_PX = 8;
/** How deep regions can go inside regions. */
export const MAX_DEPTH = 12;
const PREFIX = { columns: "col", rows: "row" };
const SPAN = { columns: "cols", rows: "rows" }; // the key of a region's cells on an axis of its parent
const EPS = 0.5; // px: below this a list "fills" its frame (rounding)

/** The colors of new regions, in turn (the first one not used yet). */
export const REGION_COLORS = ["#4c9aff", "#2ecc71", "#f39c12", "#e74c3c", "#9b59b6", "#1abc9c", "#e67e22", "#ff6b9a"];
/** The largest margin or padding, in px. */
export const MAX_SPACE = 2000;
/** A new repeater: three items. The range of the count and of an item's height. */
export const REPEAT = { by: "count", count: 3, height: 120 };
export const REPEAT_COUNT = [1, 200];

/** The step of an absolute region's position and size, in px (the editor; Shift: 1 px). */
export const STEP = 8;

export function empty() {
  return { description: "", ratio: "16:9", fixed: null, columns: [{ id: "col-1", unit: "%", size: 100 }], rows: [{ id: "row-1", unit: "%", size: 100 }], regions: [], contents: [], styles: [] };
}

/** The properties a style holds, by kind of content. */
export const STYLE_PROPS = { text: ["size", "unit", "align", "valign"] };

/** The kinds of content: the prefix of their ids, the names for people. */
export const CONTENT_KINDS = ["media", "text", "form"];
export const CONTENT_NAMES = { media: "Media", text: "Text", form: "Form" };
/** A form: the kinds of field, where a label goes, where its fields come from, its defaults. */
export const FIELD_TYPES = ["text", "number", "datetime", "dropdown"];
export const FIELD_NAMES = { text: "Text", number: "Number", datetime: "Datetime", dropdown: "Dropdown" };
export const FORM_LABELS = ["top", "left"];
export const FORM_SOURCES = ["local", "linked"];
export const FORM = { color: "#4c9aff", columns: 1, gapX: 16, gapY: 16, label: "top", source: "local" };
export const FORM_COLUMNS = [1, 12];
/** The fields of a new form: two texts, a date and a dropdown, filled in. */
export const FORM_FIELDS = [
  { label: "First name", text: "Mario", type: "text" },
  { label: "Last name", text: "Rossi", type: "text" },
  { label: "Birth date", text: "01/01/1990", type: "datetime" },
  { label: "Country", text: "Italy", type: "dropdown" },
];
/** How a form is drawn, in px of the screen: its padding, a field's label and box, the font. */
export const FORM_PAD = 16;
export const FIELD_H = 40;
export const LABEL_H = 20;
export const LABEL_GAP = 4;
export const FIELD_FONT = 14;
/** What a media stands for (only shown by its icon, for now). */
export const MEDIA_TYPES = ["image", "video"];

/** The kind of a content from a file or an op: "image" (the first files) is a media. */
function kindOf(k) {
  return k === "image" ? "media" : k;
}
export const ALIGNS = ["left", "center", "right", "justify"];
export const VALIGNS = ["top", "middle", "bottom"];
/** A text's size in px (of the screen): the default and the range. */
export const TEXT_SIZE = 16;
export const TEXT_SIZES = [6, 400];
/** A text's size in rem: the default (a new text: 1rem) and the range. */
export const TEXT_REM = 1;
export const TEXT_REMS = [0.25, 25];
export const TEXT_UNITS = ["rem", "px"];

/** 1rem in px: 16 on every screen. */
export function remBase() {
  return REM_BASE;
}

/** A text's (or a style's) size in px: in rem, times 16. */
export function textPx(s, t) {
  return t.unit === "rem" ? t.size * remBase(s) : t.size;
}

/** How a text's size reads: "1.5rem" or "24px". */
export function textSizeText(t) {
  return t.unit === "rem" ? `${+t.size.toFixed(3)}rem` : `${t.size}px`;
}


/** What sits on the cells of a node and follows them: its flow and absolute regions, its contents. */
function placed(node) {
  return [...(node.regions ?? []), ...(node.contents ?? [])];
}

export function hex(v) {
  if (typeof v !== "string") return undefined;
  let c = v.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(c)) c = `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  return /^#[0-9a-f]{6}$/.test(c) ? c : undefined;
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v, max = 2000) => (typeof v === "string" ? v.slice(0, max) : "");
const round2 = (v) => Math.round(v * 100) / 100;

/**
 * The size of the screen in px: [width, height]. A flow page: its width (`width`), and the part of it
 * seen at once; otherwise its ratio's screen. `viewport` (never in a file: the editor sets it on a
 * copy) lays the scheme out in another space: a page previewed inside a body container.
 */
export function screenSize(s) {
  if (Array.isArray(s.viewport)) return s.viewport;
  if (isFlow(s)) {
    const w = widthOf(s);
    return [w.px, w.fold];
  }
  return RATIOS[s.ratio] ?? RATIOS["16:9"];
}

/** A body container's pages: [{ label, file, preview? }], at most one with preview. */
function pagesOf(list) {
  if (!Array.isArray(list)) throw new Error("pages deve essere una lista di { label, file }");
  if (list.length > 100) throw new Error("troppe pagine (massimo 100)");
  let shown = false;
  return list.map((v, i) => {
    const o = isObj(v) ? v : { file: String(v ?? "") };
    const page = { label: text(String(o.label ?? ""), 200).trim() || pageLabel(i + 1), file: text(String(o.file ?? ""), 1000).trim() };
    if (!page.file) throw new Error("ogni pagina vuole il suo file");
    if (o.preview === true && !shown) {
      page.preview = true;
      shown = true;
    }
    return page;
  });
}

/** The label of a new page: Page-01, Page-02… */
export const pageLabel = (n) => `Page-${String(n).padStart(2, "0")}`;

/** Is the frame (the screen, or a region by id) a body container? It takes no contents nor regions. */
export function isBody(s, frame) {
  return !!(frame && findRegion(s, frame)?.body);
}

/** The page of a body container drawn in it, or null. */
export const previewPage = (r) => r?.body?.pages.find((p) => p.preview) ?? null;

/** A page that scrolls (flow): its rows are in px and it is as tall as they are. */
export const isFlow = (s) => s.fixed === false;

/** A new row of a flow page: its height in px. */
export const FLOW_ROW = 240;

/** The size of the page in px: the screen; a flow page is as tall as its rows. */
export function pageSize(s) {
  const [W, H] = screenSize(s);
  if (!isFlow(s)) return [W, H];
  return [W, Math.max(MIN_PX, s.rows.reduce((n, x) => n + toPx(x, H), 0))];
}

// ------------------------------------------------------------------ section rows
// A screen row of a flow page with `section: { file }` holds another interface scheme (a section of a
// web site, reused by many pages): it is laid out at the page's width and the row is as tall as it
// (`size`: the last height known, kept in the file, so the page's height needs no other file). The row
// is reserved: no region nor content sits on it.

/** Is this row a section row? */
export const isSection = (seg) => !!seg?.section;

/** The height of a scheme used as a section: its page (flow), or its own screen (fixed, or not chosen yet). */
export function sectionHeight(s) {
  return isFlow(s) ? pageSize(s)[1] : (RATIOS[s.ratio] ?? RATIOS["16:9"])[1];
}

/** The files of the section rows of a page, once each, top to bottom. */
export function sectionFiles(s) {
  if (!isFlow(s)) return [];
  return [...new Set(s.rows.filter(isSection).map((r) => r.section.file))];
}

/** The flow regions and the contents on the screen of a page that cover its row `id`. */
function onRow(s, id) {
  const k = s.rows.findIndex((x) => x.id === id);
  const at = (x) => s.rows.findIndex((y) => y.id === x);
  return placed(s).filter((x) => x.position !== "absolute" && at(x.cells.rows[0]) <= k && k <= at(x.cells.rows[1]));
}

/** A screen row of a flow page becomes the section of `file` (null: a row again, as tall as it is). Returns the row. */
export function setSection(s, id, file) {
  if (!isFlow(s)) throw new Error("solo una pagina flow ha righe-sezione");
  const row = s.rows.find((x) => x.id === id);
  if (!row) throw new Error(`riga dello schermo inesistente: ${id}`);
  if (file === null || file === undefined) {
    delete row.section;
    return row;
  }
  const f = text(String(file), 1000).trim();
  if (!f) throw new Error("file mancante");
  if (onRow(s, id).length) throw new Error(`su ${id} ci sono region o contenuti: toglili prima di farne una sezione`);
  row.unit = "px";
  row.section = { file: f };
  return row;
}

/**
 * The height of a section's file: its own sections first (read now, so a change down there counts).
 * A cycle throws (e.cycle); a nested file that can't be read keeps its saved height.
 */
function heightOf(file, read, path, names, depth) {
  if (depth > MAX_DEPTH) throw new Error(`sezioni annidate troppo in profondità (massimo ${MAX_DEPTH})`);
  const { key, doc } = read(file);
  if (path.includes(key)) throw Object.assign(new Error(`inclusione circolare: ${[...names, file].join(" → ")}`), { cycle: true });
  if (doc?.type !== "interface") throw new Error(`${file} non è uno schema wireframe`);
  const sub = structuredClone(doc.schema);
  if (isFlow(sub)) {
    for (const row of sub.rows) {
      if (!row.section) continue;
      try {
        row.size = Math.max(MIN_PX, Math.round(heightOf(row.section.file, read, [...path, key], [...names, file], depth + 1)));
      } catch (e) {
        if (e.cycle) throw e;
      }
    }
  }
  return sectionHeight(sub);
}

/**
 * The section rows of a page take the height of their scheme. `read(file)` gives { key, doc } (key: the
 * reader's own name of the file; doc: the whole scheme file) or throws; `self` is the page's key (null:
 * not saved yet), to find the cycles. A section that can't be read, or makes a cycle, keeps its height
 * and its error is in `errors` (by file).
 */
export function resolveSections(s, read, self = null) {
  const errors = new Map();
  let changed = false;
  if (!isFlow(s)) return { changed, errors };
  for (const row of s.rows) {
    if (!row.section) continue;
    try {
      const h = Math.max(MIN_PX, Math.round(heightOf(row.section.file, read, self ? [self] : [], [self ?? "questa pagina"], 1)));
      if (row.size !== h) {
        row.size = h;
        changed = true;
      }
    } catch (e) {
      errors.set(row.section.file, e.message);
    }
  }
  if (changed) refit(s);
  return { changed, errors };
}

/** The flow regions and contents of the screen on a section row: [{ item, row }]. */
function clashes(s) {
  if (!isFlow(s)) return [];
  return s.rows.filter(isSection).flatMap((row) => onRow(s, row.id).map((item) => ({ item, row })));
}

const clashText = ({ item, row }) => `${item.id} starebbe sulla sezione ${row.id} (${row.section.file}): una riga-sezione è riservata`;
const clashKey = ({ item, row }) => `${item.id}|${row.id}`;

/** What covers a section row (a flow region or a content on the screen), as a message; null: nothing. */
export function sectionClash(s) {
  const c = clashes(s)[0];
  return c ? clashText(c) : null;
}

/** A section row can't be cut, dragged or sized: its height is the section's. */
const sectionFixed = (seg) => new Error(`${seg.id} è una sezione (${seg.section.file}): la sua altezza è quella dello schema incluso`);

/**
 * Runs a change of the page; if it would put a region or a content on a section row, the page goes
 * back to what it was (the same object: the editor holds it) and the change throws.
 */
function guarded(s, fn) {
  if (!isFlow(s) || !s.rows.some(isSection)) return fn();
  const before = structuredClone(s);
  // only a clash this change makes is refused: one already in the file (written by hand) stays
  const had = new Set(clashes(s).map(clashKey));
  const back = () => {
    for (const k of Object.keys(s)) delete s[k];
    Object.assign(s, before);
  };
  let out;
  try {
    out = fn();
  } catch (e) {
    back();
    throw e;
  }
  const bad = clashes(s).find((c) => !had.has(clashKey(c)));
  if (bad) {
    back();
    throw new Error(clashText(bad));
  }
  return out;
}

// the changes that could move a region or a content onto a section row: refused when they would
export const addRegion = (s, ...a) => guarded(s, () => addRegion0(s, ...a));
export const setRegion = (s, ...a) => guarded(s, () => setRegion0(s, ...a));
export const addContent = (s, ...a) => guarded(s, () => addContent0(s, ...a));
export const setContent = (s, ...a) => guarded(s, () => setContent0(s, ...a));
export const swapNext = (s, ...a) => guarded(s, () => swapNext0(s, ...a));
export const removeSeg = (s, ...a) => guarded(s, () => removeSeg0(s, ...a));

/** The rows of a flow page in px (those in percent: of the screen's height), each one at least MIN_PX. */
function flowRows(s) {
  const H = screenSize(s)[1];
  for (const x of s.rows) {
    if (x.unit !== "px") {
      x.size = Math.round(toPx(x, H));
      x.unit = "px";
    }
    x.size = Math.max(MIN_PX, Math.round(x.size));
  }
}

/** Is this the list of the rows of a flow page (the rows of the screen of a page that scrolls)? */
const flowList = (s, axis, frame) => isFlow(s) && axis === "rows" && !frame;

function checkAxis(axis) {
  if (!AXES.includes(axis)) throw new Error(`asse non valido: ${axis} (columns o rows)`);
  return axis;
}

/** A size in px, from a size in its unit. */
export function toPx(seg, total) {
  return seg.unit === "px" ? seg.size : (seg.size / 100) * total;
}

/** A length in px as a size in `unit`. */
export function fromPx(px, unit, total) {
  return unit === "px" ? Math.round(px) : round2((px / total) * 100);
}

/** How a size reads: "59%" or "300px". */
export function sizeText(seg) {
  return seg.unit === "px" ? `${Math.round(seg.size)}px` : `${+seg.size.toFixed(2)}%`;
}

/**
 * Makes the sizes of a list fill `total` px: those in px stay (if they fit), those in percent share
 * what is left keeping their proportions. With no size in percent, the last one takes the rest.
 */
export function fitList(list, total) {
  total = Math.max(1, total);
  if (!list.length) list.push({ id: "", unit: "%", size: 100 });
  const pct = list.filter((x) => x.unit === "%");
  const pxs = list.filter((x) => x.unit === "px");
  const sumPx = pxs.reduce((n, x) => n + x.size, 0);
  const sum = list.reduce((n, x) => n + toPx(x, total), 0);
  const min = Math.min(MIN_PX, total / list.length);
  if (Math.abs(sum - total) <= EPS && list.every((x) => toPx(x, total) >= min - EPS)) return list;
  if (!pct.length) {
    // all fixed: the last one takes the rest; if they don't fit, all shrink together
    const last = list[list.length - 1];
    const rest = total - (sumPx - last.size);
    if (rest >= min) last.size = Math.round(rest);
    else {
      const k = total / sumPx;
      for (const x of list) x.size = Math.max(1, Math.floor(x.size * k));
      last.size = Math.max(1, Math.round(total - list.slice(0, -1).reduce((n, x) => n + x.size, 0)));
    }
    return list;
  }
  // the fixed ones keep their size, unless the ones in percent would get less than the minimum
  let room = total - sumPx;
  if (room < min * pct.length && sumPx > 0) {
    const k = Math.max(0, total - min * pct.length) / sumPx;
    for (const x of pxs) x.size = Math.max(1, Math.floor(x.size * k));
    room = total - pxs.reduce((n, x) => n + x.size, 0);
  }
  const share = (room / total) * 100; // what the percent ones must add up to
  const now = pct.reduce((n, x) => n + Math.max(0, x.size), 0) || 1;
  const minPct = (min / total) * 100;
  for (const x of pct) x.size = Math.max(round2(minPct), round2((Math.max(0, x.size) / now) * share));
  // the rounding goes to the biggest one
  const big = pct.reduce((a, b) => (b.size > a.size ? b : a));
  big.size = round2(big.size + share - pct.reduce((n, x) => n + x.size, 0));
  return list;
}

// ------------------------------------------------------------------ frames

/** Every region of the scheme, depth first, with its parent node (the schema or a region). */
export function allRegions(s) {
  const out = [];
  const walk = (node, depth) => {
    for (const r of node.regions ?? []) {
      out.push({ region: r, parent: node, depth });
      walk(r, depth + 1);
    }
  };
  walk(s, 0);
  return out;
}

export function findRegion(s, id) {
  if (!id) return null;
  return allRegions(s).find((x) => x.region.id === id)?.region ?? null;
}

/** The node (the schema, or a region) a region sits in. */
export function parentOf(s, id) {
  return allRegions(s).find((x) => x.region.id === id)?.parent ?? null;
}

const shrink = (b, d) => {
  const dx = Math.min(d, b.w / 2);
  const dy = Math.min(d, b.h / 2);
  return { x: b.x + dx, y: b.y + dy, w: b.w - 2 * dx, h: b.h - 2 * dy };
};

/** The cells of a region in its parent frame `F` (indices of the parent's lists): [i, j]. */
function spanIn(F, r, axis) {
  const list = F.node[axis];
  const pair = r.cells[SPAN[axis]];
  const a = list.findIndex((x) => x.id === pair[0]);
  const b = list.findIndex((x) => x.id === pair[1]);
  return [Math.min(a, b), Math.max(a, b)];
}

/** The segments of an axis of a frame with where they start and end, from the frame's edge (px). */
function layoutF(F, axis) {
  const total = axis === "rows" ? F.h : F.w;
  let at = 0;
  return F.node[axis].map((seg, index) => {
    const px = toPx(seg, total);
    const out = { seg, index, start: at, end: at + px, px };
    at += px;
    return out;
  });
}

/** The three boxes of a region in its parent frame, in px of the screen: cells, box (border), inner (content). */
function boxesIn(F, r) {
  if (r.position === "absolute") {
    const q = fitRect(r.rect, F.w, F.h);
    const box = { x: F.x + q.x, y: F.y + q.y, w: q.w, h: q.h };
    const inner = shrink(box, r.padding);
    return { cells: box, box, inner, item: inner, items: 1 };
  }
  const C = layoutF(F, "columns");
  const R = layoutF(F, "rows");
  const [c0, c1] = spanIn(F, r, "columns");
  const [r0, r1] = spanIn(F, r, "rows");
  const cells = { x: F.x + C[c0].start, y: F.y + R[r0].start, w: C[c1].end - C[c0].start, h: R[r1].end - R[r0].start };
  const box = shrink(cells, r.margin);
  const inner = shrink(box, r.padding);
  return { cells, box, inner, ...itemsOf(r, inner) };
}

/**
 * The first item of a region and how many items it shows: for a repeater, its content split
 * vertically (by count, or items of a height, the last one cut); for any other region, its content.
 */
function itemsOf(r, inner) {
  if (!r.repeat) return { item: inner, items: 1 };
  if (r.repeat.by === "height") {
    const h = Math.max(1, r.repeat.height);
    return { item: { ...inner, h }, items: Math.max(1, Math.ceil(inner.h / h - 1e-9)) };
  }
  const n = Math.max(1, r.repeat.count);
  return { item: { ...inner, h: inner.h / n }, items: n };
}

/**
 * Every frame of the scheme by id ("" for the screen): { id, node, x, y, w, h, parent, depth }, x and
 * y in px of the screen, w and h its size (the content of a region).
 */
export function frames(s) {
  const [W, H] = pageSize(s);
  const root = { id: "", node: s, x: 0, y: 0, w: W, h: H, parent: null, depth: 0 };
  const map = new Map([["", root]]);
  const walk = (F) => {
    for (const r of F.node.regions ?? []) {
      // a region's frame is its content; a repeater's, its first item
      const { item } = boxesIn(F, r);
      const G = { id: r.id, node: r, x: item.x, y: item.y, w: Math.max(1, item.w), h: Math.max(1, item.h), parent: F, depth: F.depth + 1 };
      map.set(r.id, G);
      walk(G);
    }
  };
  walk(root);
  return map;
}

/** The frame of the screen (no id) or of a region. */
export function frameOf(s, id) {
  const F = frames(s).get(id ?? "");
  if (!F) throw new Error(`region inesistente: ${id}`);
  return F;
}

/** The length of an axis of a frame: the width for the columns, the height for the rows. */
export function axisTotal(s, axis, frame) {
  const F = frameOf(s, frame);
  return axis === "rows" ? F.h : F.w;
}

/** The segments of an axis of a frame (default the screen), from its edge: [{ seg, index, start, end, px }]. */
export function layout(s, axis, frame) {
  return layoutF(frameOf(s, frame), axis);
}

/** After a change: the lists of every frame fill it again (top down: a region's size follows its parent). */
export function refit(s) {
  syncRepeats(s);
  if (isFlow(s)) flowRows(s);
  const [W, H] = pageSize(s);
  const walk = (node, w, h, x, y) => {
    fitList(node.columns, w);
    // a flow page's rows are its height: nothing to fit
    if (node !== s || !isFlow(s)) fitList(node.rows, h);
    const F = { node, x, y, w, h };
    for (const r of node.regions ?? []) {
      // an absolute region stays inside its parent
      if (r.position === "absolute") r.rect = fitRect(r.rect, w, h);
      const { item } = boxesIn(F, r);
      walk(r, Math.max(1, item.w), Math.max(1, item.h), item.x, item.y);
    }
  };
  walk(s, W, H, 0, 0);
  return s;
}

/**
 * A rectangle (px, from the corner of a space W×H) inside that space: moved in, then shrunk if it is
 * bigger; at least MIN_PX a side (or all of the space, if smaller), whole px.
 */
export function fitRect(q, W, H) {
  const w = Math.max(Math.min(MIN_PX, W), Math.min(Math.round(q?.w ?? W), Math.floor(W)));
  const h = Math.max(Math.min(MIN_PX, H), Math.min(Math.round(q?.h ?? H), Math.floor(H)));
  const x = Math.max(0, Math.min(Math.round(q?.x ?? 0), Math.floor(W - w)));
  const y = Math.max(0, Math.min(Math.round(q?.y ?? 0), Math.floor(H - h)));
  return { x, y, w, h };
}

// ------------------------------------------------------------------ ids

export function everyId(s) {
  const ids = new Set();
  const walk = (node) => {
    for (const x of [...(node.columns ?? []), ...(node.rows ?? []), ...(node.contents ?? [])]) ids.add(x.id);
    for (const r of node.regions ?? []) {
      ids.add(r.id);
      walk(r);
    }
  };
  walk(s);
  for (const st of s.styles ?? []) ids.add(st.id);
  return ids;
}

function nextId(ids, prefix) {
  let n = 1;
  while (ids.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

// ------------------------------------------------------------------ normalize

function segOf(v, ids, prefix, { section = false } = {}) {
  if (!isObj(v)) throw new Error("ogni colonna o riga è un oggetto { id, unit, size }");
  const file = section && isObj(v.section) ? text(String(v.section.file ?? ""), 1000).trim() : "";
  const unit = v.unit === "px" || file ? "px" : "%";
  const size = Number(v.size);
  if (!Number.isFinite(size) || size <= 0) throw new Error(`misura non valida: ${v.size}`);
  let id = text(v.id, 60).trim();
  if (!id || ids.has(id)) id = nextId(ids, prefix);
  ids.add(id);
  const seg = { id, unit, size: unit === "px" ? Math.round(size) : round2(size) };
  if (file) seg.section = { file };
  return seg;
}

/** The columns or rows of a frame from the file (one of 100% when there are none). */
function listOf(raw, axis, ids, opts) {
  if (raw === undefined) {
    const id = nextId(ids, PREFIX[axis]);
    ids.add(id);
    return [{ id, unit: "%", size: 100 }];
  }
  if (!Array.isArray(raw)) throw new Error(`${axis} deve essere una lista`);
  if (raw.length > 200) throw new Error(`troppe ${axis === "rows" ? "righe" : "colonne"} (massimo 200)`);
  const list = raw.map((v) => segOf(v, ids, PREFIX[axis], opts));
  if (!list.length) {
    const id = nextId(ids, PREFIX[axis]);
    ids.add(id);
    list.push({ id, unit: "%", size: 100 });
  }
  return list;
}

/** Validates and cleans an interface scheme. Throws a readable error. */
export function normalize(raw) {
  const s = raw === undefined || raw === null ? {} : raw;
  if (!isObj(s)) throw new Error("schema deve essere un oggetto");
  const out = empty();
  out.description = text(s.description, 100000);
  if (s.ratio !== undefined) out.ratio = ratioName(s.ratio);
  if (s.width !== undefined) out.width = widthName(s.width);
  out.fixed = s.fixed === true ? true : s.fixed === false ? false : null;
  const ids = new Set();
  out.columns = listOf(s.columns, "columns", ids);
  out.rows = listOf(s.rows, "rows", ids, { section: out.fixed === false });
  out.styles = stylesOf(s.styles, ids);
  out.regions = regionsOf(out, s.regions, ids, 1, out.styles);
  out.contents = contentsOf(out, s.contents, ids, out.styles);
  return refit(out);
}

/** The contents of a frame (`parent`, already clean) from the file: one on cells that are gone is dropped. */
function contentsOf(parent, raw, ids, styles = []) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error("contents deve essere una lista");
  const out = [];
  for (const v of raw) {
    if (!isObj(v)) throw new Error("ogni contenuto è un oggetto");
    const kind = kindOf(v.kind);
    if (!CONTENT_KINDS.includes(kind)) throw new Error(`tipo di contenuto non valido: ${v.kind} (${CONTENT_KINDS.join(", ")})`);
    const range = (axis, pair) => {
      if (!Array.isArray(pair) || pair.length < 1) return null;
      const a = parent[axis].findIndex((x) => x.id === pair[0]);
      const b = parent[axis].findIndex((x) => x.id === (pair[1] ?? pair[0]));
      if (a < 0 || b < 0) return null;
      return [parent[axis][Math.min(a, b)].id, parent[axis][Math.max(a, b)].id];
    };
    const cols = range("columns", v.cells?.cols);
    const rows = range("rows", v.cells?.rows);
    if (!cols || !rows) continue;
    let id = text(v.id, 60).trim();
    if (!id || ids.has(id)) id = nextId(ids, kind);
    ids.add(id);
    const c = contentProps({ id, kind, cells: { cols, rows } }, v, true);
    // linked to a style (of its kind): its values are the style's
    const st = v.style ? styles.find((x) => x.id === v.style && x.kind === c.kind) : null;
    if (st) linkStyle(c, st);
    out.push(c);
  }
  return out;
}

/** The styles from the file. */
function stylesOf(raw, ids) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error("styles deve essere una lista");
  const out = [];
  for (const v of raw) {
    if (!isObj(v)) throw new Error("ogni stile è un oggetto");
    const kind = v.kind ?? "text";
    if (!STYLE_PROPS[kind]) throw new Error(`stili solo per: ${Object.keys(STYLE_PROPS).join(", ")}`);
    let id = text(v.id, 60).trim();
    if (!id || ids.has(id)) id = nextId(ids, "style");
    ids.add(id);
    const st = { id, name: text(String(v.name ?? ""), 200).trim() || id, kind };
    styleValues(st, v, true);
    out.push(st);
  }
  return out;
}

/**
 * A style's values (size, unit, align, valign for a text), from the file or an op: all when `fresh`,
 * else those given. A size without its unit is in px (the first files, ops); a new one with neither is 1rem.
 * Only the unit changed: the same size in the other unit (with `base`, 1rem in px).
 */
function styleValues(t, v, fresh, base = REM_BASE) {
  if (fresh || v.size !== undefined || v.unit !== undefined) {
    const noSize = v.size === undefined || v.size === null;
    // a size without its unit is px (the first files, an op); the unit alone keeps the size it has
    const unit = v.unit !== undefined && v.unit !== null ? v.unit : noSize ? (fresh ? "rem" : t.unit ?? "px") : "px";
    if (!TEXT_UNITS.includes(unit)) throw new Error(`unit non valida: ${unit} (rem o px)`);
    let n;
    if (!noSize) n = Number(v.size);
    else if (fresh) n = unit === "rem" ? TEXT_REM : TEXT_SIZE;
    else {
      const px = (t.unit ?? "px") === "rem" ? t.size * base : t.size;
      n = unit === "rem" ? px / base : px;
    }
    if (!Number.isFinite(n) || n <= 0) throw new Error(`size non valida: ${v.size}`);
    t.size = unit === "rem"
      ? Math.max(TEXT_REMS[0], Math.min(TEXT_REMS[1], Math.round(n * 1000) / 1000))
      : Math.max(TEXT_SIZES[0], Math.min(TEXT_SIZES[1], Math.round(n)));
    t.unit = unit;
  }
  if (fresh || v.align !== undefined) {
    const a = v.align ?? "left";
    if (!ALIGNS.includes(a)) throw new Error(`align non valido: ${a} (${ALIGNS.join(", ")})`);
    t.align = a;
  }
  if (fresh || v.valign !== undefined) {
    const a = v.valign ?? "top";
    if (!VALIGNS.includes(a)) throw new Error(`valign non valido: ${a} (${VALIGNS.join(", ")})`);
    t.valign = a;
  }
  return t;
}

/** A content takes a style: linked to it, with its values. */
function linkStyle(c, st) {
  c.style = st.id;
  for (const k of STYLE_PROPS[st.kind]) c[k] = st[k];
}

/** The properties of a content from the file or an op (all of them when `fresh`, else only those given). */
function contentProps(c, v, fresh, base) {
  if (fresh || v.name !== undefined) c.name = text(String(v.name ?? ""), 200).trim() || c.id;
  if (fresh || v.margin !== undefined) c.margin = space(v.margin, "margin");
  if (c.kind === "media" && (fresh || v.media !== undefined)) {
    const m = v.media ?? "image";
    if (!MEDIA_TYPES.includes(m)) throw new Error(`media non valido: ${m} (${MEDIA_TYPES.join(", ")})`);
    c.media = m;
  }
  if (c.kind === "text") {
    if (fresh || v.text !== undefined) c.text = text(String(v.text ?? (fresh ? "Text" : "")), 20000);
    styleValues(c, v, fresh, base);
  }
  if (c.kind === "form") formProps(c, v, fresh);
  return c;
}

/** A form's own properties, from the file or an op (all of them when `fresh`, else only those given). */
function formProps(c, v, fresh) {
  if (fresh || v.color !== undefined) {
    const col = v.color === undefined || v.color === null ? FORM.color : hex(v.color);
    if (!col) throw new Error(`colore non valido: ${v.color}`);
    c.color = col;
  }
  if (fresh || v.columns !== undefined) {
    const n = v.columns === undefined || v.columns === null ? FORM.columns : Number(v.columns);
    if (!Number.isInteger(n) || n < FORM_COLUMNS[0] || n > FORM_COLUMNS[1]) throw new Error(`columns non valido: ${v.columns} (${FORM_COLUMNS[0]}-${FORM_COLUMNS[1]})`);
    c.columns = n;
  }
  if (fresh || v.gapX !== undefined) c.gapX = v.gapX === undefined ? FORM.gapX : space(v.gapX, "gapX");
  if (fresh || v.gapY !== undefined) c.gapY = v.gapY === undefined ? FORM.gapY : space(v.gapY, "gapY");
  if (fresh || v.label !== undefined) {
    const l = v.label ?? FORM.label;
    if (!FORM_LABELS.includes(l)) throw new Error(`label non valido: ${l} (top o left)`);
    c.label = l;
  }
  if (fresh || v.source !== undefined) {
    const src = v.source ?? FORM.source;
    if (!FORM_SOURCES.includes(src)) throw new Error(`source non valido: ${src} (local o linked)`);
    c.source = src;
  }
  if (fresh || v.fields !== undefined) c.fields = fieldsOf(v.fields ?? FORM_FIELDS);
  if (v.link !== undefined) {
    if (v.link === null) delete c.link;
    else c.link = linkOf(v.link);
  }
  return c;
}

/** The link of a form to an entity of a relational scheme: { file, entity, fields } (fields with their property and visibility). */
function linkOf(v) {
  if (!isObj(v)) throw new Error("link deve essere { file, entity, fields? }");
  const out = { file: text(String(v.file ?? ""), 1000).trim(), entity: text(String(v.entity ?? ""), 60).trim(), fields: [] };
  if (v.fields !== undefined) {
    const list = fieldsOf(v.fields);
    out.fields = list.map((f, i) => {
      const src = v.fields[i] ?? {};
      const x = { ...f, prop: text(String(src.prop ?? ""), 60) };
      if (src.hidden === true) x.hidden = true;
      return x;
    });
  }
  return out;
}

/** The fields a form shows: its own (local), or the visible ones taken from its entity (linked). */
export function shownFields(c) {
  return c.source === "linked" ? (c.link?.fields ?? []).filter((f) => !f.hidden) : c.fields ?? [];
}

/** The kind of form field a property of a relational scheme becomes, by its data type (a foreign key: a dropdown). */
export function fieldTypeOf(prop) {
  if (prop.fk) return "dropdown";
  const t = String(prop.type ?? "").replace(/\(.*$/, "").replace("?", "");
  if (["int", "long", "short", "byte", "decimal", "float", "double"].includes(t)) return "number";
  if (["date", "time", "datetime"].includes(t)) return "datetime";
  if (t === "bool") return "dropdown";
  return "text";
}

/**
 * The fields of a linked form from an entity ({ properties: [{ id, name, type, fk }] }): one per
 * property, its label the property's name, its type from the data type; what was set in `before` (the
 * fields it had) stays for the same property: shown or hidden, its text.
 */
export function fieldsFromEntity(entity, before = []) {
  const old = new Map(before.map((f) => [f.prop || f.label, f]));
  return (entity?.properties ?? []).map((p) => {
    const was = old.get(p.id) ?? old.get(p.name);
    const f = { label: String(p.name ?? "").slice(0, 200), text: was?.text ?? "", type: fieldTypeOf(p), prop: p.id };
    if (was?.hidden) f.hidden = true;
    return f;
  });
}

/** The fields of a form: { label, text, type }. */
function fieldsOf(list) {
  if (!Array.isArray(list)) throw new Error("fields deve essere una lista di { label, text, type }");
  if (list.length > 200) throw new Error("troppi campi (massimo 200)");
  return list.map((f) => {
    const o = isObj(f) ? f : { label: String(f ?? "") };
    const type = o.type ?? "text";
    if (!FIELD_TYPES.includes(type)) throw new Error(`tipo di campo non valido: ${type} (${FIELD_TYPES.join(", ")})`);
    return { label: text(String(o.label ?? ""), 200), text: text(String(o.text ?? ""), 500), type };
  });
}

/**
 * Where the fields of a form are, in px of the screen: inside its box less FORM_PAD, `columns` fields
 * a row (gapX between them), rows gapY apart. Each one: { field, box, label, control } (label: where
 * its label is, above or on the left of its box; control: the box with the text).
 */
export function formLayout(s, c) {
  const { box } = contentBoxes(s, c);
  const x0 = box.x + FORM_PAD;
  const y0 = box.y + FORM_PAD;
  const w = Math.max(1, box.w - 2 * FORM_PAD);
  const n = Math.max(1, c.columns ?? 1);
  const colW = Math.max(1, (w - (n - 1) * (c.gapX ?? 0)) / n);
  const top = c.label !== "left";
  const rowH = top ? LABEL_H + LABEL_GAP + FIELD_H : FIELD_H;
  const labelW = top ? colW : Math.min(colW * 0.4, 200);
  return shownFields(c).map((field, i) => {
    const x = x0 + (i % n) * (colW + (c.gapX ?? 0));
    const y = y0 + Math.floor(i / n) * (rowH + (c.gapY ?? 0));
    const label = top ? { x, y, w: colW, h: LABEL_H } : { x, y, w: labelW - 8, h: FIELD_H };
    const control = top ? { x, y: y + LABEL_H + LABEL_GAP, w: colW, h: FIELD_H } : { x: x + labelW, y, w: Math.max(1, colW - labelW), h: FIELD_H };
    return { field, box: { x, y, w: colW, h: rowH }, label, control };
  });
}

/** A repeater's `repeat` from the file or an op: by count or by an item's height, both values kept. */
function repeatOf(v, base = REPEAT) {
  if (!isObj(v)) throw new Error('repeat deve essere { by: "count" | "height", count, height }');
  const by = v.by ?? (v.height !== undefined && v.count === undefined ? "height" : base.by);
  if (by !== "count" && by !== "height") throw new Error(`repeat.by non valido: ${v.by} (count o height)`);
  const count = v.count === undefined ? base.count : Number(v.count);
  if (!Number.isInteger(count) || count < REPEAT_COUNT[0] || count > REPEAT_COUNT[1]) throw new Error(`repeat.count non valido: ${v.count} (${REPEAT_COUNT[0]}-${REPEAT_COUNT[1]})`);
  const height = v.height === undefined ? base.height : Math.round(Number(v.height));
  if (!Number.isFinite(height) || height < MIN_PX) throw new Error(`repeat.height non valido: ${v.height} (almeno ${MIN_PX} px)`);
  // the items from the pages of a body container (its id): one item a page, by count
  const source = v.source === undefined ? base.source ?? null : v.source === null || v.source === "" ? null : text(String(v.source), 60).trim();
  return source ? { by: "count", count, height, source } : { by, count, height };
}

/**
 * The repeaters whose items are the pages of a body container (repeat.source): as many items as it
 * has pages (at least one). A source that is no longer a body container is dropped.
 */
export function syncRepeats(s) {
  for (const { region: r } of allRegions(s)) {
    if (!r.repeat?.source) continue;
    const body = findRegion(s, r.repeat.source)?.body;
    if (!body) {
      delete r.repeat.source;
      continue;
    }
    r.repeat.by = "count";
    r.repeat.count = Math.max(REPEAT_COUNT[0], Math.min(REPEAT_COUNT[1], body.pages.length || 1));
  }
  return s;
}

/** The first text of a repeater's item (its own contents first, then those of its regions), or null. */
export function firstText(r) {
  const own = (r.contents ?? []).find((c) => c.kind === "text");
  if (own) return own;
  for (const x of r.regions ?? []) {
    const t = firstText(x);
    if (t) return t;
  }
  return null;
}

/**
 * For the repeaters fed by a body container: their first text → the labels of the pages, one an item
 * (what that text shows in each item).
 */
export function pageTexts(s) {
  const out = new Map();
  for (const { region: r } of allRegions(s)) {
    const body = r.repeat?.source ? findRegion(s, r.repeat.source)?.body : null;
    const t = body && firstText(r);
    if (t) out.set(t.id, body.pages.map((p) => p.label));
  }
  return out;
}

/** A rectangle from the file or an op: four numbers (fitted to the parent later). */
function rectOf(v) {
  if (!isObj(v)) throw new Error("rect deve essere { x, y, w, h } in px");
  const out = {};
  for (const k of ["x", "y", "w", "h"]) {
    const n = Number(v[k]);
    if (!Number.isFinite(n)) throw new Error(`rect.${k} non valido: ${v[k]}`);
    if ((k === "w" || k === "h") && n <= 0) throw new Error(`rect.${k} deve essere positivo`);
    out[k] = Math.round(n);
  }
  return out;
}

function space(v, name) {
  if (v === undefined || v === null || v === "") return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} non valido: ${v} (px, da 0 in su)`);
  return Math.min(MAX_SPACE, Math.round(n));
}

/** The regions of a frame (`parent`, already clean) from the file: a region on cells that are gone is dropped. */
function regionsOf(parent, raw, ids, depth, styles = []) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error("regions deve essere una lista");
  if (depth > MAX_DEPTH) throw new Error(`region annidate troppo in profondità (massimo ${MAX_DEPTH})`);
  const out = [];
  for (const v of raw) {
    if (!isObj(v)) throw new Error("ogni region è un oggetto");
    // the cells: { cols, rows } (or, in the first files, cols and rows on the region itself)
    const old = !isObj(v.cells) && Array.isArray(v.rows) && v.rows.every((x) => typeof x === "string");
    const at = isObj(v.cells) ? v.cells : { cols: v.cols, rows: old ? v.rows : undefined };
    const range = (axis, pair) => {
      if (!Array.isArray(pair) || pair.length < 1) return null;
      const a = parent[axis].findIndex((x) => x.id === pair[0]);
      const b = parent[axis].findIndex((x) => x.id === (pair[1] ?? pair[0]));
      if (a < 0 || b < 0) return null;
      return [parent[axis][Math.min(a, b)].id, parent[axis][Math.max(a, b)].id];
    };
    const repeat = v.repeat === undefined || v.repeat === null ? null : repeatOf(v.repeat);
    const absolute = v.position === "absolute" && !repeat; // a repeater is always flow
    if (v.position !== undefined && v.position !== "flow" && v.position !== "absolute") throw new Error(`position non valida: ${v.position} (flow o absolute)`);
    // an absolute region does not need its cells: when they are gone, the first ones
    const cols = range("columns", at.cols) ?? (absolute ? [parent.columns[0].id, parent.columns[0].id] : null);
    const rows = range("rows", at.rows) ?? (absolute ? [parent.rows[0].id, parent.rows[0].id] : null);
    if (!cols || !rows) continue;
    let id = text(v.id, 60).trim();
    if (!id || ids.has(id)) id = nextId(ids, "region");
    ids.add(id);
    const r = {
      id,
      name: text(v.name, 200).trim() || id,
      color: hex(v.color) ?? REGION_COLORS[0],
      cells: { cols, rows },
      margin: space(v.margin, "margin"),
      padding: space(v.padding, "padding"),
      position: absolute ? "absolute" : "flow",
    };
    if (absolute) r.rect = rectOf(v.rect);
    if (repeat) r.repeat = repeat;
    if (!repeat && (v.body === true || isObj(v.body))) r.body = { pages: pagesOf(isObj(v.body) ? v.body.pages ?? [] : []) };
    r.columns = listOf(v.columns, "columns", ids);
    r.rows = listOf(old ? undefined : v.rows, "rows", ids);
    r.regions = regionsOf(r, v.regions, ids, depth + 1, styles);
    r.contents = contentsOf(r, v.contents, ids, styles);
    out.push(r);
  }
  return out;
}

// ------------------------------------------------------------------ columns and rows (any frame)

/** A column or row by id, anywhere: { axis, index, seg, node, frame } (frame: the id of its frame, "" the screen). */
export function findSeg(s, id) {
  const look = (node, frame) => {
    for (const axis of AXES) {
      const index = node[axis].findIndex((x) => x.id === id);
      if (index >= 0) return { axis, index, seg: node[axis][index], node, frame };
    }
    for (const r of node.regions ?? []) {
      const f = look(r, r.id);
      if (f) return f;
    }
    return null;
  };
  return look(s, "");
}

/** The name of a column or row for people: "column 2", "row 1". */
export function segName(axis, index) {
  return `${axis === "rows" ? "row" : "column"} ${index + 1}`;
}

/**
 * Where a cut at `at` px (from the left or top edge of the frame) lands: the segment it splits and
 * the size of the first piece, snapped (a whole percent, or 10 px for a size in px; `free`: 0.1% /
 * 1 px). null when the cut would leave a piece smaller than the minimum.
 */
export function cutAt(s, axis, at, { free = false, frame } = {}) {
  checkAxis(axis);
  const F = frameOf(s, frame);
  const total = axis === "rows" ? F.h : F.w;
  const L = layoutF(F, axis).find((x) => at >= x.start && at < x.end) ?? null;
  if (!L) return null;
  const raw = at - L.start;
  let first;
  if (L.seg.unit === "px") first = free ? Math.round(raw) : Math.round(raw / 10) * 10;
  else {
    const pct = fromPx(raw, "%", total);
    first = free ? Math.round(pct * 10) / 10 : Math.round(pct);
  }
  const firstPx = toPx({ unit: L.seg.unit, size: first }, total);
  if (firstPx < MIN_PX || L.px - firstPx < MIN_PX) return null;
  return { index: L.index, first, firstPx, pos: L.start + firstPx };
}

/** Splits the column or row of a frame under `at` px (from its edge) in two (the same unit). Returns the new one. */
export function cut(s, axis, at, opts = {}) {
  if (flowList(s, axis, opts.frame)) {
    const L = layout(s, "rows").find((x) => Number(at) >= x.start && Number(at) < x.end);
    if (L?.seg.section) throw sectionFixed(L.seg);
  }
  const c = cutAt(s, axis, Number(at), opts);
  if (!c) throw new Error(`nessun taglio possibile a ${at}px: i due pezzi devono essere di almeno ${MIN_PX}px`);
  const node = frameOf(s, opts.frame).node;
  const seg = node[axis][c.index];
  const second = seg.unit === "px" ? seg.size - c.first : round2(seg.size - c.first);
  const fresh = { id: nextId(everyId(s), PREFIX[axis]), unit: seg.unit, size: second };
  seg.size = c.first;
  node[axis].splice(c.index + 1, 0, fresh);
  // a region that ended on the column (row) cut keeps its area: it ends on the second piece
  for (const r of placed(node)) if (r.cells[SPAN[axis]][1] === seg.id) r.cells[SPAN[axis]][1] = fresh.id;
  refit(s);
  return fresh;
}

/**
 * Moves the divider after the segment `index` of a frame to `at` px (from its edge): the segment and
 * the next one change, their sum stays. Snapped like a cut (unless `free`).
 */
export function moveDivider(s, axis, index, at, { free = false, frame } = {}) {
  checkAxis(axis);
  // a flow page: the edge at the bottom of a row (the last one too) sets its height, the page follows
  if (flowList(s, axis, frame)) {
    const L = layout(s, "rows");
    const a = L[index];
    if (!a) throw new Error(`nessuna riga ${index + 1}`);
    if (a.seg.section) throw sectionFixed(a.seg);
    const raw = Math.max(MIN_PX, at - a.start);
    a.seg.size = Math.max(MIN_PX, free ? Math.round(raw) : Math.round(raw / 10) * 10);
    refit(s);
    return true;
  }
  const F = frameOf(s, frame);
  const total = axis === "rows" ? F.h : F.w;
  const L = layoutF(F, axis);
  const a = L[index];
  const b = L[index + 1];
  if (!a || !b) throw new Error(`nessun divisore dopo ${segName(axis, index)}`);
  const pair = a.px + b.px;
  let first = Math.max(MIN_PX, Math.min(pair - MIN_PX, at - a.start));
  let size;
  if (a.seg.unit === "px") size = free ? Math.round(first) : Math.round(first / 10) * 10;
  else {
    size = fromPx(first, "%", total);
    size = free ? Math.round(size * 10) / 10 : Math.round(size);
  }
  first = toPx({ unit: a.seg.unit, size }, total);
  if (first < MIN_PX || pair - first < MIN_PX) return false;
  a.seg.size = size;
  b.seg.size = fromPx(pair - first, b.seg.unit, total);
  refit(s);
  return true;
}

/**
 * Sets the size of a column or row (`size` in `unit`, "%" or "px"): another one of the same list takes
 * the difference, in its own unit: `with` (an id), or else the next one (the previous one for the last).
 */
export function setSize(s, id, size, unit, withId) {
  const f = findSeg(s, id);
  if (!f) throw new Error(`colonna o riga inesistente: ${id}`);
  const { axis, index, seg, node } = f;
  const list = node[axis];
  // a flow page: a row has its own height (px), the page follows
  if (flowList(s, axis, f.frame)) {
    if (seg.section) throw sectionFixed(seg);
    if (unit !== undefined && unit !== "px") throw new Error("le righe di una pagina flow sono in px");
    const v = Math.round(Number(size));
    if (!Number.isFinite(v) || v < MIN_PX) throw new Error(`misura non valida: almeno ${MIN_PX}px`);
    seg.size = v;
    refit(s);
    return { seg, other: null };
  }
  if (list.length < 2) throw new Error(`${segName(axis, index)} è l'unica: occupa tutto lo spazio`);
  const total = axisTotal(s, axis, f.frame);
  const u = unit === undefined ? seg.unit : unit === "px" ? "px" : unit === "%" ? "%" : null;
  if (!u) throw new Error(`unità non valida: ${unit} (% o px)`);
  const v = Number(size);
  if (!Number.isFinite(v) || v <= 0) throw new Error(`misura non valida: ${size}`);
  const other = withId !== undefined ? list.find((x) => x.id === withId && x !== seg) : list[index + 1] ?? list[index - 1];
  if (!other) throw new Error(`${withId} non è un'altra ${axis === "rows" ? "riga" : "colonna"} dello stesso spazio`);
  const pair = toPx(seg, total) + toPx(other, total);
  const value = u === "px" ? Math.round(v) : round2(v);
  const px = toPx({ unit: u, size: value }, total);
  if (px < MIN_PX) throw new Error(`troppo piccola: almeno ${MIN_PX}px`);
  if (pair - px < MIN_PX) throw new Error(`troppo grande: ${segName(axis, list.indexOf(other))} resterebbe sotto ${MIN_PX}px (al massimo ${sizeText({ unit: u, size: fromPx(pair - MIN_PX, u, total) })})`);
  seg.unit = u;
  seg.size = value;
  other.size = fromPx(pair - px, other.unit, total);
  refit(s);
  return { seg, other };
}

/**
 * Removes a column or row: its space goes to a neighbor in percent (the previous one first: they
 * adapt to the frame), or else to the previous one (the next one for the first).
 */
function removeSeg0(s, id) {
  const f = findSeg(s, id);
  if (!f) throw new Error(`colonna o riga inesistente: ${id}`);
  const { axis, index, seg, node } = f;
  const list = node[axis];
  if (list.length < 2) throw new Error(`${segName(axis, index)} è l'unica: non si può eliminare`);
  const total = axisTotal(s, axis, f.frame);
  const prev = list[index - 1];
  const next = list[index + 1];
  let to = prev?.unit === "%" ? prev : next?.unit === "%" ? next : prev ?? next;
  // a flow page with section rows: what sits on the row goes to a neighbor that is not a section
  if (flowList(s, axis, f.frame) && list.some(isSection)) {
    to = [prev, next].find((x) => x && !x.section) ?? null;
    if (!to) {
      if (onRow(s, id).length) throw new Error(`su ${id} ci sono region o contenuti e le righe accanto sono sezioni: toglili prima`);
      to = prev ?? next;
    }
  }
  // a flow page gets shorter; elsewhere a neighbor takes the space
  if (!flowList(s, axis, f.frame)) to.size = fromPx(toPx(to, total) + toPx(seg, total), to.unit, total);
  list.splice(index, 1);
  // the regions that started or ended on it now start or end on the one that took its space
  const k = SPAN[axis];
  for (const r of placed(node)) {
    r.cells[k] = r.cells[k].map((x) => (x === id ? to.id : x));
    const a = list.findIndex((x) => x.id === r.cells[k][0]);
    const b = list.findIndex((x) => x.id === r.cells[k][1]);
    if (a > b) r.cells[k] = [r.cells[k][1], r.cells[k][0]];
  }
  refit(s);
  return { axis, index, into: to, frame: f.frame };
}

/** A column or row from px to percent or back (`unit`, default the other one): the same size in its frame now. */
export function setUnit(s, id, unit) {
  const f = findSeg(s, id);
  if (!f) throw new Error(`colonna o riga inesistente: ${id}`);
  const u = unit === undefined ? (f.seg.unit === "px" ? "%" : "px") : unit === "px" || unit === "%" ? unit : null;
  if (!u) throw new Error(`unità non valida: ${unit} (% o px)`);
  if (u === f.seg.unit) return f.seg;
  if (flowList(s, f.axis, f.frame)) throw new Error("le righe di una pagina flow sono in px");
  const total = axisTotal(s, f.axis, f.frame);
  f.seg.size = fromPx(toPx(f.seg, total), u, total);
  f.seg.unit = u;
  refit(s);
  return f.seg;
}

/**
 * Swaps a column (row) with the next one: each keeps its size and its content. A region on one of
 * the two moves with it; a region on both stays on both; a region that goes from one of them to cells
 * outside the pair keeps the same place (its edge goes to the other one).
 */
function swapNext0(s, id) {
  const f = findSeg(s, id);
  if (!f) throw new Error(`colonna o riga inesistente: ${id}`);
  const { axis, index, node } = f;
  const list = node[axis];
  const a = list[index];
  const b = list[index + 1];
  if (!b) throw new Error(`${segName(axis, index)} è l'ultima: non c'è una successiva da scambiare`);
  const k = SPAN[axis];
  const pos = (x) => list.findIndex((y) => y.id === x);
  for (const r of placed(node)) {
    const [i, j] = r.cells[k].map(pos);
    const hasA = i <= index && index <= j;
    const hasB = i <= index + 1 && index + 1 <= j;
    // across the pair's edge: the end on the pair goes to the other one, so the region keeps its place
    if (hasA !== hasB && i !== j) r.cells[k] = r.cells[k].map((x) => (x === a.id ? b.id : x === b.id ? a.id : x));
  }
  list[index] = b;
  list[index + 1] = a;
  for (const r of placed(node)) {
    const [i, j] = r.cells[k].map(pos);
    if (i > j) r.cells[k] = [r.cells[k][1], r.cells[k][0]];
  }
  refit(s);
  return { axis, a, b, frame: f.frame };
}

/** A new row at the bottom of a flow page, `size` px tall (default 240). Returns it. */
export function addRow(s, size = FLOW_ROW) {
  if (!isFlow(s)) throw new Error("solo una pagina flow si allunga con una riga in fondo: in una schermata fixed usa cut");
  const v = Math.round(Number(size));
  if (!Number.isFinite(v) || v < MIN_PX) throw new Error(`misura non valida: almeno ${MIN_PX}px`);
  const row = { id: nextId(everyId(s), "row"), unit: "px", size: v };
  s.rows.push(row);
  refit(s);
  return row;
}

/**
 * Fixed (a finished screen) or flow (a page that scrolls). To flow, the rows of the screen go to px
 * with the height they have; to fixed, they fill the screen again (those in px stay, if they fit).
 */
export function setFixed(s, fixed) {
  s.fixed = fixed === true;
  // a section row belongs to a flow page: a fixed screen has none
  if (s.fixed) for (const r of s.rows) delete r.section;
  refit(s);
  return s.fixed;
}

/** Another screen: the sizes in px stay, those in percent adapt (in every frame). */
export function setRatio(s, ratio) {
  const r = ratioName(ratio);
  s.ratio = r;
  refit(s);
  return r;
}

/** A flow page's width (the ratio is the fixed screen's): the sizes in px stay, those in percent adapt. */
export function setWidth(s, width) {
  const w = widthName(width);
  s.width = w;
  refit(s);
  return w;
}

/** "25%", "300px", 300, "*" → { unit, size } or "*" */
function parseSize(v) {
  if (v === "*") return "*";
  if (typeof v === "number") return { unit: "px", size: v };
  const m = /^\s*(\d+(?:\.\d+)?)\s*(%|px)?\s*$/.exec(String(v ?? ""));
  if (!m) throw new Error(`misura non valida: ${JSON.stringify(v)} (es. "25%", "300px", "*")`);
  return { unit: m[2] === "%" ? "%" : "px", size: Number(m[1]) };
}

/** Replaces all the columns (or rows) of a frame with the sizes given; "*" takes the rest. */
export function split(s, axis, sizes, frame) {
  checkAxis(axis);
  if (!Array.isArray(sizes) || !sizes.length) throw new Error("sizes deve essere una lista non vuota");
  const F = frameOf(s, frame);
  const node = F.node;
  const flow = flowList(s, axis, frame);
  if (flow && s.rows.some(isSection)) throw new Error("la pagina ha righe-sezione: usa cut, row e delete");
  // a flow page: sizes in px (in % of the screen's height), "*" = what is left of the screen, or a new row's height
  const total = flow ? screenSize(s)[1] : axis === "rows" ? F.h : F.w;
  const list = sizes.map(parseSize);
  if (list.filter((x) => x === "*").length > 1) throw new Error('al massimo un "*"');
  if (flow) {
    const used = list.reduce((n, x) => n + (x === "*" ? 0 : toPx(x, total)), 0);
    for (let i = 0; i < list.length; i++) list[i] = { unit: "px", size: list[i] === "*" ? (total - used >= MIN_PX ? total - used : FLOW_ROW) : toPx(list[i], total) };
  }
  const used = list.reduce((n, x) => n + (x === "*" ? 0 : toPx(x, total)), 0);
  const star = list.indexOf("*");
  if (star >= 0) {
    const rest = total - used;
    if (rest < MIN_PX) throw new Error(`per "*" restano ${Math.round(rest)}px: troppo poco`);
    list[star] = { unit: "%", size: round2((rest / total) * 100) };
  } else if (!flow && Math.abs(used - total) > 1) throw new Error(`le misure fanno ${Math.round(used)}px, lo spazio è ${Math.round(total)}px: usa "*" per il resto`);
  if (list.some((x) => toPx(x, total) < MIN_PX)) throw new Error(`ogni colonna o riga deve essere di almeno ${MIN_PX}px`);
  // the regions keep their positions (indices), clamped to the new list
  const k = SPAN[axis];
  const spans = placed(node).map((r) => r.cells[k].map((x) => node[axis].findIndex((y) => y.id === x)));
  // the ids stay with the positions: the old ones first, then new ones
  const ids = everyId(s);
  for (const x of node[axis]) ids.delete(x.id);
  node[axis] = list.map((x, i) => {
    const id = node[axis][i]?.id ?? nextId(ids, PREFIX[axis]);
    ids.add(id);
    return { id, unit: x.unit, size: x.unit === "px" ? Math.round(x.size) : round2(x.size) };
  });
  placed(node).forEach((r, i) => {
    r.cells[k] = spans[i].map((n) => node[axis][Math.max(0, Math.min(node[axis].length - 1, n))].id);
  });
  refit(s);
  return node[axis];
}

// ------------------------------------------------------------------ regions

/** The first and last index of a region's columns ("cols") or rows ("rows") in its parent. */
export function regionSpan(s, r, k) {
  const parent = parentOf(s, r.id) ?? s;
  const axis = k === "rows" ? "rows" : "columns";
  const a = parent[axis].findIndex((x) => x.id === r.cells[k][0]);
  const b = parent[axis].findIndex((x) => x.id === r.cells[k][1]);
  return [Math.min(a, b), Math.max(a, b)];
}

/** A group of cells of a frame (indices), in px of the screen: { x, y, w, h }. */
export function cellBox(s, cols, rows, frame) {
  const F = frameOf(s, frame);
  const C = layoutF(F, "columns");
  const R = layoutF(F, "rows");
  return { x: F.x + C[cols[0]].start, y: F.y + R[rows[0]].start, w: C[cols[1]].end - C[cols[0]].start, h: R[rows[1]].end - R[rows[0]].start };
}

/**
 * Where a region is drawn, in px of the screen: `cells` (its group of cells), `box` (less the margin:
 * its border) and `inner` (less the padding too: its content, the frame of its columns and rows).
 */
export function regionBoxes(s, r) {
  const parent = parentOf(s, r.id);
  if (!parent) throw new Error(`region inesistente: ${r.id}`);
  return boxesIn(frameOf(s, parent === s ? "" : parent.id), r);
}

/** The indices of the columns (or rows) of a frame that a stretch from `a` to `b` px of the screen touches (at least one). */
export function touched(s, axis, a, b, frame) {
  const F = frameOf(s, frame);
  const L = layoutF(F, axis);
  const o = axis === "rows" ? F.y : F.x;
  const total = axis === "rows" ? F.h : F.w;
  const lo = Math.min(a, b) - o;
  const hi = Math.max(a, b) - o;
  const at = (v) => {
    const c = Math.max(0, Math.min(total - 0.01, v));
    return L.findIndex((x) => c >= x.start && c < x.end);
  };
  if (hi - lo < 1) return [at(lo), at(lo)];
  // an edge on a line does not take the cell beyond it
  return [at(lo + 0.5), at(hi - 0.5)];
}

/** A column (row) of a node given as an id or a number (1 = the first). */
function segRef(node, axis, v) {
  const list = node[axis];
  if (typeof v === "number" || /^\d+$/.test(String(v))) {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > list.length) throw new Error(`${axis === "rows" ? "riga" : "colonna"} ${v} inesistente (1-${list.length})`);
    return list[n - 1].id;
  }
  if (!list.some((x) => x.id === v)) throw new Error(`${axis === "rows" ? "riga" : "colonna"} inesistente qui: ${v}`);
  return v;
}

function pairRef(node, axis, v) {
  const pair = Array.isArray(v) ? v : [v, v];
  if (pair.length < 1 || pair.length > 2) throw new Error(`${axis}: una o due colonne/righe, es. ["col-1", "col-3"] o [1, 3]`);
  const ids = [segRef(node, axis, pair[0]), segRef(node, axis, pair[1] ?? pair[0])];
  const i = ids.map((x) => node[axis].findIndex((y) => y.id === x));
  return i[0] <= i[1] ? ids : [ids[1], ids[0]];
}

/**
 * A new region in a frame (`in`: a region's id; default the screen) over its cells from the column
 * cols[0] to cols[1] and the row rows[0] to rows[1] (ids or numbers from 1). It gets one column and
 * one row of 100%, to split later.
 */
function addRegion0(s, { id, name, color, cols, rows, margin, padding, in: frame, position, x, y, w, h, repeat } = {}) {
  const F = frameOf(s, frame);
  if (F.node.body) throw new Error(`${F.id} è un body container: contiene pagine, non region`);
  if (F.depth >= MAX_DEPTH) throw new Error(`region annidate troppo in profondità (massimo ${MAX_DEPTH})`);
  const node = F.node;
  node.regions ??= [];
  const ids = everyId(s);
  const rid = id !== undefined ? text(String(id), 60).trim() : "";
  if (rid && ids.has(rid)) throw new Error(`id già usato: ${rid}`);
  const used = new Set(allRegions(s).map((x) => x.region.color));
  const c = color === undefined ? REGION_COLORS.find((x) => !used.has(x)) ?? REGION_COLORS[used.size % REGION_COLORS.length] : hex(color);
  if (!c) throw new Error(`colore non valido: ${color}`);
  const r = {
    id: rid || nextId(ids, "region"),
    name: "",
    color: c,
    cells: { cols: pairRef(node, "columns", cols ?? [1, node.columns.length]), rows: pairRef(node, "rows", rows ?? [1, node.rows.length]) },
    margin: space(margin, "margin"),
    padding: space(padding, "padding"),
  };
  ids.add(r.id);
  r.name = text(name ?? "", 200).trim() || r.id;
  const col = nextId(ids, "col");
  ids.add(col);
  r.columns = [{ id: col, unit: "%", size: 100 }];
  r.rows = [{ id: nextId(ids, "row"), unit: "%", size: 100 }];
  r.regions = [];
  r.contents = [];
  r.position = "flow";
  // a repeater: `repeat: true` for the default (three items), or its values
  if (repeat) r.repeat = repeatOf(repeat === true ? {} : repeat);
  node.regions.push(r);
  refit(s);
  if (position !== undefined || x !== undefined || y !== undefined || w !== undefined || h !== undefined) setRegion(s, r.id, { position, x, y, w, h });
  return r;
}

/**
 * Changes a region: name, color, margin, padding, cols, rows (its cells in its parent), position
 * ("flow" / "absolute") and x, y, w, h (an absolute one's border, px from the corner of its parent's
 * content). Flow → absolute: the rectangle starts where the region is; absolute → flow: the region
 * takes the cells its rectangle touches.
 */
function setRegion0(s, id, props) {
  const r = findRegion(s, id);
  if (!r) throw new Error(`region inesistente: ${id}`);
  const parent = parentOf(s, id);
  const pid = parent === s ? "" : parent.id;
  if (props.repeat !== undefined) {
    if (!r.repeat) throw new Error(`${id} non è un repeater`);
    r.repeat = repeatOf(props.repeat, r.repeat);
  }
  if (props.position !== undefined && props.position !== r.position) {
    if (props.position !== "flow" && props.position !== "absolute") throw new Error(`position non valida: ${props.position} (flow o absolute)`);
    if (r.repeat && props.position === "absolute") throw new Error(`${id} è un repeater: sta sempre sulle celle (flow)`);
    const P = frameOf(s, pid);
    const { box } = regionBoxes(s, r);
    if (props.position === "absolute") {
      r.position = "absolute";
      r.rect = fitRect({ x: box.x - P.x, y: box.y - P.y, w: box.w, h: box.h }, P.w, P.h);
    } else {
      const cols = touched(s, "columns", box.x, box.x + box.w, pid);
      const rows = touched(s, "rows", box.y, box.y + box.h, pid);
      r.cells = { cols: [parent.columns[cols[0]].id, parent.columns[cols[1]].id], rows: [parent.rows[rows[0]].id, parent.rows[rows[1]].id] };
      r.position = "flow";
      delete r.rect;
    }
  }
  if (["x", "y", "w", "h"].some((k) => props[k] !== undefined && props[k] !== null)) {
    if (r.position !== "absolute") throw new Error(`${id} non è absolute: x, y, w, h valgono solo con position "absolute"`);
    const q = { ...r.rect };
    for (const k of ["x", "y", "w", "h"]) {
      if (props[k] === undefined || props[k] === null) continue;
      const n = Number(props[k]);
      if (!Number.isFinite(n) || ((k === "w" || k === "h") && n <= 0)) throw new Error(`${k} non valido: ${props[k]}`);
      q[k] = Math.round(n);
    }
    const P = frameOf(s, pid);
    r.rect = fitRect(q, P.w, P.h);
  }
  if (props.name !== undefined) r.name = text(String(props.name ?? ""), 200).trim() || r.id;
  if (props.color !== undefined) {
    const c = hex(props.color);
    if (!c) throw new Error(`colore non valido: ${props.color}`);
    r.color = c;
  }
  if (props.margin !== undefined) r.margin = space(props.margin, "margin");
  if (props.padding !== undefined) r.padding = space(props.padding, "padding");
  // a body container: only an empty region (no contents, no regions, not a repeater); off, its pages go
  if (props.body !== undefined) {
    if (props.body === false || props.body === null) delete r.body;
    else if (!r.body) {
      if (r.repeat) throw new Error(`${id} è un repeater: non può essere un body container`);
      if ((r.regions ?? []).length || (r.contents ?? []).length) throw new Error(`${id} non è vuota: per farne un body container togli prima region e contenuti`);
      r.body = { pages: [] };
    }
  }
  if (props.pages !== undefined) {
    if (!r.body) throw new Error(`${id} non è un body container (body: true)`);
    r.body.pages = pagesOf(props.pages);
  }
  if (props.preview !== undefined) {
    if (!r.body) throw new Error(`${id} non è un body container (body: true)`);
    const i = props.preview === null || props.preview === false ? -1
      : typeof props.preview === "number" ? props.preview - 1 : r.body.pages.findIndex((p) => p.file === props.preview || p.label === props.preview);
    if (props.preview !== null && props.preview !== false && !r.body.pages[i]) throw new Error(`pagina inesistente: ${props.preview}`);
    r.body.pages.forEach((p, j) => {
      if (j === i) p.preview = true;
      else delete p.preview;
    });
  }
  if (props.cols !== undefined) r.cells.cols = pairRef(parent, "columns", props.cols);
  if (props.rows !== undefined) r.cells.rows = pairRef(parent, "rows", props.rows);
  refit(s);
  return r;
}

/** Removes a region, with the regions inside it. */
export function removeRegion(s, id) {
  const parent = parentOf(s, id);
  if (!parent) throw new Error(`region inesistente: ${id}`);
  const i = parent.regions.findIndex((r) => r.id === id);
  return parent.regions.splice(i, 1)[0];
}

// ------------------------------------------------------------------ contents

/** Every content of the scheme, with the node it is in and the id of its frame ("" the screen). */
export function allContents(s) {
  const out = (s.contents ?? []).map((c) => ({ content: c, node: s, frame: "" }));
  for (const { region } of allRegions(s)) for (const c of region.contents ?? []) out.push({ content: c, node: region, frame: region.id });
  return out;
}

export function findContent(s, id) {
  return id ? allContents(s).find((x) => x.content.id === id) ?? null : null;
}

/** Where a content is drawn, in px of the screen: `cells` (its group of cells) and `box` (less the margin). */
export function contentBoxes(s, c) {
  const f = findContent(s, c.id);
  if (!f) throw new Error(`contenuto inesistente: ${c.id}`);
  const F = frameOf(s, f.frame);
  const cells = boxesIn(F, { ...c, margin: 0, padding: 0, position: "flow" }).cells;
  return { cells, box: shrink(cells, c.margin) };
}

/** A new content ("media" or "text"; "image" is a media) in a frame (`in`: a region's id; default the screen) over its cells. */
function addContent0(s, kind0, props = {}) {
  const kind = kindOf(kind0);
  if (!CONTENT_KINDS.includes(kind)) throw new Error(`tipo di contenuto non valido: ${kind} (${CONTENT_KINDS.join(", ")})`);
  const node = frameOf(s, props.in).node;
  if (node.body) throw new Error(`${node.id} è un body container: contiene pagine, non contenuti`);
  node.contents ??= [];
  const ids = everyId(s);
  const cid = props.id !== undefined ? text(String(props.id), 60).trim() : "";
  if (cid && ids.has(cid)) throw new Error(`id già usato: ${cid}`);
  const c = { id: cid || nextId(ids, kind), kind, cells: { cols: pairRef(node, "columns", props.cols ?? [1, node.columns.length]), rows: pairRef(node, "rows", props.rows ?? [1, node.rows.length]) } };
  contentProps(c, props, true, remBase(s));
  if (props.style) {
    const st = findStyle(s, props.style);
    if (!st || st.kind !== kind) throw new Error(`stile inesistente per un ${kind}: ${props.style}`);
    linkStyle(c, st);
  }
  node.contents.push(c);
  return c;
}

/** Changes a content: name, margin, cols, rows (its cells), and for a text: text, size, align, valign. */
function setContent0(s, id, props) {
  const f = findContent(s, id);
  if (!f) throw new Error(`contenuto inesistente: ${id}`);
  const c = f.content;
  // style: another style, or null to unlink (the values stay)
  if (props.style !== undefined) {
    if (props.style === null || props.style === "") delete c.style;
    else {
      const st = findStyle(s, String(props.style));
      if (!st || st.kind !== c.kind) throw new Error(`stile inesistente per un ${c.kind}: ${props.style}`);
      linkStyle(c, st);
    }
  }
  // linked: its style's values change the style (and every content linked to it)
  const own = { ...props };
  if (c.style) {
    const ofStyle = {};
    for (const k of STYLE_PROPS[c.kind] ?? []) {
      if (own[k] !== undefined) ofStyle[k] = own[k];
      delete own[k];
    }
    if (Object.keys(ofStyle).length) setStyle(s, c.style, ofStyle);
  }
  contentProps(c, own, false, remBase(s));
  if (props.cols !== undefined) c.cells.cols = pairRef(f.node, "columns", props.cols);
  if (props.rows !== undefined) c.cells.rows = pairRef(f.node, "rows", props.rows);
  return c;
}

export function removeContent(s, id) {
  const f = findContent(s, id);
  if (!f) throw new Error(`contenuto inesistente: ${id}`);
  f.node.contents.splice(f.node.contents.indexOf(f.content), 1);
  return f.content;
}

// ------------------------------------------------------------------ styles

export function findStyle(s, id) {
  return (s.styles ?? []).find((x) => x.id === id) ?? null;
}

/** The contents linked to a style. */
export function styled(s, id) {
  return allContents(s).filter((x) => x.content.style === id).map((x) => x.content);
}

/**
 * A new style: its values from the content `from` (which gets linked to it) or given (size, align,
 * valign for a text), with a name.
 */
export function addStyle(s, { id, name, kind, from, ...values } = {}) {
  s.styles ??= [];
  const src = from ? findContent(s, String(from))?.content : null;
  if (from && !src) throw new Error(`contenuto inesistente: ${from}`);
  const k = src?.kind ?? kind ?? "text";
  if (!STYLE_PROPS[k]) throw new Error(`stili solo per: ${Object.keys(STYLE_PROPS).join(", ")}`);
  const ids = everyId(s);
  const sid = id !== undefined ? text(String(id), 60).trim() : "";
  if (sid && ids.has(sid)) throw new Error(`id già usato: ${sid}`);
  const st = { id: sid || nextId(ids, "style"), name: "", kind: k };
  st.name = text(String(name ?? ""), 200).trim() || st.id;
  styleValues(st, src ? { ...Object.fromEntries(STYLE_PROPS[k].map((p) => [p, src[p]])), ...values } : values, true, remBase(s));
  s.styles.push(st);
  if (src) linkStyle(src, st);
  return st;
}

/** Changes a style (name, values): every content linked to it takes the new values. */
export function setStyle(s, id, props) {
  const st = findStyle(s, id);
  if (!st) throw new Error(`stile inesistente: ${id}`);
  if (props.name !== undefined) st.name = text(String(props.name ?? ""), 200).trim() || st.id;
  styleValues(st, props, false, remBase(s));
  for (const c of styled(s, id)) linkStyle(c, st);
  return st;
}

/** Removes a style: its contents are unlinked and keep its values. */
export function removeStyle(s, id) {
  const i = (s.styles ?? []).findIndex((x) => x.id === id);
  if (i < 0) throw new Error(`stile inesistente: ${id}`);
  for (const c of styled(s, id)) delete c.style;
  return s.styles.splice(i, 1)[0];
}

/** The chain of regions from the screen to a region (outermost first). */
export function pathTo(s, id) {
  const out = [];
  let F = id ? frames(s).get(id) : null;
  while (F && F.id) {
    out.unshift(F.node);
    F = F.parent;
  }
  return out;
}

// ------------------------------------------------------------------ MCP edits

export const OPS_HELP = `Schema wireframe (tipo "interface" nel file: layout di una schermata). La schermata ha un formato (ratio): "9:16" = 1080×1920, "16:9" = 1920×1080 (default), "4:3" = 1280×960, "1:1" = 1280×1280; 1rem = 16px su tutti. fixed = true: schermata "fixed", finita (una window form); false: pagina "flow" a scorrimento (un sito web): non usa il formato ma una larghezza (width: "xs" 375, "sm" 540, "md" 720, "lg" 960, "xl" 1140, "xxl" 1320 px, i container di Bootstrap, o "hd" 1920, il default), le righe della schermata sono solo in px, ognuna con la sua altezza, e la pagina è alta quanto la loro somma (se ne vedono 1080 px alla volta, 812 con xs); null: non ancora scelto (l'editor lo chiede all'utente: impostalo con op fixed se lo sai). È divisa in colonne (columns, da sinistra a destra) e righe (rows, dall'alto in basso): ogni colonna o riga ha un id (col-N, row-N) e una misura in percentuale della larghezza/altezza del suo spazio ("%") o in pixel fissi ("px"); le misure riempiono sempre lo spazio. Cambiando rapporto le misure in px restano, quelle in % si adeguano.
Le region sono rettangoli sopra un gruppo di celle; ogni region ha a sua volta colonne e righe (all'inizio una sola di 100%) che dividono il suo contenuto (dentro il bordo meno il padding), e region dentro di sé. Gli id sono unici in tutto lo schema. Le op cut, split e region lavorano sulla schermata o, con in: "region-N", dentro quella region.
- {op:"ratio", ratio} cambia il formato (della schermata fixed) · {op:"width", width} la larghezza di una pagina flow (xs, sm, md, lg, xl, xxl, hd) · {op:"fixed", fixed:true|false} schermata fixed o pagina flow (passando a flow le righe diventano px) · {op:"row", size?} (solo flow) una riga in fondo alla pagina, alta size px (default 240)
- in una pagina flow, sulle righe della schermata: size cambia solo quella riga (la pagina si allunga o accorcia), delete accorcia la pagina, split accetta px (o % dell'altezza della schermata; "*" = il resto della schermata), unit non vale
- riga-sezione (sito web con sezioni riusabili): {op:"section", id:"row-N", file:"header.schema"} (solo una riga della schermata di una pagina flow, vuota) la riga contiene un altro schema wireframe della cartella, disposto alla larghezza della pagina: è riservata (niente region né contenuti, niente cut, size o trascinamento) ed è alta quanto lo schema incluso (flow: la sua pagina; fixed: la sua schermata), letto ora; un'inclusione circolare (anche indiretta) o un file non raggiungibile è un errore · file:null la scollega (resta una riga della stessa altezza)
- {op:"cut", axis:"columns"|"rows", at, unit?, in?} taglia in due la colonna (o riga) che contiene la posizione at, in px dal bordo sinistro (o alto) del suo spazio, o in % con unit:"%"; i due pezzi hanno l'unità di quello tagliato (a % il primo è arrotondato al punto intero, a px ai 10 px; free:true per non arrotondare)
- {op:"size", id, size, unit?, with?} misura di una colonna o riga in unit ("%" o "px", di default la sua): la colonna (riga) with prende la differenza, di default la successiva (la precedente per l'ultima)
- {op:"unit", id, unit?} passa una colonna o riga da px a % o viceversa (default: l'altra unità), con la stessa misura di adesso
- {op:"swap", id} scambia una colonna (o riga) con la successiva: ognuna tiene la sua misura e il suo contenuto (le region sopra una sola delle due si spostano con lei)
- {op:"split", axis, sizes, in?} sostituisce tutte le colonne (o righe) con le misure date, es. ["25%", "300px", "*"] ("*" = il resto, al massimo una)
- {op:"region", cols, rows, in?, name?, color?, margin?, padding?, position?, x?, y?, w?, h?, repeat?, id?} una region sopra il gruppo di celle dalla colonna cols[0] a cols[1] e dalla riga rows[0] a rows[1] dello spazio (id o numeri da 1; una sola = [n]); margin = spazio in px tra le celle e il suo bordo, padding = spazio in px dentro il bordo (default 0); id automatico region-N, nome di default l'id, colore il primo libero di una serie
- {op:"set", id, name?, color?, margin?, padding?, cols?, rows?, position?, x?, y?, w?, h?} cambia una region (cols e rows: le sue celle nello spazio che la contiene). position "flow" (default: sulle celle) o "absolute": la region non sta più sulle celle ma nel rettangolo x, y, w, h in px dall'angolo in alto a sinistra del contenuto dello spazio che la contiene, sempre dentro di esso (il margin non conta); passando ad absolute parte da dove è, tornando a flow prende le celle che tocca
- {op:"media", cols, rows, in?, name?, media?, margin?, id?} un media (per ora un segnaposto) sopra il gruppo di celle, come una region flow: occupa tutte le celle meno il margin (niente padding); media "image" (default) o "video" dice cosa sarà (cambia solo l'icona); id media-N ({op:"image"} è lo stesso)
- {op:"text", cols, rows, in?, name?, text?, size?, align?, valign?, margin?, id?} un testo sopra il gruppo di celle: text = ciò che dice (si vede nel canvas), name = il nome in legenda, size + unit ("rem" default, o "px"; 1rem = 16px; un testo nuovo senza size è 1rem; size senza unit = px; unit da sola = stessa dimensione nell'altra unità), align "left" (default) | "center" | "right" | "justify", valign "top" (default) | "middle" | "bottom"; id text-N
- {op:"form", cols, rows, in?, name?, color?, columns?, gapX?, gapY?, label?, source?, fields?, margin?, id?} una form sopra il gruppo di celle (come un media): columns = quanti campi affiancati (1-12, default 1), gapX / gapY = spazio in px tra i campi (default 16), label = "top" (default) o "left" (dove sta l'etichetta di ogni campo), source = "local" (default: i campi stanno nello schema) o "linked" (i campi vengono da un'entity di uno schema relational: link = {file, entity}, l'editor prende i campi alla sua apertura), fields = [{label, text, type}] con type "text" | "number" | "datetime" | "dropdown" (un riquadro col testo; number con le freccette su/giù, datetime con l'orologio, dropdown con la freccia in giù); id form-N; {op:"set", id:"form-N", …} con gli stessi campi (fields sostituisce tutta la lista)
- {op:"set", id:"media-N"|"text-N", name?, margin?, cols?, rows?, media?, text?, size?, unit? (solo unit: stessa dimensione nell'altra unità), align?, valign?, style?} cambia un contenuto (style: lo collega a uno stile, null lo scollega; se è collegato, size/align/valign cambiano lo stile e tutti i suoi testi)
- {op:"style", name, from?, size?, unit?, align?, valign?, id?} uno stile di testo (id style-N): i valori da un testo esistente (from, che resta collegato) o dati; {op:"text", …, style} crea un testo con quello stile
- {op:"set", id:"style-N", name?, size?, unit?, align?, valign?} cambia uno stile e tutti i testi collegati · {op:"delete", id:"style-N"} lo elimina (i testi tengono i valori)
- repeater: {op:"region", …, repeat: true | {by:"count", count} | {by:"height", height} | {source:"region-N"}} (source: un body container; un item per ogni sua pagina e il primo testo dell'item mostra l'etichetta della pagina; source null lo scollega) una region che ripete il suo contenuto in verticale: count item uguali, oppure item alti height px finché ci stanno (l'ultimo tagliato); colonne, righe, region e contenuti (in: l'id del repeater) sono quelli del primo item, gli altri ne sono copie; sempre flow · {op:"set", id, repeat:{…}} cambia come ripete
- body container: {op:"set", id:"region-N", body:true|false} una region vuota diventa (o non è più, perdendo le pagine) un body container, che non ha contenuti suoi ma pagine: altri schemi wireframe della cartella del progetto · {op:"set", id, pages:[{label, file}], preview?} le sue pagine (label di default Page-01…; preview = numero da 1, file o label della pagina mostrata dentro il container; null = nessuna)
- {op:"delete", id} elimina un contenuto (media-N, text-N); una region (con quelle dentro e i loro contenuti); oppure una colonna o riga: il suo spazio va a una vicina in % (prima la precedente), altrimenti alla precedente (alla successiva per la prima)
- {op:"description", text, append?} testo della scheda Description · {op:"clear"} torna a una sola colonna e una sola riga senza region (tiene rapporto, fixed e descrizione)`;

/** Applies the MCP edits (all or none: works on a copy). Returns { schema, results }. */
export function applyOps(schema, ops) {
  if (!Array.isArray(ops) || !ops.length) throw new Error("ops deve essere una lista non vuota");
  const s = structuredClone(schema);
  const results = [];
  ops.forEach((op, i) => {
    try {
      results.push(applyOp(s, op));
    } catch (e) {
      throw new Error(`op ${i + 1} (${op?.op ?? "?"}): ${e.message}`);
    }
  });
  return { schema: normalize(s), results };
}

/** Where a region is: its cells, and its border box in px of the screen. */
function regionText(s, r) {
  const { box } = regionBoxes(s, r);
  const body = r.body ? `; BODY CONTAINER (non ha contenuti suoi: le pagine sono altri schemi wireframe che ci vanno dentro): ${r.body.pages.length ? r.body.pages.map((p, i) => `${i + 1}. "${p.label}" = ${JSON.stringify(p.file)}${p.preview ? " (in anteprima)" : ""}`).join("; ") : "nessuna pagina"}` : "";
  return regionPlace(s, r, box) + body;
}

function regionPlace(s, r, box) {
  if (r.position === "absolute") {
    return `colore ${r.color}, absolute (non sulle celle) a x=${r.rect.x} y=${r.rect.y} ${r.rect.w}×${r.rect.h} px dentro lo spazio che la contiene, bordo da (${Math.round(box.x)}, ${Math.round(box.y)}) dello schermo, padding ${r.padding}`;
  }
  const span = (k) => (r.cells[k][0] === r.cells[k][1] ? r.cells[k][0] : `${r.cells[k][0]}…${r.cells[k][1]}`);
  const base = `colore ${r.color}, colonne ${span("cols")}, righe ${span("rows")}, bordo da (${Math.round(box.x)}, ${Math.round(box.y)}) ${Math.round(box.w)}×${Math.round(box.h)} px, margin ${r.margin}, padding ${r.padding}`;
  if (!r.repeat) return base;
  const { item, items } = regionBoxes(s, r);
  const how = r.repeat.by === "height" ? `item alti ${r.repeat.height} px, ne stanno ${items} (l'ultimo ${items * item.h > regionBoxes(s, r).inner.h + 0.5 ? "tagliato" : "intero"})` : `${r.repeat.count} item uguali alti ${Math.round(item.h)} px`;
  const fed = r.repeat.source ? `, un item per ogni pagina del body container ${r.repeat.source} "${findRegion(s, r.repeat.source)?.name ?? ""}" (il primo testo dell'item mostra l'etichetta della pagina)` : "";
  return `REPEATER: ${how}${fed}; il contenuto descritto (colonne, righe, region, contenuti) è quello del primo item, gli altri sono copie; ${base}`;
}

const styleText = (s, st) => `${textSizeText(st)}${st.unit === "rem" ? ` (${+textPx(s, st).toFixed(2)}px)` : ""}, ${st.align}/${st.valign}`;

/** Where a content is and what it has. */
function contentText(s, c) {
  const { box } = contentBoxes(s, c);
  const span = (k) => (c.cells[k][0] === c.cells[k][1] ? c.cells[k][0] : `${c.cells[k][0]}…${c.cells[k][1]}`);
  const where = `colonne ${span("cols")}, righe ${span("rows")}, riquadro da (${Math.round(box.x)}, ${Math.round(box.y)}) ${Math.round(box.w)}×${Math.round(box.h)} px, margin ${c.margin}`;
  const style = c.style ? `, stile ${c.style} "${findStyle(s, c.style)?.name ?? ""}"` : "";
  if (c.kind === "media") return `${c.media === "video" ? "un video" : "un'immagine"} (segnaposto), ${where}`;
  if (c.kind === "form") {
    const shown = shownFields(c);
    const fields = c.source === "linked"
      ? `campi presi dall'entity ${c.link?.entity || "(nessuna)"} dello schema ${JSON.stringify(c.link?.file ?? "")}${shown.length ? `: ${shown.map((f, i) => `${i + 1}. ${JSON.stringify(f.label)} ${f.type}`).join("; ")}` : ": nessun campo visibile"}${(c.link?.fields ?? []).some((f) => f.hidden) ? ` (nascosti: ${c.link.fields.filter((f) => f.hidden).map((f) => f.label).join(", ")})` : ""}`
      : c.fields.length ? `campi: ${c.fields.map((f, i) => `${i + 1}. ${JSON.stringify(f.label)} ${f.type}${f.text ? ` (testo ${JSON.stringify(f.text)})` : ""}`).join("; ")}` : "nessun campo";
    return `una form colore ${c.color}, ${c.columns} ${c.columns === 1 ? "colonna" : "colonne"} di campi, spaziatura ${c.gapX}px in orizzontale e ${c.gapY}px in verticale, etichette ${c.label === "left" ? "a sinistra" : "sopra"}, ${where}; ${fields}`;
  }
  return c.kind === "text" ? `${where}, ${textSizeText(c)}${c.unit === "rem" ? ` (${+textPx(s, c).toFixed(2)}px)` : ""}, allineato ${c.align}/${c.valign}${style}: ${JSON.stringify(c.text)}` : where;
}

const frameName = (frame) => (frame ? `dentro ${frame}` : "schermata");
const listText = (s, axis, frame) => `${axis} (${frameName(frame)}): ${layout(s, axis, frame).map((x) => `${x.seg.id} ${sizeText(x.seg)}`).join(", ")}`;
const frameArg = (s, v) => {
  if (v === undefined || v === null || v === "") return "";
  if (!findRegion(s, String(v))) throw new Error(`region inesistente: ${v}`);
  return String(v);
};

function applyOp(s, op) {
  if (!isObj(op)) throw new Error("ogni op è un oggetto");
  switch (op.op) {
    case "ratio": {
      const r = setRatio(s, op.ratio);
      const [w, h] = RATIOS[r];
      return `schermo ${r} (${w}×${h} px)${isFlow(s) ? ": vale per la schermata fixed; questa pagina flow ha la sua larghezza (op width)" : ""}`;
    }
    case "width": {
      const w = WIDTHS[setWidth(s, op.width)];
      return `pagina larga ${w.label}: ${w.px} px${isFlow(s) ? "" : " (vale quando la pagina è flow; questa schermata fixed usa il suo formato)"}`;
    }
    case "fixed": {
      setFixed(s, op.fixed === true || op.fixed === "fixed");
      return s.fixed ? "schermata fixed (finita, window form)" : `pagina flow (a scorrimento, sito web), alta ${pageSize(s)[1]} px: righe in px`;
    }
    case "section": {
      const id = String(op.id ?? "");
      const file = op.file === null || op.file === false ? null : String(op.file ?? "");
      const row = setSection(s, id, file);
      return row.section ? `${id} è la sezione ${JSON.stringify(row.section.file)}: riservata, alta quanto lo schema incluso` : `${id} non è più una sezione`;
    }
    case "row": {
      const row = addRow(s, op.size ?? FLOW_ROW);
      return `creata ${row.id} di ${row.size}px in fondo alla pagina, ora alta ${pageSize(s)[1]} px`;
    }
    case "cut": {
      const axis = checkAxis(String(op.axis ?? ""));
      const frame = frameArg(s, op.in);
      const total = axisTotal(s, axis, frame);
      const at = Number(op.at);
      if (!Number.isFinite(at)) throw new Error(`at non valido: ${op.at}`);
      const fresh = cut(s, axis, op.unit === "%" ? (at / 100) * total : at, { free: op.free === true, frame });
      return `creata ${fresh.id}; ${listText(s, axis, frame)}`;
    }
    case "size": {
      const { seg } = setSize(s, String(op.id ?? ""), op.size, op.unit, op.with === undefined ? undefined : String(op.with));
      const f = findSeg(s, seg.id);
      return `${seg.id} = ${sizeText(seg)}; ${listText(s, f.axis, f.frame)}`;
    }
    case "unit": {
      const seg = setUnit(s, String(op.id ?? ""), op.unit);
      const f = findSeg(s, seg.id);
      return `${seg.id} = ${sizeText(seg)}; ${listText(s, f.axis, f.frame)}`;
    }
    case "swap": {
      const r = swapNext(s, String(op.id ?? ""));
      return `scambiate ${r.a.id} e ${r.b.id}; ${listText(s, r.axis, r.frame)}`;
    }
    case "split": {
      const axis = checkAxis(String(op.axis ?? ""));
      const frame = frameArg(s, op.in);
      split(s, axis, op.sizes, frame);
      return listText(s, axis, frame);
    }
    case "region": {
      const r = addRegion(s, { ...op, in: frameArg(s, op.in) });
      return `creata ${r.id} "${r.name}" ${regionText(s, r)}`;
    }
    case "media":
    case "image":
    case "form":
    case "text": {
      const c = addContent(s, op.op, { ...op, in: frameArg(s, op.in) });
      return `creato ${c.id} "${c.name}" ${contentText(s, c)}`;
    }
    case "style": {
      const st = addStyle(s, op);
      return `creato ${st.id} "${st.name}" (${styleText(s, st)})${op.from ? `, collegato a ${op.from}` : ""}`;
    }
    case "set": {
      if (findStyle(s, String(op.id ?? ""))) {
        const st = setStyle(s, String(op.id), op);
        return `modificato ${st.id} "${st.name}" (${styleText(s, st)}), ${styled(s, st.id).length} testi collegati`;
      }
      if (findContent(s, String(op.id ?? ""))) {
        const c = setContent(s, String(op.id), op);
        return `modificato ${c.id} "${c.name}" ${contentText(s, c)}`;
      }
      const r = setRegion(s, String(op.id ?? ""), op);
      return `modificata ${r.id} "${r.name}" ${regionText(s, r)}`;
    }
    case "delete": {
      if (findStyle(s, String(op.id ?? ""))) {
        removeStyle(s, String(op.id));
        return `eliminato ${op.id} (i testi tengono i valori)`;
      }
      if (findContent(s, String(op.id ?? ""))) {
        removeContent(s, String(op.id));
        return `eliminato ${op.id}`;
      }
      if (findRegion(s, String(op.id ?? ""))) {
        removeRegion(s, String(op.id));
        return `eliminata ${op.id}`;
      }
      const r = removeSeg(s, String(op.id ?? ""));
      return `eliminata ${op.id}; ${listText(s, r.axis, r.frame)}`;
    }
    case "description": {
      const t = text(String(op.text ?? ""), 100000);
      s.description = op.append && s.description ? `${s.description}\n${t}` : t;
      return "descrizione dello schema aggiornata";
    }
    case "clear": {
      const e = empty();
      s.columns = e.columns;
      s.rows = e.rows;
      s.regions = [];
      s.contents = [];
      return "una sola colonna e una sola riga, nessuna region né contenuto";
    }
    default:
      throw new Error(`op sconosciuta: ${op.op}`);
  }
}

// ------------------------------------------------------------------ text for the AI chat

/** A readable description: the screen, its columns and rows, the regions (with theirs), the description. */
export function describe(s) {
  const [w, h] = screenSize(s);
  const lines = [];
  const kind = s.fixed === true ? "fixed: finita (window form, non scorre)"
    : s.fixed === false ? `flow: una pagina a scorrimento (sito web) alta ${pageSize(s)[1]} px, di cui si vede ${h} px alla volta; righe in px, ognuna con la sua altezza`
    : "tipo non ancora scelto (fixed o flow): l'editor lo chiede all'utente; se lo sai impostalo con op fixed";
  if (isFlow(s) && !Array.isArray(s.viewport)) lines.push(`Pagina flow larga ${widthOf(s).label}: ${w} px (${widthOf(s).tip}), ${kind}.`);
  else lines.push(`Schermata ${s.ratio} di ${w}×${h} px, ${kind}.`);
  lines.push(`${s.columns.length} colonne × ${s.rows.length} righe = ${s.columns.length * s.rows.length} zone. Le misure in % sono della larghezza (colonne) o dell'altezza (righe) del loro spazio e si adeguano se cambia; quelle in px restano.`);
  const map = frames(s);
  const lists = (F, pad) => {
    for (const axis of AXES) {
      const total = axis === "rows" ? F.h : F.w;
      const L = layoutF(F, axis);
      const parts = L.map((x) => {
        const other = x.seg.unit === "px" ? `${round2((x.px / total) * 100)}%` : `${Math.round(x.px)}px`;
        const sec = !F.id && x.seg.section ? ` — SEZIONE ${JSON.stringify(x.seg.section.file)}: riservata, alta quanto lo schema incluso` : "";
        return `${x.seg.id} ${sizeText(x.seg)} (${other}), da ${Math.round(x.start)} a ${Math.round(x.end)} px${sec}`;
      });
      if (!F.id) {
        lines.push("", axis === "columns" ? "COLONNE (da sinistra):" : "RIGHE (dall'alto):");
        for (const p of parts) lines.push(`  ${p}`);
      } else lines.push(`${pad}  ${axis === "columns" ? "colonne" : "righe"} interne: ${parts.join("; ")}`);
    }
  };
  lists(map.get(""), "");
  const regions = allRegions(s);
  if (regions.length) {
    lines.push("", "REGION (rettangoli sopra gruppi di celle; il bordo sta dentro le celle meno il margin, il contenuto dentro il bordo meno il padding ed è diviso dalle colonne e righe interne della region, misurate dal suo bordo sinistro e alto; le region rientrate stanno dentro quella sopra):");
    for (const { region: r, depth } of regions) {
      const pad = "  ".repeat(depth);
      const F = map.get(r.id);
      lines.push(`${pad}  ${r.id} "${r.name}" ${regionText(s, r)}; contenuto da (${Math.round(F.x)}, ${Math.round(F.y)}) ${Math.round(F.w)}×${Math.round(F.h)} px`);
      if (r.columns.length > 1 || r.rows.length > 1) lists(F, pad);
    }
  } else lines.push("", "REGION: nessuna.");
  const contents = allContents(s);
  if (contents.length) {
    lines.push("", "CONTENUTI (sulle celle dello spazio che li contiene, come le region flow; occupano tutte le celle meno il margin):");
    for (const { content: c, frame } of contents) lines.push(`  ${c.id} ${c.kind} "${c.name}" ${frame ? `dentro ${frame}` : "sullo schermo"}, ${contentText(s, c)}`);
  } else lines.push("", "CONTENUTI: nessuno.");
  if ((s.styles ?? []).length) {
    lines.push("", "STILI (i testi collegati hanno i loro valori; cambiarne uno cambia tutti):");
    for (const st of s.styles) lines.push(`  ${st.id} "${st.name}" ${st.kind} ${styleText(s, st)}, ${styled(s, st.id).map((c) => c.id).join(", ") || "nessun testo"}`);
  }
  lines.push("", s.description.trim() ? `DESCRIZIONE:\n${s.description.trim()}` : "DESCRIZIONE: (vuota)");
  return lines.join("\n");
}
