# Risiken und offene Entscheidungen

## Entscheidungen

Freigabe am 2026-12-17: Architektur und Integrationsvertrag sind freigegeben. Die Empfehlungen gelten als angenommen, wo sie unten so markiert sind.

| ID | Status |
|---|---|
| OD-01 | **angenommen**: engine-neutrales Datenformat, keine Godot-Laufzeit |
| OD-02 | **angenommen**: neue Reihenfolge (Runtime und Automation vor Editor) |
| OD-03 | **offen**: Lizenz bleibt Entscheidung des Projektinhabers. Bis dahin gibt es keine LICENSE-Datei und keine Veröffentlichung |
| OD-04 | **angenommen**: Paketnamen. Veröffentlichung auf npm erst nach Klärung von OD-03 |
| OD-05 | **entschieden (2026-12-18)**: Das Spiel-Team baut den Adapter im Spiel-Repo. Atlas liefert Bundle, Bibliothek und das Integrationsbeispiel (ATLAS-023) als Vorlage |
| OD-06 | **angenommen** |
| OD-07 | **angenommen**, umgesetzt am 2026-12-18: `main` mit den Releases `v0.6.0` und `v0.7.0` (jeweils vom Projektinhaber freigegeben), Weiterentwicklung auf `develop` |
| OD-08 | **angenommen** |

### Ursprüngliche Vorlage

| ID | Frage | Empfehlung | Auswirkung |
|---|---|---|---|
| **OD-01** | Gold & Gischt plant Godot ab M4 (D09). Muss Atlas dann in Godot nutzbar sein? | Atlas verspricht **ein engine-neutrales Datenformat** (JSON-Schemas, dokumentierte Semantik), aber keine Godot-Laufzeit. Ein Godot-Leser wäre ein eigenes Projekt | hoch: Ohne diese Klärung droht Doppelarbeit oder ein Lock-in |
| **OD-02** | Reihenfolge der Roadmap: Runtime und Automation vor dem Editor? | ja (siehe ROADMAP.md) | mittel: Zeitpunkt des Editors |
| **OD-03** | Lizenz von Atlas | MIT (größte Wiederverwendbarkeit), oder proprietär, falls kommerziell geplant | Veröffentlichung auf npm |
| **OD-04** | npm-Paketnamen `atlas-kartographer` / `atlas-kartographer-tools` und Veröffentlichung auf npm | Namen ja. Veröffentlichung ab 0.2, bis dahin nur Git | Integration |
| **OD-05** | Wer baut den Adapter in Gold & Gischt (v0.8)? | Eigener Auftrag im Spiel-Repo, nach Atlas 0.7 | Gate 0.8 und 1.0 |
| **OD-06** | Sprache der Dokumentation | Deutsch, Verträge (API, MCP, Skill) zusätzlich englisch ab 0.5 (ADR-0001) | gering |
| **OD-07** | Branch `main`: Atlas legt nur `develop` und Feature-Branches an, `main` entsteht beim ersten Release durch den Projektinhaber | ja | gering |
| **OD-08** | Brief §25 verlangt Versionsinformation in Modulheadern | `@since <version>` statt der „aktuellen Version“. Die Paketversion ist die einzige Quelle, so veralten Header nicht | gering |

## Risiken

| ID | Risiko | W | A | Gegenmaßnahme |
|---|---|---|---|---|
| R-01 | Godot-Wechsel des Spiels entwertet Renderer und Editor für G&G | mittel | hoch | OD-01; Datenformat engine-neutral halten; Renderer klar getrennt |
| R-02 | Referenzbilder fehlen → Karibik-Demo und Passpunkt-Justierung blockiert | hoch (aktuell) | mittel | Core und neutrales Beispiel sind unabhängig; Bilder bis v0.7 anfordern |
| R-03 | resvg weicht von Chromium ab (Text, WebP, Filter) | mittel | mittel | Spike in ATLAS-014, nur SVG-Features verwenden, die resvg kann; Playwright-Fallback |
| R-04 | Eingebettete Kartenbilder blähen `Erbe.html` auf (heute ~100 KB) | hoch | mittel | WebP, Größenbudget ≤ 1,5 MB, optional Bild neben HTML statt eingebettet |
| R-05 | Nicht-uniforme Platzierung (G&G 0–100 gestreckt) irritiert bei Distanzabfragen | mittel | gering | Dokumentiert: Distanzen gelten in Welteinheiten. Missionsabstände legt das Spiel in denselben Einheiten fest |
| R-06 | SVG-Performance bei vielen Objekten oder großen Bildern auf Mobilgeräten | gering (G&G: < 200 Objekte) | mittel | Budget in 0.9; Canvas-Variante als späterer ADR |
| R-07 | Umfang (Editor + CLI + MCP + Renderer) bindet viel Zeit vor dem ersten praktischen Nutzen | mittel | hoch | Reihenfolge laut OD-02; jede Version lieferbar |
| R-08 | MCP-SDK-Änderungen (Protokollversionen) | mittel | gering | SDK-Version pinnen, Protokolltests in CI |
| R-09 | Agenten erzeugen fehlerhafte Daten (Tippfehler in Feldern) | hoch | mittel | strikte Schemas, Hinweise (`hint`) in Fehlern, Dry-Run, Validierung nach jedem Batch |
| R-10 | Positionsdaten in G&G sind schematisch und passen nicht zu einem realistischen Kartenbild | hoch | gering | Passpunkt-Platzierung (ADR-0004), alternativ Spielkoordinaten bewusst neu setzen (Spielentscheidung) |
| R-11 | Rechte an KI-gestützten Assets (ASSETS.md von G&G: Freigabe offen) | mittel | mittel | Atlas liefert nur eigene, frei lizenzierte Beispielassets aus. Referenzbilder werden nicht in Releases aufgenommen |
