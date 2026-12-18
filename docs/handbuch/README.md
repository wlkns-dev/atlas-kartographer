# Atlas-Handbuch

Atlas ist ein eigenständiges Framework für 2D-Spielkarten: Kartendaten als JSON, eine Bibliothek zum Laden, Abfragen, Platzieren und Zeichnen, ein Editor, eine Kommandozeile und ein MCP-Server für KI-Agenten. Dieses Handbuch erklärt, was Atlas kann und wie man es benutzt. Die genauen Verträge stehen in [API.md](../../API.md), [docs/design/](../design/) und [docs/mcp/MCP-VERTRAG.md](../mcp/MCP-VERTRAG.md).

## Wo fange ich an?

| Ich möchte … | Lesen |
|---|---|
| wissen, was Atlas kann und was nicht | [1. Was Atlas kann](01-was-atlas-kann.md) |
| Atlas installieren | [2. Installation](02-installation.md) |
| Karten in mein Spiel oder meine Webseite einbauen | [3. Bibliothek einbinden](03-bibliothek.md), danach [Integrationsbeispiel](../../examples/integration/README.md) |
| Karten per Skript oder in der CI bearbeiten und prüfen | [4. Kommandozeile](04-cli.md) |
| Karten mit der Maus zeichnen | [5. Editor](05-editor.md) |
| Karten von einer KI bauen lassen (Claude, Codex, Copilot, Gemini …) | [6. MCP-Server](06-mcp.md) |
| Masken oder Linienbilder als Vorlage für Bildgeneratoren erzeugen | [7. Steuerbilder](07-steuerbilder.md) |

**Für KI-Agenten:** Einstieg ist [`llms.txt`](../../llms.txt) im Wurzelverzeichnis. Wer über MCP arbeitet, liest den Skill [`docs/mcp/SKILL.md`](../mcp/SKILL.md) (auch als Resource `atlas://guide`). Ein vollständiger Beispielablauf steht in [`docs/mcp/TRANSCRIPT.md`](../mcp/TRANSCRIPT.md).

## Bausteine auf einen Blick

| Baustein | Paket / Datei | Wofür |
|---|---|---|
| Bibliothek | `atlas-kartographer`, im Browser `atlas.iife.min.js` (globales `Atlas`) | Karten laden, prüfen, abfragen, platzieren, ändern, zeichnen (SVG), Laufzeitzustand speichern |
| Kommandozeile | `atlas` aus `atlas-kartographer-tools` | Projekte anlegen, ändern, prüfen, Vorschaubilder, Export und Import |
| MCP-Server | `atlas-mcp` aus `atlas-kartographer-tools` | dieselben Fähigkeiten für KI-Agenten, mit Vorschaubildern zur Selbstkontrolle |
| Editor | `packages/editor/dist/index.html` | Karten im Browser zeichnen und testen, offline, eine Datei |
| Datenformat | `schemas/*.schema.json` | Projekt, Karte, Laufzeitzustand, Bundle, Operationen (JSON Schema) |

## Beispiele im Repository

- [`examples/neutral-archipelago`](../../examples/neutral-archipelago/README.md): kleines, spielneutrales Projekt mit allen Merkmalen.
- [`examples/karibik`](../../examples/karibik/README.md): Referenzprojekt für Gold & Gischt (Seekarte, Stadtansicht).
- [`examples/integration`](../../examples/integration/README.md): Einbindung in ein Spiel mit Adapter-Vorlage.

Die Codebeispiele in diesem Handbuch liegen als Dateien unter [`beispiele/`](beispiele/) und laufen in den Tests mit. Die MCP-Konfigurationen werden ebenfalls geprüft.
