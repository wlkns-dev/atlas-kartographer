# Gold & Gischt – geografische Karibikgrundlage v0.1

Stand: 19.12.2026.

## Ergebnis
Reale, generalisierte Landgeometrie für den gesamten vereinbarten Ausschnitt: 100°W–55°W und 5°N–33°N. Enthalten sind der gesamte Golf von Mexiko, Florida, Bahamas, Turks und Caicos, Große und Kleine Antillen einschließlich Trinidad und Tobago, Mittelamerikas Karibikküste und die nördliche Küste Südamerikas. Der Ausschnitt enthält außerdem angrenzende Land- und Meeresbereiche.

## Dateien
- GG-Karibik-Geografie-v0.1.png: geografische Sichtprüfung; noch kein finales Spiel-Artwork.
- karibik-land-wgs84.geojson: 1.061 Landpolygone aus beiden Quelldatensätzen, auf den Ausschnitt beschnitten; WGS84, Reihenfolge Länge/Breite, Polygonlöcher erhalten.
- quellen.json: Quelldatensätze, Downloadadressen, SHA-256 und Projektion der Vorschau.
- pruefung.json: grobe Plausibilitätskontrolle an 21 Inselreferenzen. Alle liegen innerhalb der festgelegten Toleranz von Land. Dies ersetzt keine vollständige Inselinventur.

## Grenzen
Natural Earth 1:10 Mio. ist eine generalisierte Übersichtsbasis. Der Zusatz Minor Islands verbessert die Abdeckung kleiner Inseln; eine Garantie, jede Felseninsel abzubilden, besteht nicht. Moderne Küsten sind noch nicht auf den historischen Spielstand geprüft. Das Bild enthält keine recherchierten Häfen, politischen Grenzen, Riffe oder Untiefen.

Die Mercator-Projektion EPSG:3395 wird zunächst nur für die Vorschau genutzt. Sie stellt keine überall gleichen Entfernungen dar. Echte Distanzen müssen auf dem WGS84-Ellipsoid berechnet werden. Endgültige Projektion und Detailstufen sind noch festzulegen.

## Nächster Atlas-Schritt
Die importierte Geometrie in ein eigenständiges Atlas-Projekt überführen, ohne die bestehende schematische Referenz zu überschreiben. Dafür Polygongeometrien über öffentliche Operationen übernehmen, WGS84-Herkunft und reversible Projektionsparameter dokumentieren, Validierung und Offline-Vorschau ausführen. Dieses Paket ist ein geographisches Vorprodukt, noch kein validiertes Atlas-Bundle.

Anschließend aktuelle Orts-IDs aus Gold & Gischt lesend übernehmen und die Ortspositionen recherchieren. Historische Bezeichnungen und Zugehörigkeiten erst nach Klärung des Bezugsjahrs. Kartenbilder im Spielstil anhand der verbindlichen Küstengeometrie erstellen; beliebige vom Bildgenerator veränderte Küsten sind nicht zulässig.

Automatische Hindernisumgehung ist ausschließlich Backlog (Atlas Issue #1). Reisezeiten und fahrende Schiffe gehören nicht in diese Lieferung.

## Quellen und Nutzung
Made with Natural Earth. Datensätze Land (1:10 Mio.) und Minor Islands, heruntergeladen am 19.12.2026. Natural Earth erklärt die Daten als Public Domain, einschließlich kommerzieller Nutzung und Bearbeitung.

https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-land/
https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-minor-islands/
https://www.naturalearthdata.com/about/terms-of-use/
