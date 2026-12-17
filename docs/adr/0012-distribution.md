# ADR-0012 · Distribution: ESM-Paket und IIFE-Browser-Build

**Status:** Angenommen (2026-12-17)

**Kontext.** Gold & Gischt hat keinen Bundler und baut per Python-Skript eine einzige HTML-Datei, die per `file://` offline läuft.

**Entscheidung.** `atlas-kartographer` liefert:
- `dist/esm/` mit Subpath-Exports und `.d.ts` für npm-Konsumenten.
- `dist/atlas.iife.js` und `dist/atlas.iife.min.js`: **eine** Datei, globales `Atlas`, ohne Abhängigkeiten, ohne dynamische Importe, ohne Worker und ohne externe CSS-Datei (Basisstile werden bei Bedarf per `adoptedStyleSheets` bzw. `<style>` in den Container eingefügt und sind auf ihn beschränkt). Die Datei enthält garantiert kein `</script>`, sodass sie inline eingebettet werden kann.
- Größenbudget: **≤ 60 KB min+gzip** für Core, Runtime und Renderer. Die CI misst das.
- Jede Release-Datei trägt Version und SHA-256 in `dist/manifest.json`. Konsumenten vendoren eine konkrete Version.

**Konsequenzen.** Gold & Gischt kann `atlas.iife.min.js` als weiteres Teil in `build.py` einlesen. Ein Zugriff auf npm oder das Netzwerk ist im Spiel nicht nötig.
