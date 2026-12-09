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
FILES = [".claude-plugin/plugin.json", ".claude-plugin/marketplace.json", "package.json", "docs/format.md"]
TREES = ["server", "web", "skills", "commands", "examples"]

INSTALL = """# Schemes {version}

AI chat plugin for drawing graphic schemes that explain to the AI chat what to do: `.schema` files
(JSON) in a project folder, a web editor with one tab per scheme, editable in real time by the user
and by the AI chat via MCP. Five types: the grid scheme (colored cells, icons, rectangles, lines and
texts), the relational scheme (entities with properties, notes and links), the flowchart (start,
process, decision and end blocks connected by arrows), the wireframe (the layout of a screen in
columns and rows, with regions, repeaters, media and texts with their styles) and the architecture scheme
(the architecture of an application: services and application parts with icon and shape, connected
by links and grouped), with legend and description.

Requires Node 20 or newer (it is there wherever the AI chat is installed with npm). Nothing else to install.

## Install (for all sessions)

Extract the zip into a folder (e.g. `schemes`), then from a terminal, with its path:

    claude plugin marketplace add "<schemes folder>"
    claude plugin install schemes@schemes-local

To try it in a single session, even without extracting it: `claude --plugin-dir schemes-{version}.zip`.

## Use

In a session: `/schemes:open` (or `/schemes:open <scheme>`). The AI chat asks for the project folder
(usually a `schemes` folder), then gives the editor address.
In the editor: + New / + Open at the top right; Save, Export image and Import legend at the top left;
tools at the bottom (color, icon, rectangle, line, text); legend and description on the right.
Wheel = zoom, right button = cancel (or dragged: pans the view).

File format: `docs/format.md`.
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
            # stray .schema files are left out, but the examples are the plugin's (the Docs tab's Examples page)
            skip = ("node_modules", ".*") if tree == "examples" else ("node_modules", "*.schema", ".*")
            shutil.copytree(PLUGIN / tree, target / tree, ignore=shutil.ignore_patterns(*skip))
        (target / "README.md").write_text(INSTALL.format(version=version), encoding="utf-8")
        files = sorted(p for p in target.rglob("*") if p.is_file())
        dest.mkdir(parents=True, exist_ok=True)
        archive = dest / f"schemes-{version}.zip"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
            for p in files:
                z.write(p, p.relative_to(target).as_posix())
    print(f"{len(files)} files -> {archive} ({archive.stat().st_size / 1024:.0f} kB)")


main()
