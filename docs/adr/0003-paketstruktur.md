# ADR-0003 · Drei Pakete statt sechs

**Status:** Angenommen (2026-12-17)

**Kontext.** Der Brief nennt sechs logische Module (Core, Runtime, Renderer, Editor, CLI, MCP) und verlangt „die einfachste sinnvolle Paketstruktur mit klaren Modulgrenzen“.

**Entscheidung.** npm-Workspace mit drei Paketen:

| Paket | Inhalt | Veröffentlicht | Umgebung |
|---|---|---|---|
| `packages/atlas` (`atlas-kartographer`) | `core/`, `runtime/`, `ops/`, `renderer/` mit Subpath-Exports `atlas-kartographer`, `…/renderer` | ja (npm + IIFE) | universell, Renderer-DOM-Teil nur im Browser |
| `packages/tools` (`atlas-kartographer-tools`) | Projektdateien (Laden/Speichern, Sandbox), Vorschau-Rasterisierung, CLI (`atlas`), MCP-Server (`atlas-mcp`) | ja | Node.js |
| `packages/editor` | Editor-Anwendung | nein (Build-Artefakt, statische Dateien) | Browser |

**Durchsetzung der Modulgrenzen:**
- `core/` und `runtime/` werden mit einer eigenen `tsconfig` **ohne `DOM`-Lib** geprüft. Ein Zugriff auf `window` oder `document` ist dort ein Compile-Fehler.
- ESLint-Regel `import/no-restricted-paths`: `core` → nichts; `runtime` → `core`; `ops` → `core`, `runtime`; `renderer` → `core`, `runtime`; Tools und Editor dürfen nur den öffentlichen Einstiegspunkt importieren.
- Ein Architekturtest prüft die Importrichtungen zusätzlich in der CI.

**Konsequenzen.** CLI und MCP teilen sich Dateizugriff, Sandbox und Vorschau, ohne Logik zu duplizieren. Spiele installieren ein einziges Paket ohne Node-Abhängigkeiten. Eine spätere Aufteilung (z. B. eigenes `-mcp`-Paket) ist ohne API-Bruch möglich, weil die Subpath-Exports stabil bleiben.
