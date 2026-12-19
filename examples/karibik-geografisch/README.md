# Gesamte Karibik – interaktive Atlas-Vorschau v0.2

## Öffnen

`GG-Karibik-Offline-v0.2.html` herunterladen und per Doppelklick im Browser öffnen. Die HTML-Datei enthält Atlas und sämtliche Kartendaten; kein Server, keine Installation und keine Internetverbindung erforderlich. Auf GitHub die Datei über **Download raw file** herunterladen; die GitHub-Dateiansicht führt HTML nicht aus.

## Bedienung

- Ziehen verschiebt die Karte; Mausrad und +/− zoomen.
- Gesamtansicht zeigt den vollständigen Ausschnitt 100°W–55°W / 5°N–33°N.
- Die Regionsauswahl springt zu Golf und Florida, Bahamas/Turks und Caicos, Großen Antillen, Kleinen Antillen/Trinidad, Mittelamerika oder Südamerika/ABC-Inseln.
- Inselreferenzen lassen sich suchen und auf der Karte oder in der Liste auswählen.
- Gradnetz, Referenzmarker und Landflächen lassen sich getrennt schalten.
- Zeigerpositionen werden als Länge/Breite angezeigt.
- Tastatur: Tab und Enter zur Auswahl; Pfeile zum Verschieben, +/− zum Zoomen, 0 zur Gesamtansicht, wenn die Karte fokussiert ist.

## Daten und Grenzen

Die Landgeometrie umfasst alle 1.061 Polygone der [geografischen Grundlage](../../references/karibik-geografie-v0.1/README.md), einschließlich kleiner Inseln aus dem Zusatzdatensatz. Beim Atlas-Import werden keine weiteren Punkte entfernt; sämtliche Ringe und Polygonlöcher bleiben erhalten. Natural Earth selbst ist eine generalisierte moderne Übersichtsbasis und keine Garantie, jede Felseninsel abzubilden.

Die 21 Marker sind **ungefähre Inselreferenzen**, keine recherchierten historischen Häfen oder vermessenen Orte. Die Quelle mit WGS84-Koordinaten bleibt unter `references/` erhalten; jedes Landgebiet verweist über `metadata.sourceFeature` auf seine Quell-ID. Das Kartenprojekt ist unabhängig von der alten schematischen Karibik-Referenz.

Darstellung: World Mercator (EPSG:3395), Ursprung 100°W/33°N, x nach Osten und y nach Süden, Einheit projizierte Kilometer. Die Abbildung ist umkehrbar. Maßstabsverzerrungen der Projektion bedeuten: **Projizierte Streckenlängen sind keine echten geografischen Entfernungen.** Spätere Distanzberechnungen müssen geodätisch auf WGS84 erfolgen.

Noch nicht enthalten: historische Häfen, Reiseplanungslogik, Routenberechnung, Hindernisumgehung, fahrende Schiffe oder finales Spiel-Artwork. Das Gradnetz zeigt echte 5°-Längen-/Breitenlinien.

## Dateien und Neubau

- `atlas.project.json`: Projekttypen, Stile und Projektionsmetadaten.
- `maps/karibik-geografisch.map.json`: Atlas-Kartendefinition mit Landflächen, Gradnetz, Inselreferenzen und sechs Regionsausschnitten.
- `exports/karibik-geografisch.bundle.json`: validiertes Atlas-Bundle ohne externe Assets.
- `GG-Karibik-Offline-v0.2.html`: vollständige Einzeldatei zum Öffnen im Browser.

Nach `npm ci` erzeugt `npm run karibik:build` alle vier Dateien erneut. Der Import läuft ausschließlich über öffentliche Atlas-Operationen. Generierte JSON-Dateien und HTML nicht von Hand bearbeiten. Quellen sind `scripts/lib/karibik-geography.mjs`, `scripts/lib/karibik-geography-demo.mjs` und `scripts/build-karibik-geography.mjs`.

Tests in `test/karibik-geography*.test.ts` prüfen unabhängige Projektionskontrollwerte (PROJ/pyproj), umkehrbare Koordinaten, Erhalt aller Polygone/Ringe/Punkte, Bundle-Reproduzierbarkeit und die echte `file://`-Nutzung mit Interaktion ohne HTTP-/WebSocket-Anfragen. Sie laufen über `npm run ci` mit.

Made with Natural Earth. Quelldaten Public Domain; siehe Quellenmanifest der geografischen Grundlage.
