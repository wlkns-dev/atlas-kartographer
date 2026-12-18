# Beispiel: Karibik (Referenz Seekarte)

Referenzprojekt für Gold & Gischt nach dem Integrationsvertrag (`docs/integration/INTEGRATIONSVERTRAG.md`, §3). Brief §3.2, Version 0.7.

| Merkmal | Wo |
|---|---|
| Zwölf Orte mit Spiel-ID als Objekt-ID, Spielkoordinaten (0–100) unverändert, `metadata.slot` und `metadata.gebiet` | `maps/karibik.map.json` |
| Typen `port`, `inland-town`, `route`, `mission`, `ship` (im Projekt definiert, nicht in Atlas) | `atlas.project.json` |
| Gebiete: `land` (Inseln und Festland), `reef` (Riffe), `fog` (Nebelbank um die Nebelinsel) | `areas` |
| Landweg Port Royal – Spanish Town als statische Route | `route-landweg-port-royal` |
| Laufzeit: aktueller Ort (Port Royal), geplante Reise als dynamische Route, Missionsmarker | `runtime/sample.state.json` |
| Erweiterung um eine Region (Inseln über dem Winde) mit Land und Hafen, ohne dass sich eine Ortskoordinate ändert | `operations/inseln-ost.ops.json` |
| Bundle mit eingebetteter Seekarte (Lieferformat für das Spiel) | `exports/karibik.bundle.json` |

**Kartenbild ist ein Platzhalter.** Die Referenzbilder (`seekarte.png`/`seekarte-mockup.webp`) liegen noch nicht vor (`references/README.md`). `assets/seekarte.svg` und `assets/inseln-ost.svg` werden aus den Landflächen erzeugt (`npm run schemas`, Generator `scripts/lib/karibik-assets.mjs`), Küsten im Bild und Flächen vom Typ `land` stimmen deshalb überein. Nicht von Hand bearbeiten.

**Echtes Kartenbild einsetzen:** Bild ins Projekt kopieren (`atlas asset add`, z. B. `assets/seekarte.webp`), beim Hintergrund der Region `karibik-main` `asset`, `width` und `height` ersetzen (`atlas region update`). Die Platzierung bleibt `rect 0,0,100,100`. Danach die Landflächen an die Küsten des Bildes anpassen. Die Orte bleiben, wo sie sind. Den Generator für `seekarte.svg` dann aus `scripts/sync-data.mjs` entfernen.

**Geografie.** Die Ortskoordinaten sind schematisch (Spielentwurf) und stimmen nicht mit der realen Geografie überein. Die Landflächen sind für dieses Beispiel neu gezeichnet, mit dem Landpfad des Spiels als Vorlage. Sie sind so gelegt, dass die Häfen an einer Küste liegen (höchstens 1,5 Einheiten), Spanish Town im Landesinneren, Maracaibo an einer Bucht und Nebelschlucht in einer Bucht der Nebelinsel. Tests prüfen das.

**Missionsmarker.** `mission-1` ist die erste Position von `positions.random` mit dem Startwert `"mission-1"` und den Bedingungen nicht auf `land` oder `reef`, mindestens 4 Einheiten von jedem Hafen, mindestens 5 Einheiten vom Kartenrand. Gleicher Startwert ergibt dieselbe Position.

Reisedauer, Kosten, Erreichbarkeit und Risiken berechnet das Spiel, nicht Atlas.

```bash
node packages/tools/bin/atlas.js -p examples/karibik validate --strict
```

```bash
node packages/tools/bin/atlas.js -p examples/karibik preview karibik --areas --state examples/karibik/runtime/sample.state.json
```
