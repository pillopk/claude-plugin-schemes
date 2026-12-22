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
| [**Wireframe Fixed**](docs/wireframe.md#fixed-screen) | [![Wireframe Fixed](docs/images/wireframe.png)](docs/wireframe.md#fixed-screen) | the layout of a screen that does not scroll (16:9, 9:16, 1:1 or 4:3), divided into columns and rows: an application window, a dialog, a form |
| [**Wireframe Flow**](docs/wireframe.md#flow-page) | [![Wireframe Flow](docs/images/wireframe-flow.png)](docs/wireframe.md#flow-page) | a web page that scrolls (Xs to HD wide), as tall as its rows, with section rows that reuse other wireframes |
| [**Grid**](docs/grid.md) | [![Grid](docs/images/grid.png)](docs/grid.md) | a grid of colored cells, icons, rectangles, lines and texts, on one or more layers |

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

## MCP tools

| Tool | What it does |
|---|---|
| `schemes_project` | project folder (active, last used, set/create) |
| `schemes_tabs` | open tabs and files in the folder |
| `schemes_open` | opens a `.schema` or creates a new one (`type`: `grid`, `relational`, `flow`, `wireframe` or `architecture`; `interface` and `software`, the types written in the files, work too) |
| `schemes_read` | the scheme as text: legend, cells (up to 40 rows per entry, then it says how many are missing; `json=true` has them all), ASCII map, description, what the user is doing (tool, element in edit mode, cell under the cursor, a Grid's selected layer); a Grid with layers: one section and map per layer |
| `schemes_edit` | real-time changes. Grid: paint, icon, erase, rect, line, text, move_area, delete_area, set, move, delete, remove, label, description, clear, layer, layer_delete, layer_rename, layer_move (the drawing ops take `layer`, default the one selected in the editor). Relational: entity, property, move_property, link, group, set, move, delete, delete_area, label, kind, remove, description, clear. Flow: block, connect, group, set, move, delete, delete_area, label, recolor, description, clear. Wireframe: ratio, width, fixed, cut, size, unit, swap, split, region (also repeater), media, text, form, style, set, delete, description, clear. Architecture: node, link, group, set, move, delete, delete_area, entry, remove_entry, description, clear. All types: docs, doc, undoc (the scheme's links) |
| `schemes_ai` | the scheme's AI notes: reads them, replaces them or appends to them (only the AI chat writes them; the user sees them in the AI tab) |
| `schemes_icons` | searches icon names |
| `schemes_save` | saves (also under another name) |
| `schemes_export` | image of the scheme: `format` `png` (default) or `svg`, `background` `transparent` (default), `white` or `black` (not for a Wireframe), `cell` pixels per cell (minimum 16, default 24) and `names` for the names of rectangles and lines (default no); `layer` for one layer of a Grid only; never with the grid |
| `schemes_import_legend` | adds to the legend the colors and icons of another scheme, with the descriptions |
| `schemes_close` | closes a tab |
| `schemes_screenshot` | image of the scheme for the AI chat (drawn by the open editor); `layer` for one layer of a Grid only |

## Editor

A web editor in the browser (`/schemes:open` gives its address), where you and the AI chat work on the same scheme at the same time: every change of either shows at once in the other.

- **Tabs and files**: one tab per open scheme; **+ New** makes a scheme of any type, **+ Open** opens a dialog with the tree of the project folder, to open one or more schemes and to rename or delete files and folders.
- **Docs**: the guide to the editor, inside the editor, with an **Examples** page that opens the plugin's sample schemes (they can be changed, not saved).
- **Toolbar**: Save, Export image (PNG or SVG, with a transparent, white or black background), Import legend (the colors and icons of another scheme) and Select, to move, copy or delete a whole area.
- **Canvas**: an infinite grid with zoom from 25% to 400% and buttons to fit the scheme, undo and redo; the right click cancels what is in progress.
- **Grid layers**: a panel at the bottom left to add, delete, rename, reorder and hide layers and to show them all, only the selected one, or the selected one with those above at 50%; Ctrl + wheel changes layer.
- **Right column**: the **Legend**, where each color, icon and shape gets the meaning the AI chat reads; the **Description**, with links to other files; the **AI** notes the AI chat keeps on the scheme.
- **Links between schemes**: a subprocess, a form, a Body Container or an Architecture element can lead to other schemes, opened with a click.
- **Changes on disk**: a scheme changed by someone else while open is reloaded, or, with unsaved changes, you choose which version to keep.

All the details: [Editor](docs/editor.md), and the page of each scheme type.
