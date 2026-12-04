---
description: Apre l'editor Schemes (chiede prima la cartella del progetto), opzionalmente su uno schema
argument-hint: "[schema.schema | new]"
---

Apri l'editor Schemes seguendo la skill `schemes`.

1. Chiama `schemes_project` senza argomenti. Se non c'è una cartella attiva, chiedimi quale usare (AskUserQuestion: come opzione consigliata l'ultima usata, altrimenti una cartella `schemes` nella cartella di lavoro), poi richiama `schemes_project` con la mia risposta, `create=true` se la cartella va creata, e una `label` breve per questa chat.
2. Se ho indicato qualcosa — "$ARGUMENTS" — apri quello schema con `schemes_open` (`new` = nuovo schema a griglia); altrimenti chiama `schemes_tabs` e dimmi brevemente cosa c'è.
3. Dammi l'indirizzo dell'editor e aprilo nel browser integrato se puoi.
