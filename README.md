# Schemes

Claude Code plugin for drawing **graphical schemes** that explain to Claude what to do. Schemes live in `.schema` files (JSON) in a project folder, are edited in a web editor, and Claude reads and changes them in real time via MCP.

![The Schemes editor with a Wireframe scheme](docs/images/wireframe.png)

## Why

Schemes is not a tool for producing diagrams: it is a way to **give input to the AI**. A scheme is not the result of the work, it is the brief: you draw what you have in mind and Claude reads it.

What passes through a scheme is far more useful and precise than a prompt:

- **No ambiguity**: positions, sizes, connections and colors are exact. "The sidebar is 280 px, the menu is a list linked to the body pages" leaves nothing to guess; the same thing in words does.
- **Structure, not prose**: entities and their foreign keys, the branches of a flow, the regions of a screen, the layers of an architecture are read by Claude as data (`schemes_read`), not interpreted from a paragraph.
- **Nothing gets lost**: a long prompt forgets details along the way; a scheme keeps all of them in one place, with a legend and a description that say what each color, icon and block means.
- **It stays**: the scheme is a file in the project. You change it and ask again, instead of rewriting the prompt; Claude can also edit it live to show you what it understood, and keep its own notes in it (the AI tab).

## Scheme types

Five types, chosen with **+ New**. Each one has its own page:

| | Type | What it is for |
|---|---|---|
| [![Flowchart](docs/images/flow.png)](docs/flowchart.md) | [**Flowchart**](docs/flowchart.md) (`flow`) | a flow diagram with start, process, decision and end blocks connected by arrows |
| [![Software](docs/images/software.png)](docs/software.md) | [**Software**](docs/software.md) (`software`) | the architecture of an application: services and application parts, connected by links and grouped |
| [![Relational](docs/images/relational.png)](docs/relational.md) | [**Relational**](docs/relational.md) (`relational`) | entities with a title, properties and a note, connected by links and grouped |
| [![Wireframe](docs/images/wireframe.png)](docs/wireframe.md) | [**Wireframe**](docs/wireframe.md) (`interface` in the file) | the layout of a screen (16:9, 9:16, 1:1 or 4:3) or of a scrolling web page (Xs to HD wide), divided into columns and rows |
| [![Grid](docs/images/grid.png)](docs/grid.md) | [**Grid**](docs/grid.md) (`grid`) | a grid of colored cells, icons, rectangles, lines and texts |

## Installation

Requires Node 20 or newer. No dependencies and no build.

From GitHub (account `pillopk`), once, from a terminal:

```powershell
claude plugin marketplace add pillopk/claude-plugin-schemes
```

```powershell
claude plugin install schemes@schemes-local
```

**Updates**: in `/plugin` → Marketplaces → `schemes-local` turn on auto-update (or add `"autoUpdate": true` next to its `source` in `extraKnownMarketplaces` of the user settings). Claude Code then installs every new published version (a new `version` in `plugin.json`) by itself; it loads at the next launch. By hand: `claude plugin marketplace update schemes-local` and `claude plugin update schemes@schemes-local`.

The plugin applies to all Claude Code sessions (terminal and desktop app, user scope). To try a local copy in a single session, without installing it: `claude --plugin-dir "<folder>"`.

## Usage

- `/schemes:open [scheme]`: Claude asks for the project folder (usually a `schemes` folder, the last used one is suggested), then gives the editor address (`http://127.0.0.1:47931/`, or the first free port after it).
- You draw the scheme, write the descriptions in the legend and in the Description tab, then ask Claude to look at it ("guarda lo schema").

## Editor

- **Top bar** (like Facet): name of the linked chat, one tab per open scheme (amber dot = unsaved changes; red dot = its file changed on disk while it had unsaved changes: a bar over the canvas offers **Reload from disk**, which drops them, or **Keep mine**, and the next save overwrites the file), and on the right **+ New** (new scheme named after the type plus a number, e.g. `relational-1`, `software-2`, not yet on disk) and **+ Open** (`.schema` files in the folder, each with its type on the right: Flowchart, Software, Relational, Wireframe, Grid; `?` if it cannot be read; the same list is used by Import legend and by the subprocess link).
- **Pin on linked elements**: in all schemes, an element linked to other files (a Flowchart subprocess with its scheme, a Wireframe form linked to a relational scheme, a Body Container with pages, a Software object, link or group with Links) has on the canvas a small dot of its own color with the pin icon (dark or white, whichever is readable), inside its shape at the top right (for a link, at the top right of the description). It appears only when the link exists; it is not in the PNG.
- **Top-left toolbar** (icons only, the same for all scheme types):
  - **Save** (Ctrl+S): asks to confirm the name; if the file already exists it asks whether to overwrite it.
  - **Export image** (Ctrl+E): asks for the name, the format (**PNG**, or **SVG** with vector shapes and text, sharp at any size), the background (**Transparent**, the default, **White** or **Black**; not for a Wireframe, whose screen keeps its own color with nothing around it) and the size in pixels of a cell (minimum 16, default 24, presets 16/24/32/48/64; a Wireframe is exported at the real size of its screen), and downloads `<name>.png` or `<name>.svg` from the browser (downloads folder). The editor grid is never in the image; on a white background very light lines and texts are darkened so they stay readable. In a Grid scheme a checkbox, off by default, adds the names of rectangles and lines to the image; texts are always there. Claude, instead, with `schemes_export`, writes the file next to the scheme.
  - **Import legend**: the same file list as Open; choosing a scheme adds its colors and icons with their descriptions to the legend (not the cells, nor rectangles, lines or texts). Entries already present keep their description, unless it is still the default one.
  - **Select and move** (S), in all scheme types: you draw a dashed white area between two grid intersections; the icon in the center moves it together with whatever it fully contains, and the red **bin** next to it deletes that content after a confirmation (Ctrl+Z brings it back). In the Grid: colored cells and icons, rectangles, lines and texts; as in a spreadsheet, moved cells replace those where they land. In the Grid there are two icons in the center: the first (arrows) moves, the second (copy) drags a copy of the content, the original stays and the copies of rectangles, lines and texts get new names. During any drag with the left button, pressing the right button cancels it and leaves the tool selected. In the Relational: the entities, with their links and groups. In the Flowchart: the blocks, with their arrows. In the Software, as in the Grid, there is also the copy icon. Right button: the area disappears (a second right click deselects the tool).
- **Text size** (top right, Relational and Flowchart only): a number field with − and + for the size of the scheme's texts, 8 to 32 px (default 13), saved in the file; the other texts follow in proportion, and so do the exported images. Software sets the font of each object instead; Grid and Wireframe have none.
- **Canvas**: infinite grid, the wheel zooms (cells from 8 to 128 px), drag with the right or middle button to pan. In the schemes with Select (Grid, Relational, Flowchart, Software) a drag with the left button that starts on empty space, with no tool, draws the Select area directly (the tool turns on with it, only if the area holds something: an empty one just goes; and goes off as soon as the right button is pressed, even to pan); in the Wireframe it pans. The **right click** cancels: first the drag in progress, then the editing of an element, then the tool. With a dialog open (in all scheme types) the right click, anywhere, closes it like Cancel, without touching the canvas underneath. Esc does the same. Ctrl+Z / Ctrl+Y undo and redo.
- **Numeric fields** (in all dialogs: cell size of Export image, column and row sizes, margin, padding and X Y W H of regions): a box that accepts only numbers with **−** and **+** attached at the sides. A click changes by one step, holding it down repeats; the up and down arrows work too (Shift: ×10). On leaving the box an out-of-range value is brought back in; at the limits the button is turned off.
- **Right column**: tabs **Legend**, **Description** and, small, **AI** (in all scheme types). The AI tab shows the notes Claude writes for itself with `schemes_ai`: what the scheme represents, decisions, correspondences with the code. In the editor they can only be read; when there are some, the AI label lights up in the same yellow as tabs with unsaved changes.
  - Description: free text about the scheme, in a fixed-height box that grows when the text does not fit (the column scrolls). Below, **Links**: the scheme's links to other files, like the pages of a Body Container: editable name (by default the file name), file, open in the editor (if it is already open its tab is brought forward), remove; the dropdown below adds one of the schemes in the project folder (with its type). A file the server cannot find is marked in red, with a warning at the top. Applies to all scheme types (`docs` field of the scheme).

The tools at the bottom, the canvas and the legend change with the scheme type: see the page of each type.

## MCP tools

| Tool | What it does |
|---|---|
| `schemes_project` | project folder (active, last used, set/create) |
| `schemes_tabs` | open tabs and files in the folder |
| `schemes_open` | opens a `.schema` or creates a new one (`type`: `grid`, `relational`, `flow`, `wireframe` or `software`; `interface`, the type written in the file, works too) |
| `schemes_read` | the scheme as text: legend, cells (up to 40 rows per entry, then it says how many are missing; `json=true` has them all), ASCII map, description, what the user is doing (tool, element in edit mode, cell under the cursor) |
| `schemes_edit` | real-time changes. Grid: paint, icon, erase, rect, line, text, move_area, delete_area, set, move, delete, remove, label, description, clear. Relational: entity, property, move_property, link, group, set, move, delete, delete_area, label, kind, remove, description, clear. Flow: block, connect, group, set, move, delete, delete_area, label, recolor, description, clear. Wireframe: ratio, width, fixed, cut, size, unit, swap, split, region (also repeater), media, text, form, style, set, delete, description, clear. Software: node, link, group, set, move, delete, delete_area, entry, remove_entry, description, clear. All types: docs, doc, undoc (the scheme's links) |
| `schemes_ai` | the scheme's AI notes: reads them, replaces them or appends to them (only Claude writes them; the user sees them in the AI tab) |
| `schemes_icons` | searches icon names |
| `schemes_save` | saves (also under another name) |
| `schemes_export` | image of the scheme: `format` `png` (default) or `svg`, `background` `transparent` (default), `white` or `black` (not for a Wireframe), `cell` pixels per cell (minimum 16, default 24) and `names` for the names of rectangles and lines (default no); never with the grid |
| `schemes_import_legend` | adds to the legend the colors and icons of another scheme, with the descriptions |
| `schemes_close` | closes a tab |
| `schemes_screenshot` | image of the scheme for Claude (drawn by the open editor) |
