# Atlas – Architektur

Status: **Entwurf zur Freigabe (ATLAS-001)**. Details siehe ADRs in `docs/adr/`.

## Leitbild

Atlas ist eine **Bibliothek mit Werkzeugen**, die generische 2D-Karteninfrastruktur bereitstellt: ein Kartenmodell, Koordinaten, Objekte, Gebiete, Abfragen, Platzierung, Darstellung und Bearbeitung. Spiellogik bleibt beim Konsumenten. Fachlogik existiert genau einmal, im Paket `atlas-kartographer`.

## Bausteine und Abhängigkeiten

```
                ┌──────────────────────────┐   ┌─────────────────────┐
 Konsumenten →  │ Spiel (z. B. G&G-Adapter) │   │ KI-Agent (MCP-Client)│
                └────────────┬─────────────┘   └──────────┬──────────┘
                             │                            │ STDIO
 ┌───────────────────────────┼────────────────────────────┼───────────────────┐
 │ packages/editor (Browser) │  packages/tools (Node)     │                   │
 │  UI, Werkzeuge, Undo,     │   cli/  ── atlas …         mcp/ ── atlas-mcp   │
 │  Testmodus                │   project/ (Dateien, Sandbox, Journal)         │
 │                           │   preview/ (resvg)                             │
 └─────────────┬─────────────┴──────────────┬─────────────────────────────────┘
               │      nur öffentliche API   │
 ┌─────────────▼────────────────────────────▼─────────────────────────────────┐
 │ packages/atlas  (npm: atlas-kartographer, IIFE: window.Atlas)              │
 │  renderer/  buildScene (reines SVG) · createMapView (DOM, Interaktion)     │
 │  ops/       applyOperations · Batch · Dry-Run · Undo-Inverse · Revision    │
 │  runtime/   Overlay · Abfragen · Platzierung · Lebenszyklus · Snapshot     │
 │  core/      Modell · Geometrie · Koordinaten · Validierung · Serialisierung│
 │             Zufall · Logger · Fehler · Migrationen · Bundle                │
 └────────────────────────────────────────────────────────────────────────────┘
```

Erlaubte Importe: `core ← runtime ← ops`, `core/runtime ← renderer`. `editor` und `tools` greifen nur über den öffentlichen Einstieg zu. Die Durchsetzung beschreibt ADR-0003: `core` und `runtime` werden ohne DOM-Lib kompiliert, dazu kommen eine Lint-Regel und ein Architekturtest.

## Zuordnung zu den logischen Modulen des Briefs

| Brief | Ort |
|---|---|
| Atlas Core | `packages/atlas/src/core`, `src/ops` |
| Atlas Runtime | `packages/atlas/src/runtime` |
| Atlas Renderer | `packages/atlas/src/renderer` |
| Atlas Editor | `packages/editor` |
| Atlas CLI | `packages/tools/src/cli` |
| Atlas MCP | `packages/tools/src/mcp` |

## Zentrale Konzepte

| Konzept | Kurzfassung | Dokument |
|---|---|---|
| Koordinaten | Karte = Weltraum; Region platziert Bild affin; Kamera uniform | ADR-0004, `docs/design/KOORDINATEN.md` |
| Daten | Projektdatei + Datei je Karte, GeoJSON-artige Geometrie, kanonisches JSON | ADR-0009, `docs/design/DATENMODELL.md`, `schemas/` |
| Statik/Laufzeit | Definitionen unveränderlich, Laufzeit-Overlay serialisierbar | ADR-0008 |
| Schreiben | Alle Änderungen an Definitionen über Operationen, atomar | ADR-0007 |
| Darstellung | Szene als reines SVG; Interaktion getrennt | ADR-0005 |
| Vorschau | dieselbe Szene, rasterisiert mit resvg | ADR-0006, `docs/design/VORSCHAU.md` |
| Determinismus | Zufall und Zeit injiziert | ADR-0010 |
| Fehler/Logs | Codes, Diagnosen, Logger standardmäßig stumm | ADR-0011 |
| Distribution | ESM + IIFE, ≤ 60 KB gz | ADR-0012 |

## Schnittstellen

- Bibliothek: `API.md`
- CLI: `docs/design/CLI.md`
- MCP: `docs/mcp/MCP-VERTRAG.md`
- Integration Gold & Gischt: `docs/integration/INTEGRATIONSVERTRAG.md`

## Geplantes Repository-Layout

```
packages/atlas/src/{core,runtime,ops,renderer}/   packages/atlas/test/
packages/tools/src/{project,preview,cli,mcp}/     packages/tools/test/
packages/editor/src/                              packages/editor/e2e/
schemas/            JSON-Schemas (veröffentlicht)
examples/           neutral-archipelago (Testgrundlage), später karibik, port-royal
references/         Referenzbilder (nicht Teil der Distribution)
docs/               Brief, ADRs, Entwürfe, Integration, Tests, MCP
```

## Nicht-Ziele

Siehe Brief §26. Zusätzlich bewusst ausgeschlossen bis 1.0: Kamerarotation, Kachel-/Streaming-Bilder, Canvas-/WebGL-Renderer, Kollaboration in Echtzeit, Rechtesystem.
