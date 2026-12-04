# Schemes

Claude Code plugin for drawing **graphical schemes** that explain to Claude what to do. Schemes live in `.schema` files (JSON) in a project folder, are edited in a web editor, and Claude reads and changes them in real time via MCP.

![The Schemes editor with an Interface scheme](docs/images/interface.png)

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
| [![Relational](docs/images/relational.png)](docs/relational.md) | [**Relational**](docs/relational.md) (`relational`) | entities with a title, properties and a note, connected by links |
| [![Flowchart](docs/images/flow.png)](docs/flowchart.md) | [**Flowchart**](docs/flowchart.md) (`flow`) | a flow diagram with start, process, decision and end blocks connected by arrows |
| [![Interface](docs/images/interface.png)](docs/interface.md) | [**Interface**](docs/interface.md) (`interface`) | the layout of a screen (16:9, 9:16, 1:1 or 4:3) divided into columns and rows |
| [![Software](docs/images/software.png)](docs/software.md) | [**Software**](docs/software.md) (`software`) | the architecture of an application: services and application parts, connected by links and grouped |
| [![Grid](docs/images/grid.png)](docs/grid.md) | [**Grid scheme**](docs/grid.md) (`grid`) | a grid of colored cells, icons, rectangles, lines and texts |

## Installation

```powershell
claude plugin marketplace add "<path>\schemes"
claude plugin install schemes@schemes-local
```

Requires Node 20 or newer. No dependencies and no build.

## Usage

- `/schemes:open [scheme]`: Claude asks for the project folder (usually a `schemes` folder, the last used one is suggested), then gives the editor address (`http://127.0.0.1:47931/`, or the first free port after it).
- You draw the scheme, write the descriptions in the legend and in the Description tab, then ask Claude to look at it ("guarda lo schema").

## Editor

- **Top bar** (like Facet): name of the linked chat, one tab per open scheme (amber dot = unsaved changes), and on the right **+ New** (new scheme named after the type plus a number, e.g. `relational-1`, `software-2`, not yet on disk) and **+ Open** (`.schema` files in the folder, each with its type on the right: Grid scheme, Relational, Flowchart, Interface, Software; `?` if it cannot be read; the same list is used by Import legend and by the subprocess link).
- **Pin on linked elements**: in all schemes, an element linked to other files (a Flowchart subprocess with its scheme, an Interface form linked to a relational scheme, a Body Container with pages, a Software object, link or group with Links) has on the canvas a small dot of its own color with the pin icon (dark or white, whichever is readable), inside its shape at the top right (for a link, at the top right of the description). It appears only when the link exists; it is not in the PNG.
- **Top-left toolbar** (icons only, the same for all scheme types):
  - **Save** (Ctrl+S): asks to confirm the name; if the file already exists it asks whether to overwrite it.
  - **Export PNG** (Ctrl+E): asks for the name and the size in pixels of a cell (minimum 16, default 24, presets 16/24/32/48/64) and downloads `<name>.png` from the browser (downloads folder). A checkbox, off by default, adds the names of rectangles and lines to the image; texts are always there. Claude, instead, with `schemes_export`, writes the file next to the scheme.
  - **Import legend**: the same file list as Open; choosing a scheme adds its colors and icons with their descriptions to the legend (not the cells, nor rectangles, lines or texts). Entries already present keep their description, unless it is still the default one.
  - **Select and move** (S), in all scheme types: you draw a dashed white area between two grid intersections; the icon in the center moves it together with whatever it fully contains. In the Grid: colored cells and icons, rectangles, lines and texts; as in a spreadsheet, moved cells replace those where they land. In the Grid there are two icons in the center: the first (arrows) moves, the second (copy) drags a copy of the content, the original stays and the copies of rectangles, lines and texts get new names. During any drag with the left button, pressing the right button cancels it and leaves the tool selected. In the Relational: the entities, with their links. In the Flowchart: the blocks, with their arrows. Right button: the area disappears (a second right click deselects the tool).
- **Canvas**: infinite grid, the wheel zooms (cells from 8 to 128 px), drag with the right or middle button (or the left one with no tool) to pan. The **right click** cancels: first the drag in progress, then the editing of an element, then the tool. With a dialog open (in all scheme types) the right click, anywhere, closes it like Cancel, without touching the canvas underneath. Esc does the same. Ctrl+Z / Ctrl+Y undo and redo.
- **Numeric fields** (in all dialogs: cell size of Export PNG, column and row sizes, margin, padding and X Y W H of regions): a box that accepts only numbers with **−** and **+** attached at the sides. A click changes by one step, holding it down repeats; the up and down arrows work too (Shift: ×10). On leaving the box an out-of-range value is brought back in; at the limits the button is turned off.
- **Right column**: tabs **Legend**, **Description** and, small, **AI** (in all scheme types). The AI tab shows the notes Claude writes for itself with `schemes_ai`: what the scheme represents, decisions, correspondences with the code. In the editor they can only be read; when there are some, the AI label lights up in the same yellow as tabs with unsaved changes.
  - Description: free text about the scheme, in a fixed-height box that grows when the text does not fit (the column scrolls). Below, **Links**: the scheme's links to other files, like the pages of a Body Container: editable name (by default the file name), file, open in the editor (if it is already open its tab is brought forward), remove; the dropdown below adds one of the schemes in the project folder (with its type). A file the server cannot find is marked in red, with a warning at the top. Applies to all scheme types (`docs` field of the scheme).

The tools at the bottom, the canvas and the legend change with the scheme type: see the page of each type.

## MCP tools

| Tool | What it does |
|---|---|
| `schemes_project` | project folder (active, last used, set/create) |
| `schemes_tabs` | open tabs and files in the folder |
| `schemes_open` | opens a `.schema` or creates a new one (`type`: `grid`, `relational`, `flow`, `interface` or `software`) |
| `schemes_read` | the scheme as text: legend, cells (up to 40 rows per entry, then it says how many are missing; `json=true` has them all), ASCII map, description, what the user is doing (tool, element in edit mode, cell under the cursor) |
| `schemes_edit` | real-time changes. Grid: paint, icon, erase, rect, line, text, move_area, set, move, delete, remove, label, description, clear. Relational: entity, property, move_property, link, set, move, delete, label, kind, remove, description, clear. Flow: block, connect, set, move, delete, label, recolor, description, clear. Interface: ratio, fixed, cut, size, unit, swap, split, region (also repeater), media, text, form, style, set, delete, description, clear. Software: node, link, group, set, move, delete, entry, remove_entry, description, clear. All types: docs, doc, undoc (the scheme's links) |
| `schemes_ai` | the scheme's AI notes: reads them, replaces them or appends to them (only Claude writes them; the user sees them in the AI tab) |
| `schemes_icons` | searches icon names |
| `schemes_save` | saves (also under another name) |
| `schemes_export` | PNG of the scheme, with `cell` pixels per cell (minimum 16, default 24) and `names` for the names of rectangles and lines (default no) |
| `schemes_import_legend` | adds to the legend the colors and icons of another scheme, with the descriptions |
| `schemes_close` | closes a tab |
| `schemes_screenshot` | image of the scheme for Claude (drawn by the open editor) |

## Structure

- `server/`: MCP (stdio) and HTTP (127.0.0.1, SSE events) server in plain Node. The server keeps the live document of each tab: editor and Claude change it there, Save writes it to file. Tabs (including unsaved drafts) are remembered per chat.
- `web/`: editor. `schema.js` is the common format; each scheme type has its own folder in `types/` with model (shared with the server), editor and legend: `types/grid/`, `types/relational/`, `types/flow/`, `types/interface/` and `types/software/`. `pickers.js` contains the color palette and the icon picker, common to the types. `app.js` is the shell: it chooses editor and legend based on the type of the active tab. A new type is added with a folder in `types/`, registered in `schema.js` (model) and in `KINDS` of `app.js` (editor, legend, PNG).
- `examples/`: sample schemes (not included in the package). **Test server**: `npm run serve` (`scripts/serve.mjs`, port 47993; another one with `node scripts/serve.mjs <port>`) starts only the web editor, without MCP, with `examples/` as the project folder: + Open lists its schemes and Save writes there; at every start no tab is open. `dungeon-map.schema`: a Grid with a small game level (two rooms, a door that opens with the key, treasure and monsters, a safe zone and water); `order-flow.schema`: a Flowchart with how an order is handled (stock check, reorder from the supplier, a loop over the items, shipping as a subprocess); `master-data.schema`: a Relational with the registry of customers, suppliers and products (19 entities: Party with the roles Customer, Supplier and Agent, addresses, contacts, bank accounts, products with categories, units of measure, VAT rates, price lists and prices, supplier products, support tables), with the field types (and data types) in the legend and the arrows from foreign keys; `application.schema`: a Desktop 16:9 fixed Interface with the classic layout of an application (on the left the sidebar with logo, menu in a repeater and Settings anchored at the bottom; on the right header with title, search, notifications and avatar, and the body, a body container with the three pages `application-form-1/2/3` serving as the menu entries); `application-form-1.schema`: a fixed Interface with the header (the title) and a container with on the left a local form of ten fields in two columns (texts, a date, two dropdowns and a number) and on the right an image and a text; `application-form-2.schema` and `application-form-3.schema`: the same page for a supplier and for a product, with the form linked to the entities Supplier and Product of `master-data.schema` (a few hidden fields) and on the right the supplier's notes, or photo, description and video of the product; `website.schema`: a Software with the layered architecture of a classic website (Browser → Web server → API → Business layer → Database and Storage, in three groups Presentation, Application and Data, with the description of the layers). One test for each checks that it stays valid.
- `web/vendor/bootstrap-icons.svg`: Bootstrap Icons 1.13.2 (MIT license, `bootstrap-icons-LICENSE.txt`).
- Documentation: one page per scheme type in `docs/` (`grid.md`, `relational.md`, `flowchart.md`, `interface.md`, `software.md`, screenshots in `docs/images/`, retaken with `npm run screenshots`); file format: `docs/format.md`. Tests: `npm test` (`scripts/test.mjs`, also works with Node 20 on Windows); syntax: `npm run check`. Package: `npm run package`, which runs check and test first.
