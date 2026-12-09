# Section rows in a Flow Interface — design

Date: 2026-12-07 · Status: draft, waiting for approval

## Why

To compose the pages of a website from reusable sections (header, hero, footer…): each section is its own Interface scheme, and a Flow page stacks them as rows.

## What

- In a **Flow** Interface, a row of the screen (not the rows inside a region) can become a **section row**: it holds another Interface scheme of the project folder, drawn inside it read only.
- **Width**: the section is laid out at the page's width (like a Body Container page: `viewport`, px stay, % adapt). It is not scaled.
- **Height**: the section's own height, never set by hand.
  - section is Flow → the height of its page (the sum of its rows, its own section rows included);
  - section is Fixed → the height of its screen (its ratio: 1080 for 16:9, 1920 for 9:16…).
  - The row's bottom border cannot be dragged, its measure opens no height dialog, a click on the bar does not cut it.
- **Reserved**: the row takes the whole width; no region, repeater or content can take its cells. Only a row that nothing touches can become a section row (otherwise an error asks to empty it first, like the Body Container).
- **No cycles**: a page cannot include itself, directly or through other sections (A → B → A).

## Non-goals

- Section rows in a Fixed screen, or in the rows inside a region.
- Editing the section from the page (it opens in its own tab).
- Scaling a section to fit the width.

## Approaches

1. **Height saved in the row, kept up to date by the editor** — chosen. The row stores the section's file and its last known height, so the model and the server always know the page's height without reading other files. The editor re-reads the sections every 5 s (like the Body Container pages, through `/api/scheme`, which also returns the live unsaved version of a section open in a tab) and updates the height. When the AI chat links a section with MCP, the server reads it once (`session.readScheme`).
2. Height computed by the server whenever it loads or saves a scheme, pushed to the open pages. More robust for the AI chat, but much more server code and a server-side cycle check. Not chosen.
3. Height not saved (editor only). Dropped: `schemes_read`, `pageSize` and the export would see a page of the wrong height.

## Design

**File**: a screen row of a flow page gets `section: { file, height? }` next to `id`, `unit: "px"`, `size`. `size` is the last known height (always px); it is what `pageSize` sums, so nothing else in the layout changes.

**Model** (`web/types/interface/model.js`, shared with the server):
- `sectionHeight(doc)`: Flow → `pageSize(doc)[1]`, Fixed → its screen height.
- setting / clearing a section on a row (MCP op `set` on a row id with `section: "file"` or `null`, or a dedicated op — builder's choice); refused on a non-flow page, on a row inside a region, on a row that regions or contents touch.
- updating a row's height from a section doc (used by editor and server); regions, cuts and drags refuse the cells of a section row.
- `schemes_read` lists section rows with their file and height (and `NON RAGGIUNGIBILE` when the file is missing); `OPS_HELP` documents the op.

**Server** (`server/tools.mjs`): after an edit that sets a section, read the file with `readScheme`, check for cycles (following the sections of the sections), set the height; error if the file is missing, not an Interface, or makes a cycle.

**Editor** (`web/types/interface/editor.js`):
- Row bar, on hover over a normal flow row's measure: a new **Section** button → a dialog with a dropdown of the folder's Interface schemes (`/api/schemes?type=interface`), without this one and those that would make a cycle.
- A section row's measure shows the height and the file name, with a section icon; on hover: **open** (`/api/open-linked`), **unlink** (back to a normal row, same height), **delete**.
- Drawing: like `drawBodies`, the section doc laid out in the row with `viewport = [page width, height]`, read only, with a label (file name) at the top left; missing / unreadable file → keep the last height, red error over the row.
- Polling: the sections join `loadPages` (every 5 s and on tab open); a changed height updates the row (an unsaved change of the page, amber dot).

**Docs**: `docs/interface.md`, `docs/format.md`, `CLAUDE.md`; a test in `tests/interface.test.mjs` (height from Flow and Fixed sections, reserved row, cycle refused).

## Calls I made (to check)

- Fixed section → the height of **the section's** screen, not the page's.
- Sections inside a section are drawn too (read recursively, up to the usual 12 levels).
- Export image draws the sections (otherwise a composed page exports empty); the Body Container preview stays out of the export as today.
- A height change coming from a section marks the page as unsaved but is not an undo step.

## Left to the builder

Op name and shape, the section icon, the exact look of the label and error, how the editor does the cycle check (fetching the chain, or a small server endpoint).
