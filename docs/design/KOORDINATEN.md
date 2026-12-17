# Koordinatenkonzept

Grundlage: ADR-0004.

## Drei Räume

| Raum | Symbol | Wertebereich | Gültigkeit | Gespeichert? |
|---|---|---|---|---|
| Welt | `(x, y)` | ℝ², einheitenlos, y nach unten | je Karte | **ja**, alle Geometrien |
| Bild | `(u, v)` | regulär [0,1]², (0,0) = oben links | je Regionsbild | nein, abgeleitet |
| Bildschirm | `(sx, sy)` | CSS-Pixel relativ zum Viewport, (0,0) = oben links | je Ansicht | nein |

Zusätzlich gibt es **Bildpixel** `(px, py) = (u·width, v·height)`. Das sind nur Ein- und Ausgabehilfen für Agenten, die Pixelpositionen aus einem Bild ablesen.

## Transformationen

### Bild → Welt (Regionsplatzierung)

Affine Abbildung `W = M · [u, v, 1]ᵀ` mit `M = [[a, c, e], [b, d, f]]`.

| Platzierungsart | Speicherung | Matrix |
|---|---|---|
| `rect` (Standard) | `bounds {x, y, width, height}` | `a = width, d = height, e = x, f = y, b = c = 0` |
| `affine` | `matrix [a, b, c, d, e, f]` (SVG-Reihenfolge) | direkt |
| `controlPoints` | ≥ 3 Paare `{ image: [u,v], world: [x,y] }` | Ausgleich nach kleinsten Quadraten; das Residuum wird als Diagnose gemeldet |

Welt → Bild ist die Inverse. Ist die Matrix singulär (Determinante ≈ 0), meldet die Validierung `ATLAS_REGION_PLACEMENT_SINGULAR`.

### Welt → Bildschirm (Kamera)

Kamera `{ center: [cx, cy], zoom }` (zoom = Bildschirmpixel pro Welteinheit), Viewport `{ width, height }`:

```
sx = (x − cx) · zoom + width / 2
sy = (y − cy) · zoom + height / 2
```

- **Fit** (Zurücksetzen): `zoom = min(width / bw, height / bh) · (1 − padding)`, das Zentrum liegt in der Mitte der gewählten Grenzen (Karte, Region oder Objekte).
- **Zoom um einen Bildschirmpunkt** (Mausrad oder Pinch): Der Weltpunkt unter dem Cursor bleibt fest.
- Zoom wird auf `[minZoom, maxZoom]` begrenzt, die Verschiebung optional auf die Kartengrenzen plus Rand (`constrain: "bounds" | "none"`).
- Die Rotation ist bewusst nicht vorgesehen (Scope).

## Weltgrenzen und Erweiterung

- `map.bounds` ist **informativ**: Startansicht, Fit, Rasterbereich, Standardbereich für Zufallspositionen. Objekte außerhalb sind erlaubt. Die Validierung meldet sie nur als `warning`.
- Fügt man eine Region hinzu, wird `bounds` automatisch zur Vereinigung erweitert (Operation `region.create` mit `extendBounds: true`). Bestehende Koordinaten bleiben unverändert.
- Ein Bildtausch ändert `region.background.asset`, `width`, `height` und, falls das Artwork abweicht, die Platzierung. Objekte bleiben unberührt.

## Hierarchische Karten

Weltkarte → Region → Stadt → Gebäude:
- „Region“ im Sinne der Hierarchie (z. B. „Jamaika“) ist eine **Region der Weltkarte**, wahlweise mit eigenem Detailbild.
- Eine Stadt ist eine **eigene Karte** mit eigenem Raum (z. B. 0–1200 × 0–360 für ein Panorama).
- Die Verknüpfung erfolgt über `links` am Objekt: `{ rel: "detail", map: "port-royal" }`. Die Rückrichtung ergibt sich aus `map.parent { map, object }`.
- Atlas wechselt nicht selbst die Ansicht. Ein Klick liefert das Ereignis mit den Links, das Spiel entscheidet.

## Gold & Gischt (Beispiel)

Weltkarte `karibik`: Bounds `0,0,100,100`, Orte übernehmen `x, y` direkt. `seekarte.png` (z. B. 2400×1350) erhält zunächst `rect bounds 0,0,100,100`. Das ist nicht-uniform, aber genau das heutige Verhalten. Später lässt sich die Platzierung über Passpunkte so anpassen, dass die Orte über den gezeichneten Häfen liegen, ohne `x, y` anzufassen.

## Testanforderungen

- Hin- und Rücktransformation für alle Raumkombinationen (Eigenschaftstests mit zufälligen Matrizen, Toleranz 1e-9 relativ).
- Feste Referenzfälle: Ecken, Mittelpunkt, Region mit negativem Ursprung, nicht-uniforme Platzierung, Passpunkt-Ausgleich mit bekanntem Ergebnis.
- Zoom um einen Punkt: Der Punkt bleibt fest. Fit für sehr breite und sehr hohe Viewports.
- Kartengrößen: 1×1, 100×100, 10 000×300, negative Koordinaten, sehr große Werte (1e7).
