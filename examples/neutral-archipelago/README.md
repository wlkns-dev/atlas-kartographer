# Beispiel: Neutral Archipelago

Synthetisches Referenzprojekt ohne Bezug zu einem Spiel. Es dient als Testgrundlage und als Nachweis der Wiederverwendbarkeit (Brief §3.4).

| Merkmal | Wo |
|---|---|
| Zwei Regionen, `east` als spätere Erweiterung mit affiner Platzierung | `maps/archipelago.map.json` |
| Punkt-, Linien- und Polygonobjekte | beide Karten |
| Überlappende Gebiete (`storm-belt` überlappt `isle-east`), Polygon mit Loch (Lagune) | `areas` |
| Hierarchie Welt → Stadt mit eigenem Koordinatenraum | `harbor-town` (`parent`, `links`) |
| Laufzeitzustand mit dynamischem Objekt, Overrides, Lebenszyklus | `runtime/sample.state.json` |
| Hintergrundbilder je Region (SVG), Stadtpanorama, PNG-Icon für Wegpunkte | `assets/` |
| Operations-Batch (Objekt anlegen und umbenennen) | `operations/add-lighthouse.ops.json` |
| Gesamtes Projekt als ein Bundle mit eingebetteten Bildern | `exports/neutral-archipelago.bundle.json` |
| Offline-Demo (nach `npm run build` per `file://` öffnen) | `demo.html` |

**Erzeugte Dateien.** Die Bilder in `assets/`, das Bundle in `exports/` und `demo.html` werden aus den Kartendaten erzeugt (`npm run schemas`, Generator: `scripts/lib/example-assets.mjs`). Die Inseln im Bild sind deshalb exakt die Flächen vom Typ `land`. Nicht von Hand bearbeiten: Ein Test schlägt fehl, wenn die eingecheckten Dateien veraltet sind.

Alle Daten und Bilder sind synthetisch und ohne Bezug zu einem Spiel.
