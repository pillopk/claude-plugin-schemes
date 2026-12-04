# Formato dei file `.schema`

Un file `.schema` è un documento JSON (UTF-8). La parte esterna è uguale per tutti i tipi di schema; l'oggetto `schema` dipende dal tipo.

```json
{
  "name": "dungeon",
  "type": "grid",
  "version": 1,
  "created": "2026-11-26T16:51:22.208Z",
  "modified": "2026-11-26T16:52:42.989Z",
  "schema": { … }
}
```

| Campo | Significato |
|---|---|
| `name` | nome dello schema, uguale al nome del file senza estensione (aggiornato al salvataggio) |
| `type` | tipo di schema: `grid`, `relational`, `flow`, `interface` o `software` |
| `version` | versione del formato (oggi `1`); il plugin rifiuta file di una versione più recente |
| `created`, `modified` | date ISO 8601 di creazione e ultima modifica |
| `ai` | facoltativo: le note AI, un testo che scrive solo Claude (tool `schemes_ai`) e che l'editor mostra in sola lettura nella scheda AI; il server ignora le modifiche che arrivano dall'editor |
| `schema` | i dati dello schema, diversi per ogni tipo; in tutti i tipi `description` (scheda Description) e, facoltativo, `docs` |

`schema.docs` (facoltativo, tutti i tipi): `[{ "label": "Pagine", "file": "application.schema" }]`, i collegamenti dello schema ad altri file mostrati sotto la descrizione; `file` è un percorso relativo alla cartella del progetto o assoluto, `label` di default il nome del file senza `.schema`. Al massimo 100. Claude li cambia con le op `docs`, `doc` e `undoc` di `schemes_edit`.

## Tipo `grid` (Grid scheme)

```json
"schema": {
  "description": "Testo libero della scheda Description",
  "colors": [{ "color": "#f1c40f", "label": "tesoro", "cells": [[12, 10], [13, 10]] }],
  "icons":  [{ "icon": "key-fill", "label": "chiave", "cells": [[13, 10]] }],
  "rects":  [{ "id": "rect-1", "label": "stanza", "x": 11, "y": 9, "w": 6, "h": 4, "color": "#ff6b9a" }],
  "lines":  [{ "id": "line-1", "label": "muro", "x1": 11, "y1": 15, "x2": 11, "y2": 20, "color": "#6fd3e0" }],
  "texts":  [{ "id": "text-1", "x": 2, "y": 14, "w": 4, "h": 2, "text": "La porta resta aperta", "color": "#e9edf0" }]
}
```

- **Celle**: coppie `[x, y]` di interi (anche negativi), x verso destra, y verso il basso. Una cella ha al massimo un colore e un'icona: se compare in più voci vale l'ultima.
- **colors**: sfondo delle celle. `color` in `#rrggbb` è l'identità della voce (una voce per colore); `label` è la descrizione in legenda (di default l'esadecimale).
- **icons**: icone [Bootstrap Icons](https://icons.getbootstrap.com/) (nome del file senza `.svg`); `label` di default è il nome.
- **rects**: bordi sulle linee della griglia. Gli angoli sono le intersezioni (x, y) e (x+w, y+h); `w`, `h` ≥ 1. `id` è generato (`rect-1`, `rect-2`, …) e stabile, `label` è il testo mostrato sopra l'angolo e in legenda.
- **lines**: segmenti orizzontali o verticali sulle linee della griglia, da (x1, y1) a (x2, y2); `id` `line-N`.
- **texts.pointers** (facoltativo): frecce `[{ "corner": "nw"|"ne"|"sw"|"se", "x", "y" }]` da uno spigolo del riquadro al centro della cella (x, y), una per spigolo.
- **texts**: riquadri di testo con l'angolo in alto a sinistra sulla cella (x, y), larghi `w` celle (almeno 3) e alti `h` celle. `h` segue il testo: lo misura l'editor (due righe di testo per cella); un file scritto a mano o da Claude può avere un valore stimato, che l'editor corregge. `id` `text-N`; in legenda la descrizione è `text`.
- L'ordine delle voci è quello della legenda (colori, icone, rettangoli, linee, testi).

Il server convalida e ripulisce ogni documento (colori in minuscolo, celle doppie tolte, linee oblique raddrizzate): un file scritto a mano con un errore viene rifiutato con un messaggio che dice cosa non va.

## Tipo `relational` (Relational)

Entity su una griglia, ognuna con un titolo, una lista di proprietà e una nota facoltativa.

```json
"schema": {
  "description": "Testo libero della scheda Description",
  "props": [
    { "color": "#4472c4", "icon": "key", "label": "chiave primaria" },
    { "color": "#4472c4", "icon": null, "label": "property-2" }
  ],
  "entities": [
    { "id": "entity-1", "x": 0, "y": 0, "w": 8, "h": 5, "title": "Customer", "color": "#4472c4",
      "note": "Uno per indirizzo email",
      "properties": [
        { "id": "prop-1", "name": "id", "color": "#4472c4", "icon": "key", "type": "int" },
        { "id": "prop-2", "name": "email", "color": "#4472c4", "icon": null }
      ] }
  ],
  "links": [
    { "id": "link-1", "from": { "id": "prop-1", "side": "r" }, "to": { "id": "entity-2", "side": "l" },
      "label": "", "start": false, "end": true, "color": "#c8cfd4" }
  ]
}
```

- **entities**: riquadri agganciati alla griglia. L'angolo in alto a sinistra è la cella (x, y); `w` è la larghezza in celle (almeno 4, di default 8); `h` è l'altezza in celle, che segue il contenuto: la misura l'editor, e per un file scritto a mano o da Claude è stimata. `title` è obbligatorio (vuoto diventa l'`id`). `color` è il colore della fascia del titolo, di default `#4472c4`. `note` c'è solo se l'entity mostra la nota. `id` è `entity-N`.
- **properties**: in ordine, dall'alto in basso. `name` è il nome; `color` è il colore del quadrato, di default quello dell'entity; `icon` è un'icona [Bootstrap Icons](https://icons.getbootstrap.com/) oppure `null`; `type` (facoltativo, scritto solo se c'è) è il tipo di dato, con nomi a metà tra C# e T-SQL: `int` (int / int), `long` (long / bigint), `short` (short / smallint), `byte` (byte / tinyint), `bool` (bool / bit), `decimal(p,s)` (decimal / decimal, default 18,2), `float` (float / real, numero in virgola mobile piccolo: un rapporto da 0 a 1), `double` (double / float), `string(n)` (string / nvarchar, senza lunghezza = max), `char(n)` (string / nchar), `date` (DateOnly / date), `time` (TimeOnly / time), `datetime` (DateTime / datetime2), `guid` (Guid / uniqueidentifier), `binary(n)` (byte[] / varbinary); la dimensione tra parentesi quando ce l'ha e `?` in fondo se può essere null (es. `"string(100)?"`, `"decimal(18,2)"`). In lettura si accettano anche i nomi C# e T-SQL (`nvarchar(100) null`, `bigint`, `Guid`, `money`…), salvati nella forma sopra. `id` è `prop-N`, unico in tutto lo schema. Anche una voce della legenda (`props`) può avere un `type`: è quello delle proprietà nuove di quel tipo, e cambiandolo dalla legenda cambia in tutte le sue proprietà.
- **links**: collegamenti tra due elementi. Ogni capo (`from`, `to`) è il titolo di un'entity (il suo `id`) o una proprietà (il suo `id`), sul lato sinistro (`"l"`) o destro (`"r"`) del riquadro. `label` è il nome, facoltativo (di default vuoto): se c'è, si vede sul canvas. `start` ed `end` mettono una freccia al capo iniziale o finale (default: solo alla fine). `color` di default è grigio chiaro `#c8cfd4`. Uno stesso capo può avere più link. Un link a un elemento che non esiste più viene tolto. `id` è `link-N`.
- **Id**: entity, proprietà e link condividono gli stessi id, unici in tutto lo schema. In un file scritto a mano, un elemento senza `id` o con un `id` già usato prima ne riceve uno nuovo che nessun altro elemento del file usa o nomina, così i link restano sugli elementi a cui puntavano.
- **props**: la legenda. Ogni voce è un *tipo* di proprietà, identificato da colore + icona; `label` è la sua descrizione, di default `property-N` (N progressivo). Ogni combinazione colore + icona usata da una proprietà ha la sua voce: se manca, il server la aggiunge.

## Tipo `flow` (Flowchart)

Diagramma di flusso: blocchi su una griglia collegati da frecce.

```json
"schema": {
  "description": "Testo libero della scheda Description",
  "colors": [{ "color": "#4472c4", "label": "passi" }],
  "blocks": [
    { "id": "block-1", "kind": "start", "x": 0, "y": 0, "w": 4, "h": 2, "text": "Start", "color": "#4472c4", "fill": false },
    { "id": "block-2", "kind": "decision", "x": -1, "y": 3, "w": 6, "h": 2, "text": "Valid?", "color": "#4472c4", "fill": false,
      "outputs": [{ "id": "out-1", "label": "Yes" }, { "id": "out-2", "label": "No" }] }
  ],
  "edges": [{ "id": "edge-1", "from": "block-1", "to": "block-2" }, { "id": "edge-2", "from": "block-2", "out": "out-2", "to": "block-1" }],
  "groups": [{ "id": "group-1", "name": "Login", "color": "#5b9bd5", "padding": 1, "members": ["block-1", "block-2"] }]
}
```

- **blocks**: `kind` è `start`, `process`, `decision`, `loop`, `subprocess`, `end` o `note`. L'angolo in alto a sinistra è la cella (x, y); `w` è la larghezza in celle (di default 4 per start ed end, 6 per process e decision); `h` segue il testo (la misura l'editor; in un file scritto a mano o da Claude è stimata). `color` di default è `#4472c4`; `fill` dice se il colore riempie il blocco (`true`) o è solo il bordo (`false`, il default). `id` è `block-N`.
- **outputs** (solo `decision`): le uscite, almeno una, ognuna con un'etichetta; di default *Yes* e *No*. Stanno sul lato basso del blocco, da sinistra a destra nel loro ordine. `id` è `out-N`, unico in tutto lo schema.
- **file** (solo `subprocess`, facoltativo): lo schema che il sottoprocesso rappresenta, un percorso relativo alla cartella del progetto o assoluto (anche senza `.schema`). Si considerano solo file `.schema` sul computer: un percorso di rete (`\\server\cartella`, `//server/cartella`) non viene mai controllato né aperto, e risulta mancante.
- **groups** (facoltativo): rettangoli con un nome intorno a blocchi o ad altri gruppi (annidati); `padding` = celle intorno ai membri (0-8, default 1), `color` default `#5b9bd5`. Un elemento sta in un solo gruppo e un gruppo non può contenere chi lo contiene. Il rettangolo non è scritto nel file: è il riquadro dei membri più il padding, e li segue quando si spostano. Membri inesistenti vengono tolti e i gruppi rimasti vuoti eliminati. `id` è `group-N`.
- **side** (solo `loop`): `"r"` (default) o `"l"`, il lato della sua uscita *loop*.
- **pointers** (solo `note`, facoltativo): frecce `[{ "side": "n"|"e"|"s"|"w", "x", "y" }]` dal centro di un lato della nota (alto, destra, basso, sinistra) al centro della cella (x, y), una per lato. Un vecchio `corner` (`nw`…) vale come lato alto o basso.
- **Connettori**: `start` ha solo un'uscita (in basso), `end` solo un ingresso (in alto), `process` e `subprocess` un ingresso e un'uscita, `decision` un ingresso e le sue uscite, `loop` un ingresso (in alto) e due uscite, `loop` (sul lato) e `out` (in basso), che nelle frecce stanno in `out`; `note` non ne ha.
- **edges**: frecce da un'uscita (`from`, e `out` per un decision) all'ingresso di `to`. Un'uscita ha al massimo una freccia; un ingresso può riceverne molte. Frecce non valide (verso uno start, da un end, verso lo stesso blocco, da un'uscita inesistente o già usata) vengono tolte. `id` è `edge-N`.
- **Id**: blocchi e frecce condividono gli stessi id (le uscite hanno i loro, `out-N`). Come nello schema relazionale, un elemento senza `id` o con un `id` già usato ne riceve uno nuovo che nessun altro elemento del file usa o nomina.
- **colors**: la legenda, una voce per ogni colore usato dai blocchi, con la descrizione (di default l'esadecimale).

## Tipo `interface` (Interface)

Il layout di una schermata, diviso in colonne e righe.

```json
"schema": {
  "description": "Testo libero della scheda Description",
  "ratio": "16:9",
  "fixed": true,
  "columns": [{ "id": "col-1", "unit": "px", "size": 300 }, { "id": "col-2", "unit": "%", "size": 84.38 }],
  "rows": [{ "id": "row-1", "unit": "%", "size": 10 }, { "id": "row-2", "unit": "%", "size": 90 }],
  "regions": [{
    "id": "region-1", "name": "Content", "color": "#4c9aff",
    "cells": { "cols": ["col-2", "col-2"], "rows": ["row-2", "row-2"] }, "margin": 24, "padding": 40,
    "columns": [{ "id": "col-3", "unit": "%", "size": 30 }, { "id": "col-4", "unit": "%", "size": 70 }],
    "rows": [{ "id": "row-3", "unit": "%", "size": 100 }],
    "regions": [{ "id": "region-2", "name": "Menu", "color": "#2ecc71", "cells": { "cols": ["col-3", "col-3"], "rows": ["row-3", "row-3"] },
                  "margin": 0, "padding": 0, "columns": [{ "id": "col-5", "unit": "%", "size": 100 }], "rows": [{ "id": "row-4", "unit": "%", "size": 100 }], "regions": [] }]
  }]
}
```

- **ratio**: il formato della schermata. Mobile (px CSS): `"mobile"` = 390×844 (verticale, "9:16" nella toolbar), `"mobile-landscape"` = 844×390 (orizzontale, "16:9"). Desktop: `"9:16"` = 1080×1920, `"16:9"` = 1920×1080 (default), `"4:3"` = 1280×960, `"1:1"` = 1280×1280.
- **fixed**: `true` = schermata **fixed**, finita (una window form); `false` = pagina **flow** a scorrimento (un sito web); `null` (un nuovo schema) = non ancora scelto: l'editor lo chiede all'utente appena mostra la scheda. In una pagina flow le righe della schermata sono tutte in `px`, ognuna con la sua altezza (nessun'altra prende la differenza), e la pagina è alta quanto la loro somma; la schermata del rapporto è la parte visibile senza scorrere. Le righe in `%` di un file flow vengono convertite in px (in % dell'altezza dello schermo). Colonne e region interne funzionano come in una schermata fixed.
- **columns** (da sinistra a destra) e **rows** (dall'alto in basso): ognuna con `id` (`col-N`, `row-N`, unici nello schema), `unit` (`"%"` o `"px"`) e `size`. Una misura in `%` è una parte della larghezza (colonne) o dell'altezza (righe) della schermata, con al massimo due decimali; una in `px` è fissa, intera. Ogni colonna o riga è di almeno 8 px.
- Le misure di una lista riempiono sempre la schermata: il server le adatta se non tornano. Quelle in px restano, quelle in % si spartiscono lo spazio che resta mantenendo le proporzioni (se sono tutte in px, l'ultima prende il resto). Così, cambiando `ratio`, le colonne e le righe in px restano e quelle in % si adeguano.
- **regions**: rettangoli sopra un gruppo di celle (gli incroci di colonne e righe) dello spazio che li contiene, in `cells`: dalla colonna `cells.cols[0]` a `cells.cols[1]` e dalla riga `cells.rows[0]` a `cells.rows[1]`, comprese (id di colonne e righe, nell'ordine). `id` è `region-N` (unico in tutto lo schema, insieme a quelli di colonne e righe), `name` di default l'id, `color` in `#rrggbb`. `margin` (px) è lo spazio tra le celle e il bordo della region, `padding` (px) quello dentro il bordo; di default 0. Una region su colonne o righe che non esistono più viene tolta; tagliando l'ultima colonna (o riga) di una region, la region tiene anche il secondo pezzo; eliminandone una ai suoi capi, passa a quella che ne prende lo spazio.
- **Region dentro le region**: ogni region ha le sue `columns` e `rows` (all'inizio una sola di 100%), che dividono il suo contenuto, cioè le celle meno il margin e meno il padding; le misure in % sono di quel contenuto, e se la region cambia dimensione si adeguano come quelle della schermata al cambio di rapporto. Le sue `regions` stanno sulle sue celle, con le stesse regole, fino a 12 livelli. Eliminando una region se ne vanno anche quelle dentro. I primi file, con `cols` e `rows` (le celle) direttamente sulla region, vengono letti lo stesso.
- **body** (facoltativo): `{ "pages": [{ "label": "Page-01", "file": "home.schema", "preview": true }] }` fa della region un **body container**: niente contenuti né region sue, ma pagine, altri schemi interface (`file`, percorso dalla cartella del progetto) con un'etichetta; al massimo una ha `preview: true` ed è quella che l'editor disegna dentro il container (impaginata nel suo contenuto come schermo). Solo una region vuota e non repeater può esserlo.
- **repeat.source** (facoltativo): l'id di un body container; il repeater ha un item per ogni sua pagina (`count` segue il numero di pagine, almeno 1) e il primo testo dell'item mostra, in ogni item, l'etichetta della pagina. Se la region non è più un body container il collegamento viene tolto.
- **position** (facoltativo, default `"flow"`): `"absolute"` toglie la region dalle celle. Allora `rect` `{ x, y, w, h }` (px interi) è il suo bordo, misurato dall'angolo in alto a sinistra del contenuto dello spazio che la contiene; resta sempre dentro di esso (spostato, poi ridotto, se lo spazio si rimpicciolisce) ed è di almeno 8 px per lato. Il `margin` non conta. Tiene `cells`, le celle su cui torna se ridiventa `"flow"` (se non esistono più, le prime dello spazio).
- **contents** (dello schermo e di ogni region): i contenuti, sulle celle dello spazio come le region flow (`cells`), che occupano tutte le celle meno il `margin` (px, default 0; niente padding). `kind` è `"media"` o `"text"`, `id` `media-N` o `text-N` (unico nello schema), `name` il nome in legenda (default l'id). Un media per ora è un segnaposto; `media` è `"image"` (default) o `"video"` e cambia solo la sua icona. Un contenuto `"image"` dei primi file viene letto come media di un'immagine (con il suo id). Un testo ha `text` (ciò che si vede nel canvas, default `"Text"`), `size` con `unit` `"rem"` (0,25–25, fino a tre decimali) o `"px"` (6–400, interi): un testo nuovo è `1` `"rem"`; un `size` senza `unit` (i primi file) è in px; 1rem = 16px, `align` `"left"` (default), `"center"`, `"right"` o `"justify"` (giustificato: tutte le righe tranne l'ultima di ogni paragrafo arrivano a entrambi i bordi) e `valign` `"top"` (default), `"middle"` o `"bottom"`. Una **form** (`kind: "form"`, id `form-N`) ha `color`, `columns` (quanti campi per riga, 1–12, default 1), `gapX` e `gapY` (px tra i campi, default 16), `label` (`"top"`, default, o `"left"`: dove sta l'etichetta di ogni campo), `source` (`"local"`, default, o `"linked"`: i campi vengono da un'entity di uno schema relational) e `fields`: `[{ "label", "text", "type" }]` con `type` `"text"`, `"number"`, `"datetime"` o `"dropdown"`. Una form linked ha `link`: `{ "file": "anagrafica.schema", "entity": "cliente", "fields": [{ "label", "text", "type", "prop", "hidden"? }] }`: il file (percorso dalla cartella del progetto), l'id dell'entity e i campi presi dalle sue proprietà (`prop` è l'id della proprietà, `hidden: true` = non mostrato); l'editor li riprende dal file a ogni apertura della scheda. I `fields` propri restano per quando torna local. I campi stanno dentro il riquadro meno 16 px, in righe di `columns`; un campo è alto 40 px (più 24 per l'etichetta sopra). Un contenuto su celle che non esistono più viene tolto; eliminando una region se ne vanno anche i suoi contenuti.
- **styles** (solo nella radice dello schema): gli stili dei testi, `{ id: "style-N", name, kind: "text", size, align, valign }`. Un testo con `style` è collegato allo stile e ne ha i valori (scritti anche nel testo): cambiare dimensione o allineamento di un testo collegato cambia lo stile e tutti i testi collegati. Un collegamento a uno stile che non esiste più viene tolto (il testo tiene i suoi valori); eliminando uno stile i testi tengono i valori.
- **repeat** (facoltativo): fa della region un **repeater**, sempre `"flow"`. `{ by, count, height }`: con `by: "count"` (default) il contenuto è diviso in verticale in `count` item uguali (1–200, default 3); con `by: "height"` gli item sono alti `height` px (almeno 8, default 120) e se ne vedono quanti ne stanno, l'ultimo tagliato. Entrambi i valori restano nel file. Le `columns`, `rows`, `regions` e `contents` del repeater sono quelle del **primo item** (le misure in % sono dell'item); gli altri item ne sono copie.

## Tipo `software` (Software)

L'architettura di un'applicazione: oggetti su una griglia collegati da link e raggruppati.

```json
"schema": {
  "description": "Testo libero della scheda Description",
  "legend": [{ "label": "service-1", "color": "#ed7d31", "size": 14, "icon": "database", "shape": "cylinder", "kind": "database" }],
  "nodes": [
    { "id": "node-1", "kind": "database", "shape": "cylinder", "x": 10, "y": 6, "w": 6, "h": 2, "text": "Orders DB", "color": "#ed7d31", "size": 14, "icon": "database" },
    { "id": "node-2", "kind": "api", "shape": "hexagon", "x": 10, "y": 0, "w": 6, "h": 2, "text": "Orders API", "color": "#4472c4", "size": 14, "icon": "plug" }
  ],
  "links": [{ "id": "link-1", "from": "node-2", "to": "node-1", "label": "SQL", "start": false, "end": true, "color": "#c8cfd4", "badge": true }],
  "groups": [{ "id": "group-1", "name": "Orders service", "color": "#5b9bd5", "padding": 1, "members": ["node-1", "node-2"] }]
}
```

- **nodes**: gli oggetti. `x`, `y` = cella dell'angolo in alto a sinistra, `w` = larghezza in celle (default 6, minimo 3), `h` = altezza in celle, misurata dall'editor sul testo (il server la stima; minimo 2). `kind` è uno dei tipi: servizi `database`, `storage`, `cache`, `queue`, `bus`, `server`, `vm`, `container`, `kubernetes`, `function`, `balancer`, `cdn`, `identity`, `external`; parti dell'applicativo `generic`, `website`, `webapp`, `mobile`, `desktop`, `api`, `gateway`, `business`, `data`, `worker`, `interface`, `library`, `file`, `user`. Il tipo dà i default di `shape`, `icon`, `color` e `text`. `shape`: `rect`, `rounded`, `pill`, `ellipse`, `cylinder`, `pipe`, `hexagon`, `cloud`, `document`, `folder`, `box`, `component`. `icon`: nome di un'icona Bootstrap o `null`. `size`: dimensione del carattere in px (8–48, default 14) a celle di 32 px.
- **legend**: una voce per ogni aspetto (`color` + `size` + `icon` + `shape`), con `label` (default `service-N` per i servizi e `application-N` per le parti dell'applicativo, secondo `kind`, numeri crescenti per prefisso; `object-N` nei primi file) e `kind` (il tipo degli oggetti che lo strumento della voce crea). Il server aggiunge una voce per ogni aspetto di un oggetto che non ne ha una; le voci senza oggetti restano. Due voci non possono avere lo stesso aspetto.
- **links**: `from` e `to` sono oggetti o gruppi (diversi); `start` / `end` = freccia a quel capo (default solo `end`); `label` = descrizione mostrata al centro; `color` default `#c8cfd4`; `badge: true` (facoltativo, scritto solo se acceso) = la descrizione dentro un badge del colore del link. I link verso elementi che non esistono vengono tolti.
- **groups**: `members` = id di oggetti o di altri gruppi (annidati); un elemento sta in un solo gruppo e un gruppo non può contenere chi lo contiene. Il rettangolo non è scritto nel file: è il riquadro intorno ai membri più `padding` celle (0–8, default 1). I membri che non esistono vengono tolti e un gruppo vuoto viene eliminato.
- **docs** (facoltativo, in oggetti, link e gruppi): `[{ "label": "Pagine", "file": "application.schema" }]`, collegamenti ad altri documenti: schemi della cartella del progetto (`file`, percorso da lì) con un nome (`label`, di default il nome del file senza estensione). Scritto solo se non è vuoto; al massimo 100.
- Gli id (`node-N`, `link-N`, `group-N`) sono unici nello schema; un id doppio ne riceve uno nuovo, mai uno citato da un link o da un gruppo.
