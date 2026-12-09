// The plugin's process as Claude Code runs it (server/main.mjs): the port each chat keeps, the
// previous server of the same chat replaced, and the exit when Claude Code is gone.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";

const MAIN = fileURLToPath(new URL("../server/main.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "schemes-life-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** A data folder whose memory gives `chat` the port `port`. */
function dataFor(name, chats) {
  const data = join(dir, name);
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "memory.json"), JSON.stringify({ chats }));
  return data;
}

/** Starts the plugin as Claude Code does; resolves with the child and the port it says it took. */
function start(data, chat) {
  const child = spawn(process.execPath, [MAIN], {
    env: { ...process.env, CLAUDE_PLUGIN_DATA: data, CLAUDE_CODE_SESSION_ID: chat, SCHEMES_PORT: "" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.exited = new Promise((ok) => child.on("exit", (code) => ok(code)));
  return new Promise((ok, ko) => {
    let err = "";
    child.stderr.on("data", (b) => {
      err += b;
      const m = /editor on http:\/\/127\.0\.0\.1:(\d+)\//.exec(err);
      if (m) ok({ child, port: Number(m[1]), log: () => err });
    });
    child.on("exit", () => ko(new Error(`exited before listening: ${err}`)));
    setTimeout(() => ko(new Error(`no port in time: ${err}`)), 8000);
  });
}

const whoami = (port) => fetch(`http://127.0.0.1:${port}/api/whoami`).then((r) => r.json());
const gone = (p, ms) => Promise.race([p.then(() => true), sleep(ms).then(() => false)]);

test("a chat comes back to its port; its previous server saves and leaves; another chat's is left alone", async () => {
  const data = dataFor("ports", { "chat-a": { port: 48761 }, "chat-b": { port: 48761 } });
  const a1 = await start(data, "chat-a");
  assert.equal(a1.port, 48761, "the port remembered for the chat");
  const w1 = await whoami(a1.port);
  assert.equal(w1.chat, "chat-a");
  assert.equal(w1.pid, a1.child.pid);

  // the same chat again (Claude Code restarted while the old process stayed): the old one goes, the port stays
  const a2 = await start(data, "chat-a");
  assert.ok(await gone(a1.child.exited, 4000), "the previous server of the chat has stopped");
  assert.equal(a2.port, 48761);
  const w2 = await whoami(a2.port);
  assert.equal(w2.pid, a2.child.pid);
  assert.notEqual(w2.boot, w1.boot, "a new process: a page that reconnects reads everything again");

  // another chat that remembers the same port: it takes another one and leaves this one running
  const b = await start(data, "chat-b");
  assert.notEqual(b.port, 48761);
  assert.equal((await whoami(48761)).pid, a2.child.pid, "the other chat's server is untouched");
  const forbidden = await fetch(`http://127.0.0.1:${a2.port}/api/shutdown`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat: "chat-b" }) });
  assert.equal(forbidden.status, 403, "only its own chat may stop a server");

  // each chat's port is remembered
  const memory = JSON.parse(readFileSync(join(data, "memory.json"), "utf8"));
  assert.equal(memory.chats["chat-a"].port, 48761);
  assert.equal(memory.chats["chat-b"].port, b.port);

  // the end of stdin (Claude Code closing the chat) stops it
  a2.child.stdin.end();
  b.child.stdin.end();
  assert.ok(await gone(a2.child.exited, 4000), "stopped at the end of stdin");
  assert.ok(await gone(b.child.exited, 4000));
});

test("Claude Code gone while stdin stays open: the parent's watch notices", async () => {
  const { exists, watchParent } = await import("../server/parent.mjs");
  assert.equal(exists(process.pid), true);
  // a stand-in for Claude Code that lives 600 ms
  const parent = spawn(process.execPath, ["-e", "setTimeout(() => {}, 600)"], { stdio: "ignore" });
  const ended = new Promise((ok) => parent.on("exit", ok));
  let goneAt = 0;
  const watching = new Promise((ok) => watchParent(() => {
    goneAt = Date.now();
    ok();
  }, { pid: parent.pid, every: 50 }));
  await sleep(300);
  assert.equal(goneAt, 0, "not while it runs");
  await ended;
  const endedAt = Date.now();
  await Promise.race([watching, sleep(2000)]);
  assert.ok(goneAt > 0, "noticed once it is gone");
  assert.ok(goneAt - endedAt < 1000);
  assert.equal(exists(parent.pid), false);
});
