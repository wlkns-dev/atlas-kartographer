# Analyse Gold & Gischt (ATLAS-001)

Stand: Commit `90b0f55` (M1.8.1) von `wlkns-dev/gold-gischt`, ausschließlich lesend analysiert am 2026-12-17.
Am Gold-&-Gischt-Repository wurde nichts verändert.

## 1. Build- und Offline-Architektur

| Aspekt | Befund | Folge für Atlas |
|---|---|---|
| Paketverwaltung | Kein `package.json`, kein npm, kein Bundler | Atlas muss **ohne npm** konsumierbar sein → IIFE-Browser-Build (`atlas.iife.js`, globales `Atlas`) |
| Build | `spiel/build.py` hängt acht JS-Dateien als Text aneinander, bettet JSON-Daten und base64-WASM ein, schreibt **eine** HTML-Datei (`prototyp/Erbe.html`) | Atlas-Build muss als reiner Text einbettbar sein: keine dynamischen Imports, keine Worker-Dateien, keine separaten CSS-Dateien, kein `</script>` im Bundle |
| Offline | Die HTML-Datei läuft per `file://` ohne Netzwerk | Keine Fetches zur Laufzeit; Kartenbilder müssen als Data-URI übergeben werden können |
| Sprache/Stil | Vanilla JS mit globalen Funktionen, Template-Strings, `innerHTML` | Renderer muss sich in einen fremden Container mounten lassen und darf keine globalen Styles setzen |
| Kern | Rust → WASM (`kern.rs`), Ganzzahlarithmetik, reproduzierbarer Zufall (PCG32) | Atlas darf keine eigene Zufalls- oder Zeitquelle erzwingen; Zufallsquelle ist injizierbar |
| Tests | Python-Playwright mit Chromium, Node-Skripte (`test.cjs`) | Kompatibel mit Atlas-Teststrategie (Playwright) |
| Spielstand | `localStorage`, Format-Version 18 | Atlas-Laufzeitzustand muss als JSON-Teilbaum in diesen Spielstand passen |
| Zukunft | Entscheidung D09: Godot ab M4 | Siehe Risiko R-01 / offene Entscheidung OD-01 |

## 2. Kartendaten (Seekarte)

- Quelle: `daten/welt18.json` (aktuell), `daten/orte17.json` (Vorgänger), `daten/welt.json` (Entwurf, nicht geladen).
- **Alle zwölf Orte aus dem Brief existieren**, mit stabilen IDs (`ort_*`), festen Slots 0–11 und Positionen `x`, `y` im Bereich 0–100.
- Die Seekarte (`spiel/ui.js`, `chart()`) ist ein SVG mit `viewBox="0 0 100 100"` und `preserveAspectRatio="none"`. Die Landmassen sind ein einzelner handgezeichneter Pfad im selben 0–100-Raum. Die Ortsbuttons sind HTML-Elemente mit `left: x%`, `top: y%`.
- Die Karte wird **nicht-uniform gestreckt** (Container 400 px hoch, bis 1150 px breit). Die Spielmechanik rechnet trotzdem mit den Rohwerten `x`, `y`.
- Ein Kartenbild (`seekarte.png`) gibt es im Repository **nicht**.

| ID | Name | Gebiet | x | y |
|---|---|---|---:|---:|
| ort_port_royal | Port Royal | Jamaika | 31 | 46 |
| ort_spanish_town | Spanish Town | Jamaika | 22 | 59 |
| ort_havanna | Havanna | Kuba | 14 | 24 |
| ort_tortuga | Tortuga | Hispaniola | 58 | 36 |
| ort_nassau | Nassau | Bahamas | 35 | 12 |
| ort_san_juan | San Juan | Puerto Rico | 84 | 38 |
| ort_maracaibo | Maracaibo | Venezuela | 56 | 86 |
| ort_santiago | Santiago de Cuba | Kuba | 39 | 24 |
| ort_portobelo | Portobelo | Panama | 17 | 85 |
| ort_willemstad | Willemstad | Curaçao | 71 | 68 |
| ort_cala_azul | Cala Azul | Fischerdorf | 13 | 43 |
| ort_nebelschlucht | Nebelschlucht | Versteckte Bucht | 87 | 57 |

Hinweis: Die Positionen sind schematisch und stimmen nicht mit der realen Geografie überein (z. B. liegt Santiago de Cuba östlich von Nassau auf gleicher Höhe wie Havanna). Laut Roadmap sind „Geografie und Datierung Spielentwürfe“.

## 3. Reiseverbindungen

- Es gibt **keine gespeicherten Routendaten**. `routeDays(a, b)` in `spiel/welt.js` berechnet die Reisedauer:
  - Spanish Town (Slot 1) ist nur über Land mit Port Royal (Slot 0) verbunden (1 Tag).
  - Alle anderen Paare sind per See verbunden: `2 + floor(hypot(dx, dy) / 19)` Tage, also ein vollständiger Graph.
- Grafisch zeichnet das Spiel nur den **geplanten Reiseweg** als gestrichelte Polyline (aktueller Ort plus bis zu zwölf Stopps).
- Der Entwurf `daten/welt.json` enthält ein explizites Wegeformat (`von`, `nach`, `art`, `tage`, `gold`), das aber nicht geladen wird.

**Konsequenz:** Für Atlas sind Routen grafische Linienobjekte mit Wegpunkten. Reisedauer, Erreichbarkeit und Kosten bleiben im Spiel (`routeDays`). Der Adapter übergibt Atlas die zu zeichnenden Linien.

## 4. Stadtansicht

- `scene(i)` in `spiel/welt.js` erzeugt pro Ort ein prozedurales SVG (`viewBox 0 0 1200 360`, `xMidYMid slice`).
- Gebäude-Hotspots sind HTML-Buttons an **sechs festen Prozentpositionen** (`ui.js`, `town()`), unabhängig vom Gebäudetyp.
- Es gibt 11 Gebäudetypen (Kai, Markt, Taverne, Werft, Bank, Lagerhaus, Kirche, Stadttor, Schneiderei, Rote Perle, Residenz) und 83 Gebäudeinstanzen mit stabilen IDs (`haus_*`, `tav_*`). Beim Anklicken wird die Gebäude-ID übergeben (`docs/technik/OBJEKTE.md`).
- Für Atlas gilt deshalb: eine Stadtkarte pro Ort mit eigenem Koordinatenraum. Die Gebäude werden zu Punkt- oder Polygonobjekten, deren `metadata.gameId` die Gebäude-ID enthält.

## 5. Weitere relevante Konventionen

- Stabile Text-IDs werden ausdrücklich gefordert (AGENTS.md, ARCHITEKTUR.md). Atlas-Objekt-IDs können die Spiel-IDs direkt übernehmen.
- Ganzzahlige Mengen und Geld und reproduzierbarer Zufall: Atlas rechnet mit Gleitkomma-Koordinaten, ohne in die Spielökonomie einzugreifen.
- Die Projektsprache ist Deutsch, die Spielwelt-Bezeichner sind teilweise deutsch (`gebiet`, `zivil`).

## 6. Referenzbilder

Siehe `references/README.md`. **Keine** der vier Referenzdateien ist vorhanden, weder im Atlas- noch im Gold-&-Gischt-Repository. `assets/icons/stilprobe.png` (Stilreferenz für Icons) ist die einzige Bildreferenz im Spiel.

## 7. Nutzbares Material für Atlas-Tests

- Der Landpfad der Seekarte (`ui.js`, Zeile 98) eignet sich als Testfall „Gebiet Land aus Polygonen“, um Wasser und Land für Zufallspositionen zu unterscheiden. Er wird nicht übernommen, sondern dient nur als Vorlage.
- Die zwölf Orte mit Gebiets- bzw. Inselzuordnung dienen als Testfälle für Abfragen nach Typ und Region.
