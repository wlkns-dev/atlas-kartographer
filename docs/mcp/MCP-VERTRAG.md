# MCP-Vertrag

**Stand:** implementiert in ATLAS-016 (`packages/tools/src/mcp`, `bin/atlas-mcp.js`). Abweichungen vom Entwurf stehen am Ende.

Server: `atlas-mcp --project <dir> [--read-only] [--log-level]`. Paket `atlas-kartographer-tools`, offizielles MCP SDK.

## Transport und Aufbau

- v1: **STDIO**. stdout ist ausschließlich Protokoll, Logs gehen als JSON-Lines auf stderr (ADR-0011).
- Server-Logik (Tools, Resources) ist transportunabhängig in `createAtlasMcpServer(options)` gekapselt. Für Streamable HTTP muss später nur ein Transport-Adapter ergänzt werden.
- Der Server hält das Projekt im Speicher, schreibt nach jeder erfolgreichen Operation **atomar** (temporäre Datei + `rename`) und lädt neu, wenn die Dateien extern geändert wurden (mtime- und Hash-Prüfung vor jedem Schreiben).

## Tool-Liste (konsolidiert)

Abweichungen gegenüber dem Brief, jeweils mit Begründung:
- `atlas_map_list` entfällt, weil `atlas_project_inspect` die Karten bereits liefert.
- `atlas_route_create` entfällt, weil eine Route ein `LineString`-Objekt ist und daher `atlas_object_create` genügt. Das Anlegen von Routen wird im Skill als Beispiel beschrieben.
- `atlas_object_batch` heißt `atlas_batch` und gilt für **alle** Operationsarten, nicht nur für Objekte.
- Neu hinzu kommen `atlas_area_delete` (sonst ließe sich ein Gebiet nicht entfernen), `atlas_map_update` und `atlas_coords_transform`. Letzteres ist für Agenten nötig, die Positionen aus Bildpixeln ablesen.

| Tool | Schreibt | Dry-Run | Zweck |
|---|---|---|---|
| `atlas_project_create` | ✓ | – | Projekt im konfigurierten Wurzelverzeichnis anlegen (nur wenn leer) |
| `atlas_project_inspect` | – | – | Überblick: Karten, Regionen, Typen, Zähler, Revision, Diagnosen-Zusammenfassung |
| `atlas_map_create` / `atlas_map_update` | ✓ | ✓ | Karte anlegen oder ändern (Name, Bounds, Ebenen) |
| `atlas_region_create` / `atlas_region_update` | ✓ | ✓ | Region inkl. Hintergrundbild und Platzierung |
| `atlas_object_create` / `_update` / `_delete` | ✓ | ✓ | statische Objekte (Punkt, Linie, Polygon) |
| `atlas_object_query` | – | – | Filter: Typ, Region, Ebene, Radius, Gebiet, BBox, Text. Paginiert (`limit`, `cursor`) |
| `atlas_area_create` / `_update` / `_delete` | ✓ | ✓ | Gebiete |
| `atlas_batch` | ✓ | ✓ | beliebige Operationen, **atomar** |
| `atlas_coords_transform` | – | – | Welt ↔ Bild ↔ Bildpixel ↔ Vorschaupixel |
| `atlas_position_validate` | – | – | Bedingungen prüfen, jede Bedingung einzeln mit Ergebnis |
| `atlas_position_random` | – | – | gültige Zufallsposition(en), Seed als Parameter, deterministisch |
| `atlas_validate` | – | – | vollständiger Validierungsbericht |
| `atlas_map_preview` | (Datei in `.atlas/`) | – | PNG-Vorschau (siehe `docs/design/VORSCHAU.md`) |
| `atlas_control_image` | (Datei in `.atlas/`) | – | Steuerbild ohne Beschriftung und Marker: Maske, Linien oder Segmente, beliebige Größe (ATLAS-027) |
| `atlas_export` | ✓ (nur `exports/`) | ✓ | kanonisches Projekt oder Bundle exportieren |

Zusammen sind das 21 Tools (der Entwurf zählte 19; `atlas_control_image` kam mit ATLAS-027 hinzu). Jedes Tool ist annotiert (`readOnlyHint`, `destructiveHint`, `idempotentHint`).

## Gemeinsame Konventionen

**Eingabe:** zod-Schemas, aus denselben Typdefinitionen wie die JSON-Schemas abgeleitet. Schreibende Tools akzeptieren
- `dryRun?: boolean`
- `expectedRevision?: string`: optimistische Sperre. Weicht die Revision ab, folgt `ATLAS_REVISION_CONFLICT` und keine Änderung. Erwartet wird die zuletzt **gelesene** Revision; ein Dry-Run meldet in `revision` die Revision, die die Änderung **ergeben würde**.

**Ergebnis** (`structuredContent`, zusätzlich als JSON-Text für ältere Clients):
```json
{
  "ok": true,
  "revision": "r-7f3a…",
  "dryRun": false,
  "result": { },
  "changes": [{ "action": "create", "kind": "object", "map": "archipelago", "id": "harbor-1", "after": { } }],
  "diagnostics": [{ "severity": "warning", "code": "ATLAS_OBJECT_OUT_OF_BOUNDS", "path": "/objects/3", "message": "…" }]
}
```
**Fehler:** `isError: true` mit `{ "ok": false, "error": { "code": "ATLAS_REF_UNKNOWN", "message": "…", "details": { }, "hint": "…" } }`.
Der `hint` sagt dem Agenten, wie er den Fehler korrigiert, z. B. „Known types: town, harbor. Create the type with atlas_project_update or use one of them.“

## Batch-Semantik (`atlas_batch`)

- Eingabe: `operations: Operation[]` (max. 500), Schema `schemas/operations.schema.json` (seit ATLAS-005).
- **Alles oder nichts**: Die Operationen werden nacheinander auf einer Kopie ausgeführt. Danach wird validiert. Bei einem Fehler wird nichts geschrieben, und das Ergebnis nennt den Index der fehlerhaften Operation.
- Spätere Operationen sehen die Wirkung früherer, z. B. Objekt anlegen und danach verschieben.
- `validation: "errors" | "none"`: Standardmäßig bricht ein neuer Validierungsfehler die Transaktion ab. Bereits vorher bestehende Fehler blockieren nicht. Sie werden aber gemeldet.

## Resources

| URI | Inhalt |
|---|---|
| `atlas://project` | `atlas.project.json` (kanonisch) |
| `atlas://maps/{map}` | Kartendefinition ohne Objekte und Gebiete (Regionen, Ebenen, Bounds) |
| `atlas://maps/{map}/objects` | Objekte der Karte |
| `atlas://maps/{map}/areas` | Gebiete |
| `atlas://types` | Objekt- und Gebietstypen, Stile |
| `atlas://schemas/{name}` | JSON-Schemas (`project`, `map`, `runtime-state`, `operations`) |
| `atlas://validation` | aktueller Validierungsbericht |
| `atlas://previews/{file}` | zuletzt erzeugte Vorschaubilder |
| `atlas://guide` | Agentenanleitung: Text von `docs/mcp/SKILL.md` ohne Front Matter (generiert) |

## Sicherheit

- **Wurzelverzeichnis** wird beim Start festgelegt, ein Wechsel zur Laufzeit ist nicht möglich.
- **Pfadprüfung:** Jeder Pfad wird relativ zum Wurzelverzeichnis aufgelöst. Abgelehnt werden absolute Pfade, `..`-Segmente, Laufwerksbuchstaben, NUL-Bytes und Symlinks, die per `realpath` nach außen zeigen (`ATLAS_PATH_OUTSIDE_PROJECT`).
- **Asset-Import** liest nur aus dem Projektverzeichnis. Externe Dateien muss der Nutzer hineinkopieren. Zugelassen sind nur `png`, `jpg`, `webp`, `svg` mit Größenlimit (Standard 50 MB). SVG-Assets werden ohne Skripte und externe Referenzen verwendet: Sie werden als `<image>` eingebunden, nicht inline.
- **Kein** Shell-Zugriff, kein `eval`, keine Netzwerkzugriffe, keine Ausführung von Projektinhalten.
- **Überschreiben** nur über ausdrückliche Operationen. Der Export schreibt ausschließlich nach `exports/` und braucht für bestehende Dateien `overwrite: true`.
- **Journal:** Jede schreibende Operation wird als Zeile an `.atlas/journal.jsonl` angehängt (Zeit, Tool, Operationen, Revision vorher/nachher). `--read-only` deaktiviert alle schreibenden Tools.

## Testanforderungen

- Protokolltests mit dem SDK-Client über einen In-Memory- und einen echten STDIO-Transport.
- Für jedes Tool: gültige Eingabe, ungültige Eingabe (Schemafehler), fachlicher Fehler, Dry-Run ohne Dateiänderung.
- Batch: Fehler in der Mitte → Projektdateien byte-identisch zum Zustand davor.
- Path-Traversal-Suite: `../`, kodierte Varianten, Symlinks, absolute Pfade, Windows-Pfade.
- Prüfung von stdout: jede Zeile ist gültiges JSON-RPC, auch bei `--log-level debug`.
- End-to-End-Szenario: Ein Agentenworkflow (Brief §19, Schritte 1–11) läuft als Skript gegen den Server.

## Umsetzung (ATLAS-016)

- `createAtlasMcpServer({ root, readOnly?, logger?, clock? })` liefert einen `McpServer` ohne Transport. `runMcpServer(argv, io)` und `bin/atlas-mcp.js` verbinden ihn mit STDIO. Das Projekt wird beim ersten Aufruf geöffnet und vor jedem Aufruf per Hash auf externe Änderungen geprüft (dann neu geladen, Log `info`).
- Ergebnis jedes Tools: `structuredContent` = Umschlag wie oben, `content[0]` = derselbe Umschlag als JSON-Text. `atlas_map_preview` hängt das Bild als `image`-Inhalt (PNG, base64) bzw. das SVG als Text an.
- Werkzeugkennung im Journal: `mcp:<tool>`.
- Kein Projekt im Verzeichnis: `ATLAS_ARGUMENT_INVALID` mit Hinweis auf `atlas_project_create`. Nicht ladbar: `ATLAS_VALIDATION_FAILED` mit Diagnosen.
- Gemeinsame Abläufe mit der CLI (Projekt anlegen, Überblick, Bildgröße, Projektkopie) liegen in `packages/tools/src/workflows.ts`.
- Tests: In-Memory-Transport mit dem SDK-Client (alle Tools: gültig, Schemafehler, fachlicher Fehler, Dry-Run byte-identisch), Batch-Atomarität, Path-Traversal-Suite, externe Änderungen, Resources, STDIO über Streams mit `--log-level debug` (jede stdout-Zeile JSON-RPC), Agentenworkflow Brief §19 Schritte 1–11. `npm run smoke` startet zusätzlich das gebaute `atlas-mcp` als Kindprozess.

### Abweichungen vom Entwurf
- **20 Tools** statt 19 (Zählfehler im Entwurf). Ein Tool zum Anlegen von Typen gibt es nicht: Typen und Stile laufen über `atlas_batch` (`objectType.upsert`, `areaType.upsert`, `style.upsert`).
- **Schemafehler** der Tool-Eingaben meldet das SDK selbst: `isError: true` mit Text „Input validation error …“, ohne Atlas-Umschlag. Strukturierte Fehler mit Code und Hinweis gibt es für alles, was die Schemaprüfung besteht.
- `atlas_batch` prüft die Operationen nicht über zod, sondern mit `validateOperationBatch`. So kommen Tippfehler-Hinweise („Did you mean 'object.remove'?“) als `ATLAS_SCHEMA_INVALID` zurück.
- **Kein Asset-Import-Tool:** Bilder müssen bereits im Projekt liegen. `atlas_region_create`/`_update` lesen die Bildgröße aus der Datei.
- `atlas://previews/{file}` enthält die Vorschauen dieser Sitzung (höchstens 20) aus dem Speicher. Im Nur-lesen-Modus werden Vorschauen nicht nach `.atlas/previews/` geschrieben.
- `atlas_coords_transform` rechnet Vorschaupixel über die `projection.worldToPixel` einer Vorschau (`previewProjection`), nicht über eine Dateireferenz.
- `atlas_object_query` paginiert mit `limit` (Standard 100, max. 500) und einem undurchsichtigen `cursor`.
- Dateisystemfehler werden als `ATLAS_INTERNAL` ohne absolute Pfade gemeldet.
