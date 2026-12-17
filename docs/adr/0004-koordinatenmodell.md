# ADR-0004 · Karte = Koordinatenraum, Regionen platzieren Bilder

**Status:** Angenommen (2026-12-17)

**Kontext.** Weltkoordinaten sollen unabhängig vom Bild und erweiterbar sein. Ein Bildtausch darf spielmechanische Koordinaten nicht ändern. Mehrere Bilder können eine Karte bilden. Hierarchien (Welt → Stadt) dürfen eigene Räume haben. Gold & Gischt rechnet Reisetage aus den Rohkoordinaten 0–100, deren Darstellung nicht-uniform gestreckt ist.

**Entscheidung.**
1. **Jede Karte besitzt genau einen Weltkoordinatenraum** (2D, unbegrenzt, einheitenlos, y-Achse nach unten). Hierarchien entstehen durch Verweise zwischen Karten, nicht durch verschachtelte Räume.
2. **Eine Region ist ein benannter Teilbereich einer Karte** mit Weltgrenzen und optionalem Hintergrundbild. Das Bild wird über eine **affine Platzierung** (Bildkoordinaten u,v ∈ [0,1] → Welt) eingebunden. Standard ist ein Rechteck, optional eine volle 2×3-Matrix oder Passpunkte (≥ 3 Paare Bild↔Welt, Ausgleich nach kleinsten Quadraten).
3. **Objekte speichern ausschließlich Weltkoordinaten.** Bildkoordinaten sind abgeleitet und werden nur bei der Eingabe (Editor, Agent liest Pixel aus einem Bild) umgerechnet.
4. **Bildschirmkoordinaten** ergeben sich aus einer Kamera (Weltmittelpunkt, Zoom in Pixel pro Welteinheit, Rotation fest 0) und der Viewportgröße. Die Kamera skaliert immer uniform. Nicht-uniforme Verzerrung ist nur in der Bildplatzierung erlaubt.

**Konsequenzen.**
- Eine neue Region hinzuzufügen verändert keine bestehenden Koordinaten.
- Ein Bildtausch ändert nur die Platzierung der Region.
- Gold & Gischt behält seine Koordinaten 0–100 unverändert. Das Artwork wird per Platzierung darauf abgebildet, auch wenn das gestreckt ist.
- Distanzabfragen sind in Welteinheiten isotrop.
- Die Einzelheiten stehen in `docs/design/KOORDINATEN.md`.
