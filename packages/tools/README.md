# atlas-kartographer-tools

Node-Werkzeuge für Atlas.

- **Projektdateien** (ATLAS-013): `createProject`, `openProject` mit Sandbox, atomischem Schreiben über Operationen, Erkennung externer Änderungen, Journal, Asset-Import und Bundle-Export.
- **Vorschau** (ATLAS-014): `renderPreview` und `previewProject` erzeugen SVG oder PNG (resvg, mitgelieferte Schriften in `fonts/`, optional Chromium über `playwright`), mit Raster, IDs, Diagnosemarken, Legende und Projektionsparametern.
- **CLI `atlas`** (ATLAS-015): alle Befehle aus [`docs/design/CLI.md`](../../docs/design/CLI.md), z. B. `atlas project init demo --template neutral`, `atlas object create archipelago --type waypoint --name Boje --at 400,300`, `atlas preview archipelago --grid`, `atlas validate --json`.
- MCP-Server `atlas-mcp` folgt (ATLAS-016). Entwurf: [`docs/mcp/MCP-VERTRAG.md`](../../docs/mcp/MCP-VERTRAG.md).

Beschreibung der API in [`API.md`](../../API.md).

```ts
import { openProject, previewProject } from "atlas-kartographer-tools";

const opened = await openProject("./my-project");
if (!opened.ok) throw new Error(opened.diagnostics[0].message);
const preview = await previewProject(opened.project, { map: "archipelago", width: 800, grid: true });
console.log(preview.file, preview.projection.pixelToWorld);
```
