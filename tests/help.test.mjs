// The Docs tab: its pages exist, their links and icons resolve, every scheme type has its page.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { WebServer } from "../server/http.mjs";
import { MemoryStore, Session } from "../server/session.mjs";
import { HOME, PAGES, pageOfType } from "../web/help/pages.js";
import { TYPES } from "../web/schema.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
const read = (id) => readFileSync(join(web, "help", `${id}.html`), "utf8");
const sprite = readFileSync(join(web, "vendor", "bootstrap-icons.svg"), "utf8");

test("help: a home page and one page per scheme type, in the order of the New menu", () => {
  assert.equal(PAGES[0].id, HOME);
  const schemes = PAGES.filter((p) => p.type);
  assert.deepEqual(schemes.map((p) => p.type), Object.keys(TYPES), "every type, in the New menu's order");
  assert.deepEqual(schemes.map((p) => p.title), Object.values(TYPES).map((t) => t.TITLE), "the titles of the types");
  for (const type of Object.keys(TYPES)) assert.ok(pageOfType(type), type);
  for (const p of PAGES) {
    assert.ok(existsSync(join(web, "help", `${p.id}.html`)), `${p.id}.html`);
    assert.match(read(p.id), /<h1>[^<]+<\/h1>/, `${p.id}: a title`);
  }
});

test("help: the links between pages and the icons resolve", () => {
  const ids = new Set(PAGES.map((p) => p.id));
  for (const p of PAGES) {
    const html = read(p.id);
    for (const [, to] of html.matchAll(/data-help="([^"]*)"/g)) assert.ok(ids.has(to), `${p.id}: link to ${to}`);
    for (const [, name] of html.matchAll(/data-bi="([^"]*)"/g)) assert.ok(sprite.includes(`<symbol id="${name}"`) || sprite.includes(`id="${name}"`), `${p.id}: icon ${name}`);
    assert.doesNotMatch(html, /<script/i, `${p.id}: no scripts`);
  }
});

test("help: the scheme pages say what Description and AI are; the home page does not explain the legend", () => {
  for (const p of PAGES.filter((x) => x.type)) {
    const html = read(p.id);
    assert.match(html, /Description/, `${p.id}: Description`);
    assert.match(html, /\bAI\b/, `${p.id}: AI`);
  }
  const home = read(HOME);
  assert.match(home, /Description/);
  assert.match(home, /\bAI\b/);
  assert.doesNotMatch(home, /<h2[^>]*>[^<]*Legend/i, "no section about the legend on the home page");
});

test("help: what not every scheme has is on the schemes' pages, not on the home page", () => {
  const home = read(HOME);
  assert.match(home, /click on the number opens the usual sizes/, "home: the zoom's sizes on a click");
  for (const fit of ["arrows-vertical", "arrows", "arrows-fullscreen"]) assert.match(home, new RegExp(`data-bi="${fit}"`), `home: the zoom bar's fit ${fit}`);
  for (const only of [/Select and move/, /Text size/, /Import legend/, /data-bi="floppy"/, /<td>Double click/i, /pin-fill/, /Wireframe:|in the Wireframe/]) {
    assert.doesNotMatch(home, only, `home: ${only}`);
  }
  for (const p of PAGES.filter((x) => x.type)) {
    const html = read(p.id);
    assert.match(html, /<h2>The toolbar at the top left<\/h2>/, `${p.id}: its toolbar`);
    assert.match(html, /data-bi="floppy"/, `${p.id}: Save`);
    assert.match(html, /<h2>Mouse and keys<\/h2>/, `${p.id}: its mouse and keys`);
    assert.equal(/<h2>Text size/.test(html), ["relational", "flow"].includes(p.type), `${p.id}: text size only where there is one`);
  }
});

test("help: the server serves the pages", async () => {
  const dir = mkdtempSync(join(tmpdir(), "schemes-help-"));
  const s = new Session({ memory: new MemoryStore(join(dir, "data")), chat: "help", titleOf: () => undefined, restore: false });
  const server = new WebServer(s);
  const port = await server.start(48771);
  for (const p of PAGES) {
    const r = await fetch(`http://127.0.0.1:${port}/help/${p.id}.html`);
    assert.equal(r.status, 200, p.id);
    assert.match(r.headers.get("content-type"), /text\/html/);
  }
  assert.equal((await fetch(`http://127.0.0.1:${port}/help/pages.js`)).status, 200);
  await server.stop();
  s.close();
});
