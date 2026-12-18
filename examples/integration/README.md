# Integrationsbeispiel Gold & Gischt (Vorlage für den Adapter)

Dieses Beispiel zeigt, wie ein Spiel Atlas einbindet. Es ist die Vorlage für den Adapter, den das Spiel-Team in Gold & Gischt baut (OD-05). Grundlage ist der Integrationsvertrag (`docs/integration/INTEGRATIONSVERTRAG.md`). Am Spiel-Repository ändert Atlas nichts.

| Datei | Inhalt |
|---|---|
| `adapter.js` | Der Adapter `createGameMap(...)`: die einzige Stelle, an der das Spiel Atlas berührt. Zum Übernehmen und Anpassen |
| `index.html` | Lauffähige Seite mit einem kleinen Platzhalter-Spiel, das den Adapter benutzt (erzeugt, nicht von Hand bearbeiten) |
| `../karibik/exports/karibik.bundle.json` | Die Kartendaten: Seekarte, Stadtansicht Port Royal, eingebettete Bilder |

## Ausprobieren

```bash
npm run build
```

Danach `examples/integration/index.html` im Browser öffnen, per `file://`, ohne Server. Eine Fassung, in der alles eingebettet ist (Bibliothek, Adapter, Kartendaten), liegt nach dem Build unter `packages/atlas/dist/demo/karibik-integration.html`. So sieht die Datei aus, die im Spiel entsteht.

Auf der Seite: Klick auf einen Ort plant einen Stopp, „Reise antreten“ wechselt den aktuellen Ort, „Missionsmarker setzen“ platziert einen Marker auf See, „Stadt betreten“ öffnet Port Royal (Klick auf ein Gebäude meldet die Gebäude-ID), „Speichern“/„Laden“ sichern den Kartenzustand im Spielstand.

## Einbau in das Spiel (Schritte für das Spiel-Team)

1. **Dateien übernehmen** (vendoring, kein npm):
   - `packages/atlas/dist/atlas.iife.min.js` aus einem Atlas-Release (Prüfsumme in `dist/manifest.json`)
   - `examples/karibik/exports/karibik.bundle.json`
   - `examples/integration/adapter.js`
2. **Build** (`build.py`): Bibliothek und Adapter vor den Spielmodulen einfügen, das Bundle als Text an der Stelle `ATLASDATEN` einsetzen. Alles bleibt eine Datei, ohne Netzwerkzugriff.
3. **Adapter anlegen**, wo heute `chart()` die Seekarte zeichnet:

   ```js
   const karte = createGameMap({
     element: document.querySelector(".map"),
     bundle: ATLASDATEN,
     random: { next: () => pcg.float() },           // Zufallsquelle des Spiels, Werte in [0, 1)
     onPlace: (slot) => { s.plan.push(slot); render(); },
     onBuilding: (gebaeudeId) => openHouse(gebaeudeId),
   });
   ```

4. **Spielzustand an die Karte geben**, nach jeder Änderung (z. B. in `render()`):

| Im Spiel heute | Aufruf im Adapter |
|---|---|
| aktueller Ort `s.p` (Hervorhebung ⚓) | `karte.setCurrent(s.p)` |
| geplante Reise `s.plan` (gestrichelte Linie) | `karte.setPlan(s.plan)` |
| Ortsbutton anklicken | `onPlace(slot, objekt)` |
| Stadtansicht `town()` mit sechs festen Plätzen | `karte.openTown(s.p)`, zurück mit `karte.openWorld()` |
| Gebäudebutton anklicken | `onBuilding(gebaeudeId, objekt)` |
| Missionsort (neu) | `karte.placeMission(id, name)` → Position oder `null`; `karte.removeMission(id)` |
| Spielstand speichern/laden | `s.atlas = karte.snapshot()` / `karte.restore(s.atlas)` |

5. **Darstellung anpassen**: Farben, Marker und Beschriftungen stehen als Stile in den Kartendaten (`atlas.project.json` → `styles`), änderbar im Editor, per CLI oder MCP. Spielweite Vorgaben (Schrift, Hintergrund) gehen über `theme` (`Atlas.renderer.createTheme`).

## Was beim Spiel bleibt

Reisedauer (`routeDays`), Kosten, Risiken, Erreichbarkeit, Inhalt und Dauer von Missionen. Atlas zeichnet, platziert und merkt sich den Kartenzustand. Die Seite enthält dafür nur Platzhalter.

## Hinweise

- **Objekt-IDs sind die Spiel-IDs** (`ort_port_royal`, `tav_0001`). Der Slot eines Ortes steht in `metadata.slot`, die Gebäude-ID in `metadata.gameId`.
- **Geplante Reise:** Der Adapter verbindet die Orte mit geraden Linien, wie das Spiel heute. Soll die Linie um Inseln herumführen, gibt das Spiel Wegpunkte mit (`setPlan` um Zwischenpunkte erweitern).
- **Ältere Spielstände** ohne `s.atlas` sind gültig: `karte.restore(undefined)` leert den Kartenzustand.
- **Zufall:** Gleicher Zustand der Zufallsquelle ergibt dieselbe Missionsposition. Der Adapter verbraucht Zufallszahlen nur in `placeMission`.
- **Fehler in den Kartendaten** wirft `createGameMap` als Ausnahme mit Meldung. Prüfen lassen sich die Daten vorher mit `atlas validate --strict`.
- Ein Browsertest prüft diese Seite in Chromium: Orte anklicken, Mission nie an Land und gleich bei gleichem Startwert, Speichern und Laden, Stadtansicht mit Gebäude-ID, keine Netzwerkanfragen.
