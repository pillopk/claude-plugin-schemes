// The chat's title as the Claude desktop app shows it, for the editor's top bar (same logic as Facet).
// The app keeps one metadata file per session (…/Claude-Data/<instance>/claude-code-sessions/
// <account>/<organization>/<host session id>.json) with a "title". It is the app's internal file,
// not a documented interface: read only, and every failure simply means "no title".
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

let cached;

/** The metadata file of this session, found once. */
function sessionFile() {
  if (cached !== undefined) return cached;
  cached = null;
  const host = process.env.CLAUDE_CODE_HOST_SESSION_ID;
  if (!host || !/^[\w-]+$/.test(host)) return cached;
  const roots = new Set();
  // the CLI the app runs lives inside its data folder: …\Claude-Data\<instance>\claude-code\<version>\…
  const exec = process.env.CLAUDE_CODE_EXECPATH ?? "";
  const m = /^(.*[\\/]Claude-Data[\\/][^\\/]+)[\\/]/i.exec(exec);
  if (m) roots.add(m[1]);
  const local = process.env.LOCALAPPDATA;
  if (local && existsSync(join(local, "Claude-Data"))) {
    for (const d of readdirSync(join(local, "Claude-Data"))) roots.add(join(local, "Claude-Data", d));
  }
  for (const root of roots) {
    const sessions = join(root, "claude-code-sessions");
    if (!existsSync(sessions)) continue;
    const account = process.env.CLAUDE_CODE_ACCOUNT_UUID;
    const org = process.env.CLAUDE_CODE_ORGANIZATION_UUID;
    const direct = account && org ? join(sessions, account, org, `${host}.json`) : "";
    if (direct && existsSync(direct)) return (cached = direct);
    for (const a of safeDirs(sessions)) {
      for (const o of safeDirs(join(sessions, a))) {
        const f = join(sessions, a, o, `${host}.json`);
        if (existsSync(f)) return (cached = f);
      }
    }
  }
  return cached;
}

function safeDirs(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

/** The chat's current title in the desktop app, or undefined (other clients, or anything unexpected). */
export function appChatTitle() {
  try {
    const file = sessionFile();
    if (!file) return undefined;
    const title = JSON.parse(readFileSync(file, "utf8")).title;
    return typeof title === "string" && title.trim() ? title.trim().slice(0, 60) : undefined;
  } catch {
    return undefined;
  }
}
