# Grid

[← Schemes](../README.md) · [Editor](editor.md) · [Grid](grid.md) · [Relational](relational.md) · [Flowchart](flowchart.md) · [Wireframe](wireframe.md) · [Architecture](architecture.md)

A grid of colored cells, icons, rectangles, lines and texts: a floor plan, a map, a board, anything that is easier to draw than to describe. Type in the file: `grid`.

![The example `examples/office-floor.schema`](images/grid.png)

*The example `examples/office-floor.schema`: the floor plan of an office, with its rooms, the corridor as escape route, the emergency exits, the stairs, fire doors, extinguishers and the first aid kit, and a text that points at an exit with the assembly point.*

## Editor

The common parts of the editor (top bar, toolbar, canvas, zoom, right column) are described in [Editor](editor.md); this page has what is particular to the Grid.

- **Alignment**: with a tool active, the row and column of the cell under the mouse have a slightly lighter background.
- **Eraser**: with no tool active, holding Ctrl the cursor becomes an eraser; click or drag empties cells (color and icon); with Shift as well you drag a rectangle (red preview with its size) and on release all its cells are emptied.
- **Tools** (at the bottom):
  - **Color** (C): picks any color (panel with picker, hexadecimal code, a spreadsheet-style dropdown of preset colors and the colors already used in the scheme), then click or drag colors the cells; Ctrl+drag = empty rectangle, Shift+drag = filled rectangle, Alt = erase.
  - **Icon** (I): picks a Bootstrap icon (search by name), then you "paint" as with the color.
  - **Rectangle** (R): with the crosshair cursor you drag between two grid intersections; the border sits on the lines between cells. While drawing, the size appears, and above it the generated name (`rect-1`…).
  - **Line** (L): like the rectangle, but only horizontal or vertical.
  - **Text** (T): a click on a cell creates a box 4 cells wide with a text field; the width stays fixed and the height follows the text. The text follows the zoom like the rest (12 px at 32 px cells), so the box keeps its size in cells (`h` in the file). In edit mode (four arrows) the icon to move it and the handle on the right edge, at the height of the first line, appear; the handle changes the width (minimum 3 cells). The text starts at the top of the box and is always white (black on white in an exported image): the text color applies to the border and the callouts. Still in edit mode, there are empty circles on the four corners: dragging one onto a cell draws an arrow from the corner to the center of the cell, ending with a filled dot in the text color (above the background, below any icon). The dot moves on its own, separately from the box; the trash icon next to the dot (or dropping the dot onto the box) deletes only that arrow. One arrow per corner.
- Hovering over a rectangle or a line shows size, **edit** and **delete**; on a line also the pencil, a dialog with its **description** (the legend's), **color** and the **line**: solid (the default) or one of three dashes, dashed, dotted and dash-dot, chosen with four buttons that draw it (also in the legend, for an entry with a single line). In edit mode: handles to resize, central icon to move; the right click (or Enter, or Esc) closes edit mode keeping the changes (Ctrl+Z undoes them), a left click outside does not close it.
- **Legend**: colors (hexadecimal), icons (name), rectangles and lines (generated name) and texts, in this order, each with an editable description. Click on a color or an icon = picks that tool again. Trash = deletes the entry and all its content in the grid (with confirmation). By default rectangles are white and lines yellow; those with the same color and the same description (and, for lines, the same line style) are a single legend entry; the shape of a dashed line's entry shows its dashes. A click on their shape in the legend opens the same color panel as the tool (changes the color of the whole entry) with a **+**: it closes the panel and activates the tool to draw more "like these" (same color and description). The four arrows (move and resize on the grid) are only there for entries with a single element. Texts have color change and move; their description is the text itself, editable both in the legend and on the canvas.
