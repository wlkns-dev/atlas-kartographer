# Roadmap und Arbeitspakete

Basis: Brief §24. Die Gates stehen in `docs/testing/QUALITY-GATES.md`.

## Angepasste Reihenfolge (OD-02, freigegeben am 2026-12-17)

| Brief | Vorschlag | Begründung |
|---|---|---|
| 0.1 Foundation | 0.1 Foundation **+ Operationen** | Operationen sind die gemeinsame Schreibbasis für Editor, CLI und MCP (ADR-0007) |
| 0.2 Renderer | 0.2 Renderer **+ SVG-Vorschau** | Die Vorschau ergibt sich direkt aus `buildScene` (ADR-0005) |
| 0.3 Editor | 0.3 **Runtime** | Der Testmodus des Editors braucht Runtime (Platzierung, Overlay) |
| 0.4 Runtime | 0.4 **Automation (CLI + MCP + PNG-Vorschau)** | Schnellster Weg zu praktischer Nutzbarkeit, weil Karten per Agent gepflegt werden können. Kleiner als der Editor |
| 0.5 Automation | 0.5 **Editor** | Baut auf fertiger API, Runtime und Operationen auf und dupliziert damit nichts |
| 0.6 AI Readiness | 0.6 AI Readiness (unverändert) | |
| 0.7–1.0 | unverändert | |

Diese Reihenfolge ersetzt die des Briefs (§24 erlaubt die begründete Anpassung).

## Arbeitspakete

| ID | Version | Paket | Ergebnis | Abhängig von |
|---|---|---|---|---|
| ATLAS-001 ✅ | – | Initialisierung & Architektur | dieser Stand | – |
| ATLAS-002 ✅ | 0.1 | Monorepo-Gerüst | Workspaces, tsconfig je Schicht, ESLint/Prettier, Vitest, CI, Architekturtest | 001 |
| ATLAS-003 ✅ | 0.1 | Geometrie & Koordinaten | Vec2/Rect/Affine, Punkt-in-Polygon, Distanzen, Schnitt, Bild↔Welt, Passpunkt-Ausgleich, Kamera-Mathematik | 002 |
| ATLAS-004 ✅ | 0.1 | Modell, Validierung, Serialisierung | Typen, Validator, Diagnosen, kanonisches JSON, Migrationsgerüst, Schema-Vertragstests | 002 |
| ATLAS-005 ✅ | 0.1 | Operationen | `applyOperations`, Atomizität, Inverse, Revision | 004 |
| ATLAS-006 ✅ | 0.1 | Zufall, Logger, Fehler, Selbsttest | sfc32, Logger, AtlasError, `selfTest` | 002 |
| ATLAS-007 ✅ | 0.1 | Neutrales Beispiel vollständig + Bundle | `neutral-archipelago` mit Bildern (eigene, generierte SVG/PNG), `createBundle` | 004 |
| ATLAS-008 ✅ | 0.2 | Szenenaufbau | `buildScene`: Hintergründe, Flächen, Linien, Marker, Labels, Stile, Raster, IDs | 003, 004 |
| ATLAS-009 ✅ | 0.2 | MapView | Mount, Kamera, Pan/Zoom (Maus, Rad, Touch, Tastatur), Hover/Fokus/Auswahl, Ereignisse, inkrementelle Updates | 008 |
| ATLAS-010 ✅ | 0.2 | Distribution & Demo | ESM + IIFE, Größenbudget, Offline-Demo (`examples/neutral-archipelago/demo.html`) | 009 |
| ATLAS-011 ✅ | 0.3 | Overlay & Objekt-API | dynamische Objekte, Overrides, Ereignisse, Snapshot/Restore, Expire | 005 |
| ATLAS-012 ✅ | 0.3 | Abfragen & Platzierung | Query-Engine, Positionsprüfung, Rejection Sampling, Golden-Tests, ggf. Raster-Index | 003, 011 |
| ATLAS-013 ✅ | 0.4 | Projektdateien | Laden/Speichern, atomisches Schreiben, Sandbox, Journal, Asset-Import | 005 |
| ATLAS-014 ✅ | 0.4 | PNG-Vorschau | resvg-Spike → Implementierung, Schrift, Diagnose-Overlay | 008, 013 |
| ATLAS-015 ✅ | 0.4 | CLI | alle Befehle aus `docs/design/CLI.md`, Exit-Codes, `--json` | 013, 014 |
| ATLAS-016 ✅ | 0.4 | MCP-Server | Tools, Resources, Sicherheit, Protokolltests | 013, 014 |
| ATLAS-017 ✅ | 0.5 | Editor-Grundgerüst | Layout (Seitenleisten, Werkzeugleiste, Status), Projekt öffnen/speichern (File System Access API, Fallback Download/Upload) | 009, 005 |
| ATLAS-018 ✅ | 0.5 | Editor-Werkzeuge | Auswahl, Verschieben, Marker, Linie, Polygon/Gebiet, Eigenschaften, Undo/Redo, Suche/Filter, Ebenen, Regionen, Bildimport | 017 |
| ATLAS-019 ✅ | 0.5 | Editor-Testmodus & Validierung | isoliertes Overlay, Zufallspositionen, Bedingungen sichtbar, Validierungsliste | 018, 012 |
| ATLAS-020 ✅ | 0.6 | Agenten-Skill & Workflow | `docs/mcp/SKILL.md`, E2E-Agentenworkflow, Beispieltranskript | 016 |
| ATLAS-021 ✅ | 0.7 | Karibik-Referenz | Projekt `examples/karibik` mit Seekarte, 12 Orten, Gebieten, Routenbeispiel, Missionsmarker | 010, 012, Referenzbilder |
| ATLAS-022 ✅ | 0.7 | Port-Royal-Stadtansicht | Stadtkarte mit Gebäuden, Verknüpfung zur Weltkarte | 021 |
| ATLAS-023 ✅ | 0.7 | Integrationsbeispiel | eigenständige Offline-HTML, die den Adapter-Ansatz zeigt (ohne G&G-Repo zu ändern) | 021, 022 |
| ATLAS-027 ✅ | 0.7 | Steuerbild-Export | Landmaske und Linienbild je Karte oder Region als Vorlage für Bildgeneratoren (z. B. ControlNet): frei wählbare Pixelgröße und Seitenverhältnis, ohne Beschriftung und Marker, wählbare Gebietstypen; CLI, MCP und API (Anforderung des Projektinhabers, 2026-12-18) | 014, 021 |
| ATLAS-028 ✅ | 0.7 | Dokumentation für Mensch und KI | Was Atlas kann (Überblick, Fähigkeiten, Grenzen), Einbindung der Bibliothek (Browser, Node, Spiele), CLI, Editor, MCP-Server und dessen Einbindung in Claude Code, Claude Desktop, Codex, Cursor, VS Code und weitere Clients; Einstieg für KI-Agenten (`llms.txt`, Skill); Beispiele geprüft (Anforderung des Projektinhabers, 2026-12-18) | 020, 023 |
| ATLAS-024 | 0.8 | Integrationsauswertung | Feedback aus realem Einbau, Korrekturen | Einbau im Spiel |
| ATLAS-025 | 0.9 | Konsolidierung | API-Report, Performance, Doku-Vollständigkeit, englische Verträge | alle |
| ATLAS-026 | 1.0 | Release | Abnahmematrix §27 | 025 |

Grundsatz (Projektinhaber, 2026-12-18): Atlas ist nicht auf die Größen eines Konsumenten beschränkt. Kartenräume, Seitenverhältnisse und Bildgrößen sind frei, der Konsument legt fest, was er braucht. Feste Grenzen gibt es nur zum Schutz (Dateigröße, Vorschaugröße, Batchgröße).

Pro Arbeitspaket gibt es einen Branch `feature/atlas-0xx-<kurz>`, einen PR nach `develop`, die Fortschreibung von STATE.md und einen CHANGELOG-Eintrag.

## ATLAS-029 – Geografische Karibikgrundlage

Referenzdatenlieferung v0.1 abgeschlossen: [`references/karibik-geografie-v0.1/README.md`](references/karibik-geografie-v0.1/README.md). Gesamter Ausschnitt 100°W–55°W / 5°N–33°N, einschließlich Golf von Mexiko und aller wesentlichen karibischen Inselgruppen. Ein separates Atlas-Projekt mit Bundle und interaktiver Einzeldatei liegt unter [`examples/karibik-geografisch/`](examples/karibik-geografisch/README.md). Historische Ortsdaten, Reiseplanung und Gestaltung werden in [Issue #2](https://github.com/wlkns-dev/atlas-kartographer/issues/2) weitergeführt. Keine feste Release-Zuordnung.

ATLAS-029, Ergänzung v0.3: Die beiden fiktiven Spielorte sind an den freigegebenen Regionen platziert. Historische Häfen und echte Reiseplanung bleiben Gegenstand von Issue #2.
