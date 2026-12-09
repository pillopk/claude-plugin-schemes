# Docs tab: the interface guide inside the editor

**Why**: the user (and whoever they share the editor with) learns the editor's interface from the editor itself, without leaving for the README.

**What** (decided with the user):
- A **Docs** tab in the top bar, first, with the guide to the interface: the common parts on a home page (top bar, toolbars, zoom, mouse, keyboard, dialogs, numeric fields, the bars over the canvas, and of the right column only **Description** and **AI**, as the legend changes with the scheme and some have none), one page per scheme type with its own parts (canvas, bottom bar, hover buttons, keys, the right column's tabs) and a short note on Description and AI.
- A right column of links: on the home page one per scheme type; on a scheme's page **Home** and the other schemes. A click changes the page in place.
- The **Docs** button, top right before + New and + Open: opens the tab and selects it, or selects it if it is open.
- When the editor opens, the tab is opened (and selected) only if no scheme is open.

**Approaches**: (1) dedicated HTML pages in `web/help/`, written for the interface (tables of buttons with their icons, keys, mouse); (2) the `docs/*.md` pages rendered in the browser. Chosen: (1), the `.md` pages also cover the file format and the MCP tools and are prose; the cost is a second text to keep aligned.

**Design**:
- The Docs tab lives in the page only: the server does not know it, the AI chat does not see it, it is not saved; × closes it, the button opens it again.
- `web/help.js` owns it: state (open, shown, page), the `#help` view (page + link column) that takes the place of canvas and right column while shown, and the tab element for `renderTabs`. Scheme activation (a tab click, + New, + Open, the AI chat's focus) hides it.
- Pages are HTML fragments `web/help/<page>.html` loaded with fetch; `<i data-bi="name">` becomes the Bootstrap icon, `<a data-help="page">` changes page. The list of pages (`web/help/pages.js`, no DOM) is shared with the tests.
- While Docs is shown the editor's keys do nothing.
- Tests: every page exists, every `data-help` link and every `data-bi` icon resolves, the server serves the pages.

**Left to the builder**: the wording of the pages, their layout and style.
