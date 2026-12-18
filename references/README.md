# Referenzen

Referenzbilder sind **nicht** Teil der Distribution und dienen nur der Entwicklung und Abnahme.

## Gold & Gischt (`references/gold-gischt/`)

Prüfung am 2026-12-17: **keine Datei vorhanden.** Auch im Repository `wlkns-dev/gold-gischt` (M1.8.1) liegen diese Bilder nicht. Die Seekarte und die Stadtansichten des Spiels sind dort prozedurales SVG.

| Datei | Zweck | Status | Benötigt ab |
|---|---|---|---|
| `seekarte-mockup.webp` | visuelle Referenz interaktive Weltkarte | **fehlt – angefordert** | v0.2 (Renderer-Fähigkeiten), spätestens v0.7 |
| `seekarte.png` | reines Kartenasset | **fehlt – angefordert** | v0.7 (Karibik-Referenz) |
| `port-royal-mockup.webp` | visuelle Referenz Stadtansicht | **fehlt – angefordert** | v0.7 |
| `port-royal.webp` | reines Stadtpanorama (optional) | fehlt, optional | v0.7 |

Wünschenswert zu jeder Datei: Urheber, Werkzeug/KI-Beteiligung, Lizenz bzw. Freigabe (vgl. `ASSETS.md` im Spiel). Die Kartenassets sollten in der finalen Auflösung vorliegen (Empfehlung: lange Seite 2048–4096 px).

Stand ATLAS-021 (2026-12-18): Weiterhin keine Datei vorhanden. `examples/karibik` nutzt einen aus den Landflächen erzeugten Platzhalter (`assets/seekarte.svg`), die Stadtansicht ein aus den Gebäuden erzeugtes Panorama (`assets/port-royal.svg`, ATLAS-022). Wie das echte Bild eingesetzt wird, steht in `examples/karibik/README.md`.

Bis dahin nutzt die Entwicklung das synthetische Beispiel `examples/neutral-archipelago`. Fehlende Referenzbilder blockieren Core, Runtime, CLI und MCP nicht.
