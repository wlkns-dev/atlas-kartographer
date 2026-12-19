# Lokale CLI-Übergabe – Gold & Gischt / Atlas

Stand: 19.12.2026. Ziel: lokal im Repository weiterarbeiten; in dieser Übergabe keine weitere Spielintegration implementieren.

## Einstieg

Zuerst `AGENTS.md`, `STATE.md`, `ARCHITECTURE.md` und dieses Dokument lesen. Auf dem aktuellen `develop` beginnen; Änderungen über einen neuen `feature/atlas-030-<kurz>`-Branch. Conventional Commits verwenden, vorhandene Arbeit erhalten.

Entwicklungsumgebung: Node 24 LTS empfohlen, alternativ Node 22 ab 22.12. Die installierte Vitest-Version unterstützt Node 20 nicht mehr. `npm ci` installiert die Abhängigkeiten; `npx playwright install chromium` installiert den Testbrowser. `npm run ci` prüft Format, Lint, Typen, Schemas, Tests mit Coverage, Build und Smoke-Tests. `npm run karibik:build` baut zusätzlich die geografischen Kartendateien neu.

## Vorhanden

- Gesamte Karibik: 100°W–55°W / 5°N–33°N einschließlich Golf von Mexiko, Bahamas, Großen und Kleinen Antillen sowie angrenzenden Küsten.
- `references/karibik-geografie-v0.1/`: WGS84-Quellen mit 1.061 Landpolygonen, Quellenmanifest, Vorschau und ursprünglichen Plausibilitätskontrollen.
- `examples/karibik-geografisch/`: separates Atlas-Projekt, validiertes Bundle und aktuelle Offline-Datei `GG-Karibik-Offline-v0.3.html`. Herunterladen und im Browser öffnen; kein Server nötig. v0.2 bleibt als Vergleich erhalten.
- Zoom/Pan, sechs Regionssprünge, Gradnetz, Suche, 22 ungefähre Inselreferenzen und getrennt schaltbare fiktive Spielorte.
- Cala Azul (`ort_cala_azul`): an Kubas Südküste. Nebelschlucht (`ort_nebelschlucht`): auf Dominica. Regionen vom Projektinhaber bestätigt; genaue Küstenpunkte illustrative Spielplatzierungen. Bestehende Landgeometrie unverändert. Namen, Beschreibungen, Einwohnerzahlen, Slots und alte Koordinaten stammen aus `gold-gischt/daten/welt18.json`.
- Der Regionssprung „Inseln über dem Winde“ umfasst den östlichen Inselbogen. Dominica ist suchbar. Rechteckige Regionsausschnitte sind keine taxonomischen Grenzen.

Import und Vorlagen liegen unter `scripts/lib/karibik-geography.mjs`, `karibik-fictional-places.mjs`, `karibik-geography-demo.mjs`; Einstieg ist `scripts/build-karibik-geography.mjs`. Generierte JSON-Dateien und HTML nicht von Hand bearbeiten. Änderungen an Kartendefinitionen laufen über die öffentlichen Atlas-Operationen.

Die Darstellung verwendet EPSG:3395 mit Ursprung 100°W/33°N und projizierten Kilometern, y nach Süden. Echte Entfernungen müssen aus WGS84 geodätisch berechnet werden. Der Produktionsimport rundet nicht. Der Testvergleich zwischen Node-Versionen erlaubt für Zahlen höchstens 1e-8 projizierte km, weil V8/libm in letzten Stellen abweicht. IDs, Texte und Struktur werden unverändert strikt geprüft.

## Nächster Auftrag im Atlas-Repository

Die übrigen zehn realen Spielorte aus `daten/welt18.json` geografisch verorten und mit ihren stabilen Spiel-IDs in dasselbe Kartenprojekt aufnehmen. Quellen und Genauigkeit dokumentieren. Spanish Town als Binnenort mit Verbindung über Port Royal behandeln. Küsten, bereits bestätigte fiktive Platzierungen und bestehende IDs erhalten. Historisches Bezugsjahr vor historischen Detailbehauptungen klären.

Abnahme: alle zwölf Spielorte suchbar und anklickbar, aktuelle Ortsdaten vollständig, Quellen nachvollziehbar, strikte Atlas-Validierung ohne Befunde, aktualisierte Offline-Vorschau, sinnvolle Tests und erfolgreicher CI-Lauf.

## Anschließende Integration im Spiel – separat beauftragen

Das Spiel-Repository ist aus diesem Atlas-Auftrag ausschließlich lesbar. Keine automatische Änderung dort.

Geprüfte Anschlussstellen im aktiven Build:

| Datei im Spiel | Aufgabe |
|---|---|
| `spiel/build.py` | Atlas-Browserbibliothek und Kartenbundle in `prototyp/Erbe.html` einbetten |
| `spiel/ui.js`, `chart()` / `mapView()` | bisherige Seekarte durch Atlas-Ansicht ersetzen |
| neuer Kartenadapter | Orts-ID ↔ Spielslot verbinden; Klick ergänzt Reiseplan; aktuellen Ort und Stopps darstellen; Lifecycle beim UI-Neuaufbau sauber behandeln |
| `spiel/welt.js`, `routeDays()` | bisherige Zeiten hängen an schematischen x/y; neue Geokoordinaten zunächst getrennt halten, keine unbeabsichtigte Änderung der Regeln |

Die Datei `spiel/karten.js` enthält Ereigniskarten, nicht die Seekarte. Die Ein-Datei-Auslieferung, bestehende Orts-IDs und Speicher-/Ladefunktionen erhalten. Das vorhandene Integrationsbeispiel und der Integrationsvertrag dienen als technische Vorlage; dessen frühere unveränderte 0–100-Kartenpositionen gelten nicht für das neue geografische Kartenprojekt und müssen vor Einbau ausdrücklich angepasst werden.

## Offen / Backlog

- Issue #2: reale Orte, geografische Distanzmessung, Reiseplanung, historischer Stand und finales Karten-Artwork.
- Issue #1: optionale spielneutrale Wegfindung um konfigurierbare Hindernisse; nur Backlog, nicht implementieren.
- Fahrende Schiffe kommen später. Reisezeiten, Risiken, Wirtschaft und Kampf gehören ins Spiel.
- Kein Release und kein Merge nach `main` aus diesem Auftrag.
