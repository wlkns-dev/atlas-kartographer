# Konzept visuelle Vorschau

Umgesetzt in ATLAS-014 (`renderPreview`, `previewProject` in `atlas-kartographer-tools`, siehe API.md). Spike-Ergebnisse: Nachtrag zu ADR-0006.

Grundlage: ADR-0005 (Szene = reines SVG), ADR-0006 (resvg).

## Pipeline

```
Projekt laden → (optional RuntimeState anwenden) → Kamera bestimmen → buildScene() → SVG-String
   → [format=svg] ausgeben
   → [format=png] resvg (Assets aus Projektverzeichnis, mitgelieferte Schrift) → PNG
```

`buildScene` ist dieselbe Funktion, die `createMapView` im Browser benutzt. Die Vorschau ist also die Renderer-Darstellung und kein Nachbau.

## Optionen

| Option | Wirkung |
|---|---|
| Ausschnitt | ganze Karte (`bounds`), Region (`region`), Weltrechteck (`bbox`), Fokus auf Objekte (`fitObjects`) |
| Auflösung | `width` und/oder `height` in Pixeln, Seitenverhältnis aus dem Ausschnitt, max. 8192, Standard 1024 auf der langen Seite, Rand `padding` 16 px |
| Ebenen | Ausgewählte Ebenen ein-/ausblenden. Gebiete sind standardmäßig aus, mit `areas: true` werden sie halbtransparent gezeigt |
| Raster | Weltkoordinatenraster mit Achsenbeschriftung und automatischer Schrittweite (1-2-5-Reihe, etwa 100 px) oder fester Schrittweite |
| IDs | Objekt-ID als zusätzliches Label (Monospace, kontrastreich) |
| Diagnosen | Objekte mit Validierungsbefunden werden rot bzw. orange umrandet und nummeriert, eine Legende listet die Codes. Befunde außerhalb des Ausschnitts stehen in `warnings` (seit ATLAS-016) |
| Zustand | optional `runtimeState`, um dynamische Objekte zu zeigen |

## Rückgabe an Agenten (MCP)

`atlas_map_preview` liefert
1. einen **Image-Content-Block** (`image/png`, base64) direkt im Tool-Ergebnis, damit das Modell das Bild sofort sieht,
2. `structuredContent` mit Kamera, Bildgröße und **Projektionsparametern** (Welt ↔ Bildpixel der Vorschau), damit der Agent im Bild erkannte Positionen exakt zurückrechnen kann,
3. die gespeicherte Datei unter `.atlas/previews/<map>-<hash>.png`, abrufbar als Resource `atlas://previews/<name>`.

Die Größe des Inline-Bildes ist standardmäßig 1024 px auf der langen Seite (Token-Budget). Für mehr Details wird ein Ausschnitt gewählt.

## Determinismus

Gleiche Eingaben ergeben ein byte-identisches SVG und ein pixel-identisches PNG auf derselben resvg-Version. Regressionstests vergleichen SVG exakt und PNG mit einer Toleranz (Pixeldifferenz < 0,1 %). Ein weiterer Test vergleicht resvg mit Chromium (< 1,5 % der Pixel, Unterschiede durch Kantenglättung und Schrift).
