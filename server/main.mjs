// Entry point: the editor's HTTP server on localhost, and the MCP server on stdio.
import { WebServer } from "./http.mjs";
import { log, serveStdio } from "./mcp.mjs";
import { Session } from "./session.mjs";
import { tools } from "./tools.mjs";

const session = new Session();
const web = new WebServer(session);
await web.start(Number(process.env.SCHEMES_PORT) || 47931);
log(`editor on ${web.url} (project ${session.root ?? "not chosen yet"})`);
serveStdio(tools(session, web), async () => {
  session.close();
  await web.stop();
  process.exit(0);
});
