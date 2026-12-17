# ADR-0012 · Distribution: ESM-Paket und IIFE-Browser-Build

**Status:** Angenommen (2026-12-17)

**Kontext.** Gold & Gischt hat keinen Bundler und baut per Python-Skript eine einzige HTML-Datei, die per `file://` offline läuft.

**Entscheidung.** `atlas-kartographer` liefert:
- `dist/esm/` mit Subpath-Exports und `.d.ts` für npm-Konsumenten.
- `dist/atlas.iife.js` und `dist/atlas.iife.min.js`: **eine** Datei, globales `Atlas`, ohne Abhängigkeiten, ohne dynamische Importe, ohne Worker und ohne externe CSS-Datei (Basisstile werden bei Bedarf per `adoptedStyleSheets` bzw. `<style>` in den Container eingefügt und sind auf ihn beschränkt). Die Datei enthält garantiert kein `</script>`, sodass sie inline eingebettet werden kann.
- Größenbudget: **≤ 60 KB min+gzip** für Core, Runtime und Renderer. Die CI misst das.
- Jede Release-Datei trägt Version und SHA-256 in `dist/manifest.json`. Konsumenten vendoren eine konkrete Version.

**Konsequenzen.** Gold & Gischt kann `atlas.iife.min.js` als weiteres Teil in `build.py` einlesen. Ein Zugriff auf npm oder das Netzwerk ist im Spiel nicht nötig.

**Nachtrag 2026-12-17 (ATLAS-010).**
- **Build:** `npm run build` erzeugt mit `tsc` `dist/esm/` und mit esbuild `dist/atlas.iife.js` und `dist/atlas.iife.min.js`. Eintrag ist `src/browser.ts`: Bibliothek auf oberster Ebene, Renderer unter `Atlas.renderer`. Zielsprache ist ES2020, jede Datei beginnt mit `/*! atlas-kartographer <version> */`.
- **Prüfungen im Build und in Tests:** Größenbudget ≤ 60 KB gzip (Stand: 28 KB), kein `</script`, kein dynamisches `import()`, kein Worker. Der Build bricht sonst ab.
- **Laden ohne DOM:** Die IIFE lässt sich auch ohne DOM auswerten (z. B. in Node `vm`), erst `createMapView` braucht einen Browser.
- **Basisstile:** Bisher nötig sind nur Inline-Stile am Wurzelelement der Karte (`touch-action`, `display`). Ein `<style>`-Element oder `adoptedStyleSheets` wird nicht eingefügt. Den Fokusrahmen zeichnet der Browser.
- **Manifest:** `dist/manifest.json` enthält Version, Größe, gzip-Größe und SHA-256 je Datei.
- **Demo:** `examples/neutral-archipelago/demo.html` (eingecheckt, lädt `dist/atlas.iife.js`, Daten eingebettet) und `dist/demo/neutral-archipelago.html` (eigenständig, Bibliothek eingebettet, wie bei Gold & Gischt). Beide laufen per `file://`. Die Demo ist nicht Teil des npm-Pakets.
