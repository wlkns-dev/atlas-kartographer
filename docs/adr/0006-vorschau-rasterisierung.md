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
