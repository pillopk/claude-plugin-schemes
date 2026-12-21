# `.schema` file format

A `.schema` file is a JSON document (UTF-8). The outer part is the same for all scheme types; the `schema` object depends on the type.

```json
{
  "name": "office-floor",
  "type": "grid",
  "version": 1,
  "created": "2026-11-26T16:51:22.208Z",
  "modified": "2026-11-26T16:52:42.989Z",
  "schema": { … }
}
```

| Field | Meaning |
|---|---|
| `name` | scheme name, equal to the file name without extension (updated on save) |
| `type` | scheme type: `grid`, `relational`, `flow`, `interface` (the Wireframe) or `software` (the Architecture) |
| `version` | format version (currently `1`); the plugin rejects files of a newer version |
| `created`, `modified` | ISO 8601 dates of creation and last modification |
| `ai` | optional: the AI notes, a text written only by the AI chat (tool `schemes_ai`) that the editor shows read-only in the AI tab; the server ignores changes coming from the editor |
| `schema` | the scheme data, different for each type; in all types `description` (Description tab) and, optionally, `docs` |

`schema.docs` (optional, all types): `[{ "label": "Pages", "file": "application.schema" }]`, the scheme's links to other files shown under the description; `file` is a path relative to the project folder or absolute, `label` defaults to the file name without `.schema`. At most 100. The AI chat changes them with the `docs`, `doc` and `undoc` ops of `schemes_edit`.

## Type `grid` (Grid scheme)

```json
"schema": {
  "description": "Free text of the Description tab",
  "colors": [{ "color": "#c6e0b4", "label": "Escape route", "cells": [[1, 7], [2, 7]] }],
  "icons":  [{ "icon": "box-arrow-right", "label": "Emergency exit", "cells": [[0, 7]] }],
  "rects":  [{ "id": "rect-1", "label": "Meeting room", "x": 14, "y": 1, "w": 6, "h": 5, "color": "#ffffff" }],
  "lines":  [{ "id": "line-1", "label": "Fire door", "x1": 14, "y1": 7, "x2": 14, "y2": 9, "color": "#ffd966" }],
  "texts":  [{ "id": "text-1", "x": 30, "y": 5, "w": 7, "h": 3, "text": "Assembly point: the car park", "color": "#e9edf0" }]
}
```

- **Cells**: `[x, y]` pairs of integers (negative too), x to the right, y downward. A cell has at most one color and one icon: if it appears in several entries, the last one wins.
- **colors**: cell background. `color` in `#rrggbb` is the identity of the entry (one entry per color); `label` is the description in the legend (the hex value by default).
- **icons**: [Bootstrap Icons](https://icons.getbootstrap.com/) icons (file name without `.svg`); `label` defaults to the name.
- **rects**: borders on the grid lines. The corners are the intersections (x, y) and (x+w, y+h); `w`, `h` ≥ 1. `id` is generated (`rect-1`, `rect-2`, …) and stable, `label` is the text shown above the corner and in the legend.
- **lines**: horizontal or vertical segments on the grid lines, from (x1, y1) to (x2, y2); `id` `line-N`. `dash` (optional, written only if not solid): `"dashed"`, `"dotted"` or `"dashdot"`; no `dash` = solid.
- **texts.pointers** (optional): arrows `[{ "corner": "nw"|"ne"|"sw"|"se", "x", "y" }]` from a corner of the box to the center of cell (x, y), one per corner.
- **texts**: text boxes with the top-left corner on cell (x, y), `w` cells wide (at least 3) and `h` cells high. `h` follows the text: the editor measures it (two lines of text per cell); a file written by hand or by the AI chat may have an estimated value, which the editor corrects. `id` `text-N`; in the legend the description is `text`.
- The order of the entries is that of the legend (colors, icons, rectangles, lines, texts).
- **Layers** (optional): the five lists above are the bottom layer; `layers` holds the layers above it, bottom to top, each `{ "id": "layer-2", "name": "Furniture", "colors": [], "icons": [], "rects": [], "lines": [], "texts": [] }` with the same lists; `layer` (`{ "id", "name" }`) names the bottom one, written only when there are other layers or its name is not the default `layer-1` / `Layer 1`. A scheme of one layer is therefore the same file as before, and a file of an older version is one layer. The ids of rects, lines and texts are unique across the layers; a color (an icon) has the same `label` in every layer (one legend).

The server validates and cleans every document (lowercase colors, duplicate cells removed, diagonal lines straightened): a hand-written file with an error is rejected with a message saying what is wrong.

## Type `relational` (Relational)

Entities on a grid, each with a title, a list of properties and an optional note.

```json
"schema": {
  "description": "Free text of the Description tab",
  "props": [
    { "color": "#4472c4", "icon": "key", "label": "primary key" },
    { "color": "#4472c4", "icon": null, "label": "property-2" }
  ],
  "entities": [
    { "id": "entity-1", "x": 0, "y": 0, "w": 8, "h": 5, "title": "Customer", "color": "#4472c4",
      "note": "One per email address",
      "properties": [
        { "id": "prop-1", "name": "id", "color": "#4472c4", "icon": "key", "type": "int" },
        { "id": "prop-2", "name": "email", "color": "#4472c4", "icon": null }
      ] }
  ],
  "links": [
    { "id": "link-1", "from": { "id": "prop-1", "side": "r" }, "to": { "id": "entity-2", "side": "l" },
      "label": "", "start": false, "end": true, "color": "#c8cfd4" }
  ],
  "groups": [{ "id": "group-1", "name": "Customers", "color": "#5b9bd5", "padding": 1, "members": ["entity-1"] }]
}
```

- **entities**: boxes snapped to the grid. The top-left corner is cell (x, y); `w` is the width in cells (at least 4, default 8); `h` is the height in cells, which follows the content: the editor measures it, and for a file written by hand or by the AI chat it is estimated. `title` is required (empty becomes the `id`). `color` is the color of the title band, default `#4472c4`. `note` is present only if the entity shows the note. `id` is `entity-N`.
- **properties**: in order, top to bottom. `name` is the name; `color` is the color of the square, by default that of the entity; `icon` is a [Bootstrap Icons](https://icons.getbootstrap.com/) icon or `null`; `type` (optional, written only if present) is the data type, with names halfway between C# and T-SQL: `int` (int / int), `long` (long / bigint), `short` (short / smallint), `byte` (byte / tinyint), `bool` (bool / bit), `decimal(p,s)` (decimal / decimal, default 18,2), `float` (float / real, a small floating-point number: a ratio from 0 to 1), `double` (double / float), `string(n)` (string / nvarchar, no length = max), `char(n)` (string / nchar), `date` (DateOnly / date), `time` (TimeOnly / time), `datetime` (DateTime / datetime2), `guid` (Guid / uniqueidentifier), `binary(n)` (byte[] / varbinary); the size in parentheses when it has one and `?` at the end if it can be null (e.g. `"string(100)?"`, `"decimal(18,2)"`). On reading, C# and T-SQL names are accepted too (`nvarchar(100) null`, `bigint`, `Guid`, `money`…), saved in the form above. `id` is `prop-N`, unique across the whole scheme. A legend entry (`props`) can also have a `type`: it is the type of the new properties of that kind, and changing it from the legend changes it in all its properties.
- **links**: connections between two elements. Each end (`from`, `to`) is the title of an entity (its `id`) or a property (its `id`), on the left (`"l"`) or right (`"r"`) side of the box. `label` is the name, optional (empty by default): if present, it is visible on the canvas. `start` and `end` put an arrow at the start or end (default: only at the end). `color` defaults to light gray `#c8cfd4`. The same end can have several links. A link to an element that no longer exists is removed. `id` is `link-N`. `dash` (optional, written only if not solid): `"dashed"`, `"dotted"` or `"dashdot"`; no `dash` = solid.
- **groups** (optional): named rectangles around entities or other groups (nested), as in the Flowchart: `padding` = cells around the members (0-8, default 1), `color` default `#5b9bd5`. An element belongs to only one group and a group cannot contain whoever contains it. The rectangle is not written in the file: it is the box of the members plus the padding. Nonexistent members are removed and groups left empty are deleted. `id` is `group-N`.
- **Ids**: entities, properties, links and groups share the same ids, unique across the whole scheme. In a hand-written file, an element without an `id` or with an `id` already used earlier gets a new one that no other element in the file uses or mentions, so the links stay on the elements they pointed to.
- **props**: the legend. Each entry is a property *kind*, identified by color + icon; `label` is its description, default `property-N` (N sequential). Every color + icon combination used by a property has its entry: if missing, the server adds it.
- **fontSize** (optional, written only when it is not 13): the text size of the whole scheme in px, whole, 8-32, default 13: the size of the property names; titles, data types, notes, link labels and group names follow in proportion. The heights `h` follow it (measured by the editor, estimated by the server).

## Type `flow` (Flowchart)

Flowchart: blocks on a grid connected by arrows.

```json
"schema": {
  "description": "Free text of the Description tab",
  "colors": [{ "color": "#4472c4", "label": "steps" }],
  "blocks": [
    { "id": "block-1", "kind": "start", "x": 0, "y": 0, "w": 4, "h": 2, "text": "Start", "color": "#4472c4", "fill": false },
    { "id": "block-2", "kind": "decision", "x": -1, "y": 3, "w": 6, "h": 2, "text": "Valid?", "color": "#4472c4", "fill": false,
      "outputs": [{ "id": "out-1", "label": "Yes" }, { "id": "out-2", "label": "No" }] }
  ],
  "edges": [{ "id": "edge-1", "from": "block-1", "to": "block-2" }, { "id": "edge-2", "from": "block-2", "out": "out-2", "to": "block-1" }],
  "groups": [{ "id": "group-1", "name": "Login", "color": "#5b9bd5", "padding": 1, "members": ["block-1", "block-2"] }]
}
```

- **blocks**: `kind` is `start`, `process`, `decision`, `loop`, `subprocess`, `end` or `note`. The top-left corner is cell (x, y); `w` is the width in cells (default 4 for start and end, 6 for process and decision); `h` follows the text (the editor measures it; in a file written by hand or by the AI chat it is estimated). `color` defaults to `#4472c4`; `fill` says whether the color fills the block (`true`) or is only the border (`false`, the default). `id` is `block-N`.
- **outputs** (`decision` only): the outputs, at least one, each with a label; by default *Yes* and *No*. They sit on the bottom side of the block, left to right in their order. `id` is `out-N`, unique across the whole scheme.
- **file** (`subprocess` only, optional): the scheme that the subprocess represents, a path relative to the project folder or absolute (also without `.schema`). Only `.schema` files on the computer are considered: a network path (`\\server\folder`, `//server/folder`) is never checked or opened, and counts as missing.
- **groups** (optional): named rectangles around blocks or other groups (nested); `padding` = cells around the members (0-8, default 1), `color` default `#5b9bd5`. An element belongs to only one group and a group cannot contain whoever contains it. The rectangle is not written in the file: it is the box of the members plus the padding, and it follows them when they move. Nonexistent members are removed and groups left empty are deleted. `id` is `group-N`.
- **side** (`loop` only): `"r"` (default) or `"l"`, the side of its *loop* output.
- **pointers** (`note` only, optional): arrows `[{ "side": "n"|"e"|"s"|"w", "x", "y" }]` from the center of a side of the note (top, right, bottom, left) to the center of cell (x, y), one per side. An old `corner` (`nw`…) counts as the top or bottom side.
- **Connectors**: `start` has only an output (bottom), `end` only an input (top), `process` and `subprocess` one input and one output, `decision` one input and its outputs, `loop` one input (top) and two outputs, `loop` (on the side) and `out` (bottom), which in the arrows are in `out`; `note` has none.
- **edges**: arrows from an output (`from`, and `out` for a decision) to the input of `to`. An output has at most one arrow; an input can receive many. Invalid arrows (to a start, from an end, to the same block, from a nonexistent or already used output) are removed. `id` is `edge-N`. `label` (optional, written only if not empty): a text shown in the middle of the arrow; `color` (optional, written only if not the default light gray `#c8cfd4`); `dash` (optional, written only if not solid): `"dashed"`, `"dotted"` or `"dashdot"`; no `dash` = solid.
- **Ids**: blocks and arrows share the same ids (outputs have their own, `out-N`). As in the relational scheme, an element without an `id` or with an `id` already used gets a new one that no other element in the file uses or mentions.
- **colors**: the legend, one entry for every color used by the blocks, with the description (the hex value by default).
- **fontSize** (optional, written only when it is not 13): the text size of the whole scheme in px, whole, 8-32, default 13: the size of the blocks' text; notes, subprocess file names, output labels and group names follow in proportion. The heights `h` follow it.

## Type `interface` (Wireframe)

The layout of a screen, divided into columns and rows.

```json
"schema": {
  "description": "Free text of the Description tab",
  "ratio": "16:9",
  "fixed": true,
  "columns": [{ "id": "col-1", "unit": "px", "size": 300 }, { "id": "col-2", "unit": "%", "size": 84.38 }],
  "rows": [{ "id": "row-1", "unit": "%", "size": 10 }, { "id": "row-2", "unit": "%", "size": 90 }],
  "regions": [{
    "id": "region-1", "name": "Content", "color": "#4c9aff",
    "cells": { "cols": ["col-2", "col-2"], "rows": ["row-2", "row-2"] }, "margin": 24, "padding": 40,
    "columns": [{ "id": "col-3", "unit": "%", "size": 30 }, { "id": "col-4", "unit": "%", "size": 70 }],
    "rows": [{ "id": "row-3", "unit": "%", "size": 100 }],
    "regions": [{ "id": "region-2", "name": "Menu", "color": "#2ecc71", "cells": { "cols": ["col-3", "col-3"], "rows": ["row-3", "row-3"] },
                  "margin": 0, "padding": 0, "columns": [{ "id": "col-5", "unit": "%", "size": 100 }], "rows": [{ "id": "row-4", "unit": "%", "size": 100 }], "regions": [] }]
  }]
}
```

- **ratio**: the screen format. `"9:16"` = 1080×1920, `"16:9"` = 1920×1080 (default), `"4:3"` = 1280×960, `"1:1"` = 1280×1280. Older files with the phone screens `"mobile"` and `"mobile-landscape"` open as `"9:16"` and `"16:9"`. A flow page does not use it (it is the format it takes if it becomes fixed).
- **width** (a flow page): how wide the site is: `"xs"` = 375 px, `"sm"` = 540, `"md"` = 720, `"lg"` = 960, `"xl"` = 1140, `"xxl"` = 1320 (the max widths of Bootstrap's container) or `"hd"` = 1920 (default, also when the field is missing). The screen, the part seen at once, is that wide and 1080 px tall (812 at `"xs"`).
- **fixed**: `true` = **fixed** screen, finished (a window form); `false` = scrolling **flow** page (a website); `null` (a new scheme) = not yet chosen: the editor asks the user as soon as it shows the tab. In a flow page the screen rows are all in `px`, each with its own height (no other absorbs the difference), and the page is as tall as their sum; the screen of the `width` is the part visible without scrolling. The `%` rows of a flow file are converted to px (in % of the screen height). Columns and inner regions work as in a fixed screen.
- **section** (optional, only on a screen row of a flow page): `{ "file": "header.schema" }` makes the row a **section row**, holding another wireframe of the project folder (a path relative to it), laid out at the page's width. Its `unit` is `"px"` and its `size` is the last height known of the section (its page if flow, its screen if fixed or not chosen), kept in the file so the page's height needs no other file; editor and server update it when they read the section. No region or content of the screen covers a section row. A fixed screen has none (the field is dropped).
- **columns** (left to right) and **rows** (top to bottom): each with `id` (`col-N`, `row-N`, unique in the scheme), `unit` (`"%"` or `"px"`) and `size`. A `%` size is a part of the width (columns) or height (rows) of the screen, with at most two decimals; a `px` one is fixed, an integer. Every column or row is at least 8 px.
- The sizes of a list always fill the screen: the server adjusts them if they don't add up. The px ones stay, the % ones share the remaining space keeping the proportions (if all are in px, the last takes the rest). So, when `ratio` changes, the px columns and rows stay and the % ones adapt.
- **regions**: rectangles over a group of cells (the intersections of columns and rows) of the space that contains them, in `cells`: from column `cells.cols[0]` to `cells.cols[1]` and from row `cells.rows[0]` to `cells.rows[1]`, inclusive (ids of columns and rows, in order). `id` is `region-N` (unique across the whole scheme, together with those of columns and rows), `name` defaults to the id, `color` in `#rrggbb`. `margin` (px) is the space between the cells and the border of the region, `padding` (px) the space inside the border; default 0. A region on columns or rows that no longer exist is removed; when the last column (or row) of a region is cut, the region keeps the second piece too; when one at its ends is deleted, it moves to the one that takes over its space.
- **Regions inside regions**: each region has its own `columns` and `rows` (initially a single one of 100%), which divide its content, that is the cells minus the margin and minus the padding; the % sizes refer to that content, and if the region changes size they adapt like those of the screen when the ratio changes. Its `regions` sit on its cells, with the same rules, up to 12 levels. Deleting a region also removes those inside it. The first files, with `cols` and `rows` (the cells) directly on the region, are still read.
- **body** (optional): `{ "pages": [{ "label": "Page-01", "file": "home.schema", "preview": true }] }` makes the region a **body container**: no contents or regions of its own, but pages, other wireframes (`file`, path from the project folder) with a label; at most one has `preview: true` and it is the one the editor draws inside the container (laid out in its content as a screen). Only an empty, non-repeater region can be one.
- **repeat.source** (optional): the id of a body container; the repeater has one item for each of its pages (`count` follows the number of pages, at least 1) and the first text of the item shows, in each item, the label of the page. If the region is no longer a body container the link is removed.
- **position** (optional, default `"flow"`): `"absolute"` takes the region off the cells. Then `rect` `{ x, y, w, h }` (integer px) is its border, measured from the top-left corner of the content of the space that contains it; it always stays inside it (moved, then shrunk, if the space gets smaller) and is at least 8 px per side. The `margin` doesn't count. It keeps `cells`, the cells it returns to if it becomes `"flow"` again (if they no longer exist, the first ones of the space).
- **contents** (of the screen and of each region): the contents, on the cells of the space like flow regions (`cells`), which occupy all the cells minus the `margin` (px, default 0; no padding). `kind` is `"media"` or `"text"`, `id` `media-N` or `text-N` (unique in the scheme), `name` the name in the legend (default the id). A media for now is a placeholder; `media` is `"image"` (default) or `"video"` and only changes its icon. An `"image"` content of the first files is read as an image media (with its id). A text has `text` (what is seen on the canvas, default `"Text"`), `size` with `unit` `"rem"` (0.25–25, up to three decimals) or `"px"` (6–400, integers): a new text is `1` `"rem"`; a `size` without `unit` (the first files) is in px; 1rem = 16px, `align` `"left"` (default), `"center"`, `"right"` or `"justify"` (justified: all lines except the last of each paragraph reach both edges) and `valign` `"top"` (default), `"middle"` or `"bottom"`. A **form** (`kind: "form"`, id `form-N`) has `color`, `columns` (how many fields per row, 1–12, default 1), `gapX` and `gapY` (px between fields, default 16), `label` (`"top"`, default, or `"left"`: where the label of each field goes), `source` (`"local"`, default, or `"linked"`: the fields come from an entity of a relational scheme) and `fields`: `[{ "label", "text", "type" }]` with `type` `"text"`, `"number"`, `"datetime"` or `"dropdown"`. A linked form has `link`: `{ "file": "master-data.schema", "entity": "customer", "fields": [{ "label", "text", "type", "prop", "hidden"? }] }`: the file (path from the project folder), the id of the entity and the fields taken from its properties (`prop` is the id of the property, `hidden: true` = not shown); the editor re-reads them from the file every time the tab is opened. The form's own `fields` are kept for when it goes back to local. The fields sit inside the box minus 16 px, in rows of `columns`; a field is 40 px high (plus 24 for the label above). A content on cells that no longer exist is removed; deleting a region also removes its contents.
- **styles** (only in the root of the scheme): the text styles, `{ id: "style-N", name, kind: "text", size, align, valign }`. A text with `style` is linked to the style and has its values (also written in the text): changing the size or alignment of a linked text changes the style and all linked texts. A link to a style that no longer exists is removed (the text keeps its values); when a style is deleted the texts keep the values.
- **repeat** (optional): makes the region a **repeater**, always `"flow"`. `{ by, count, height }`: with `by: "count"` (default) the content is divided vertically into `count` equal items (1–200, default 3); with `by: "height"` the items are `height` px high (at least 8, default 120) and as many are shown as fit, the last one cut. Both values stay in the file. The `columns`, `rows`, `regions` and `contents` of the repeater are those of the **first item** (the % sizes refer to the item); the other items are copies of it.

## Type `software` (Architecture)

The architecture of an application: objects on a grid connected by links and grouped.

```json
"schema": {
  "description": "Free text of the Description tab",
  "legend": [{ "label": "service-1", "color": "#ed7d31", "size": 14, "icon": "database", "shape": "cylinder", "kind": "database" }],
  "nodes": [
    { "id": "node-1", "kind": "database", "shape": "cylinder", "x": 10, "y": 6, "w": 6, "h": 2, "text": "Orders DB", "color": "#ed7d31", "size": 14, "icon": "database" },
    { "id": "node-2", "kind": "api", "shape": "hexagon", "x": 10, "y": 0, "w": 6, "h": 2, "text": "Orders API", "color": "#4472c4", "size": 14, "icon": "plug" }
  ],
  "links": [{ "id": "link-1", "from": "node-2", "to": "node-1", "label": "SQL", "start": false, "end": true, "color": "#c8cfd4", "badge": true }],
  "groups": [{ "id": "group-1", "name": "Orders service", "color": "#5b9bd5", "padding": 1, "members": ["node-1", "node-2"] }]
}
```

- **nodes**: the objects. `x`, `y` = cell of the top-left corner, `w` = width in cells (default 6, minimum 3), `h` = height in cells, measured by the editor on the text (the server estimates it; minimum 2). `kind` is one of the types: services `database`, `storage`, `cache`, `queue`, `bus`, `server`, `vm`, `container`, `kubernetes`, `function`, `balancer`, `cdn`, `identity`, `external`; application parts `generic`, `website`, `webapp`, `mobile`, `desktop`, `api`, `gateway`, `business`, `data`, `worker`, `interface`, `library`, `file`, `user`. The type gives the defaults of `shape`, `icon`, `color` and `text`. `shape`: `rect`, `rounded`, `pill`, `ellipse`, `cylinder`, `pipe`, `hexagon`, `cloud`, `document`, `folder`, `box`, `component`. `icon`: name of a Bootstrap icon or `null`. `size`: font size in px (8–48, default 14) on 32 px cells.
- **legend**: one entry for each look (`color` + `size` + `icon` + `shape`), with `label` (default `service-N` for services and `application-N` for application parts, according to `kind`, increasing numbers per prefix; `object-N` in the first files) and `kind` (the type of the objects that the entry's tool creates). The server adds an entry for every look of an object that doesn't have one; entries without objects stay. Two entries cannot have the same look.
- **links**: `from` and `to` are objects or groups (different); `start` / `end` = arrow at that end (default only `end`); `label` = description shown in the center; `color` default `#c8cfd4`; `badge: true` (optional, written only if on) = the description inside a badge of the link's color. Links to elements that don't exist are removed. `dash` (optional, written only if not solid): `"dashed"`, `"dotted"` or `"dashdot"`; no `dash` = solid.
- **groups**: `members` = ids of objects or other groups (nested); an element belongs to only one group and a group cannot contain whoever contains it. The rectangle is not written in the file: it is the box around the members plus `padding` cells (0–8, default 1). Members that don't exist are removed and an empty group is deleted.
- **docs** (optional, in objects, links and groups): `[{ "label": "Pages", "file": "application.schema" }]`, links to other documents: schemes of the project folder (`file`, path from there) with a name (`label`, by default the file name without extension). Written only if not empty; at most 100.
- The ids (`node-N`, `link-N`, `group-N`) are unique in the scheme; a duplicate id gets a new one, never one mentioned by a link or a group.
