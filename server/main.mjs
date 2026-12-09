// Entry point: the editor's HTTP server on localhost, and the MCP server on stdio.
import { takeOver, WebServer } from "./http.mjs";
import { log, serveStdio } from "./mcp.mjs";
import { watchParent } from "./parent.mjs";
import { chatId, MemoryStore, Session } from "./session.mjs";
import { tools } from "./tools.mjs";

const FIRST_PORT = 47931; // the chats share 47931-47940, then any free port
const chat = chatId();
const memory = new MemoryStore();
// each chat comes back to its own port (an editor page still open reconnects by itself); if this
// chat's previous server is still there (the AI chat closed without stopping it), it saves and goes
const preferred = Number(process.env.SCHEMES_PORT) || memory.chat(chat)?.port || FIRST_PORT;
if (!(await takeOver(preferred, chat))) log(`port ${preferred} taken by something else: another one`);
const session = new Session({ memory, chat });
const web = new WebServer(session);
session.port = await web.start(preferred, 10, Number(process.env.SCHEMES_PORT) || FIRST_PORT);
session.rememberNow();
log(`editor on ${web.url} (project ${session.root ?? "not chosen yet"})`);

let closing = false;
async function shutdown(why) {
  if (closing) return;
  closing = true;
  log(`stopping: ${why}`);
  setTimeout(() => process.exit(0), 2000).unref(); // whatever is still open
  session.close();
  await web.stop();
  process.exit(0);
}
web.onShutdown = () => shutdown("this chat's next server takes the port");
serveStdio(tools(session, web), () => shutdown("stdin closed"));

// The AI chat gone without closing stdin: the server stops instead of staying an orphan on its port
watchParent(() => shutdown("the AI chat is gone"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
