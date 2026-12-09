# Schemes

AI chat plugin for drawing **graphical schemes** that explain to the AI chat what to do. Schemes live in `.schema` files (JSON) in a project folder, are edited in a web editor, and the AI chat reads and changes them in real time via MCP.

![The Schemes editor with every kind of scheme: Wireframe, Flowchart, Grid, Architecture and Relational](docs/images/patchwork.png)

## Why

Schemes is not a tool for producing diagrams: it is a way to **give input to the AI**. A scheme is not the result of the work, it is the brief: you draw what you have in mind and the AI chat reads it.

What passes through a scheme is far more useful and precise than a prompt:

- **No ambiguity**: positions, sizes, connections and colors are exact. "The sidebar is 280 px, the menu is a list linked to the body pages" leaves nothing to guess; the same thing in words does.
- **Structure, not prose**: entities and their foreign keys, the branches of a flow, the regions of a screen, the layers of an architecture are read by the AI chat as data (`schemes_read`), not interpreted from a paragraph.
- **Nothing gets lost**: a long prompt forgets details along the way; a scheme keeps all of them in one place, with a legend and a description that say what each color, icon and block means.
- **It stays**: the scheme is a file in the project. You change it and ask again, instead of rewriting the prompt; the AI chat can also edit it live to show you what it understood, and keep its own notes in it (the AI tab).

## Scheme types

Five types, chosen with **+ New**; a Wireframe is then either Fixed or Flow. Each type has its own page:

| Type | | What it is for |
|---|---|---|
| [**Flowchart**](docs/flowchart.md) | [![Flowchart](docs/images/flow.png)](docs/flowchart.md) | a flow diagram with start, process, decision and end blocks connected by arrows |
| [**Architecture**](docs/architecture.md) | [![Architecture](docs/images/architecture.png)](docs/architecture.md) | the architecture of an application: services and application parts, connected by links and grouped |
| [**Relational**](docs/relational.md) | [![Relational](docs/images/relational.png)](docs/relational.md) | entities with a title, properties and a note, connected by links and grouped |
| [**Wireframe Fixed**](docs/wireframe.md#fixed-or-flow) | [![Wireframe Fixed](docs/images/wireframe.png)](docs/wireframe.md#fixed-or-flow) | the layout of a screen that does not scroll (16:9, 9:16, 1:1 or 4:3), divided into columns and rows: an application window, a dialog, a form |
| [**Wireframe Flow**](docs/wireframe.md#fixed-or-flow) | [![Wireframe Flow](docs/images/wireframe-flow.png)](docs/wireframe.md#fixed-or-flow) | a web page that scrolls (Xs to HD wide), as tall as its rows, with section rows that reuse other wireframes |
| [**Grid**](docs/grid.md) | [![Grid](docs/images/grid.png)](docs/grid.md) | a grid of colored cells, icons, rectangles, lines and texts |

## Installation

Requires Node 20 or newer. No dependencies and no build.

From GitHub (account `pillopk`), once, from a terminal:

```powershell
claude plugin marketplace add pillopk/claude-plugin-schemes
```

```powershell
claude plugin install schemes@schemes-local
```

**Updates**: in `/plugin` → Marketplaces → `schemes-local` turn on auto-update (or add `"autoUpdate": true` next to its `source` in `extraKnownMarketplaces` of the user settings). The AI chat then installs every new published version (a new `version` in `plugin.json`) by itself; it loads at the next launch. By hand: `claude plugin marketplace update schemes-local` and `claude plugin update schemes@schemes-local`.

The plugin applies to all AI chat sessions (terminal and desktop app, user scope). To try a local copy in a single session, without installing it: `claude --plugin-dir "<folder>"`.

## Usage

- `/schemes:open [scheme]`: the AI chat asks for the project folder if the chat has none yet (usually a `schemes` folder, the last used one is suggested; a chat that already had one finds it again), then gives the editor address (`http://127.0.0.1:47931/`, or the first free port after it). Each chat keeps its port: when the AI chat restarts, the chat's editor comes back at the same address and a page still open reconnects by itself (a bar over the canvas says when it is not connected). The server stops with its chat, also when the AI chat is closed without stopping it; a previous server of the same chat still holding the port is replaced.
- You draw the scheme, write the descriptions in the legend and in the Description tab, then ask the AI chat to look at it ("guarda lo schema").

## Editor

- **Top bar** (like Facet): name of the linked chat, one tab per open scheme (amber dot = unsaved changes; red dot = its file changed on disk while it had unsaved changes: a bar over the canvas offers **Reload from disk**, which drops them, or **Keep mine**, and the next save overwrites the file), and on the right **+ New** (new scheme named after the type plus a number shared by all types, e.g. `relational-1`, then `architecture-2`, then `wireframe-3`, not yet on disk) and **+ Open** (below); both are off until the AI chat has chosen the project folder, and meanwhile an amber band at the bottom of the page says so and how to choose it (`/schemes:open`).
- **+ Open**: a dialog in the middle of the page with the tree of the project folder at the top: folders first, then `.schema` files (other files are not shown). A click on a file selects it, Ctrl+click adds it to the selection (or takes it out), and **Open** at the bottom right, on when something is selected, opens the selected files, or brings their tabs forward; a double click opens a file at once (an open file has its name in cyan). When a tab of a selected file has unsaved changes the dialog asks first: **Keep the changes**, or **Back to the original** (the file as it is on disk, the changes dropped). A click on a folder closes or opens it. All folders are closed the first time; the two icon buttons before the filter close or open every folder, and the dialog opens again as it was left: the same folders open, the same scroll (kept in the browser, per project folder). Each file row shows its kind (Flowchart, Architecture, Relational, Wireframe, Grid; `?` if it cannot be read), its last change and, on the right, **Rename** and **Delete**; each folder row has **New folder inside**, **Rename** and **Delete** (the folder and everything in it); **New folder** at the bottom creates one in the project folder. Keys: arrows (the file reached is selected), Enter to open the selection, F2 to rename, Delete to delete, Esc (or a right click) to close; the filter at the top keeps the files whose path contains the text. A rename keeps the `.schema` extension, gives the scheme the new name too, and moves the open tabs with their unsaved changes; a delete asks first (which tabs close, which schemes link to what goes away) and can't be undone. The links of other schemes are not rewritten: the dialog lists the schemes that link to what is renamed or deleted. Nothing outside the project folder can be touched. Import legend and the subprocess link still use a drop-down list of the project's schemes with a filter.
- **Docs**: the guide to the editor's interface, in the editor itself. The **Docs** button (top right, before + New) opens its tab, first in the top bar, or brings it forward; it opens by itself when the editor starts with no scheme open. A home page explains the common parts (top bar, toolbars, zoom, mouse, keyboard, dialogs, Description and AI), one page per scheme type its own; the column on the right goes from one to another. The tab is only in the page: the AI chat does not see it and it is not saved.
- **Examples**: a page of the Docs tab lists the plugin's sample schemes, one per kind (for the Wireframe the two main ones, `application` and `site-home`: their pages and sections open from them), each with what it shows and an **Open** button. An example opens straight from the plugin's folder, nothing is copied into the project folder, and no project folder is needed. It works like any other scheme: you and the AI chat can change it, its links open the other examples. But **it can't be saved** (Save is off, also as a copy), and closing it drops the changes without asking; its tab has a lightbulb and a bar over the canvas says so.
- **Pin on linked elements**: in all schemes, an element linked to other files (a Flowchart subprocess with its scheme, a Wireframe form linked to a relational scheme, a Body Container with pages, an Architecture object, link or group with Links) has on the canvas a small dot of its own color with the pin icon (dark or white, whichever is readable), inside its shape at the top right (for a link, at the top right of the description). It appears only when the link exists; it is not in the PNG.
- **Top-left toolbar** (icons only, the same for all scheme types):
  - **Save** (Ctrl+S): asks to confirm the name; if the file already exists it asks whether to overwrite it.
  - **Export image** (Ctrl+E): asks for the name, the format (**PNG**, or **SVG** with vector shapes and text, sharp at any size), the background (**Transparent**, the default, **White** or **Black**; not for a Wireframe, whose screen keeps its own color with nothing around it) and the size in pixels of a cell (minimum 16, default 24, presets 16/24/32/48/64; a Wireframe is exported at the real size of its screen), and downloads `<name>.png` or `<name>.svg` from the browser (downloads folder). The editor grid is never in the image; on a white background very light lines and texts are darkened so they stay readable. In a Grid scheme a checkbox, off by default, adds the names of rectangles and lines to the image; texts are always there. The AI chat, instead, with `schemes_export`, writes the file next to the scheme.
  - **Import legend**: the same file list as Open; choosing a scheme adds its colors and icons with their descriptions to the legend (not the cells, nor rectangles, lines or texts). Entries already present keep their description, unless it is still the default one.
  - **Select and move** (S), in all scheme types: you draw a dashed white area between two grid intersections; the icon in the center moves it together with whatever it fully contains, and the red **bin** next to it deletes that content after a confirmation (Ctrl+Z brings it back). In the Grid: colored cells and icons, rectangles, lines and texts; as in a spreadsheet, moved cells replace those where they land. In the Grid there are two icons in the center: the first (arrows) moves, the second (copy) drags a copy of the content, the original stays and the copies of rectangles, lines and texts get new names. During any drag with the left button, pressing the right button cancels it and leaves the tool selected. In the Relational: the entities, with their links and groups. In the Flowchart: the blocks, with their arrows. In the Architecture, as in the Grid, there is also the copy icon. Right button: the area disappears (a second right click deselects the tool).
- **Text size** (top right, Relational and Flowchart only): a number field with − and + for the size of the scheme's texts, 8 to 32 px (default 13), saved in the file; the other texts follow in proportion, and so do the exported images. Architecture sets the font of each object instead; Grid and Wireframe have none.
- **Canvas**: infinite grid, the wheel zooms (25% to 400%, cells of 8 to 128 px), drag with the right or middle button to pan. In the schemes with Select (Grid, Relational, Flowchart, Architecture) a drag with the left button that starts on empty space, with no tool, draws the Select area directly (the tool turns on with it, only if the area holds something: an empty one just goes; and goes off as soon as the right button is pressed, even to pan); in the Wireframe it pans. The **right click** cancels: first the drag in progress, then the editing of an element, then the tool. With a dialog open (in all scheme types) the right click, anywhere, closes it like Cancel, without touching the canvas underneath. Esc does the same. Ctrl+Z / Ctrl+Y undo and redo.
- **Zoom bar** (bottom right, the same in every scheme): three fit buttons, **height** (vertical arrows: all the scheme from top to bottom), **width** (horizontal arrows: from left to right) and **all** (F), then **−**, the zoom and **+** (the keys - and +). Fitting one axis centers the scheme along it; along the other it is centered if it fits, otherwise the view stays where it was. The zoom is a percentage in every scheme: a click on the number opens a menu with the usual sizes (25, 50, 75, 100, 150, 200 and 400%), a double click goes to 100%. 100% is a cell of 32 px (from 25% to 400%: cells of 8 to 128 px); in the Wireframe it is the screen at its real size (from 5% to 400%).
- **Numeric fields** (in all dialogs: cell size of Export image, column and row sizes, margin, padding and X Y W H of regions): a box that accepts only numbers with **−** and **+** attached at the sides. A click changes by one step, holding it down repeats; the up and down arrows work too (Shift: ×10). On leaving the box an out-of-range value is brought back in; at the limits the button is turned off.
- **Right column**: tabs **Legend**, **Description** and, small, **AI** (in all scheme types). The AI tab shows the notes the AI chat writes for itself with `schemes_ai`: what the scheme represents, decisions, correspondences with the code. In the editor they can only be read; when there are some, the AI label lights up in the same yellow as tabs with unsaved changes.
  - Description: free text about the scheme, in a fixed-height box that grows when the text does not fit (the column scrolls). Below, **Links**: the scheme's links to other files, like the pages of a Body Container: editable name (by default the file name), file, open in the editor (if it is already open its tab is brought forward), remove; the dropdown below adds one of the schemes in the project folder (with its type). A file the server cannot find is marked in red, with a warning at the top. Applies to all scheme types (`docs` field of the scheme).

The tools at the bottom, the canvas and the legend change with the scheme type: see the page of each type.

## MCP tools

| Tool | What it does |
|---|---|
| `schemes_project` | project folder (active, last used, set/create) |
| `schemes_tabs` | open tabs and files in the folder |
| `schemes_open` | opens a `.schema` or creates a new one (`type`: `grid`, `relational`, `flow`, `wireframe` or `architecture`; `interface` and `software`, the types written in the files, work too) |
| `schemes_read` | the scheme as text: legend, cells (up to 40 rows per entry, then it says how many are missing; `json=true` has them all), ASCII map, description, what the user is doing (tool, element in edit mode, cell under the cursor) |
| `schemes_edit` | real-time changes. Grid: paint, icon, erase, rect, line, text, move_area, delete_area, set, move, delete, remove, label, description, clear. Relational: entity, property, move_property, link, group, set, move, delete, delete_area, label, kind, remove, description, clear. Flow: block, connect, group, set, move, delete, delete_area, label, recolor, description, clear. Wireframe: ratio, width, fixed, cut, size, unit, swap, split, region (also repeater), media, text, form, style, set, delete, description, clear. Architecture: node, link, group, set, move, delete, delete_area, entry, remove_entry, description, clear. All types: docs, doc, undoc (the scheme's links) |
| `schemes_ai` | the scheme's AI notes: reads them, replaces them or appends to them (only the AI chat writes them; the user sees them in the AI tab) |
| `schemes_icons` | searches icon names |
| `schemes_save` | saves (also under another name) |
| `schemes_export` | image of the scheme: `format` `png` (default) or `svg`, `background` `transparent` (default), `white` or `black` (not for a Wireframe), `cell` pixels per cell (minimum 16, default 24) and `names` for the names of rectangles and lines (default no); never with the grid |
| `schemes_import_legend` | adds to the legend the colors and icons of another scheme, with the descriptions |
| `schemes_close` | closes a tab |
| `schemes_screenshot` | image of the scheme for the AI chat (drawn by the open editor) |
