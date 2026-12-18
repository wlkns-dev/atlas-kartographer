# 3. Bibliothek einbinden

Die Bibliothek `atlas-kartographer` ist die Grundlage für alles andere: Editor, Kommandozeile und MCP-Server benutzen dieselbe API. Sie läuft im Browser und in Node, ohne Abhängigkeiten, ohne Netzwerk und ohne eigene Zeit- oder Zufallsquelle (beides wird übergeben, deshalb sind Ergebnisse reproduzierbar).

Die vollständige API steht in [API.md](../../API.md). Hier die wichtigsten Wege.

## Im Browser (eine Datei, ohne Build-Werkzeug)

`atlas.iife.min.js` definiert das globale `Atlas`, den Renderer unter `Atlas.renderer`. Diese Seite zeigt die Seekarte aus dem Karibik-Beispiel, hebt einen Ort hervor und reagiert auf Klicks (Datei [`beispiele/karte.html`](beispiele/karte.html), läuft im Browsertest mit; `BUNDLE` steht für den Inhalt der Bundle-Datei):

<!-- prettier-ignore -->
```html
<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <title>Meine Karte</title>
    <style>
      #karte {
        width: 100%;
        height: 600px;
      }
    </style>
    <script src="atlas.iife.min.js"></script>
  </head>
  <body>
    <div id="karte"></div>
    <!-- Kartendaten: Inhalt von karibik.bundle.json (so bleibt die Seite offline per file:// lauffähig) -->
    <script type="application/json" id="kartendaten">
      BUNDLE
    </script>
    <script>
      const read = Atlas.readBundle(document.getElementById("kartendaten").textContent);
      const atlas = Atlas.createAtlas({ random: Atlas.createSeededRandom("meine-karte") });
      atlas.loadProject(read.state.project, read.state.maps);

      const view = Atlas.renderer.createMapView(document.getElementById("karte"), atlas.state(), {
        map: "karibik",
        assets: (path) => read.assets[path], // eingebettete Bilder
      });
      Atlas.renderer.connectAtlas(view, atlas); // Ansicht folgt jeder Änderung am Atlas

      const karte = atlas.map("karibik");
      karte.objects.setState("ort_port_royal", "current");

      // Klick, Tap, Enter oder Leertaste auf ein Objekt
      view.on("activate", (e) => {
        const o = karte.objects.get(e.id);
        document.title = o.name;
      });
    </script>
  </body>
</html>
```

Für ein Spiel lohnt eine dünne Schicht zwischen Spiel und Atlas, ein **Adapter**. Eine fertige Vorlage mit Reiseplanung, Missionsmarkern, Stadtansicht und Spielstand liegt in [`examples/integration`](../../examples/integration/README.md).

## In Node oder mit einem Bundler (ESM)

```js
import { createAtlas, readBundle } from "atlas-kartographer";
import { buildScene, createMapView } from "atlas-kartographer/renderer";
```

Der Schnellstart lädt Kartendaten, fragt ab, platziert zufällig, ändert den Laufzeitzustand und die Kartendefinition (Datei [`beispiele/schnellstart.mjs`](beispiele/schnellstart.mjs), läuft in den Tests mit):

<!-- prettier-ignore -->
```js
// Schnellstart: Karten laden, abfragen, zufällig platzieren, ändern, speichern.
// Läuft in Node und im Browser (dort ohne import, über das globale `Atlas`).
import { readFileSync } from "node:fs";
import { applyOperations, createAtlas, createSeededRandom, readBundle } from "atlas-kartographer";

export function schnellstart(bundlePath) {
  // 1. Kartendaten lesen (Bundle = Projekt, Karten und eingebettete Bilder in einer Datei).
  const read = readBundle(readFileSync(bundlePath, "utf8"));
  if (!read.ok) throw new Error(read.diagnostics[0].message);

  // 2. Atlas-Instanz mit eigener Zufallsquelle (gleicher Startwert → gleiche Ergebnisse).
  const atlas = createAtlas({ random: createSeededRandom("schnellstart") });
  atlas.loadProject(read.state.project, read.state.maps);
  const karte = atlas.map("karibik");

  // 3. Abfragen: alle Häfen im Umkreis von 25 Einheiten um Port Royal, nach Abstand sortiert.
  const portRoyal = karte.objects.get("ort_port_royal");
  const naheHaefen = karte.objects
    .query({
      types: ["port"],
      within: { circle: { center: portRoyal.geometry.coordinates, radius: 25 } },
      sort: "distance",
    })
    .map((o) => o.id);

  // 4. Zufällige Position auf See, mindestens 4 Einheiten von jedem Hafen entfernt.
  const platz = karte.positions.random({
    notInAreaTypes: ["land", "reef"],
    minDistanceToObjects: { distance: 4, types: ["port"] },
  });

  // 5. Laufzeit: dynamisches Objekt und Zustand (gehören zum Spielstand, nicht zur Karte).
  karte.objects.create({
    id: "schatz",
    type: "mission",
    name: "Schatz",
    geometry: { type: "Point", coordinates: platz.position },
  });
  karte.objects.setState("ort_port_royal", "current");
  const spielstand = atlas.runtime.snapshot();

  // 6. Kartendefinition ändern: nur über Operationen (mit Umkehrung für Undo).
  const result = applyOperations(read.state, [
    { op: "object.update", map: "karibik", id: "ort_tortuga", set: { label: "Tortuga (Piratennest)" } },
  ]);

  return { naheHaefen, platz: platz.position, spielstand, undo: result.ok ? result.inverse : null };
}
```

## Die wichtigsten Teile

| Aufgabe | API |
|---|---|
| Daten lesen und prüfen | `readBundle`, `readDocument`, `validateProject` |
| Atlas-Instanz | `createAtlas({ random, logger })`, `loadProject`, `loadBundle`, `map(id)` |
| Objekte | `map.objects.get / list / query / create / upsert / update / move / remove / setState / setVisible` |
| Gebiete | `map.areas.list / get / at(punkt) / contains` |
| Platzierung | `map.positions.validate / random / randomMany` mit Bedingungen |
| Koordinaten | `map.coords.imageToWorld / worldToImage / pixelToWorld / worldToPixel` |
| Laufzeit und Spielstand | `atlas.runtime.snapshot / restore / clear / expire`, Ereignisse mit `atlas.on` |
| Kartendefinition ändern | `applyOperations(state, ops)` → neuer Zustand, Änderungen, Umkehrung, Revision |
| Zeichnen | `buildScene` (SVG-Text, auch ohne Browser), `createMapView` (interaktiv), `connectAtlas` |
| Zufall | `createSeededRandom(startwert)` oder eine eigene Quelle mit `next()` → `[0, 1)` |

## Zwei Arten von Daten

- **Definition** (die Karte selbst): ändert sich nur über Operationen. Editor, Kommandozeile und MCP schreiben sie in Dateien.
- **Laufzeit** (was im Spiel passiert): dynamische Objekte wie Missionsmarker oder Schiffe, Zustände wie „aktueller Ort“, ausgeblendete Objekte. Sie gehören in den Spielstand (`snapshot`/`restore`) und verändern die Karte nicht.

Ereignisse der interaktiven Karte: `hover`, `focus`, `select`, `activate` (Klick, Tap, Enter, Leertaste) mit der Objekt-ID, `camera` beim Zoomen und Verschieben.

## Häufige Fragen

- **Wie groß darf eine Karte sein?** Beliebig: Koordinaten sind Gleitkommazahlen, `bounds` legt nur den Startausschnitt und die Standardfläche für Platzierungen fest.
- **Wie passe ich das Aussehen an?** Über Stile im Projekt (je Typ und Zustand) und ein Theme (`Atlas.renderer.createTheme`).
- **Warum liefert `positions.random` kein Ergebnis?** Die Bedingungen schließen alles aus. Das Ergebnis nennt in `rejectedBy`, welche Bedingung wie oft abgelehnt hat.
- **Wie bekomme ich Bilder ins Bundle?** `atlas export --format bundle --embed-assets` bettet sie als Data-URI ein. `readBundle` liefert sie in `assets`.
