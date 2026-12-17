# Quality Gates und Abnahmekriterien

Jedes Gate ist **prüfbar**, durch einen Test, ein CI-Ergebnis oder eine dokumentierte Demo. Ein Release-Branch wird erst nach bestandenem Gate vorgeschlagen. Der Merge nach `main` erfolgt durch den Projektinhaber.

## Allgemeine Gates (jede Version)

- CI grün (Lint, Format, Typecheck, Tests, Build).
- Coverage-Schwellen aus `TESTSTRATEGIE.md` für bereits implementierte Bereiche erfüllt.
- STATE.md, CHANGELOG.md, API.md stimmen mit dem Code überein, und neue Fehlercodes sind katalogisiert.
- Keine neuen Laufzeitabhängigkeiten im Paket `atlas-kartographer` ohne ADR.

## Versionsspezifisch

| Version | Gate | Nachweis |
|---|---|---|
| 0.1 Foundation | Core läuft ohne Browser, MCP und G&G | Node-Testlauf ohne DOM-Lib; neutrales Beispiel lädt und validiert; Koordinaten-Eigenschaftstests; Operation-Atomizitätstest |
| 0.2 Renderer | Zwei unterschiedliche Karten mit derselben Bibliothek darstellbar | Playwright: neutrale Weltkarte + Detailkarte; Zoom-um-Punkt-Test; Marker-Positionstest bei 3 Viewportgrößen; SVG-Vorschau-Snapshot |
| 0.3 Runtime | Programmatische Änderung + Wiederherstellung | Integrationstest: 1000 dynamische Ops → Snapshot → neue Instanz → identische Abfrageergebnisse; Golden-Placement |
| 0.4 Automation | Agent erstellt und bearbeitet Projekt ohne Editor | Skriptgesteuerter MCP-Client führt Brief §19 Schritte 1–7, 10, 11 aus; CLI-Pendant; Batch-Fehler lässt Dateien unverändert |
| 0.5 Editor | Karten ohne Quellcodeänderung erstellen/bearbeiten | Playwright-E2E: Projekt anlegen, Bild importieren, Marker/Linie/Gebiet setzen, Undo/Redo, Export = CLI-Export (byte-gleich) |
| 0.6 AI Readiness | Agent erstellt, prüft visuell, korrigiert, exportiert | vollständiger §19-Workflow inkl. Vorschau; Skill-Dokument; dokumentiertes Transkript eines echten Agentenlaufs |
| 0.7 Consumer Readiness | Integration anhand der Doku möglich | Karibik- und Port-Royal-Beispiel; Offline-Demo-HTML (file://, 0 Requests); Integrationsvertrag freigegeben |
| 0.8 Integration Validation | Funktioniert in G&G und neutral | Abnahmepunkte 1–7 aus dem Integrationsvertrag im echten Spiel |
| 0.9 RC | API eingefroren | API-Report ohne ungeplante Änderungen; Performance: 5000 Objekte, Pan/Zoom ≥ 50 fps auf Referenzgerät, Abfrage < 5 ms |
| 1.0 | Brief §27 vollständig | Abnahmematrix (§27 → Nachweis) in `docs/testing/ABNAHME-1.0.md` |
