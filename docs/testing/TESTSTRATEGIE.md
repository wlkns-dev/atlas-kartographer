# Teststrategie

## Pyramide und Werkzeuge

| Ebene | Werkzeug | Gegenstand | Ab |
|---|---|---|---|
| Unit | Vitest | Geometrie, Koordinaten, Validierung, Serialisierung, RNG, Operationen | v0.1 |
| Eigenschaftstests | Vitest + kleine eigene Generatoren (kein fast-check nötig, ggf. später) | Hin- und Rücktransformation, Kanonisierung (`parse∘serialize = id`), Atomizität | v0.1 |
| Vertrag | Vitest + Ajv | JSON-Schema ⇔ Core-Validator; öffentliche API-Signaturen (`api-extractor`-Report oder `tsd`) | v0.1 |
| Golden/Regression | Vitest-Snapshots | Zufallspositionen mit festen Seeds, kanonische Exporte, SVG-Szenen | v0.1–0.2 |
| Integration | Vitest | Projekt laden → Operationen → speichern → laden; Runtime-Snapshot-Roundtrip | v0.3 |
| CLI | Vitest + `execa` gegen gebaute Binärdatei | Ausgabeformate, Exit-Codes, `--json` | v0.4 |
| MCP-Protokoll | Vitest + SDK-Client (In-Memory und STDIO) | Tools, Resources, Fehler, stdout-Reinheit, Path Traversal | v0.4 |
| Vorschau | Vitest | SVG exakt, PNG mit Pixeltoleranz, resvg vs. Chromium | v0.2/v0.4 |
| Browser/UI | Playwright (`--trace off` in CI) | Renderer-Interaktion (Zoom, Verschieben, Touch, Tastatur), Editor-Workflows | v0.2/v0.5 |
| Architektur | Vitest-Skript | Importrichtungen, kein `Math.random`/`Date.now` in Core/Runtime | v0.1 |
| Distribution | Skript und Tests (seit ATLAS-010) | IIFE-Größe ≤ 60 KB gzip, kein `</script>`, globales `Atlas` ohne DOM ladbar, eigenständige Demo im Browser | v0.2 |

## Kritische Bereiche (Brief §23)

| Bereich | Mindestabdeckung (Zweige) | Besondere Tests |
|---|---|---|
| Koordinaten | 95 % | Eigenschaftstests, singuläre Matrizen, extreme Werte, Passpunkt-Ausgleich |
| Validierung | 90 % | je Fehlercode mindestens ein positiver und ein negativer Fall |
| Persistenz/Serialisierung | 90 % | Byte-Stabilität, Migration, Roundtrip, Atomizität beim Schreiben |
| Zufall/Platzierung | 90 % | Referenzfolgen des RNG, Golden-Positionen, Erschöpfung, Reproduzierbarkeit |
| Gesamt | 80 % Zeilen | – |

Die Coverage wird per `vitest --coverage` (v8) erfasst. Den Bericht hängt die CI als Artefakt an, die Werte stehen in STATE.md. Schwellen gelten pro Verzeichnis, damit Masse an anderer Stelle nicht kaschiert. **Tests ohne Assertion auf fachliches Verhalten sind nicht zulässig.**

## Testdaten

- `examples/neutral-archipelago`: synthetisch, drei Regionen (davon eine „Erweiterung“), Land- und Wassergebiete, Punkt-, Linien- und Polygonobjekte, Detailkarte.
- Kartenabmessungen in Fixtures: quadratisch, 16:9, extrem breit (10 000 × 300), negativer Ursprung.
- Gold-&-Gischt-Daten fließen erst ab v0.7 als eigenes Beispiel ein, nie als Abhängigkeit der Core-Tests.

## CI

GitHub Actions auf `push` und `pull_request`: `npm ci` → Format/Lint → Typecheck → Unit/Vertrag → Build → Größenbudget → Playwright (ab v0.2). Node 20 und 22, Ubuntu. Windows-Lauf ab v0.4 für Pfadlogik (CLI/MCP).
Aktueller Stand (ATLAS-002): Die CI führt `npm run ci` auf Node 20 und 22 aus (Format, Lint, Typecheck inkl. DOM-freiem Core, Schema-Prüfung, Vitest mit Coverage, Build) und lädt den Coverage-Bericht als Artefakt hoch. Coverage-Schwellen pro Verzeichnis sind aktiv: `core/geometry` und `core/coords` je 95 %, `core/model` 90 %, `ops` 90 %, `renderer/scene` 90 %, `renderer/view` 90 % (die DOM-Schicht `map-view.ts` wird in Chromium getestet und ist von der Node-Coverage ausgenommen). Seit ATLAS-009 laufen Browsertests (`*.browser.test.ts`) mit Playwright und Chromium in `npm test` und in der CI. Weitere Bereiche kommen mit ihren Modulen hinzu.
