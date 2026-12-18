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
