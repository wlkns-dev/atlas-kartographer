# 7. Steuerbilder: Masken und Linienbilder

Ein Steuerbild zeigt nur die Formen einer Karte: kein Kartenbild, keine Beschriftungen, keine Marker, keine Stile. Wofür man das braucht:

- **Bildgeneratoren:** Mit ControlNet oder ähnlichen Verfahren malt ein Generator ein Kartenbild, das genau zu den Küsten, Gebieten und Routen der Karte passt. Die Formen bleiben die Wahrheit, das Bild ist nur Darstellung.
- **Spiele:** Eine Landmaske für Kollision, Nebel oder Spawn-Regeln in einer Engine, die keine Polygone liest.
- **Kontrolle:** Wie viel Land liegt in einem Ausschnitt? Wo überlappen Gebiete?

## Drei Arten

| Art (`kind`) | Inhalt | Typischer Einsatz |
|---|---|---|
| `mask` (Standard) | gewählte Flächen weiß auf Schwarz, Linienobjekte als Striche | Landmaske, Inpainting, Segmentierung Land/Wasser |
| `lines` | Umrisse der Flächen und Linien weiß auf Schwarz, geglättet | Linienvorlage (Canny, Lineart, Scribble) |
| `segments` | jeder Typ in eigener Farbe, Legende im Ergebnis | Segmentierungsvorlage, mehrere Gebietsarten in einem Bild |

`--invert` dreht Schwarz und Weiß. Masken und Segmente sind ohne Kantenglättung gezeichnet, damit das Bild genau die gewählten Farben enthält (`--antialias` schaltet sie ein).

## Größe und Seitenverhältnis

Atlas schreibt keine Bildgröße vor. Ohne Angabe wird die lange Seite 1024 Pixel, die andere folgt dem Ausschnitt. Mit nur einer Seite folgt die andere ebenso. Mit beiden Seiten entscheidet `fit`, wenn das Seitenverhältnis nicht passt:

| `fit` | Wirkung |
|---|---|
| `contain` (Standard) | ganzer Ausschnitt sichtbar, gleicher Maßstab, Ränder werden mit Hintergrund gefüllt |
| `cover` | Bild voll gefüllt, gleicher Maßstab, der Ausschnitt wird beschnitten |
| `stretch` | Ausschnitt füllt das Bild genau, x und y verschieden skaliert |

Das Ergebnis nennt in `worldBounds` den Weltausschnitt, den das ganze Bild abdeckt, und in `placement` die fertige Platzierung dafür.

## Beispiel

Landmaske der Karibik-Karte im Format 1344 × 768 für einen Bildgenerator:

```text
atlas -p examples/karibik control-image karibik --area-types land --width 1344 --height 768 --fit stretch -o land.png
```

Ausgabe:

```text
wrote …/land.png (1344×768, mask)
covers world x=0 y=0 width=100 height=100
placement: --placement affine --matrix 100,0,0,100,0,0
```

Weitere Beispiele:

```text
atlas -p examples/karibik control-image karibik --kind lines --area-types land,reef --object-types route -o linien.png
atlas -p examples/karibik control-image karibik --kind segments --area-types land,reef --colors land=#00ff00,reef=#0000ff -o segmente.png
atlas -p examples/karibik control-image stadt-port-royal --kind mask --object-types kai,markt --width 2048
```

Ausschnitte gehen wie bei der Vorschau: `--region`, `--bbox x,y,w,h` oder `--objects a,b`.

## Das erzeugte Bild zurück in die Karte

Ein Bild, das ein Generator aus dem Steuerbild gemalt hat, deckt denselben Weltausschnitt ab wie das Steuerbild (`worldBounds`). Mit der Platzierung aus der Ausgabe wird es Hintergrund einer Region:

```text
atlas -p examples/karibik asset add gemalt.png --as assets/gemalt.png
atlas -p examples/karibik region update karibik karibik-main --image assets/gemalt.png --placement affine --matrix 100,0,0,100,0,0
```

Die Matrix ist `Breite,0,0,Höhe,x,y` von `worldBounds`. Deckt das Bild genau die Region ab (Ausschnitt = Region und `fit` `stretch`), genügt `--image` allein. Die Koordinaten der Karte ändern sich dabei nicht.

## Über MCP und die Bibliothek

- **MCP:** Das Tool `atlas_control_image` hat dieselben Optionen (`kind`, `view`, `width`, `height`, `fit`, `areaTypes`, `objectTypes`, `lineWidth`, `invert`, `antialias`, `colors`, `background`, `format`) und liefert das Bild direkt an den Assistenten.
- **Bibliothek:** `buildControlImage(state, options)` aus `atlas-kartographer/renderer` erzeugt das SVG ohne DOM, auch im Browser. `renderControlImage` und `controlImageProject` aus `atlas-kartographer-tools` erzeugen das PNG (siehe [API.md](../../API.md)).

## Was hineinkommt

- Gebiete der gewählten Typen (Standard: alle Gebietstypen der Karte), in der angegebenen Reihenfolge, spätere oben. Auch Gebiete, die in der Darstellung ausgeblendet sind.
- Objekte nur, wenn ihr Typ mit `objectTypes` gewählt ist: Flächen gefüllt, Linien als Striche mit `lineWidth` Pixeln. Punktobjekte (Marker) kommen nie hinein; das Ergebnis warnt dann.
- Nur die Definition der Karte, kein Laufzeitzustand.
