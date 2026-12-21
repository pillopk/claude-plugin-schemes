---
name: schemes
description: Graphical schemes (.schema) the user draws in the Schemes web editor to explain to the AI chat what to do. Use it when the user talks about a scheme, says things like "guarda lo schema" or "guarda lo schema che ho disegnato", mentions the grid, entities and properties (relational scheme), flowcharts, the layout of a screen, a wireframe or interface (columns and rows), the architecture of an application or software (services, databases, APIs, linked containers), the legend or description of a scheme, opens or creates a .schema file, asks to draw or edit a scheme, and every time you are about to use a schemes_ tool.
---

# Schemes: schemes to explain things to the AI chat

The user draws schemes in the web editor (one tab per scheme) to explain something to you: a map, a room, a layout, a path. **Your first task is to read them** (`schemes_read`) and understand them; you can also edit them in real time (`schemes_edit`).

## At the start

1. `schemes_project` with no arguments: it tells you the active folder and the last one used.
2. If there is no active folder, **ask the user for it** (usually a `schemes` folder; suggest the last one used), then `schemes_project` with `folder`, `create=true` if it must be created, and `label` (short name of the chat).
3. Give the user the editor address (open it in the built-in browser if you can).

## Reading a scheme

`schemes_read` (default: the active scheme) returns:
- the **legend**: colors (cell background), icons (Bootstrap Icons), rectangles and lines, each with the **description written by the user** — it is the meaning of the elements;
- the cells of each color and icon, row by row (at most 40 rows per entry: if some are missing it says so, and `json=true` gives them all), and an **ASCII map** (2 characters per cell: color letter, icon symbol; `?` for entries beyond the available symbols);
- coordinates of rectangles and lines;
- the scheme **description** (Description tab): it often contains the actual request;
- the **documents linked** to the scheme (under the description, `DOCUMENTI COLLEGATI` (linked documents) in `schemes_read`): other files the user links to this one; open them with `schemes_open` when needed. `docs` / `doc` / `undoc` ops of `schemes_edit` to change them, in all types;
- what the user is doing in the editor (tool, element being edited, cell under the cursor).

`schemes_screenshot` shows you the image (with row and column numbers at the edges): useful for large schemes or when the shape matters more than the coordinates.

## The model: grid scheme (`grid`)

- Infinite grid; integer cells `(x, y)`, x to the right, y downward, negative too.
- Each cell has at most **one background color** and **one icon**.
- **Rectangles** and **lines** sit on the grid *lines*, not on the cells: the rectangle `{x, y, w, h}` has its corners at the intersections (x, y) and (x+w, y+h) and encloses the cells x..x+w-1, y..y+h-1. Lines are only horizontal or vertical, from (x1, y1) to (x2, y2).
- Rectangles and lines have a stable `id` (`rect-1`, `line-2`) and a `label` (the text shown on the canvas and in the legend). Those with the **same color and the same label are the same legend entry** (same meaning): to add one "like" another, use the same `color` and `label`. Defaults: white rectangles, yellow lines.
- **Line style** (`dash`, in all types with lines: Grid lines, Relational and Architecture links, Flowchart arrows): `"solid"` (default, not written), `"dashed"`, `"dotted"`, `"dashdot"`; `schemes_read` says it ("tratteggiata", "punteggiata", "tratto-punto"). A dashed line is usually something optional, planned or indirect: ask the user what it means if the legend does not say.
- **Layers**: a grid has one or more layers, bottom to top; the one higher up covers those below (`schemes_read` lists them, then one section with its map per layer; one layer = the scheme as before). The legend is one for all of them, the ids are unique across them. The drawing ops (`paint`, `icon`, `erase`, `rect`, `line`, `text`, `move_area`, `delete_area`) take `layer` (id, name or number from the bottom); without it they go to the layer selected in the editor (`schemes_read`: "layer selezionato"). Ops `layer` (new, `name`, `above`), `layer_delete`, `layer_rename`, `layer_move`; `move_area` with `to_layer` moves an area's contents to another layer. `schemes_screenshot` and `schemes_export` take `layer` for one layer only. When the user says "this layer", it is the selected one.
- **Texts**: boxes with the top-left corner on cell (x, y), `w` cells wide (at least 3, default 4); the height `h` follows the text. In the legend their description is the text itself. A text can have **arrows** (`pointers`: `[{corner:"nw"|"ne"|"sw"|"se", x, y}]`, one per corner) that point to cell (x, y): `schemes_read` lists them ("freccia dallo spigolo … alla cella …", i.e. "arrow from the corner … to the cell …"); it is how the user annotates a precise spot. They are often user notes to read carefully.

## The model: relational scheme (`relational`)

- Entities on a grid: boxes snapped to the cells, with top-left corner (x, y), width `w` in cells (minimum 4) and height `h` that follows the content. Each entity has a `title` (required), a `color` (title band), the `properties` in order and, if present, a `note`.
- A property has a `name`, a `color` (by default that of the entity), an optional `icon` and an optional `type`, the data type halfway between C# and T-SQL (`int`, `long`, `short`, `byte`, `bool`, `decimal(p,s)`, `float` (float / real: a ratio from 0 to 1), `double`, `string(n)`, `char(n)`, `date`, `time`, `datetime`, `guid`, `binary(n)`; `?` = can be null; the legend entry can also have a `type`, which goes to all its properties and to the new ones: op `kind` with `type`): use it to write C# classes and T-SQL tables (`schemes_read` also gives both translations). **Color + icon are its kind**: each kind is a legend entry (`props`) with a description written by the user, `property-N` by default. It is the meaning of the property (for example "primary key", "foreign key").
- **Links**: connect two elements (title of an entity or property, left side `l` or right side `r`), with an optional name (`label`, empty by default; if present it is visible on the canvas), arrows at the start (`start`) and at the end (`end`, yes by default) and a color. They indicate relationships: for example a foreign key pointing to the primary key of another entity.
- `schemes_read` lists the legend of kinds, the entities in position order (with numbered properties, their type and the note) and the links (from where to where, sides, arrows).
- `schemes_edit` ops: `entity` (x, y, title, w?, color?, note?), `property` (entity, name, color?, icon?, type?, index?, label?; `set` with `type`, null removes it), `move_property` (id, entity, index?), `set` (entity: x, y, w, title, color, note, where null removes the note; property: name, color, icon), `move` (id, dx, dy), `delete` (entity or property), `label` (color, icon?, label), `kind` (color, icon?, new_color?, new_icon?, label?: changes the kind and all its properties), `link` (from, to: entity or property ids; from_side?, to_side?, label?, start?, end?, color?, dash?), `set` and `delete` for links too, `group` (members or area {x, y, w, h}, name?, color?, padding?: a named rectangle around entities or other groups, which follows them; `set`, `move` and `delete` with `group-N`; `delete` with `contents: true` also removes what it holds), `delete_area` (area: the entities fully inside, with their links), `remove` (color, icon?: the kind and its properties), `font_size` (size: the text size of the whole scheme in px, 8-32, default 13, the size of the property names; the user sets it at the top right of the editor), `description`, `clear`. For a property of the same kind as another, use the same `color` and the same `icon`.

## The model: flowchart (`flow`)

- Blocks snapped to the grid (top-left corner (x, y), width `w`, height that follows the text), each with a `kind`, a `text`, a `color` and `fill` (the color fills the block or is only the border):
  - `start`: only an output, at the bottom;
  - `end`: only an input, at the top;
  - `process`: an input at the top and an output at the bottom;
  - `decision` (box with beveled corners): an input and one or more outputs (`outputs`) with a label (*Yes* and *No* by default), at the bottom from left to right in their order;
  - `loop` (hexagon): input at the top, `loop` output on a side (`side`, the body of the loop, which usually goes back to the loop input) and `out` output at the bottom (the end of the loop);
  - `subprocess`: an input and an output; with `file` it points to another scheme that describes it (open it with `schemes_open` to follow its flow; `schemes_read` warns if the file is gone);
  - `note`: a comment outside the flow, without connectors, with optional arrows (`pointers`: `{side: "n"|"e"|"s"|"w", x, y}`) from the center of a side to a cell: read them as user notes.
- **Groups** (`group-N`, op `group` with `members` or `area`): named rectangles around blocks or other groups (phases, actors, subsystems), which follow the members; an element belongs to only one group. `move` of a group moves everything it contains; `delete` of a group removes only its rectangle, with `contents: true` also what it holds (ask the user which one they want).
- Arrows (`edges`): from an output to the input of another block. An output has at most one arrow; an input receives many. An arrow can have a `label` (a text in its middle), a `color` and a `dash`: `connect` takes them, `set` with the arrow's id `edge-N` changes them.
- `schemes_read` lists the blocks in position order and, for each one, where its outputs go (or that they are not connected), the blocks with no incoming arrows and whether start or end are missing. It is the flow the user describes to you: follow it from the start.
- `schemes_edit` ops: `block` (kind, x, y, text?, w?, color?, fill?, outputs?), `connect` (from, to, out?: id, label or number of the output of a decision; an output that is already connected is moved), `set` (also `outputs`: the new list of labels; each arrow follows its label, a new label in place of a removed one is a rename), `move`, `delete` (block with its arrows, or arrow `edge-N`), `delete_area` (area: the blocks fully inside, with their arrows), `label` and `recolor` for the color legend, `font_size` (size: the text size of the whole scheme in px, 8-32, default 13), `description`, `clear`. For a readable diagram put the blocks from top to bottom, 2-3 cells apart.

## The model: wireframe (`interface` in the file)

- The layout of a screen: `ratio` `"9:16"` (1080×1920), `"16:9"` (1920×1080, default), `"1:1"` (1280×1280) or `"4:3"` (1280×960); `fixed` true = finished **fixed** screen (window form), false = scrolling **flow** page (website: screen rows only in px, each with its own height, page as tall as their sum; no ratio but a `width`: `xs` 375, `sm` 540, `md` 720, `lg` 960, `xl` 1140, `xxl` 1320 px (Bootstrap's containers) or `hd` 1920 (default); the screen is the visible part, that wide and 1080 px tall, 812 at xs), null = not yet chosen (the editor asks the user; if you know it, set it with op `fixed`).
- Divided into **columns** (from the left) and **rows** (from the top), each with an id (`col-N`, `row-N`) and a size in `%` of the screen or fixed `px`; the sizes always fill the screen. The zones are the intersections of columns and rows. When the ratio changes, the px sizes stay and the % ones adapt.
- **Region**: rectangles over a group of cells (from one column to another and from one row to another), with name, color, `margin` (px between the cells and the border) and `padding` (px inside the border). They are the zones of the screen that the user drew and named (header, menu, content…). The legend lists them as a tree.
- **Regions inside regions**: each region in turn has columns and rows (initially a single one of 100%) that divide its content, and regions on those cells: it is a nested layout (for example a page with header, menu and content, and the content divided into cards). Ids are unique across the whole scheme. The user enters them with the editor's drilldown.
- **Repeater**: a region with `repeat` (`{by: "count", count}` or `{by: "height", height}`), always flow: its content is divided vertically into equal items; columns, rows, regions and contents inside (ops with `in` = the id of the repeater) are those of the first item, the others are copies of it: a list, a grid of cards, rows of a table. `schemes_read` marks it with REPEATER. It is created with `region` and `repeat: true` (3 items) or its values; `set` with `repeat` changes how it repeats.
- **Contents**: media (`media`, a placeholder for now; `media: "image"` or `"video"` says what it will be) and texts (`text`: `text` is what it says, `name` the name in the legend, `size` with `unit` `"rem"` (default: a new text is 1rem; 1rem = 16px) or `"px"` (a `size` without `unit` is px; `unit` alone converts keeping the size), `align` left/center/right/justify, `valign` top/middle/bottom) on the cells of the screen or of a region, which occupy all the cells minus the `margin`. Ops `media` (or `image`) and `text` (cols, rows, in?, …), `set` and `delete` with their id. **Form** (`form-N`): fields in a grid (`columns`, `gapX`, `gapY`, `label` top/left labels), `source` local/linked (linked: `link` {file, entity, fields} = the fields taken from the properties of an entity of a relational scheme, with `hidden` for the hidden ones; the editor updates them on opening), `fields` [{label, text, type: text|number|datetime|dropdown}]: it is the form the user wants (one field per property, with the control of its type); op `form` (cols, rows, in?, name?, color?, columns?, gapX?, gapY?, label?, source?, fields?), `set` with the same fields.
- **Text styles**: `styles` (root) with name, size and alignments; a text with `style` is linked and changing its values changes the style and all its texts. Ops `style` (name, from: a text to take the values from, which stays linked), `text` with `style`, `set` of a style (changes all texts), `set` of a text with `style` (null unlinks it), `delete` of a style.
- **Page repeater**: `repeat.source` = id of a body container: one item per page, the first text of the item shows the label of the page (a menu listing the pages of the application); `region`/`set` with `repeat: {source}` (null unlinks it).
- **Body container**: a region with `body` {pages: [{label, file, preview?}]} has no contents of its own: other pages go in it (wireframes of the folder, e.g. the pages of an application inside the body of the layout). Op `set` with `body: true|false`, `pages`, `preview` (number, file or label; null = none). To understand a page, open it with `schemes_open`.
- **Section rows** (flow page, website made of reusable sections): `{op:"section", id:"row-N", file:"header.schema"}` makes an empty screen row hold another wireframe of the folder, laid out at the page width; the row is reserved (no regions, contents, cut, size) and as tall as the section (its page if flow, its screen if fixed). Cycles and unreadable files are refused; `file: null` unlinks. `schemes_read` marks them `SEZIONE` and warns when one can't be reached. To understand a section, open it with `schemes_open`.
- **Absolute**: a region with `position: "absolute"` does not sit on the cells but in `rect` `{x, y, w, h}` (px from the top-left corner of the content of the space that contains it), always inside it: an overlaid element (popup, badge, floating button). It is set with `region`/`set` (`position`, `x`, `y`, `w`, `h`).
- `schemes_read` gives the ratio, the screen type, for each column and row the size (in the other unit in parentheses) and where it starts and ends in px, and the regions (indented under the one that contains them) with their cells, the border and content in px, margin, padding and the inner columns and rows.
- `schemes_edit` ops: `ratio` (ratio: fixed screens), `width` (width: flow pages, xs…hd), `fixed` (fixed: switching to flow the rows become px), `row` (flow only: a row at the bottom, size px, default 240; in flow `size` of a row changes only that one, `delete` shortens the page, `unit` does not apply), `cut` (axis `columns`/`rows`, at in px, or in % with unit `"%"`: splits the column or row in two there), `size` (id, size, unit?, with?: the column or row with takes the difference, by default the next one), `unit` (id, unit?: from px to % or vice versa, same size), `swap` (id: swaps with the next one, each with its size and regions), `split` (axis, sizes: all the sizes, e.g. `["25%", "300px", "*"]`, `*` = the rest), `region` (cols, rows: ids or numbers from 1, e.g. `[1, 2]`; name?, color?, margin?, padding?); `cut`, `split` and `region` with `in: "region-N"` work inside that region (positions from its left or top border, its own cells), `set` (id of a region: name, color, margin, padding, cols, rows), `delete` (id of a column, row or region), `description`, `clear`. For a layout from scratch `split` is the most direct way.

## The model: architecture (`software` in the files)

- The architecture of an application. **Objects** (`node-N`) snapped to the grid (corner (x, y), width `w`, height that follows the text), with an optional icon on the left and the text on the right. Each has a `kind`: services (`database`, `storage`, `cache`, `queue`, `bus`, `server`, `vm`, `container`, `kubernetes`, `function`, `balancer`, `cdn`, `identity`, `external`) or application parts (`generic`, `website`, `webapp`, `mobile`, `desktop`, `api`, `gateway`, `business`, `data`, `worker`, `interface`, `library`, `file`, `user`), a `shape` (`rect`, `rounded`, `pill`, `ellipse`, `cylinder`, `pipe`, `hexagon`, `cloud`, `document`, `folder`, `box`, `component`), `color`, `icon` and `size` (font in px). The type gives the defaults.
- **Links** (`link-N`) between objects or groups: `start`/`end` = arrows at the ends, `label` = description in the center (protocol, action: "REST", "publish", "SQL"…), `badge` true = description inside a badge of the link's color. The direction of the arrow is that of the data or calls the user wants to indicate.
- **Groups** (`group-N`): named rectangles around objects or other groups (cluster, service, network, layer…), which follow the members; an element belongs to only one group; `delete` of a group removes only its rectangle, with `contents: true` also what it holds.
- **Legend**: one entry for each look (color + font + icon + shape), `service-N` / `application-N` or the name given by the user: objects with the same entry are "of the same kind" for the user. Changing the entry (op `entry`) changes all its objects.
- `schemes_read` gives the legend, the objects in position order with their links (→ outgoing, ← incoming, — no arrows), the groups with members and rectangle, the list of links and the description.
- `schemes_edit` ops: `node` (kind?, x, y, text?, w?, shape?, color?, size?, icon?, entry?: the look of an entry), `link` (from, to, label?, start?, end?, color?, badge?, dash?), `group` (members or area {x, y, w, h}, name?, color?, padding?), `set` (object, link or group; with `docs` [{label?, file}] the links to other documents, schemes of the folder: `[]`/null removes them; `schemes_read` lists them, open them with `schemes_open` to understand the element), `move` (object or group with all its content, dx, dy), `delete`, `delete_area` (area: the objects fully inside, with their links), `entry` (entry, label?, color?, size?, icon?, shape?), `remove_entry` (also deletes its objects), `description`, `clear`. For a readable scheme put the objects 6 cells wide and 3-4 cells apart, the flow from left to right or from top to bottom.

## Editing

`schemes_edit` with `ops` (all or none; the editor updates immediately, for the user it is one undo step):

```json
{"ops": [
  {"op": "paint", "color": "#3498db", "area": {"x": 0, "y": 0, "w": 8, "h": 6}, "label": "floor"},
  {"op": "paint", "color": "#7f8c8d", "area": {"x": 0, "y": 0, "w": 8, "h": 6, "outline": true}, "label": "wall"},
  {"op": "icon", "icon": "door-closed", "x": 4, "y": 5, "label": "door"},
  {"op": "rect", "x": 1, "y": 1, "w": 3, "h": 2, "label": "safe zone"},
  {"op": "line", "x1": 0, "y1": 3, "x2": 8, "y2": 3, "label": "border"},
  {"op": "text", "x": 9, "y": 0, "w": 5, "text": "The door opens only with the key"},
  {"op": "description", "text": "The player enters through the door.", "append": true}
]}
```

- Cells: `cells:[[x,y],...]`, `area:{x,y,w,h,outline?}` or `x,y`.
- Moving a piece of a scheme: `{op:"move_area", area:{x,y,w,h}, dx, dy}` moves the area with its content (cells, icons, rectangles/lines/texts entirely inside); the moved cells replace those at the destination.
- Emptying a piece: `{op:"delete_area", area:{x,y,w,h}}` removes the cells, icons and rectangles/lines/texts entirely inside.
- Other ops: `erase`, `set`, `move`, `delete` (rects/lines), `remove` (color or icon from the legend, with all its cells), `label`, `clear`.
- Icon names: `schemes_icons` with a word (`door`, `key`, `arrow`).
- **Examples of the plugin** (`schemes_tabs` says "esempio del plugin"; the user opens them from the Docs tab's Examples page): read and edit them like any scheme, but they are never saved (`schemes_save` refuses, also with another name); to keep one, build it in a new scheme. Their links are relative to the plugin's examples folder (the path `schemes_read` gives): open a linked example with its absolute path.
- Changes stay **unsaved**: save (`schemes_save`) only if the user asks. Do not overwrite another file (`overwrite`) without asking.
- The user edits at the same time: before changing something you have not just created, re-read with `schemes_read`.

## AI notes

Each scheme has a text reserved for you, the AI models: the **AI notes** (`schemes_ai`, `ai` field of the file). The user sees them in the AI tab of the editor but cannot edit them.
- Read them with `schemes_ai` without `text`, or at the end of `schemes_read`, when you pick up a scheme again.
- Write in them what you will need next time: what the scheme represents, how it ties to the code (files, tables, functions), decisions made with the user, things to do. `append=true` adds at the end; empty `text` clears them.
- Like other changes they stay unsaved (`schemes_save`, if the user asks).

## Tabs and files

- `schemes_open` opens a `.schema` of the folder (or any path); `new=true` creates a new unsaved scheme (name: the type and a number shared by all types, e.g. `relational-1`, `architecture-2`), of type `type` (`grid` by default, `relational`, `flow`, `wireframe` or `architecture`; `interface` is the same Wireframe, `software` the same Architecture).
- `schemes_export` writes the image of the scheme, without the grid (`format` = `png`, the default, or `svg`; `background` = `transparent`, the default, `white` or `black`, ignored for a Wireframe (always transparent around the screen); `cell` = pixels per cell, minimum 16, default 24; `names:true` for the names of rectangles and lines, absent by default); it needs the editor open in the browser. Export only if the user asks.
- `schemes_import_legend` with `from` (another .schema) adds its colors and icons with the descriptions to the legend: useful to reuse the same legend across several schemes.
- `schemes_tabs` lists the tabs (ids `t1`, `t2`…), the files of the folder and the connected browsers.
- The `.schema` file is JSON: `name`, `type` (`grid`, `relational`, `flow`, `interface` (the Wireframe) or `software` (the Architecture)), `version`, `created`, `modified` and the `schema` object. Full format: `docs/format.md` of the plugin.
