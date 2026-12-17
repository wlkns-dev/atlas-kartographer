# Editor (`packages/editor`)

**Stand:** Grundgerüst aus ATLAS-017, Werkzeuge aus ATLAS-018. Der Testmodus folgt in ATLAS-019.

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
| Werkzeugleiste | Projektname und Markierung für ungespeicherte Änderungen; Neu, Öffnen (Ordner), Bundle öffnen, Beispiel; Speichern, Speichern unter, Bundle herunterladen; Rückgängig, Wiederholen, Löschen; Werkzeuge mit Typwahl |
| Linke Seitenleiste | Suche und Typfilter; Karten (Wechsel, + Karte), Regionen (passt die Ansicht an, + Region), Ebenen (aktive Ebene, ein-/ausblenden, Reihenfolge, umbenennen, löschen, + Ebene), Objekte und Gebiete (Auswahl, Ansicht zentriert), Markierung bei Befunden |
| Karte | MapView mit Zoom, Verschieben, Tastatur; Zoomknöpfe unten rechts |
| Rechte Seitenleiste | bearbeitbare Eigenschaften der Auswahl (Objekt, Gebiet, Region) bzw. der Karte, Hintergrundbild einer Region, Befunde zur Auswahl |
| Statuszeile | Weltkoordinaten unter dem Zeiger, Zoomstufe, Validierung (Klick zeigt die Liste), Speicherort, Meldungen |

Tastatur: Strg/Cmd+S speichern, Strg/Cmd+O Ordner öffnen, Strg/Cmd+Z rückgängig, Strg/Cmd+Y oder Strg/Cmd+Umschalt+Z wiederholen, Entf löscht die Auswahl, Esc bricht eine Zeichnung ab oder hebt die Auswahl auf, Enter beendet Linie/Gebiet, V/M/P/L/G wählen das Werkzeug. Beim Verlassen mit ungespeicherten Änderungen fragt der Browser nach.

## Werkzeuge (ATLAS-018)

| Werkzeug | Bedienung | Operation |
|---|---|---|
| Auswahl (V) | Klick wählt aus, Ziehen auf freier Fläche verschiebt die Ansicht. Die Auswahl zeigt Griffe: Eckpunkt ziehen, Zwischenpunkt ziehen fügt einen Punkt ein, Doppelklick auf einen Eckpunkt löscht ihn | `object.update` / `area.update` (`geometry`) |
| Verschieben (M) | Objekt oder Gebiet ziehen | wie oben |
| Marker (P) | Klick in die Karte | `object.create` (Point) |
| Linie (L) | Punkte klicken, Doppelklick oder Enter beendet | `object.create` (LineString) |
| Gebiet (G) | Punkte klicken, Doppelklick, Enter oder Klick auf den ersten Punkt beendet | `area.create` |

- **Typ:** Die Auswahl neben den Werkzeugen bestimmt den Typ neuer Elemente (Objekttypen, die die Geometrie erlauben, bzw. Gebietstypen). Fehlt ein passender Typ, legt der Editor mit dem ersten Element einen Standardtyp an (`marker`, `line`, `shape`, `area`), im selben Undo-Schritt.
- **Ebene und Region:** Neue Objekte kommen auf die aktive Ebene (in der Liste markiert), sonst auf die Standardebene des Typs oder die oberste Ebene. Marker innerhalb einer Region bekommen diese Region.
- **Raster:** Koordinaten werden auf vier signifikante Stellen der größeren Kartenseite gerundet (1000 → 0,1). Klicks außerhalb der Kartengrenzen werden abgewiesen.
- **IDs:** aus dem Namen bzw. Typ, eindeutig im Projekt (`waypoint`, `waypoint-2`, …).
- **Undo/Redo:** Jede Änderung ist ein Operationsbatch. Der Editor merkt sich die inversen Operationen aus `applyOperations` (200 Schritte). Ein Ziehen wird auf einer Kopie des Zustands angezeigt und beim Loslassen als ein Schritt angewendet. Öffnen leert den Verlauf.
- **Eigenschaften:** Änderungen werden beim Verlassen des Feldes bzw. mit Enter übernommen. Leerer Name wird abgelehnt, leere Beschriftung, leerer Zustand und leere Metadaten entfernen den Eintrag. Punkte von Linien und Gebieten stehen als Text da (je Zeile `x, y`, Ringe durch eine Leerzeile getrennt). Ungültige Eingaben werden in der Statuszeile gemeldet.
- **Bildimport:** „Bild importieren …“ bei einer Region liest PNG, JPEG, WebP oder SVG, legt es unter `assets/<name>` ab und spannt es über die Regionsgrenzen (`placement: rect`). Das Bild wird beim nächsten Speichern geschrieben; liegt dort inzwischen eine andere Datei, meldet der Editor einen Konflikt. Im Bundle-Download ist es eingebettet.
- **Noch nicht im Editor:** Objekttypen und Stile konfigurieren, Verknüpfungen (`links`) bearbeiten, Karten löschen, Mehrfachauswahl, Einrasten an anderen Objekten.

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
| `src/store.ts` | offenes Projekt, Karte, Auswahl, Operationen, Undo/Redo, importierte Bilder, ungespeicherte Änderungen |
| `src/edit/geometry.ts` | Verschieben, Eckpunkte bearbeiten, Raster, Punkte als Text |
| `src/edit/ops.ts` | Operationen für neue Elemente, Ebenen, Regionen, Bilder, IDs, Suche |
| `src/ui/tools.ts` | Werkzeuge, Ziehen, Zeichnen, Griffe (Overlay über der Karte) |
| `src/ui/*` | Oberfläche (DOM ohne Framework), Texte in `ui/text.ts` |
| `scripts/build.mjs` | esbuild-Build und Entwicklungsserver |

Tests: `test/project.test.ts` und `test/edit.test.ts` (Node, Verzeichnis-Handles als Attrappe) sowie `test/editor.browser.test.ts` (Chromium mit echten Maus- und Tastatureingaben; Ordner über das Origin Private File System hinter `showDirectoryPicker`).
