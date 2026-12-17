# Editor (`packages/editor`)

**Stand:** Grundgerüst aus ATLAS-017. Werkzeuge (Marker, Linie, Gebiet, Verschieben, Eigenschaften bearbeiten, Undo/Redo, Suche) folgen in ATLAS-018, der Testmodus in ATLAS-019.

Eigenständige Browseranwendung ohne Framework (ADR-0002). Sie nutzt dieselbe öffentliche API und denselben Renderer (`createMapView`) wie Spiele. Jede Änderung ist eine Operation (ADR-0007).

## Start

```bash
npm run editor          # Entwicklungsserver auf http://127.0.0.1:5180/ (baut bei jedem Neuladen)
npm run build           # packages/editor/dist/index.html: eine Datei, läuft offline
```

`dist/index.html` lässt sich direkt öffnen (`file://`). Das Öffnen und Speichern von Ordnern braucht die File System Access API (Chromium-Browser: Chrome, Edge). Andere Browser nutzen „Bundle öffnen“ und „Bundle herunterladen“.

## Aufbau (Brief §15)

| Bereich | Inhalt |
|---|---|
| Werkzeugleiste | Projektname und Markierung für ungespeicherte Änderungen; Neu, Öffnen (Ordner), Bundle öffnen, Beispiel; Speichern, Speichern unter, Bundle herunterladen; Werkzeuge (nur „Auswahl“ aktiv, der Rest folgt in ATLAS-018) |
| Linke Seitenleiste | Karten (Wechsel), Regionen (passt die Ansicht an), Ebenen, Objekte und Gebiete (Auswahl, Ansicht zentriert), Markierung bei Befunden |
| Karte | MapView mit Zoom, Verschieben, Tastatur; Zoomknöpfe unten rechts |
| Rechte Seitenleiste | Eigenschaften der Auswahl (Objekt, Gebiet, Region) bzw. der Karte, Befunde zur Auswahl |
| Statuszeile | Weltkoordinaten unter dem Zeiger, Zoomstufe, Validierung (Klick zeigt die Liste), Speicherort, Meldungen |

Tastatur: Strg/Cmd+S speichern, Strg/Cmd+O Ordner öffnen. Beim Verlassen mit ungespeicherten Änderungen fragt der Browser nach.

## Öffnen und Speichern

| Quelle | Öffnen | Speichern |
|---|---|---|
| Projektordner (File System Access API) | `atlas.project.json`, Karten, Bilder | nur geänderte Dateien, kanonisch, Karten vor Projektdatei, entfernte Karten werden gelöscht |
| Bundle (`*.bundle.json`) | Upload, Bilder aus dem Bundle | „Speichern“ fragt nach einem Ordner (sonst Download) |
| Neu / Beispiel | im Speicher | wie Bundle |

- **Speichern unter** schreibt alle Dateien und Bilder in einen gewählten Ordner. Ist er nicht leer, fragt der Editor nach.
- **Konflikte:** Vor dem Schreiben vergleicht der Editor jede Zieldatei mit dem Stand beim Öffnen. Bei Abweichung: Abbrechen, Neu laden oder Überschreiben (`ATLAS_REVISION_CONFLICT`, wie in den Tools).
- **Bundle herunterladen** erzeugt dieselben Bytes wie `atlas export --embed-assets` (Test).
- Pfade aus Projektdateien werden wie in der Node-Sandbox geprüft (kein `..`, keine absoluten Pfade, keine Backslashes).

## Code

| Datei | Aufgabe |
|---|---|
| `src/project/paths.ts` | Pfadprüfung |
| `src/project/source.ts` | Ordnerquelle über Verzeichnis-Handles, Bundle-Quelle |
| `src/project/snapshot.ts` | Laden, Speicherplan, Speichern mit Konfliktprüfung, Bundle-Text, neues Projekt |
| `src/store.ts` | offenes Projekt, Karte, Auswahl, Operationen, ungespeicherte Änderungen |
| `src/ui/*` | Oberfläche (DOM ohne Framework), Texte in `ui/text.ts` |
| `scripts/build.mjs` | esbuild-Build und Entwicklungsserver |

Tests: `test/project.test.ts` (Node, Verzeichnis-Handles als Attrappe) und `test/editor.browser.test.ts` (Chromium; Ordner über das Origin Private File System hinter `showDirectoryPicker`).
