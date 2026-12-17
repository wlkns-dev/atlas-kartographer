# atlas-kartographer-tools

Node-Werkzeuge für Atlas.

- **Projektdateien** (ATLAS-013): `createProject`, `openProject` mit Sandbox, atomischem Schreiben über Operationen, Erkennung externer Änderungen, Journal, Asset-Import und Bundle-Export. Beschreibung in [`API.md`](../../API.md#projektdateien-atlas-kartographer-tools-implementiert-in-atlas-013).
- Vorschau (ATLAS-014), CLI `atlas` (ATLAS-015) und MCP-Server `atlas-mcp` folgen. Entwürfe: [`docs/design/CLI.md`](../../docs/design/CLI.md), [`docs/mcp/MCP-VERTRAG.md`](../../docs/mcp/MCP-VERTRAG.md).

```ts
import { openProject } from "atlas-kartographer-tools";

const opened = await openProject("./my-project");
if (!opened.ok) throw new Error(opened.diagnostics[0].message);
const result = await opened.project.apply([{ op: "object.create", map: "archipelago", value: { /* … */ } }], { tool: "script" });
```
