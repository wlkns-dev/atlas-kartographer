# Atlas Kartographer

Eigenständiges, KI-fähiges 2D-Kartenframework für Spiele: Kartenmodell, Koordinaten, Objekte, Gebiete, räumliche Abfragen, reproduzierbare Platzierung, SVG-Renderer, Editor, CLI und MCP-Server.

> **Stand: Release 0.7.0** (Bibliothek, Renderer, Laufzeit, CLI, MCP-Server, Editor, Agenten-Skill, Handbuch, Steuerbilder, Karibik-Referenz), noch nicht auf npm. Der aktuelle Stand steht in [STATE.md](STATE.md).

**Einstieg:** [Handbuch](docs/handbuch/README.md) – was Atlas kann, Installation, Einbindung, Kommandozeile, Editor, MCP-Server und dessen Einrichtung in Claude, Codex, Copilot und Gemini. Für KI-Agenten: [llms.txt](llms.txt).

## Dokumente

| Thema | Dokument |
|---|---|
| Handbuch (für Menschen) | [docs/handbuch/](docs/handbuch/README.md) |
| Einstieg für KI-Agenten | [llms.txt](llms.txt), [docs/mcp/SKILL.md](docs/mcp/SKILL.md) |
| Auftrag | [docs/PROJECT-BRIEF.md](docs/PROJECT-BRIEF.md) |
| Stand / nächster Schritt | [STATE.md](STATE.md) |
| Architektur | [ARCHITECTURE.md](ARCHITECTURE.md), [docs/adr/](docs/adr/README.md) |
| Öffentliche API (Entwurf) | [API.md](API.md) |
| Datenmodell, Koordinaten, CLI, Vorschau | [docs/design/](docs/design/) |
| JSON-Schemas | [schemas/](schemas/) |
| MCP-Vertrag | [docs/mcp/MCP-VERTRAG.md](docs/mcp/MCP-VERTRAG.md) |
| Agenten-Skill und Beispieltranskript | [docs/mcp/SKILL.md](docs/mcp/SKILL.md), [docs/mcp/TRANSCRIPT.md](docs/mcp/TRANSCRIPT.md) |
| Lokale CLI-Übergabe für Gold & Gischt | [docs/integration/CLI-UEBERGABE.md](docs/integration/CLI-UEBERGABE.md) |
| Gold & Gischt: Analyse, Integrationsvertrag | [docs/integration/](docs/integration/) |
| Roadmap, Arbeitspakete | [ROADMAP.md](ROADMAP.md) |
| Tests, Quality Gates | [docs/testing/](docs/testing/) |
| Risiken, offene Entscheidungen | [docs/RISIKEN-UND-ENTSCHEIDUNGEN.md](docs/RISIKEN-UND-ENTSCHEIDUNGEN.md) |
| Beispiel | [examples/neutral-archipelago](examples/neutral-archipelago/README.md) |
| Integrationsbeispiel (Vorlage für den Adapter im Spiel) | [examples/integration](examples/integration/README.md) |
| Gesamte Karibik: geografische Offline-Vorschau | [examples/karibik-geografisch](examples/karibik-geografisch/README.md) |
| Referenzbeispiel Karibik (Gold & Gischt) | [examples/karibik](examples/karibik/README.md) |

## Prüfen

```bash
npm ci
npm run ci      # Format, Lint, Typecheck, Schema-Prüfung, Tests mit Coverage, Build
```

## Demo

```bash
npm ci
npm run build
```

Danach `examples/neutral-archipelago/demo.html` im Browser öffnen (per `file://`, ohne Server). Eine vollständig eigenständige Fassung mit eingebetteter Bibliothek liegt nach dem Build unter `packages/atlas/dist/demo/neutral-archipelago.html`.

## Editor

```bash
npm run editor
```

Startet den Editor unter http://127.0.0.1:5180/. Nach `npm run build` liegt er als einzelne Datei unter `packages/editor/dist/index.html`. Ordner öffnen und speichern geht in Chromium-Browsern, sonst über Bundle-Upload und -Download ([`docs/design/EDITOR.md`](docs/design/EDITOR.md)).

## Einbinden ohne npm

`packages/atlas/dist/atlas.iife.min.js` ist eine einzelne Datei mit dem globalen `Atlas` (ca. 28 KB gzip). Sie kann per `<script src>` geladen oder direkt in eine HTML-Datei eingebettet werden. Version, Größe und SHA-256 stehen in `dist/manifest.json`.

```html
<script src="atlas.iife.min.js"></script>
<script>
  const read = Atlas.readBundle(bundleJson);
  const view = Atlas.renderer.createMapView(document.getElementById("map"), read.state, {
    map: "archipelago",
    assets: (path) => read.assets[path],
  });
  view.on("activate", (e) => console.log("activated", e.id));
</script>
```

## Grundsätze

Der Core funktioniert ohne Browser, DOM und MCP. Editor, CLI, MCP und Spiele nutzen dieselbe API. Atlas läuft offline, ohne Backend, mit injiziertem Zufall und injizierter Zeit. Spiellogik bleibt beim Konsumenten.

Lizenz: offen (OD-03).
