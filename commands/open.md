---
description: Opens the Schemes editor (asks for the project folder first), optionally on a scheme
argument-hint: "[schema.schema | new]"
---

Open the Schemes editor following the `schemes` skill.

1. Call `schemes_project` with no arguments. If there is no active folder, ask me which one to use (AskUserQuestion: the last one used as the recommended option, otherwise a `schemes` folder in the working folder), then call `schemes_project` again with my answer, `create=true` if the folder has to be created, and a short `label` for this chat.
2. If I specified something — "$ARGUMENTS" — open that scheme with `schemes_open` (`new` = a new grid scheme); otherwise call `schemes_tabs` and tell me briefly what is there.
3. Give me the editor address and open it in the built-in browser if you can.
