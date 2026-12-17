# ADR-0006 · Vorschau-Rasterisierung mit resvg

**Status:** Angenommen (2026-12-17), Spike in ATLAS-014 bestätigt die Werkzeugwahl

**Kontext.** CLI und MCP sollen PNG-Vorschauen ohne geöffneten Editor erzeugen. Die Optionen sind:
- **Playwright/Chromium**: originalgetreu für HTML und CSS, aber ca. 150 MB Download, langsamer Start und abhängig von der Systemumgebung.
- **`@resvg/resvg-js`**: Rust-SVG-Renderer als vorkompiliertes npm-Paket, deterministisch, schnell, ohne Browser. Er kann kein HTML oder CSS-Layout, wohl aber SVG inklusive Bildern und Text.

**Entscheidung.** Primär wird **resvg** verwendet, weil der Szenenaufbau nach ADR-0005 reines SVG liefert. Für die Fälle, die resvg nicht abdeckt, bleibt Playwright als **optionaler** Rasterizer (`--renderer=browser`). Er wird nur verwendet, wenn er installiert ist. Für deterministische Beschriftungen wird eine Schrift mit freier Lizenz mitgeliefert (z. B. Inter oder Noto Sans, OFL). Eigene Schriften können konfiguriert werden.

**Offene Prüfpunkte im Spike:**
- WebP-Unterstützung von resvg. Sonst ist eine Umwandlung nötig oder PNG/JPEG für Assets empfohlen.
- Speicherbedarf bei großen Kartenbildern (z. B. 8k).
- Abweichungen gegenüber Chromium, gemessen per Pixelvergleich am neutralen Beispiel.

**Konsequenzen.** Die Vorschau funktioniert in CI, MCP und offline ohne Browser. Bei Abweichungen zwischen resvg und Chromium gilt die Browserdarstellung als Referenz. Ein Regressionstest vergleicht beide.

## Nachtrag (2026-12-17, ATLAS-014): Ergebnisse des Spikes
Die Werkzeugwahl ist bestätigt. Gemessen mit `@resvg/resvg-js` 2.6.2 am neutralen Beispiel:
- **Geschwindigkeit und Speicher:** 1000 × 600 px in etwa 30 ms; 8000 × 4800 px in etwa 1,5 s bei etwa 215 MB Prozessspeicher. Die Obergrenze von 8192 px bleibt.
- **WebP:** resvg stellt WebP-Bilder **nicht** dar (transparentes Ergebnis). Die Vorschau zeigt stattdessen den Platzhalter und meldet eine Warnung. Empfehlung für Assets: PNG, JPEG oder SVG. Mit `renderer: "browser"` werden WebP-Bilder dargestellt.
- **Abweichung zu Chromium:** Pixel mit mehr als 48 Farbstufen Unterschied: 0,09 % ohne Text, 0,5 % mit Beschriftungen (Schrift: mitgeliefertes Inter gegen System-Sans). Der Regressionstest lässt bis 1,5 % zu.
- **Schriften:** Inter (Regular, Bold) und JetBrains Mono, OFL, liegen in `packages/tools/fonts/`. Systemschriften werden nicht geladen; so ist das PNG auf allen Rechnern gleich.
- **Bilder** werden vor dem Rastern als Data-URI eingebettet. Das SVG der Vorschau ist damit eigenständig, resvg braucht keinen Dateizugriff.
- Der Browser-Rasterizer nutzt das optionale Paket `playwright` (optionale Peer-Abhängigkeit) und meldet `ATLAS_ARGUMENT_INVALID`, wenn es fehlt.
- Die Typprüfung der Tools nutzt zusätzlich die DOM-Typbibliothek, weil `atlas-kartographer/renderer` auch die Typen der MapView enthält. Zur Laufzeit wird kein DOM benutzt.
