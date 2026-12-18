# atlas-kartographer-tools

Node-Werkzeuge für Atlas.

- **Projektdateien** (ATLAS-013): `createProject`, `openProject` mit Sandbox, atomischem Schreiben über Operationen, Erkennung externer Änderungen, Journal, Asset-Import und Bundle-Export.
- **Vorschau** (ATLAS-014): `renderPreview` und `previewProject` erzeugen SVG oder PNG (resvg, mitgelieferte Schriften in `fonts/`, optional Chromium über `playwright`), mit Raster, IDs, Diagnosemarken, Legende und Projektionsparametern.
- **CLI `atlas`** (ATLAS-015): alle Befehle aus [`docs/design/CLI.md`](../../docs/design/CLI.md), z. B. `atlas project init demo --template neutral`, `atlas object create archipelago --type waypoint --name Boje --at 400,300`, `atlas preview archipelago --grid`, `atlas validate --json`.
- **MCP-Server `atlas-mcp`** (ATLAS-016): `atlas-mcp --project <dir> [--read-only]` über STDIO, Tools und Resources laut [`docs/mcp/MCP-VERTRAG.md`](../../docs/mcp/MCP-VERTRAG.md). Einrichtung in Claude Code, Claude Desktop, Codex, VS Code, Gemini CLI und Cursor: [`docs/handbuch/06-mcp.md`](../../docs/handbuch/06-mcp.md). Das Paket liegt nicht auf npm; Installation siehe [`docs/handbuch/02-installation.md`](../../docs/handbuch/02-installation.md).

  Anleitung für Agenten: [`docs/mcp/SKILL.md`](../../docs/mcp/SKILL.md) (auch als Resource `atlas://guide`), Beispielsitzung: [`docs/mcp/TRANSCRIPT.md`](../../docs/mcp/TRANSCRIPT.md).

Beschreibung der API in [`API.md`](../../API.md).

```ts
import { openProject, previewProject } from "atlas-kartographer-tools";

const opened = await openProject("./my-project");
if (!opened.ok) throw new Error(opened.diagnostics[0].message);
const preview = await previewProject(opened.project, { map: "archipelago", width: 800, grid: true });
console.log(preview.file, preview.projection.pixelToWorld);
```
