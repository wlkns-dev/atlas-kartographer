# Integrationsvertrag Gold & Gischt (Entwurf)

Status: **freigegeben am 2026-12-17**. Grundlage: `GOLD-GISCHT-ANALYSE.md`.

## 1. Verantwortlichkeiten

| Atlas liefert | Gold & Gischt (Adapter, im Spiel-Repo) liefert |
|---|---|
| `atlas.iife.min.js` (versioniert, mit SHA-256) | Einbettung in `build.py` |
| Kartendaten-Bundle `karibik.bundle.json` mit Seekarte und Stadtkarten | Abbildung `ort_*` → Atlas-Objekte, Pflege der Spiel-IDs in `metadata.gameId` |
| Renderer, Kamera, Ereignisse | Reaktion auf Ereignisse (Reise planen, Gebäude öffnen) |
| Laufzeit-Overlay mit `snapshot`/`restore` | Speichern des Snapshots im eigenen Spielstand (Format 18+) |
| Zufallspositionen mit injizierter Quelle | Übergabe der PCG32-Quelle, Entscheidung über Inhalt und Dauer |
| Stilschnittstelle | Spielstil (Farben, Schriften, Icons) |
| Editor, CLI, MCP zum Bearbeiten der Karten | – |

**Atlas berechnet weder Reisetage noch Kosten oder Risiken, und Atlas legt keine Erreichbarkeit fest.** `routeDays` bleibt im Spiel.

## 2. Einbindung (Build)

```python
# build.py (Gold & Gischt) – Skizze, keine Änderung durch Atlas
parts = ['vendor/atlas.iife.min', 'objekte', 'welt', 'ui', ...]
code = code.replace('ATLASDATEN', P('../daten/karibik.bundle.json').read_text())
```

- Die Atlas-Datei wird in das Spiel-Repo **kopiert** (vendored). Sie wird nicht über npm geladen.
- Kartenbilder kommen als Data-URI ins Bundle (`atlas export --format bundle --embed-assets`). Budget: Seekarte ≤ 1,5 MB als WebP. PNG wird für die Einbettung nicht empfohlen.
- Es gibt keine Netzwerk- oder Dateizugriffe zur Laufzeit. Die Datei funktioniert per `file://`.

## 3. Datenabbildung

### Weltkarte `karibik`
- `bounds`: `0,0,100,100`. **Die Spielkoordinaten `x, y` werden unverändert übernommen**, sodass `routeDays` unverändert bleibt.
- Region `karibik-main`: Hintergrund `seekarte.webp`, Platzierung `rect 0,0,100,100` (entspricht dem heutigen gestreckten SVG). Eine Feinjustierung über Passpunkte ist möglich, ohne Orte zu verschieben.
- Objekttypen (im Kartenprojekt definiert, nicht in Atlas): `port` (Point), `inland-town` (Point), `route` (LineString), `mission` (Point), `ship` (Point).
- Objekt-ID = Spiel-ID (`ort_port_royal`). `metadata.slot` behält den Slot als Brücke zu den älteren Regeln.
- Gebiete: `land` (Polygone aus dem heutigen Landpfad als Startpunkt), `water` (Karte minus Land, bzw. es wird nur `land` gepflegt und Platzierungen nutzen „nicht in `land`“).

### Stadtkarten `stadt-<ort>`
- Eigener Raum `0,0,1200,360` (entspricht der Szene). Hintergrund ist zunächst das gerenderte Szenen-SVG des Spiels als Asset bzw. später das Panorama (`port-royal.webp`).
- Gebäude: Punktobjekte (Typ = Gebäudetyp, z. B. `taverne`), ID = Gebäude-ID (`tav_0001`). Die sechs heutigen Prozent-Slots dienen als Startposition (`x = left% · 12`, `y = top% · 3,6`).
- Verknüpfung: Ort auf der Weltkarte → `links: [{ rel: "detail", map: "stadt-port-royal" }]`.

## 4. Laufzeit-API, die das Spiel nutzt

```js
const atlas = Atlas.createAtlas({ random: pcgAdapter, logger: null });
atlas.loadBundle(ATLASDATEN);
const view = Atlas.renderer.createMapView(el, atlas, { map: 'karibik', style: ggStyle });

// aktueller Ort
atlas.map('karibik').objects.setState(placeId(s.p), 'current');
// geplante Reise (heute: Polyline) – dynamisch, wird bei jeder Planänderung ersetzt
atlas.map('karibik').objects.upsert({ id: 'plan', type: 'route',
  geometry: { type: 'LineString', coordinates: [s.p, ...s.plan].map(i => xy(i)) } });
// Missionsmarker an zufälliger Stelle auf See
const pos = atlas.map('karibik').positions.random({ notInAreaTypes: ['land'],
  minDistanceToObjects: { distance: 4, types: ['port'] } });
// Ereignis → Spielaktion
view.on('activate', e => { if (e.object.type === 'port') planTrip(e.object.metadata.slot); });
// Spielstand
s.atlas = atlas.runtime.snapshot();   // laden: atlas.runtime.restore(s.atlas)
```

Ereignisnamen: `hover`, `focus`, `select` (Auswahl ändert sich), `activate` (Klick, Tap, Enter/Leertaste), `camera` (Zoom oder Verschiebung). Jedes Ereignis trägt das Objekt (zusammengeführte Sicht), Welt- und Bildschirmposition und das Originalereignis.

## 5. Kompatibilitätszusagen

- Bis 1.0: Breaking Changes nur in Minor-Versionen, mit Eintrag im CHANGELOG und Migrationshinweis.
- Ab 1.0: SemVer. Das Format `RuntimeState` bleibt innerhalb einer Major-Version lesbar.
- Ältere Spielstände ohne `s.atlas` sind gültig. Das Overlay ist dann leer.

## 6. Abnahme (v0.7 / v0.8)

1. `Erbe.html` mit eingebetteter Seekarte funktioniert offline per `file://`. Netzwerkanfragen: 0.
2. Alle zwölf Orte sind klickbar und lösen die heutige Reiseplanung aus. Der aktuelle Ort ist hervorgehoben.
3. Die geplante Route erscheint als Linie, Zoom und Verschieben funktionieren mit Maus, Touch und Tastatur.
4. Ein Missionsmarker liegt nie auf Land. Bei gleichem Seed erscheint er an derselben Stelle.
5. Speichern und Laden stellt Marker und Zustände wieder her.
6. Die Stadtansicht von Port Royal zeigt klickbare Gebäude, die die Gebäude-ID liefern.
7. Ein neues Regionsbild (Erweiterung) wird ergänzt, ohne dass sich eine Ortskoordinate ändert.

## 7. Offene Punkte für das Spiel-Team

- Referenzbilder liefern (`references/README.md`).
- Der Einbau in Gold & Gischt (Adapter) geschieht im Spiel-Repo und nicht in diesem Auftrag. Wer führt ihn durch?
- Godot-Übergang (D09): siehe OD-01 in `docs/RISIKEN-UND-ENTSCHEIDUNGEN.md`.
