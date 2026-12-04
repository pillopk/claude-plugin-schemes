"""Package the Schemes plugin for installing elsewhere.

    python scripts/package.py [destination folder]

Writes <destination>/schemes-<version>.zip (default: next to the plugin folder). The zip is a plugin
that is also its own local marketplace; only what running the plugin needs goes in: manifests, the
server, the editor (with Bootstrap Icons), the skill, the command and the file format.
There is nothing to build (plain Node, no dependencies): the versions must agree, and the syntax
check and the tests (scripts/check.mjs, scripts/test.mjs) must pass, or nothing is packaged.
"""
import json
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

PLUGIN = Path(__file__).resolve().parent.parent
FILES = [".claude-plugin/plugin.json", ".claude-plugin/marketplace.json", "package.json", "docs/formato.md"]
TREES = ["server", "web", "skills", "commands"]

INSTALL = """# Schemes {version}

Plugin di Claude Code per disegnare schemi grafici con cui spiegare a Claude cosa fare: file `.schema`
(JSON) in una cartella di progetto, un editor web con una scheda per schema, modificabile in tempo
reale dall'utente e da Claude via MCP. Cinque tipi: lo schema a griglia (celle colorate, icone,
rettangoli, linee e testi), lo schema relazionale (entity con proprietà, note e link), il diagramma di
flusso (blocchi start, process, decision ed end collegati da frecce), l'interfaccia (il layout di una
schermata in colonne e righe, con region, repeater, media e testi con i loro stili) e il software
(l'architettura di un'applicazione: servizi e parti dell'applicativo con icona e forma, collegati da
link e raggruppati), con legenda e descrizione.

Serve Node 20 o più recente (c'è dove Claude Code è installato con npm). Nient'altro da installare.

## Installare (per tutte le sessioni)

Estrai lo zip in una cartella (es. `schemes`), poi da un terminale, con il suo percorso:

    claude plugin marketplace add "<cartella schemes>"
    claude plugin install schemes@schemes-local

Per provarlo in una sola sessione, anche senza estrarlo: `claude --plugin-dir schemes-{version}.zip`.

## Usare

In una sessione: `/schemes:open` (oppure `/schemes:open <schema>`). Claude chiede la cartella del
progetto (di solito una cartella `schemes`), poi dà l'indirizzo dell'editor.
Nell'editor: + New / + Open in alto a destra; Save, Export PNG e Import legend in alto a sinistra;
strumenti in basso (colore, icona, rettangolo, linea, testo); legenda e descrizione a destra.
Rotella = zoom, tasto destro = annulla (o trascinato: sposta la vista).

Formato dei file: `docs/formato.md`.
"""


def main() -> None:
    if len(sys.argv) > 2:
        raise SystemExit(__doc__)
    dest = Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else PLUGIN.parent
    version = json.loads((PLUGIN / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))["version"]
    others = {
        "package.json": json.loads((PLUGIN / "package.json").read_text(encoding="utf-8"))["version"],
        "server/version.mjs": re.search(r'VERSION = "([^"]+)"', (PLUGIN / "server" / "version.mjs").read_text(encoding="utf-8")).group(1),
    }
    wrong = [f"{k} ({v})" for k, v in others.items() if v != version]
    if wrong:
        raise SystemExit(f"version {version} in plugin.json, different in: {', '.join(wrong)}")
    for script in ("check.mjs", "test.mjs"):
        if subprocess.run(["node", str(PLUGIN / "scripts" / script)], cwd=PLUGIN).returncode != 0:
            raise SystemExit(f"scripts/{script} failed: nothing packaged")

    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp) / "schemes"
        target.mkdir()
        for rel in FILES:
            (target / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(PLUGIN / rel, target / rel)
        for tree in TREES:
            shutil.copytree(PLUGIN / tree, target / tree, ignore=shutil.ignore_patterns("node_modules", "*.schema", ".*"))
        (target / "README.md").write_text(INSTALL.format(version=version), encoding="utf-8")
        files = sorted(p for p in target.rglob("*") if p.is_file())
        dest.mkdir(parents=True, exist_ok=True)
        archive = dest / f"schemes-{version}.zip"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
            for p in files:
                z.write(p, p.relative_to(target).as_posix())
    print(f"{len(files)} files -> {archive} ({archive.stat().st_size / 1024:.0f} kB)")


main()
