# ADR-0002 · Technologie-Stack

**Status:** Angenommen (2026-12-17)

**Kontext.** Der Brief schlägt TypeScript, SVG, Node.js, das offizielle MCP SDK, Vitest und Playwright vor. Die Prüfkriterien sind Gold-&-Gischt-Kompatibilität, Offline-Build, Headless-Betrieb und wenige Abhängigkeiten.

**Entscheidung.**

| Bereich | Wahl | Begründung |
|---|---|---|
| Sprache | TypeScript (strict), ES2022, ESM | Typen sind zugleich API-Dokumentation |
| Laufzeit Tools | Node.js ≥ 20 LTS (CI: 20 und 22) | Vom MCP SDK unterstützt |
| Core-Abhängigkeiten | **keine** | Offline, auditierbar, einbettbar |
| Schema-Validierung | Eigener Validator im Core, erzeugt aus TypeScript-Typen + Prüfregeln. JSON-Schemas (Draft 2020-12) sind der veröffentlichte Vertrag. **Ajv** nur als devDependency für Vertragstests | Ajv würde den Browser-Build um ca. 120 KB vergrößern. Validierungslogik bleibt an einer Stelle (Core) |
| Renderer | SVG + DOM, kein UI-Framework | SVG skaliert verlustfrei und ist headless rasterisierbar (ADR-0005) |
| Editor | Vanilla TypeScript + Vite (nur Dev/Build) | Kein Laufzeit-Framework, schneller Dev-Server |
| Bundling | esbuild (ESM + IIFE), `tsc` für Typdeklarationen | Eine kleine Abhängigkeit, reproduzierbar |
| MCP | `@modelcontextprotocol/sdk` + `zod` (vom SDK gefordert) | Offizielles SDK, STDIO jetzt, Streamable HTTP später |
| Vorschau | `@resvg/resvg-js` (ADR-0006) | Kein Browser nötig |
| Tests | Vitest (+ v8-Coverage), Playwright für Renderer/Editor | Wie im Brief |
| Lint/Format | ESLint (typescript-eslint) + Prettier | Standard, geringe Einarbeitung |

**Konsequenzen.** Der Core bleibt abhängigkeitsfrei. Die Abhängigkeiten verteilen sich auf Tools (MCP SDK, zod, resvg) und Dev-Werkzeuge. Ein Wechsel auf ein UI-Framework für den Editor ist später möglich, ohne die Bibliothek zu berühren.

**Nachtrag 2026-12-17 (ATLAS-002).** TypeScript ist auf `~6.0` gepinnt. Die aktuelle Version 7.x (nativer Compiler) wird von typescript-eslint noch nicht unterstützt (Peer-Range `<6.1`). Ein Upgrade folgt, sobald typescript-eslint TS 7 unterstützt. Die Versionen sind Vitest 5.1, ESLint 10 und Prettier 3.10.

**Nachtrag 2026-12-17 (ATLAS-016).** MCP mit `@modelcontextprotocol/sdk` 1.32.2 und `zod` 4.6.7 (exakt gepinnt wie resvg). Die zod-Eingabeschemas der Tools werden mit `z.fromJSONSchema` aus `generateOperationsSchema()` abgeleitet, also aus denselben Formatdefinitionen wie `schemas/*.schema.json`. Das SDK bringt eigene Abhängigkeiten für HTTP-Transporte mit (u. a. express, hono). Sie werden für STDIO nicht geladen.

**Nachtrag 2026-12-17 (ATLAS-017).** Der Editor wird mit **esbuild** statt Vite gebaut. esbuild ist bereits für den Browser-Build der Bibliothek im Einsatz, bringt einen Entwicklungsserver mit (`npm run editor`) und erzeugt die gewünschte einzelne, offline lauffähige HTML-Datei ohne weitere Abhängigkeiten. Vite 8 hätte eine zweite Bundler-Kette (Rolldown) und eine engere Node-Untergrenze (20.19) mitgebracht. Ein Wechsel bleibt möglich, weil der Editor nur Standard-ESM und CSS nutzt.
