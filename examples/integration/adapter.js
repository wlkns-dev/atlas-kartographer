/*
 * Atlas-Adapter für Gold & Gischt – Vorlage (ATLAS-023)
 *
 * Verbindet das Spiel mit Atlas nach docs/integration/INTEGRATIONSVERTRAG.md.
 * Das Spiel-Team übernimmt diese Datei und passt sie an (OD-05). Sie braucht
 * nur das globale `Atlas` (atlas.iife.min.js) und funktioniert ohne Module,
 * Netzwerk oder Server, also auch per file:// und als Teil einer
 * zusammengefügten Spieldatei (build.py).
 *
 * Atlas zeichnet, platziert und merkt sich den Kartenzustand. Das Spiel
 * entscheidet alles andere: Reisedauer, Kosten, Erreichbarkeit, Missionen.
 */
/* global Atlas */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- global function, called by the game
function createGameMap(options) {
  "use strict";
  var WORLD = options.world || "karibik";
  // Missionsmarker liegen nie an Land oder auf Riffen und halten Abstand zu Häfen.
  var MISSION_CONSTRAINTS = options.missionConstraints || {
    bounds: { x: 5, y: 5, width: 90, height: 90 },
    notInAreaTypes: ["land", "reef"],
    minDistanceToObjects: { distance: 4, types: ["port"] },
  };

  var read = Atlas.readBundle(options.bundle);
  if (!read.ok) throw new Error("Kartendaten ungültig: " + read.diagnostics[0].message);
  // Die Zufallsquelle des Spiels (z. B. PCG32) – sie muss nur next() → [0, 1) liefern.
  var atlas = Atlas.createAtlas({ random: options.random, logger: null });
  var problems = atlas.loadProject(read.state.project, read.state.maps).filter(function (d) {
    return d.severity === "error";
  });
  if (problems.length) throw new Error("Kartendaten ungültig: " + problems[0].message);

  var mapId = WORLD;
  var view = Atlas.renderer.createMapView(options.element, atlas.state(), {
    map: WORLD,
    assets: function (path) {
      return read.assets[path];
    },
  });
  // Jede Änderung am Atlas (Zustand, Route, Marker, Laden) erscheint sofort in der Ansicht.
  var disconnect = Atlas.renderer.connectAtlas(view, atlas);
  var world = atlas.map(WORLD);

  // Spiel-Slot (0–11) ↔ Atlas-Objekt. Die Objekt-ID ist die Spiel-ID (ort_*).
  var bySlot = {};
  world.objects.list().forEach(function (o) {
    if (o.metadata && typeof o.metadata.slot === "number") bySlot[o.metadata.slot] = o;
  });
  var place = function (slot) {
    var o = bySlot[slot];
    if (!o) throw new Error("Unbekannter Ort-Slot: " + slot);
    return o;
  };
  var currentId = function () {
    var hit = world.objects.list().filter(function (o) {
      return o.state === "current";
    })[0];
    return hit ? hit.id : null;
  };

  // Klick, Tap, Enter oder Leertaste auf ein Objekt → Spielaktion.
  view.on("activate", function (e) {
    var o = atlas.map(mapId).objects.get(e.id);
    if (!o || !o.metadata) return;
    if (mapId === WORLD && typeof o.metadata.slot === "number") {
      if (options.onPlace) options.onPlace(o.metadata.slot, o);
    } else if (mapId !== WORLD && o.metadata.gameId) {
      if (options.onBuilding) options.onBuilding(o.metadata.gameId, o);
    }
  });

  var api = {
    atlas: atlas,
    view: view,

    /** Aktueller Ort (heute `s.p`) wird hervorgehoben. */
    setCurrent: function (slot) {
      var before = currentId();
      if (before) world.objects.setState(before, null);
      world.objects.setState(place(slot).id, "current");
    },

    /** Geplante Reise (heute `s.plan`): Linie vom aktuellen Ort über alle Stopps. Leere Liste entfernt sie. */
    setPlan: function (slots) {
      var from = currentId();
      if (!slots.length || !from) {
        if (world.objects.get("plan")) world.objects.remove("plan");
        return;
      }
      var points = [world.objects.get(from).geometry.coordinates].concat(
        slots.map(function (s) {
          return place(s).geometry.coordinates;
        }),
      );
      world.objects.upsert({
        id: "plan",
        type: "route",
        name: "Geplante Reise",
        geometry: { type: "LineString", coordinates: points },
        interactive: false,
      });
    },

    /** Missionsmarker an zufälliger Stelle auf See. Gleicher Zufallszustand → gleiche Stelle. */
    placeMission: function (id, name) {
      var r = world.positions.random(MISSION_CONSTRAINTS);
      if (!r.ok) return null;
      world.objects.upsert({
        id: id,
        type: "mission",
        name: name || id,
        geometry: { type: "Point", coordinates: r.position },
      });
      return r.position;
    },
    removeMission: function (id) {
      if (world.objects.get(id)) world.objects.remove(id);
    },

    /** Stadtansicht eines Ortes öffnen (Verknüpfung `detail`). Gibt die Karten-ID zurück oder null. */
    openTown: function (slot) {
      var link = (place(slot).links || []).filter(function (l) {
        return l.rel === "detail" && l.map;
      })[0];
      if (!link) return null;
      mapId = link.map;
      view.setMap(mapId);
      return mapId;
    },
    openWorld: function () {
      mapId = WORLD;
      view.setMap(WORLD);
    },
    currentMap: function () {
      return mapId;
    },

    /** Kartenzustand für den Spielstand (`s.atlas`). Enthält Zustände, Route und Marker. */
    snapshot: function () {
      return atlas.runtime.snapshot();
    },
    /** Spielstand laden. Ohne `s.atlas` (ältere Spielstände) bleibt die Karte leer. */
    restore: function (state) {
      if (!state) {
        atlas.runtime.clear();
        return [];
      }
      return atlas.runtime.restore(state);
    },

    destroy: function () {
      disconnect();
      view.destroy();
    },
  };
  return api;
}
