// The pages of the Docs tab (no DOM: the tests read it too). `web/help/<id>.html` is the page; a page
// with `type` is the guide of that scheme type. The order of the scheme pages is the New menu's.
// Examples lists the plugin's sample schemes, each with an Open button (`data-example`).

export const HOME = "home";
export const EXAMPLES = "examples";

export const PAGES = [
  { id: HOME, title: "Home", icon: "house" },
  { id: EXAMPLES, title: "Examples", icon: "lightbulb" },
  { id: "flowchart", title: "Flowchart", type: "flow", icon: "diagram-2" },
  { id: "architecture", title: "Architecture", type: "software", icon: "hdd-network" },
  { id: "relational", title: "Relational", type: "relational", icon: "table" },
  { id: "wireframe", title: "Wireframe", type: "interface", icon: "layout-wtf" },
  { id: "grid", title: "Grid", type: "grid", icon: "grid-3x3" },
];

export const pageOf = (id) => PAGES.find((p) => p.id === id);
export const pageOfType = (type) => PAGES.find((p) => p.type === type);
