# Examples page: the plugin's sample schemes, opened where they are, never saved

**Why**: to show what each kind of scheme can do, and let the user try it, without copying anything into the user's project folder.

**What** (decided with the user):
- An **Examples** page in the Docs tab (in the right column of links, after Home): what each example of `examples/` shows, grouped by kind, and an **Open** button for each.
- An example opens from the plugin's own folder (the installed plugin carries `examples/`; the `.zip` package gets it too). It can be **changed freely** (by the user and by the AI chat, AI notes too), it **can't be saved**: not over the example, not as a copy. The Docs page says so clearly, and so do the tab and a bar over the canvas. (First asked read only, then changed by the user: "completely editable, they just can't be saved".)

**Approaches** for the links of an example (relative to the examples folder, while the server resolves links against the project folder): (1) the page names its tab with every request, and the server resolves links against that tab's folder; (2) on opening, make the example's links absolute, in memory only. (2) was tried first: the editors then show the long absolute paths (a page's preview label, the lists of files) and the page's lists of schemes (the project's) don't hold them. Chosen: (1), in one place: the page's `api` sends the `x-schemes-tab` header, the server's `baseOf(tab)` gives the examples folder for an example's tab (the project folder otherwise), so its lists are the examples and a project file with the same name is never taken.

**Design**:
- Server: `Session` knows the examples folder (`EXAMPLES_DIR`, an option for the tests). `openExample(name)`: a name of that folder only (no paths), no project folder needed; the tab gets `example: true`, no file watcher; `linked`, `readScheme`, `files` and `display` take the folder of links (`baseOf(tab)`), in the HTTP endpoints (from the header) and in the MCP tools (from the tab). A tab opened from that folder by any path (a link followed) is an example too. Example tabs are not remembered by the chat (their changes go when the tab is closed or the plugin stops).
- `save` of an example refuses with status 403 and `example: true`. `schemes_export` writes into the project folder, never next to the example.
- HTTP: `/api/state` tabs carry `example`; `POST /api/open-example {name}`.
- Page: the tab of an example has its own mark and a tooltip; a bar over the canvas says it can be changed but not saved; Save is off (Ctrl+S says why); closing an example never asks anything, changes or not (asked by the user).
- Docs: `web/help/examples.html`, hand-written, with `<button data-example="name">`: one line per kind, for the Wireframe only the two main schemes (`application`, `site-home`, asked by the user), whose pages and sections open from them; tests check every button names an example and every example is listed or reached through the links of a listed one.
