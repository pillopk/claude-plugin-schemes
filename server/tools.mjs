// The MCP tools: project folder, tabs, reading a scheme as text, live edits, save, screenshot.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { applyDocsOp, DOCS_HELP, TYPE_ALIASES, TYPES, typeOf } from "../web/schema.js";
import { DASH_HELP } from "../web/linestyle.js";
import { resolveSections, sectionFiles } from "../web/types/interface/model.js";
import { webDir } from "./http.mjs";

let iconNames;
/** The Bootstrap Icons names, read once from the sprite the editor uses. */
export function icons() {
  if (!iconNames) {
    const text = readFileSync(join(webDir(), "vendor", "bootstrap-icons.svg"), "utf8");
    iconNames = [...text.matchAll(/<symbol\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  }
  return iconNames;
}

const GRID_OPS = `Schema grid (griglia di celle).
Coordinate intere: x verso destra, y verso il basso (anche negative, la griglia è infinita). Le celle sono (x, y). Rettangoli e linee stanno sulle LINEE della griglia: un rettangolo {x,y,w,h} ha gli angoli nelle intersezioni (x,y) e (x+w,y+h) e racchiude le celle x..x+w-1, y..y+h-1.
Celle di un'op: cells:[[x,y],...] oppure area:{x,y,w,h, outline?:true (solo il bordo)} oppure x,y (una cella).
- {op:"paint", color:"#rrggbb", cells|area, label?} colora lo sfondo delle celle (un colore per cella; un colore nuovo entra in legenda)
- {op:"icon", icon:"nome-bootstrap", cells|area, label?} mette un'icona nelle celle (una per cella; nomi con schemes_icons)
- {op:"erase", what?:"color"|"icon"|"all", cells|area}
- {op:"rect", x, y, w, h, color?, label?, id?} rettangolo (id automatico rect-N; label = testo mostrato sopra l'angolo e in legenda, default l'id)
- {op:"line", x1, y1, x2, y2, color?, label?, dash?, id?} linea orizzontale o verticale (id automatico line-N; ${DASH_HELP})
- {op:"text", x, y, text, w? (default 4, minimo 3), color?, pointers?, id?} riquadro di testo con l'angolo in alto a sinistra sulla cella (x, y): larghezza fissa in celle, l'altezza segue il testo (id automatico text-N)
- {op:"move_area", area:{x, y, w, h}, dx, dy, to_layer?} sposta un'area (coordinate delle linee della griglia) col suo contenuto: celle colorate e icone, e rettangoli, linee e testi interamente dentro; le celle spostate sostituiscono quelle di arrivo; con to_layer il contenuto passa in quel layer (poi dx, dy lì)
- {op:"delete_area", area:{x, y, w, h}} svuota un'area: celle colorate e icone, e rettangoli, linee e testi interamente dentro
- {op:"set", id, x?, y?, w?, h?, x1?, y1?, x2?, y2?, color?, label?, dash? (linee), text?} (per un testo: x, y, w, text, color, pointers:[{corner:"nw"|"ne"|"sw"|"se", x, y}] = frecce da uno spigolo al centro della cella (x, y), una per spigolo; [] le toglie) · {op:"move", id, dx, dy} · {op:"delete", id}
- {op:"remove", color:"#rrggbb"} o {op:"remove", icon:"nome"} toglie la voce dalla legenda e tutte le sue celle
- {op:"label", color|icon|id, label} cambia la descrizione di una voce della legenda (per un testo è il testo stesso)
- {op:"description", text, append?} testo della scheda Description · {op:"clear", layer?} svuota lo schema, o solo quel layer (tiene la descrizione e i layer)
LAYER: lo schema ha uno o più layer, dal basso verso l'alto; quello più in alto copre quelli sotto (schemes_read li elenca). Le op che disegnano (paint, icon, erase, rect, line, text, move_area, delete_area) accettano layer (id, nome o numero dal basso, 1 = il più basso); senza layer lavorano sul layer selezionato nell'editor (o su quello creato da un'op "layer" prima nella stessa chiamata). set, move, delete e label con id trovano l'elemento in qualunque layer (gli id sono unici in tutto lo schema). La legenda (colori e icone con descrizione) è una sola per tutti i layer.
- {op:"layer", name?, above?} nuovo layer vuoto sopra il layer above (default in cima) · {op:"layer_delete", layer} elimina un layer col suo contenuto (mai l'ultimo) · {op:"layer_rename", layer, name} · {op:"layer_move", layer, to:"up"|"down"|"top"|"bottom"|posizione (1 = in basso)}`;

const EDIT_DESCRIPTION = `Modifica uno schema aperto (default l'attivo), in tempo reale: l'editor si aggiorna e per l'utente è un passo di annullamento. Tutte le op o nessuna; lo schema resta da salvare (schemes_save). Le op dipendono dal tipo dello schema (schemes_read lo dice).

${GRID_OPS}

${Object.values(TYPES).filter((t) => t.OPS_HELP).map((t) => t.OPS_HELP).join("\n\n")}

${DOCS_HELP}`;

/** A reader of the project's schemes for the section rows of an interface: { key (the absolute path), doc }. */
function sectionReader(session, base) {
  return (f) => {
    if (!session.linked(f, base)) throw new Error(`file non raggiungibile: ${f}`);
    const x = session.readScheme(f, base);
    return { key: x.file, doc: x.doc };
  };
}

/** Does a path written in a scheme (relative to `base`, the tab's folder of links, or absolute) lead to a .schema file? Network paths: no. */
function fileThere(session, file, base) {
  return !!session.linked(file, base);
}

export function tools(session, web) {
  const url = () => web.url;
  const noViewer = () => (session.viewers === 0 ? `\nNessun editor connesso: apri ${url()} nel browser.` : "");
  const tabLine = (t) => `${t.id === session.active ? "* " : "  "}${t.doc.name} [${t.id}] ${t.doc.type} — ${t.file ? session.display(t.file) : "mai salvato"}${t.example ? " (esempio del plugin: modificabile, non si salva)" : ""}${t.dirty ? " (modifiche non salvate)" : ""}${t.stale ? " — il file è cambiato su disco: l'utente sceglie nell'editor se ricaricarlo o tenere le modifiche" : ""}`;

  return [
    {
      name: "schemes_project",
      description:
        "La cartella del progetto in cui stanno gli schemi (.schema). Chiamalo prima senza argomenti: se la chat ne ha già una attiva (ritrovata dalla volta precedente) usala senza chiedere; solo se manca chiedila all'utente (di solito una cartella 'schemes'; proponi l'ultima usata, che questo tool riporta). " +
        "Senza `folder`: dice la cartella attiva e l'ultima usata. Con `folder` (assoluta, relativa alla cartella di lavoro, o con ~) la attiva; create=true la crea se manca (chiedi prima all'utente). " +
        "label = nome breve di questa chat, mostrato nella barra in alto se l'app non fornisce il titolo.",
      inputSchema: {
        type: "object",
        properties: {
          folder: { type: "string" },
          create: { type: "boolean" },
          label: { type: "string" },
        },
      },
      run: (a) => {
        if (typeof a.label === "string" && a.label.trim()) {
          session.label = a.label.trim().slice(0, 60);
          session.emit("state");
        }
        if (!a.folder) {
          const last = session.memory.lastRoot();
          return [
            session.root ? `Cartella del progetto: ${session.root}` : "Nessuna cartella del progetto attiva: chiedila all'utente.",
            last ? `Ultima usata: ${last}` : "Nessuna cartella usata in precedenza.",
            `Editor: ${url()}`,
          ].join("\n");
        }
        const root = session.setProject(a.folder, { create: a.create === true });
        const files = session.files();
        return `Cartella del progetto: ${root}\n${files.length} schemi (.schema) nella cartella.\nEditor: ${url()}${noViewer()}`;
      },
    },
    {
      name: "schemes_tabs",
      description: "Elenca gli schemi aperti nell'editor (id della scheda, nome, file, modifiche non salvate), quello attivo, i file .schema della cartella, l'indirizzo dell'editor e i browser connessi.",
      inputSchema: { type: "object", properties: {} },
      run: () => {
        const lines = [`Editor: ${url()} — "${session.name()}", browser connessi: ${session.viewers}`, `Cartella del progetto: ${session.root ?? "(nessuna: usa schemes_project)"}`];
        if (!session.tabs.length) lines.push("Nessuno schema aperto.");
        else lines.push("Aperti:", ...session.tabs.map(tabLine));
        const open = new Set(session.tabs.map((t) => t.file));
        const others = session.files().filter((f) => !open.has(f));
        if (others.length) lines.push("Altri file nella cartella:", ...others.slice(0, 50).map((f) => `  ${session.display(f)}`));
        return lines.join("\n");
      },
    },
    {
      name: "schemes_open",
      description:
        "Apre uno schema esistente (file .schema: nome, percorso relativo alla cartella del progetto, o assoluto) in una scheda dell'editor. " +
        "Con new=true ne crea uno nuovo non salvato (nome: il tipo e un numero, unico per tutti i tipi, es. relational-1, wireframe-2; o `name`) del tipo `type` (\"grid\" di default, \"relational\", \"flow\", \"wireframe\" o \"architecture\"; \"interface\" è lo stesso wireframe e \"software\" la stessa architecture, i tipi scritti nei file).",
      inputSchema: {
        type: "object",
        properties: {
          file: { type: "string", description: "file da aprire" },
          new: { type: "boolean", description: "crea un nuovo schema invece di aprire un file" },
          name: { type: "string", description: "con new: il nome (default il tipo e un numero: relational-1, flow-2…)" },
          type: { type: "string", enum: [...Object.keys(TYPES), ...Object.keys(TYPE_ALIASES)], description: "con new: il tipo di schema (grid = griglia di celle; relational = entity con proprietà; flow = diagramma di flusso; wireframe (nei file interface) = layout di una schermata in colonne e righe; architecture (nei file software) = architettura di un'applicazione: oggetti con icona e forma collegati da link, gruppi)" },
          background_tab: { type: "boolean", description: "apre la scheda senza renderla attiva" },
        },
      },
      run: (a) => {
        const activate = a.background_tab !== true;
        if (a.new) {
          const t = session.newTab(a.type ?? "grid", a.name, { activate });
          return `Nuovo schema ${t.doc.name} [${t.id}] (non ancora salvato).\nEditor: ${url()}${noViewer()}`;
        }
        if (!a.file) throw new Error("indica file, oppure new=true");
        const t = session.open(a.file, { activate });
        return `Aperto ${t.doc.name} [${t.id}] — ${session.display(t.file)}\nEditor: ${url()}${noViewer()}`;
      },
    },
    {
      name: "schemes_read",
      description:
        "Lo schema come testo: legenda (colori, icone, rettangoli, linee con le descrizioni dell'utente), celle per riga, una mappa ASCII, la descrizione, e cosa l'utente sta facendo nell'editor (strumento, elemento in modifica). " +
        "Leggilo quando l'utente ti indica uno schema o dice \"guarda lo schema\". Senza `tab`: lo schema attivo. json=true aggiunge il JSON del file.",
      inputSchema: {
        type: "object",
        properties: {
          tab: { type: "string", description: "id della scheda, nome o file (default: attivo)" },
          json: { type: "boolean" },
        },
      },
      run: (a) => {
        const t = session.pick(a.tab);
        const type = typeOf(t.doc.type);
        const head = `Schema "${t.doc.name}" [${t.id}], tipo ${type.TITLE} (${t.doc.type}), ${t.file ? session.display(t.file) : "mai salvato"}${t.dirty ? ", modifiche non salvate" : ""}${t.stale ? " (il file è cambiato su disco: l'utente sceglie nell'editor se ricaricarlo o tenere le modifiche)" : ""}`;
        const parts = [head, type.describe(t.doc.schema)];
        // the scheme's links to other files (the Description tab)
        const docs = t.doc.schema.docs ?? [];
        if (docs.length) {
          parts.push("", "DOCUMENTI COLLEGATI ALLO SCHEMA (aprili con schemes_open):");
          for (const d of docs) parts.push(`  ${d.label}: ${JSON.stringify(d.file)}${fileThere(session, d.file, session.baseOf(t)) ? "" : " — NON RAGGIUNGIBILE"}`);
        }
        // a flowchart's subprocesses linked to schemes that can't be reached
        const missing = (t.doc.schema.blocks ?? []).filter((b) => b.file && !fileThere(session, b.file, session.baseOf(t)));
        if (missing.length) parts.push("", `ATTENZIONE: file collegati non raggiungibili: ${missing.map((b) => `${b.id} → ${JSON.stringify(b.file)}`).join(", ")}.`);
        // an interface's section rows whose scheme can't be reached (their height is the last one read)
        const lost = t.doc.type === "interface" ? sectionFiles(t.doc.schema).filter((f) => !fileThere(session, f, session.baseOf(t))) : [];
        if (lost.length) parts.push("", `ATTENZIONE: sezioni (resta l'ultima altezza letta): ${lost.map((f) => `${JSON.stringify(f)} — NON RAGGIUNGIBILE`).join(", ")}.`);
        parts.push("", t.doc.ai ? `NOTE AI (tue, con schemes_ai; l'utente le vede ma non le modifica):
${t.doc.ai}` : "NOTE AI: (vuote; schemes_ai per scriverle)");
        const sel = t.selection;
        if (sel && (sel.tool || sel.editing || sel.cell || sel.layers > 1)) {
          const bits = [];
          if (sel.tool) bits.push(`strumento ${sel.tool}${sel.value ? ` (${sel.value})` : ""}`);
          if (sel.editing) bits.push(`sta modificando ${sel.editing}`);
          if (sel.cell) bits.push(`cursore sulla cella (${sel.cell[0]}, ${sel.cell[1]})`);
          if (sel.layer && sel.layers > 1) bits.push(`layer selezionato ${sel.layer} "${sel.layerName ?? ""}" (le op senza layer lavorano lì)`);
          parts.push(`\nNell'editor: ${bits.join(", ")}.`);
        }
        if (a.json) parts.push(`\nJSON:\n${JSON.stringify(t.doc, null, 1)}`);
        return parts.join("\n");
      },
    },
    {
      name: "schemes_edit",
      description: EDIT_DESCRIPTION,
      inputSchema: {
        type: "object",
        properties: {
          tab: { type: "string", description: "id della scheda, nome o file (default: attivo)" },
          ops: { type: "array", items: { type: "object" }, description: "operazioni, applicate in ordine" },
        },
        required: ["ops"],
      },
      run: (a) => {
        let results;
        const known = new Set(icons());
        const t = session.change(a.tab, (schema, tab) => {
          // the scheme's links to other files: ops of every type, applied here; the others by the type
          if (!Array.isArray(a.ops) || !a.ops.length) throw new Error("ops deve essere una lista non vuota");
          const own = a.ops.filter((o) => ["docs", "doc", "undoc"].includes(o?.op));
          const rest = a.ops.filter((o) => !own.includes(o));
          // a Grid's ops with no layer: the layer selected in the editor
          const r = rest.length ? typeOf(tab.doc.type).applyOps(schema, rest, { iconExists: (n) => known.has(n), layer: tab.selection?.layer }) : { schema, results: [] };
          // an interface's section rows take the height of their scheme, read now: a section linked by
          // this edit that can't be read (or makes a cycle) refuses the edit; the others only warn
          if (tab.doc.type === "interface") {
            const named = new Set(rest.filter((o) => o?.op === "section" && o.file).map((o) => String(o.file).trim()));
            const { errors } = resolveSections(r.schema, sectionReader(session, session.baseOf(tab)), tab.file ?? null);
            for (const [f, msg] of errors) {
              if (named.has(f)) throw new Error(msg);
              r.results.push(`attenzione: ${f}: ${msg} (altezza lasciata com'è)`);
            }
          }
          if (schema.docs) r.schema.docs = schema.docs;
          else delete r.schema.docs;
          results = [...r.results, ...own.map((o) => applyDocsOp(r.schema, o))];
          return r.schema;
        });
        return `${t.doc.name} [${t.id}] (da salvare)\n${results.map((r) => `- ${r}`).join("\n")}${noViewer()}`;
      },
    },
    {
      name: "schemes_ai",
      description:
        "Le note AI di uno schema (default l'attivo): un testo riservato ai modelli AI, salvato nel file .schema. Solo tu lo scrivi (l'utente lo vede nella scheda AI dell'editor ma non può modificarlo). " +
        "Usalo per ciò che ti serve ricordare dello schema tra una conversazione e l'altra: cosa rappresenta, decisioni prese, corrispondenze con il codice, cose da fare. " +
        "Senza `text` restituisce le note; con `text` le sostituisce (append=true le aggiunge in fondo; text vuoto le cancella). Come le altre modifiche, restano da salvare (schemes_save).",
      inputSchema: {
        type: "object",
        properties: {
          tab: { type: "string", description: "id della scheda, nome o file (default: attivo)" },
          text: { type: "string", description: "il nuovo testo delle note (o quello da aggiungere con append)" },
          append: { type: "boolean", description: "aggiunge text in fondo alle note invece di sostituirle" },
        },
      },
      run: (a) => {
        if (a.text === undefined) {
          const t = session.pick(a.tab);
          return t.doc.ai ? `Note AI di ${t.doc.name}:
${t.doc.ai}` : `${t.doc.name}: nessuna nota AI.`;
        }
        const t = session.setAi(a.tab, a.text, { append: a.append === true });
        return `${t.doc.name} [${t.id}]: note AI ${t.doc.ai ? `aggiornate (${t.doc.ai.length} caratteri)` : "cancellate"} (da salvare)${noViewer()}`;
      },
    },
    {
      name: "schemes_icons",
      description: "Cerca i nomi delle icone (Bootstrap Icons) da usare con l'op icon di schemes_edit. query = parole del nome (es. \"door\", \"arrow right\", \"key\").",
      inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 300 } }, required: ["query"] },
      run: (a) => {
        const words = String(a.query ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean);
        const all = icons();
        const hits = all.filter((n) => words.every((w) => n.includes(w)));
        const limit = a.limit ?? 60;
        if (!hits.length) return `Nessuna icona per "${a.query}" (${all.length} icone in tutto).`;
        return `${hits.length} icone${hits.length > limit ? ` (prime ${limit})` : ""}:\n${hits.slice(0, limit).join(", ")}`;
      },
    },
    {
      name: "schemes_save",
      description:
        "Salva uno schema (default l'attivo) nel suo file, oppure con un altro `name` (file <name>.schema nella cartella del file, o in quella del progetto se non è mai stato salvato). " +
        "Non sovrascrive un altro file esistente senza overwrite=true (chiedi prima all'utente).",
      inputSchema: {
        type: "object",
        properties: { tab: { type: "string" }, name: { type: "string" }, overwrite: { type: "boolean" } },
      },
      run: (a) => {
        const t = session.save(a.tab, { name: a.name, overwrite: a.overwrite === true });
        return `Salvato: ${session.display(t.file)}`;
      },
    },
    {
      name: "schemes_export",
      description:
        "Esporta uno schema (default l'attivo) come immagine PNG o SVG (format, default png): <name>.png o <name>.svg accanto al suo file (o nella cartella del progetto se non è mai stato salvato), default il nome dello schema. " +
        "L'immagine non ha la griglia; background = sfondo: transparent (default), white o black (non nei wireframe: lo schermo ha il suo colore, attorno è trasparente). " +
        "cell = dimensione in pixel di una cella nell'immagine (minimo 16, default 24). Non sovrascrive un file esistente senza overwrite=true (chiedi prima all'utente). " +
        "L'immagine la disegna l'editor nel browser, che deve essere aperto.",
      inputSchema: {
        type: "object",
        properties: {
          tab: { type: "string" },
          name: { type: "string", description: "nome del file, senza estensione" },
          format: { type: "string", enum: ["png", "svg"], description: "formato dell'immagine (default png)" },
          background: { type: "string", enum: ["transparent", "white", "black"], description: "sfondo dell'immagine (default transparent)" },
          cell: { type: "integer", minimum: 16, maximum: 256, description: "pixel per cella (default 24)" },
          names: { type: "boolean", description: "mostra i nomi di rettangoli e linee (default false)" },
          layer: { type: "string", description: "Grid: solo questo layer (id, nome o numero dal basso); default tutti, uno sopra l'altro" },
          overwrite: { type: "boolean" },
        },
      },
      run: async (a) => {
        const t = session.pick(a.tab);
        const cell = a.cell === undefined ? 24 : Number(a.cell);
        if (!Number.isInteger(cell) || cell < 16 || cell > 256) throw new Error("cell deve essere un intero tra 16 e 256");
        const name = a.name ?? t.doc.name;
        const format = a.format === undefined ? "png" : String(a.format);
        if (!["png", "svg"].includes(format)) throw new Error('format deve essere "png" o "svg"');
        // an Interface has no background to choose: the screen has its own color, transparent around it
        const fixedBg = t.doc.type === "interface";
        const background = fixedBg || a.background === undefined ? "transparent" : String(a.background);
        if (!["transparent", "white", "black"].includes(background)) throw new Error('background deve essere "transparent", "white" o "black"');
        // check the name and an existing file before asking the editor to draw
        const target = session.target(t, name, `.${format}`);
        if (!a.overwrite && existsSync(target.file)) throw new Error(`esiste già: ${session.display(target.file)} (overwrite=true per sostituirlo, dopo averlo chiesto all'utente)`);
        const r = await session.render(t.id, { cell, names: a.names === true, format, background, layer: a.layer });
        if (format === "svg" && !r.svg) throw new Error("l'editor non ha restituito un SVG: ricarica la pagina dell'editor e riprova");
        const out = session.writeExport(t.id, name, format === "svg" ? r.svg : r.png, { overwrite: a.overwrite === true });
        return `${format.toUpperCase()} scritto: ${session.display(out)} (${r.width}×${r.height}, ${cell} px per cella${fixedBg ? "" : `, sfondo ${background}`})`;
      },
    },
    {
      name: "schemes_import_legend",
      description:
        "Aggiunge alla legenda di uno schema (default l'attivo) i colori e le icone di un altro schema, con le loro descrizioni (non le celle, né rettangoli, linee o testi). " +
        "from = file .schema (nome, percorso relativo alla cartella del progetto o assoluto). Le voci già presenti tengono la loro descrizione, salvo che sia ancora quella di default.",
      inputSchema: {
        type: "object",
        properties: { tab: { type: "string" }, from: { type: "string" } },
        required: ["from"],
      },
      run: (a) => {
        const r = session.importLegend(a.tab, a.from);
        return `${r.tab.doc.name}: dalla legenda di ${session.display(r.from)} aggiunti ${r.colors} colori e ${r.icons} icone${r.described ? `, ${r.described} descrizioni completate` : ""} (da salvare)${noViewer()}`;
      },
    },
    {
      name: "schemes_close",
      description: "Chiude la scheda di uno schema nell'editor. Le modifiche non salvate vanno perse: salva prima, o chiedi all'utente.",
      inputSchema: { type: "object", properties: { tab: { type: "string" } }, required: ["tab"] },
      run: (a) => {
        const t = session.closeTab(a.tab);
        return `Chiuso: ${t.doc.name}${t.dirty ? " (le modifiche non salvate sono andate perse)" : ""}`;
      },
    },
    {
      name: "schemes_screenshot",
      description: "Ti mostra (a te) l'immagine dello schema, disegnata dall'editor nel browser: celle, icone, rettangoli e linee con i loro nomi, e le coordinate ai bordi. Grid con più layer: tutti uno sopra l'altro, o solo `layer`.",
      inputSchema: { type: "object", properties: { tab: { type: "string" }, layer: { type: "string", description: "Grid: solo questo layer (id, nome o numero dal basso)" } } },
      run: async (a) => {
        const t = session.pick(a.tab);
        const r = await session.render(t.id, { layer: a.layer });
        return {
          content: [
            { type: "text", text: `${t.doc.name} (${r.width}×${r.height})` },
            { type: "image", data: r.png.toString("base64"), mimeType: "image/png" },
          ],
        };
      },
    },
  ];
}
