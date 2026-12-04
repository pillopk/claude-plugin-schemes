---
name: schemes
description: Schemi grafici (.schema) con cui l'utente spiega a Claude cosa fare, nell'editor web Schemes. Usala quando l'utente parla di uno schema, di "guarda lo schema", della griglia, di entity e proprietà (schema relazionale), di diagrammi di flusso, del layout di una schermata o interfaccia (colonne e righe), dell'architettura di un'applicazione o di un software (servizi, database, API, container collegati), della legenda o della descrizione di uno schema, apre o crea un file .schema, chiede di disegnare o modificare uno schema, e ogni volta che stai per usare un tool schemes_.
---

# Schemes: schemi per spiegare a Claude

L'utente disegna schemi nell'editor web (una scheda per schema) per spiegarti qualcosa: una mappa, una stanza, un layout, un percorso. **Il tuo primo compito è leggerli** (`schemes_read`) e capirli; puoi anche modificarli in tempo reale (`schemes_edit`).

## All'inizio

1. `schemes_project` senza argomenti: dice la cartella attiva e l'ultima usata.
2. Se non c'è una cartella attiva, **chiedila all'utente** (di solito una cartella `schemes`; proponi l'ultima usata), poi `schemes_project` con `folder`, `create=true` se va creata, e `label` (nome breve della chat).
3. Dai all'utente l'indirizzo dell'editor (aprilo nel browser integrato se puoi).

## Leggere uno schema

`schemes_read` (default: lo schema attivo) restituisce:
- la **legenda**: colori (sfondo delle celle), icone (Bootstrap Icons), rettangoli e linee, ognuno con la **descrizione scritta dall'utente** — è il significato degli elementi;
- le celle di ogni colore e icona, riga per riga (al massimo 40 righe per voce: se ne mancano lo dice, e `json=true` le dà tutte), e una **mappa ASCII** (2 caratteri per cella: lettera del colore, simbolo dell'icona; `?` per le voci oltre i simboli disponibili);
- coordinate di rettangoli e linee;
- la **descrizione** dello schema (scheda Description): spesso contiene la richiesta vera e propria;
- i **documenti collegati** allo schema (sotto la descrizione, `DOCUMENTI COLLEGATI` in `schemes_read`): altri file che l'utente lega a questo; aprili con `schemes_open` quando servono. Op `docs` / `doc` / `undoc` di `schemes_edit` per cambiarli, in tutti i tipi;
- cosa sta facendo l'utente nell'editor (strumento, elemento in modifica, cella sotto il cursore).

`schemes_screenshot` ti mostra l'immagine (con i numeri di riga e colonna ai bordi): utile per gli schemi grandi o quando la forma conta più delle coordinate.

## Il modello: schema a griglia (`grid`)

- Griglia infinita; celle `(x, y)` intere, x verso destra, y verso il basso, anche negative.
- Ogni cella ha al massimo **un colore** di sfondo e **un'icona**.
- **Rettangoli** e **linee** stanno sulle *linee* della griglia, non sulle celle: il rettangolo `{x, y, w, h}` ha gli angoli nelle intersezioni (x, y) e (x+w, y+h) e racchiude le celle x..x+w-1, y..y+h-1. Le linee sono solo orizzontali o verticali, da (x1, y1) a (x2, y2).
- Rettangoli e linee hanno un `id` stabile (`rect-1`, `line-2`) e una `label` (il testo mostrato sul canvas e in legenda). Quelli con lo **stesso colore e la stessa label sono la stessa voce della legenda** (stesso significato): per aggiungerne uno "come" un altro, usa lo stesso `color` e `label`. Default: rettangoli bianchi, linee gialle.
- **Testi**: riquadri con l'angolo in alto a sinistra sulla cella (x, y), larghi `w` celle (almeno 3, default 4); l'altezza `h` segue il testo. In legenda la loro descrizione è il testo stesso. Un testo può avere **frecce** (`pointers`: `[{corner:"nw"|"ne"|"sw"|"se", x, y}]`, una per spigolo) che indicano la cella (x, y): `schemes_read` le elenca ("freccia dallo spigolo … alla cella …"); è il modo in cui l'utente annota un punto preciso. Spesso sono note dell'utente da leggere con attenzione.

## Il modello: schema relazionale (`relational`)

- Entity su una griglia: riquadri agganciati alle celle, con angolo in alto a sinistra (x, y), larghezza `w` in celle (minimo 4) e altezza `h` che segue il contenuto. Ogni entity ha un `title` (obbligatorio), un `color` (fascia del titolo), le `properties` in ordine e, se c'è, una `note`.
- Una proprietà ha un `name`, un `color` (di default quello dell'entity), un'`icon` facoltativa e un `type` facoltativo, il tipo di dato a metà tra C# e T-SQL (`int`, `long`, `short`, `byte`, `bool`, `decimal(p,s)`, `float` (float / real: un rapporto da 0 a 1), `double`, `string(n)`, `char(n)`, `date`, `time`, `datetime`, `guid`, `binary(n)`; `?` = può essere null; anche la voce di legenda può avere un `type`, che va a tutte le sue proprietà e alle nuove: op `kind` con `type`): usalo per scrivere classi C# e tabelle T-SQL (`schemes_read` dà anche le due traduzioni). **Colore + icona sono il suo tipo**: ogni tipo è una voce della legenda (`props`) con una descrizione scritta dall'utente, di default `property-N`. È il significato della proprietà (per esempio "chiave primaria", "chiave esterna").
- **Link**: collegano due elementi (titolo di un'entity o proprietà, lato sinistro `l` o destro `r`), con un nome facoltativo (`label`, di default vuoto; se c'è si vede sul canvas), frecce all'inizio (`start`) e alla fine (`end`, di default sì) e un colore. Indicano relazioni: per esempio una chiave esterna che punta alla chiave primaria di un'altra entity.
- `schemes_read` elenca la legenda dei tipi, le entity in ordine di posizione (con le proprietà numerate, il loro tipo e la nota) e i link (da dove a dove, lati, frecce).
- Op di `schemes_edit`: `entity` (x, y, title, w?, color?, note?), `property` (entity, name, color?, icon?, type?, index?, label?; `set` con `type`, null lo toglie), `move_property` (id, entity, index?), `set` (entity: x, y, w, title, color, note, dove null toglie la nota; proprietà: name, color, icon), `move` (id, dx, dy), `delete` (entity o proprietà), `label` (color, icon?, label), `kind` (color, icon?, new_color?, new_icon?, label?: cambia il tipo e tutte le sue proprietà), `link` (from, to: id di entity o proprietà; from_side?, to_side?, label?, start?, end?, color?), `set` e `delete` anche per i link, `remove` (color, icon?: il tipo e le sue proprietà), `description`, `clear`. Per una proprietà dello stesso tipo di un'altra, usa lo stesso `color` e la stessa `icon`.

## Il modello: diagramma di flusso (`flow`)

- Blocchi agganciati alla griglia (angolo in alto a sinistra (x, y), larghezza `w`, altezza che segue il testo), ognuno con un `kind`, un `text`, un `color` e `fill` (il colore riempie il blocco o è solo il bordo):
  - `start`: solo un'uscita, in basso;
  - `end`: solo un ingresso, in alto;
  - `process`: un ingresso in alto e un'uscita in basso;
  - `decision` (riquadro dagli spigoli smussati): un ingresso e una o più uscite (`outputs`) con un'etichetta (di default *Yes* e *No*), in basso da sinistra a destra nel loro ordine;
  - `loop` (esagono): ingresso in alto, uscita `loop` su un lato (`side`, il corpo del ciclo, che di solito torna nell'ingresso del ciclo) e uscita `out` in basso (la fine del ciclo);
  - `subprocess`: un ingresso e un'uscita; con `file` rimanda a un altro schema che lo descrive (aprilo con `schemes_open` per seguirne il flusso; `schemes_read` avvisa se il file non c'è più);
  - `note`: un commento fuori dal flusso, senza connettori, con frecce facoltative (`pointers`: `{side: "n"|"e"|"s"|"w", x, y}`) dal centro di un lato a una cella: leggile come note dell'utente.
- **Gruppi** (`group-N`, op `group` con `members` o `area`): rettangoli con un nome intorno a blocchi o altri gruppi (fasi, attori, sottosistemi), che seguono i membri; un elemento sta in un solo gruppo. `move` di un gruppo sposta tutto quello che contiene.
- Frecce (`edges`): da un'uscita all'ingresso di un altro blocco. Un'uscita ha al massimo una freccia; un ingresso ne riceve molte.
- `schemes_read` elenca i blocchi in ordine di posizione e, per ognuno, dove vanno le sue uscite (o che non sono collegate), i blocchi senza frecce in ingresso e se mancano start o end. È il flusso che l'utente ti descrive: seguilo dalla start.
- Op di `schemes_edit`: `block` (kind, x, y, text?, w?, color?, fill?, outputs?), `connect` (from, to, out?: id, etichetta o numero dell'uscita di un decision; un'uscita già collegata viene spostata), `set` (anche `outputs`: la nuova lista di etichette; ogni freccia segue la sua etichetta, un'etichetta nuova al posto di una tolta è una rinomina), `move`, `delete` (blocco con le sue frecce, o freccia `edge-N`), `label` e `recolor` per la legenda dei colori, `description`, `clear`. Per un diagramma leggibile metti i blocchi dall'alto in basso, a 2-3 celle di distanza.

## Il modello: interfaccia (`interface`)

- Il layout di una schermata: `ratio` mobile `"mobile"` (390×844, verticale) o `"mobile-landscape"` (844×390), in px CSS; desktop `"9:16"` (1080×1920), `"16:9"` (1920×1080, default), `"1:1"` (1280×1280) o `"4:3"` (1280×960); `fixed` true = schermata **fixed** finita (window form), false = pagina **flow** che scorre (sito web: righe dello schermo solo in px, ognuna con la sua altezza, pagina alta quanto la loro somma; lo schermo è la parte visibile), null = non ancora scelto (l'editor lo chiede all'utente; se lo sai, impostalo con op `fixed`).
- Divisa in **colonne** (da sinistra) e **righe** (dall'alto), ognuna con un id (`col-N`, `row-N`) e una misura in `%` della schermata o in `px` fissi; le misure riempiono sempre la schermata. Le zone sono gli incroci di colonne e righe. Cambiando rapporto, le misure in px restano e quelle in % si adeguano.
- **Region**: rettangoli sopra un gruppo di celle (da una colonna a un'altra e da una riga a un'altra), con nome, colore, `margin` (px tra le celle e il bordo) e `padding` (px dentro il bordo). Sono le zone della schermata che l'utente ha disegnato e nominato (header, menu, contenuto…). La legenda le elenca ad albero.
- **Region dentro le region**: ogni region ha a sua volta colonne e righe (all'inizio una sola di 100%) che dividono il suo contenuto, e region su quelle celle: è un layout annidato (per esempio una pagina con header, menu e contenuto, e il contenuto diviso in card). Gli id sono unici in tutto lo schema. L'utente ci entra col drilldown dell'editor.
- **Repeater**: una region con `repeat` (`{by: "count", count}` o `{by: "height", height}`), sempre flow: il suo contenuto è diviso in verticale in item uguali; colonne, righe, region e contenuti dentro (op con `in` = l'id del repeater) sono quelli del primo item, gli altri ne sono copie: una lista, una griglia di card, righe di una tabella. `schemes_read` lo indica con REPEATER. Si crea con `region` e `repeat: true` (3 item) o i suoi valori; `set` con `repeat` cambia come ripete.
- **Contenuti**: media (`media`, per ora segnaposto; `media: "image"` o `"video"` dice cosa sarà) e testi (`text`: `text` è ciò che dice, `name` il nome in legenda, `size` con `unit` `"rem"` (default: un testo nuovo è 1rem; 1rem = 16px) o `"px"` (un `size` senza `unit` è px; `unit` da sola converte mantenendo la dimensione), `align` left/center/right/justify, `valign` top/middle/bottom) sulle celle dello schermo o di una region, che occupano tutte le celle meno il `margin`. Op `media` (o `image`) e `text` (cols, rows, in?, …), `set` e `delete` con il loro id. **Form** (`form-N`): campi in griglia (`columns`, `gapX`, `gapY`, etichette `label` top/left), `source` local/linked (linked: `link` {file, entity, fields} = i campi presi dalle proprietà di un'entity di uno schema relational, con `hidden` per quelli nascosti; l'editor li aggiorna all'apertura), `fields` [{label, text, type: text|number|datetime|dropdown}]: è il modulo che l'utente vuole (un campo per proprietà, con il controllo del suo tipo); op `form` (cols, rows, in?, name?, color?, columns?, gapX?, gapY?, label?, source?, fields?), `set` con gli stessi campi.
- **Stili di testo**: `styles` (radice) con nome, dimensione e allineamenti; un testo con `style` è collegato e cambiare i suoi valori cambia lo stile e tutti i suoi testi. Op `style` (name, from: un testo da cui prendere i valori, che resta collegato), `text` con `style`, `set` di uno stile (cambia tutti i testi), `set` di un testo con `style` (null lo scollega), `delete` di uno stile.
- **Repeater di pagine**: `repeat.source` = id di un body container: un item per pagina, il primo testo dell'item mostra l'etichetta della pagina (un menu che elenca le pagine dell'applicazione); `region`/`set` con `repeat: {source}` (null lo scollega).
- **Body container**: una region con `body` {pages: [{label, file, preview?}]} non ha contenuti suoi: ci vanno altre pagine (schemi interface della cartella, es. le pagine di un'applicazione dentro il body del layout). Op `set` con `body: true|false`, `pages`, `preview` (numero, file o label; null = nessuna). Per capire una pagina aprila con `schemes_open`.
- **Absolute**: una region con `position: "absolute"` non sta sulle celle ma in `rect` `{x, y, w, h}` (px dall'angolo in alto a sinistra del contenuto dello spazio che la contiene), sempre dentro di esso: un elemento sovrapposto (popup, badge, pulsante flottante). Si imposta con `region`/`set` (`position`, `x`, `y`, `w`, `h`).
- `schemes_read` dà il rapporto, il tipo di schermata, per ogni colonna e riga la misura (nell'altra unità tra parentesi) e dove inizia e finisce in px, e le region (rientrate sotto quella che le contiene) con le loro celle, il bordo e il contenuto in px, margin, padding e le colonne e righe interne.
- Op di `schemes_edit`: `ratio` (ratio), `fixed` (fixed: passando a flow le righe diventano px), `row` (solo flow: una riga in fondo, size px, default 240; in flow `size` di una riga cambia solo quella, `delete` accorcia la pagina, `unit` non vale), `cut` (axis `columns`/`rows`, at in px, o in % con unit `"%"`: taglia in due la colonna o riga lì), `size` (id, size, unit?, with?: la colonna o riga with prende la differenza, di default la successiva), `unit` (id, unit?: da px a % o viceversa, stessa misura), `swap` (id: scambia con la successiva, ognuna con misura e region), `split` (axis, sizes: tutte le misure, es. `["25%", "300px", "*"]`, `*` = il resto), `region` (cols, rows: id o numeri da 1, es. `[1, 2]`; name?, color?, margin?, padding?); `cut`, `split` e `region` con `in: "region-N"` lavorano dentro quella region (posizioni dal suo bordo sinistro o alto, celle sue), `set` (id di una region: name, color, margin, padding, cols, rows), `delete` (id di una colonna, riga o region), `description`, `clear`. Per un layout da zero `split` è il modo più diretto.

## Il modello: software (`software`)

- L'architettura di un'applicazione. **Oggetti** (`node-N`) agganciati alla griglia (angolo (x, y), larghezza `w`, altezza che segue il testo), con un'icona facoltativa a sinistra e il testo a destra. Ognuno ha un `kind`: servizi (`database`, `storage`, `cache`, `queue`, `bus`, `server`, `vm`, `container`, `kubernetes`, `function`, `balancer`, `cdn`, `identity`, `external`) o parti dell'applicativo (`generic`, `website`, `webapp`, `mobile`, `desktop`, `api`, `gateway`, `business`, `data`, `worker`, `interface`, `library`, `file`, `user`), una `shape` (`rect`, `rounded`, `pill`, `ellipse`, `cylinder`, `pipe`, `hexagon`, `cloud`, `document`, `folder`, `box`, `component`), `color`, `icon` e `size` (carattere in px). Il tipo dà i default.
- **Link** (`link-N`) tra oggetti o gruppi: `start`/`end` = frecce ai capi, `label` = descrizione al centro (protocollo, azione: "REST", "publish", "SQL"…), `badge` true = descrizione dentro un badge del colore del link. La direzione della freccia è quella dei dati o delle chiamate che l'utente vuole indicare.
- **Gruppi** (`group-N`): rettangoli con nome intorno a oggetti o altri gruppi (cluster, servizio, rete, layer…), che seguono i membri; un elemento sta in un solo gruppo.
- **Legenda**: una voce per ogni aspetto (colore + carattere + icona + forma), `service-N` / `application-N` o il nome dato dall'utente: oggetti con la stessa voce sono "dello stesso genere" per l'utente. Cambiare la voce (op `entry`) cambia tutti i suoi oggetti.
- `schemes_read` dà la legenda, gli oggetti in ordine di posizione con i loro link (→ uscente, ← entrante, — senza frecce), i gruppi con membri e rettangolo, l'elenco dei link e la descrizione.
- Op di `schemes_edit`: `node` (kind?, x, y, text?, w?, shape?, color?, size?, icon?, entry?: l'aspetto di una voce), `link` (from, to, label?, start?, end?, color?, badge?), `group` (members o area {x, y, w, h}, name?, color?, padding?), `set` (oggetto, link o gruppo; con `docs` [{label?, file}] i collegamenti ad altri documenti, schemi della cartella: `[]`/null li toglie; `schemes_read` li elenca, aprili con `schemes_open` per capire l'elemento), `move` (oggetto o gruppo con tutto il contenuto, dx, dy), `delete`, `entry` (entry, label?, color?, size?, icon?, shape?), `remove_entry` (elimina anche i suoi oggetti), `description`, `clear`. Per uno schema leggibile metti gli oggetti larghi 6 celle a 3-4 celle di distanza, il flusso da sinistra a destra o dall'alto in basso.

## Modificare

`schemes_edit` con `ops` (tutte o nessuna; l'editor si aggiorna subito, per l'utente è un passo di annullamento):

```json
{"ops": [
  {"op": "paint", "color": "#3498db", "area": {"x": 0, "y": 0, "w": 8, "h": 6}, "label": "pavimento"},
  {"op": "paint", "color": "#7f8c8d", "area": {"x": 0, "y": 0, "w": 8, "h": 6, "outline": true}, "label": "muro"},
  {"op": "icon", "icon": "door-closed", "x": 4, "y": 5, "label": "porta"},
  {"op": "rect", "x": 1, "y": 1, "w": 3, "h": 2, "label": "zona sicura"},
  {"op": "line", "x1": 0, "y1": 3, "x2": 8, "y2": 3, "label": "confine"},
  {"op": "text", "x": 9, "y": 0, "w": 5, "text": "La porta si apre solo con la chiave"},
  {"op": "description", "text": "Il giocatore entra dalla porta.", "append": true}
]}
```

- Celle: `cells:[[x,y],...]`, `area:{x,y,w,h,outline?}` o `x,y`.
- Spostare un pezzo di schema: `{op:"move_area", area:{x,y,w,h}, dx, dy}` sposta l'area col contenuto (celle, icone, rettangoli/linee/testi interamente dentro); le celle spostate sostituiscono quelle di arrivo.
- Altre op: `erase`, `set`, `move`, `delete` (rect/linee), `remove` (colore o icona dalla legenda, con tutte le sue celle), `label`, `clear`.
- Nomi delle icone: `schemes_icons` con una parola (`door`, `key`, `arrow`).
- Le modifiche restano **da salvare**: salva (`schemes_save`) solo se l'utente lo chiede. Non sovrascrivere un altro file (`overwrite`) senza chiedere.
- L'utente modifica nello stesso momento: prima di cambiare qualcosa che non hai appena creato, rileggi con `schemes_read`.

## Note AI

Ogni schema ha un testo riservato a te, i modelli AI: le **note AI** (`schemes_ai`, campo `ai` del file). L'utente le vede nella scheda AI dell'editor ma non può modificarle.
- Leggile con `schemes_ai` senza `text`, oppure in fondo a `schemes_read`, quando riprendi uno schema.
- Scrivici ciò che ti servirà la volta dopo: cosa rappresenta lo schema, come si lega al codice (file, tabelle, funzioni), decisioni prese con l'utente, cose da fare. `append=true` aggiunge in fondo; `text` vuoto le cancella.
- Come le altre modifiche restano da salvare (`schemes_save`, se l'utente lo chiede).

## Schede e file

- `schemes_open` apre un `.schema` della cartella (o qualunque percorso); `new=true` crea uno schema nuovo non salvato (nome: il tipo e un numero, es. `relational-1`), del tipo `type` (`grid` di default, `relational`, `flow`, `interface` o `software`).
- `schemes_export` scrive il PNG dello schema (`cell` = pixel per cella, minimo 16, default 24; `names:true` per i nomi di rettangoli e linee, di default assenti); serve l'editor aperto nel browser. Esporta solo se l'utente lo chiede.
- `schemes_import_legend` con `from` (un altro .schema) aggiunge alla legenda i suoi colori e icone con le descrizioni: utile per riusare la stessa legenda in più schemi.
- `schemes_tabs` elenca le schede (id `t1`, `t2`…), i file della cartella e i browser connessi.
- Il file `.schema` è JSON: `name`, `type` (`grid`, `relational`, `flow`, `interface` o `software`), `version`, `created`, `modified` e l'oggetto `schema`. Formato completo: `docs/formato.md` del plugin.
