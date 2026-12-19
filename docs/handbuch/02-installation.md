# 2. Installation

Atlas ist noch nicht auf npm veröffentlicht (die Lizenz ist offen, OD-03). Bis dahin kommt es aus dem Git-Repository. Für Entwicklung, Build und Tests wird **Node.js 24 LTS empfohlen**; alternativ Node.js 22 ab Version 22.12. Die aktuelle Vitest-Werkzeugkette unterstützt Node.js 20 nicht mehr. Die gebaute Browserbibliothek benötigt kein Node.js.

## Aus dem Repository bauen

```bash
git clone https://github.com/wlkns-dev/atlas-kartographer.git
```

```bash
cd atlas-kartographer && npm ci && npm run build
```

Danach gibt es:

| Ergebnis | Pfad |
|---|---|
| Browser-Datei (globales `Atlas`) | `packages/atlas/dist/atlas.iife.min.js`, Größe und SHA-256 in `dist/manifest.json` |
| Bibliothek für Node und Bundler (ESM, mit Typen) | `packages/atlas/dist/esm/` |
| Kommandozeile und MCP-Server | `packages/tools/bin/atlas.js`, `packages/tools/bin/atlas-mcp.js` |
| Editor als eine HTML-Datei | `packages/editor/dist/index.html` |

Stabile Stände sind als Tags markiert (z. B. `v0.7.0` auf `main`).

## `atlas` und `atlas-mcp` als Befehle installieren

So stehen beide Befehle systemweit zur Verfügung, ohne npm-Registry:

```bash
npm run pack:local
```

```bash
npm install -g local-packages/atlas-kartographer-0.7.0.tgz local-packages/atlas-kartographer-tools-0.7.0.tgz
```

Prüfen:

```bash
atlas --version
```

Ohne globale Installation geht es mit dem vollen Pfad, z. B. `node /pfad/zu/atlas-kartographer/packages/tools/bin/atlas.js --version`. Diese Form ist auch für MCP-Clients die sicherste (siehe [6. MCP-Server](06-mcp.md)).

## Bibliothek in einem eigenen Projekt

- **Browser ohne Build-Werkzeug:** `atlas.iife.min.js` ins Projekt kopieren und per `<script src>` laden oder in die HTML-Datei einbetten.
- **Mit npm (Node, Vite, esbuild …):** das Paket aus `local-packages/` installieren:

```bash
npm install /pfad/zu/atlas-kartographer/local-packages/atlas-kartographer-0.7.0.tgz
```

Nach der Veröffentlichung auf npm wird daraus `npm install atlas-kartographer`.

## Prüfen, ob alles läuft

```bash
atlas selftest
```

Der Selbsttest prüft Geometrie, Koordinaten, Zufall, Modell und Laufzeit mit festen Referenzwerten (dieselben Prüfungen laufen im Browser über `Atlas.selfTest()`).
