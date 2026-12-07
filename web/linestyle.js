// The style of a line: solid or one of three dashes. Used by the links of the Relational and of the
// Software, the arrows of the Flowchart and the lines of the Grid scheme; `dash` in the file, only
// when the line is not solid. No DOM: the server imports it through the models.

export const LINE_STYLES = ["solid", "dashed", "dotted", "dashdot"];
export const LINE_STYLE_NAMES = { solid: "Solid", dashed: "Dashed", dotted: "Dotted", dashdot: "Dash-dot" };

/** The dash of a line read from a file: a known style other than solid, or undefined (solid). */
export function dashOf(v) {
  return LINE_STYLES.includes(v) && v !== "solid" ? v : undefined;
}

/** Sets `o.dash` from an edit (undefined = unchanged, null or "solid" = solid); throws on an unknown style. */
export function setDash(o, v) {
  if (v === undefined) return;
  if (v === null || v === "solid") {
    delete o.dash;
    return;
  }
  if (!LINE_STYLES.includes(v)) throw new Error(`tratto non valido: ${JSON.stringify(v)} (solid, dashed, dotted, dashdot)`);
  o.dash = v;
}

/** The dash pattern of a style for a line `w` px wide ([] = solid), for setLineDash and stroke-dasharray. */
export function dashPattern(style, w) {
  const u = Math.max(1, w);
  if (style === "dashed") return [5 * u, 3 * u];
  if (style === "dotted") return [u, 2 * u];
  if (style === "dashdot") return [6 * u, 2.5 * u, u, 2.5 * u];
  return [];
}

/** The stroke-dasharray attribute (with a leading space) of a style for an SVG line `w` px wide, or "". */
export function dashAttr(style, w) {
  const p = dashPattern(style, w);
  return p.length ? ` stroke-dasharray="${p.map((n) => Math.round(n * 100) / 100).join(" ")}"` : "";
}

/** How a line is drawn, for the text of schemes_read ("" when solid). */
export function dashText(style) {
  return { dashed: " tratteggiata", dotted: " punteggiata", dashdot: " tratto-punto" }[style] ?? "";
}

/** The `dash` field in the help of the MCP edits. */
export const DASH_HELP = `dash = tratto della linea: "solid" (continua, default), "dashed" (tratteggiata), "dotted" (punteggiata) o "dashdot" (tratto-punto)`;
