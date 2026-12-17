# Atlas Kartographer

Eigenständiges, KI-fähiges 2D-Kartenframework für Spiele: Kartenmodell, Koordinaten, Objekte, Gebiete, räumliche Abfragen, reproduzierbare Platzierung, SVG-Renderer, Editor, CLI und MCP-Server.

> **Status: Architektur freigegeben, Monorepo-Gerüst steht (ATLAS-002).** Fachliche Funktionen folgen ab ATLAS-003. Der aktuelle Stand steht in [STATE.md](STATE.md).

## Dokumente

| Thema | Dokument |
|---|---|
| Auftrag | [docs/PROJECT-BRIEF.md](docs/PROJECT-BRIEF.md) |
| Stand / nächster Schritt | [STATE.md](STATE.md) |
| Architektur | [ARCHITECTURE.md](ARCHITECTURE.md), [docs/adr/](docs/adr/README.md) |
| Öffentliche API (Entwurf) | [API.md](API.md) |
| Datenmodell, Koordinaten, CLI, Vorschau | [docs/design/](docs/design/) |
| JSON-Schemas | [schemas/](schemas/) |
| MCP-Vertrag | [docs/mcp/MCP-VERTRAG.md](docs/mcp/MCP-VERTRAG.md) |
| Gold & Gischt: Analyse, Integrationsvertrag | [docs/integration/](docs/integration/) |
| Roadmap, Arbeitspakete | [ROADMAP.md](ROADMAP.md) |
| Tests, Quality Gates | [docs/testing/](docs/testing/) |
| Risiken, offene Entscheidungen | [docs/RISIKEN-UND-ENTSCHEIDUNGEN.md](docs/RISIKEN-UND-ENTSCHEIDUNGEN.md) |
| Beispiel | [examples/neutral-archipelago](examples/neutral-archipelago/README.md) |

## Prüfen

```bash
npm ci
npm run ci      # Format, Lint, Typecheck, Schema-Prüfung, Tests mit Coverage, Build
```

## Grundsätze

Der Core funktioniert ohne Browser, DOM und MCP. Editor, CLI, MCP und Spiele nutzen dieselbe API. Atlas läuft offline, ohne Backend, mit injiziertem Zufall und injizierter Zeit. Spiellogik bleibt beim Konsumenten.

Lizenz: offen (OD-03).
