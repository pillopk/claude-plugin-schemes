// A minimal MCP server over stdio (newline-delimited JSON-RPC 2.0): initialize, tools/list,
// tools/call, ping. stdout carries protocol messages only; logs go to stderr.
import { createInterface } from "node:readline";
import { VERSION } from "./version.mjs";

const PROTOCOL = "2025-06-18";

export function log(...parts) {
  process.stderr.write(`[schemes] ${parts.map(String).join(" ")}\n`);
}

export async function callTool(defs, name, args) {
  const def = defs.find((d) => d.name === name);
  if (!def) return { content: [{ type: "text", text: `tool sconosciuto: ${name}` }], isError: true };
  try {
    const out = await def.run(args ?? {});
    return typeof out === "string" ? { content: [{ type: "text", text: out }] } : out;
  } catch (e) {
    return { content: [{ type: "text", text: `errore: ${e.message}` }], isError: true };
  }
}

export async function handle(defs, req) {
  const reply = (result) => ({ jsonrpc: "2.0", id: req.id, result });
  const fail = (code, message) => ({ jsonrpc: "2.0", id: req.id, error: { code, message } });
  switch (req.method) {
    case "initialize": {
      const asked = req.params?.protocolVersion;
      return reply({
        protocolVersion: typeof asked === "string" ? asked : PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: "schemes", version: VERSION },
        instructions:
          "Schemi grafici (file .schema, JSON) con cui l'utente spiega cosa vuole: cinque tipi: grid (celle colorate, icone, rettangoli, linee e testi sulla griglia), relational (entity con titolo, proprietà colorate con icona e nota, collegate da link), flow (diagramma di flusso: blocchi start, process, decision ed end collegati da frecce), wireframe (nei file tipo interface: layout di una schermata: rapporto 16:9, 9:16, 1:1 o 4:3, divisa in colonne e righe in % o px) e architecture (nei file tipo software: architettura di un'applicazione: servizi come database, code, container e parti dell'applicativo come API e web site, con icona e forma, collegati da link con frecce e descrizione, raggruppati in rettangoli), tutti con descrizione. " +
          "A ogni avvio: schemes_project senza argomenti; se la chat ha già una cartella del progetto attiva (ritrovata dalla volta precedente) usa quella senza chiedere; solo se manca chiedila all'utente (di solito una cartella 'schemes'; proponi l'ultima usata), poi schemes_project con folder. " +
          "schemes_read ti dà lo schema come testo (legenda, mappa, coordinate, descrizione): leggilo quando l'utente ti indica uno schema. " +
          "schemes_edit lo modifica in tempo reale nell'editor; schemes_save lo salva. schemes_ai: le tue note sullo schema (solo tu le scrivi, l'utente le legge nella scheda AI). Dettagli: skill 'schemes'.",
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: defs.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case "tools/call": {
      const name = String(req.params?.name ?? "");
      const args = req.params?.arguments ?? {};
      try {
        return reply(await callTool(defs, name, args));
      } catch (e) {
        log("tool error", name, e?.stack ?? e);
        return reply({ content: [{ type: "text", text: `errore interno del plugin: ${e.message}` }], isError: true });
      }
    }
    default:
      if (req.id === undefined) return undefined;
      return fail(-32601, `method not found: ${req.method}`);
  }
}

export function serveStdio(defs, onClose) {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let req;
    try {
      req = JSON.parse(line);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } })}\n`);
      return;
    }
    const res = await handle(defs, req);
    if (res) process.stdout.write(`${JSON.stringify(res)}\n`);
  });
  rl.on("close", onClose);
}
