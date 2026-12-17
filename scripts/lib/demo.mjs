/**
 * @module scripts/lib/demo
 * Offline demo page for the neutral example. Works via file:// without a
 * server: the bundle JSON is embedded, the library is either referenced
 * (`{ src }`, committed demo) or inlined (`{ inline }`, dist demo). Uses only
 * the public `Atlas` global.
 * @since 0.1.0
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const exampleDir = fileURLToPath(new URL("../../examples/neutral-archipelago/", import.meta.url));

export const readExampleBundle = () => readFileSync(exampleDir + "exports/neutral-archipelago.bundle.json", "utf8");

/** JSON safe inside a <script> element ("<" only occurs inside strings). */
const scriptSafeJson = (json) => JSON.stringify(JSON.parse(json)).replace(/</g, "\\u003c");

/**
 * @param {{ atlas: { src: string } | { inline: string }, bundle: string }} o
 */
export function renderDemo(o) {
  if ("inline" in o.atlas && /<\/script/i.test(o.atlas.inline)) throw new Error("library contains </script");
  const lib = "src" in o.atlas ? `<script src="${o.atlas.src}"></script>` : `<script>\n${o.atlas.inline}\n</script>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Atlas – Neutral Archipelago demo</title>
<style>
  html, body { margin: 0; height: 100%; font: 14px/1.4 system-ui, sans-serif; color: #1a202c; background: #f4f6f8; }
  body { display: grid; grid-template-rows: auto 1fr; }
  header { padding: 8px 16px; background: #1d3557; color: #fff; display: flex; gap: 16px; align-items: baseline; }
  header h1 { font-size: 16px; margin: 0; }
  header small { opacity: .8; }
  main { display: grid; grid-template-columns: 1fr 300px; min-height: 0; }
  #map { min-height: 300px; }
  #map:focus-within { box-shadow: inset 0 0 0 2px #e0a526; }
  aside { padding: 12px; border-left: 1px solid #d0d7de; overflow: auto; background: #fff; }
  aside h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .04em; margin: 16px 0 6px; color: #4a5568; }
  button { font: inherit; margin: 0 4px 4px 0; padding: 4px 8px; }
  dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; }
  dt { color: #4a5568; }
  dd { margin: 0; }
  #log { font: 12px/1.5 ui-monospace, monospace; margin: 0; padding: 0; list-style: none; }
  #error { color: #9b1c1c; white-space: pre-wrap; }
  @media (max-width: 720px) { main { grid-template-columns: 1fr; grid-template-rows: 1fr auto; } aside { border-left: 0; } }
</style>
${lib}
</head>
<body>
<header><h1>Atlas – Neutral Archipelago</h1><small id="version"></small><small id="selftest"></small></header>
<main>
  <div id="map" aria-describedby="help"></div>
  <aside>
    <p id="help">Drag or use arrow keys to pan, wheel or +/− to zoom, click or Tab + Enter to select. 0 resets the view.</p>
    <div id="error"></div>
    <h2>Selection</h2>
    <div id="selection">Nothing selected.</div>
    <h2>Map</h2>
    <div>
      <button id="back" hidden>← Back to archipelago</button>
      <button id="fit">Fit map</button>
      <button id="zoom-in" aria-label="Zoom in">+</button>
      <button id="zoom-out" aria-label="Zoom out">−</button>
    </div>
    <div>
      <label><input type="checkbox" id="grid"> Grid</label>
      <label><input type="checkbox" id="ids"> IDs</label>
      <label><input type="checkbox" id="areas" checked> Areas</label>
    </div>
    <h2>Operations</h2>
    <div>
      <button id="add">Add random waypoint at sea</button>
      <button id="undo" disabled>Undo</button>
    </div>
    <h2>Events</h2>
    <ul id="log"></ul>
  </aside>
</main>
<script type="application/json" id="atlas-bundle">${scriptSafeJson(o.bundle)}</script>
<script>
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var text = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  try {
    if (typeof Atlas === "undefined") throw new Error("Atlas library not loaded. Run \\"npm run build\\" first (it creates packages/atlas/dist).");
    $("version").textContent = "v" + Atlas.ATLAS_VERSION;
    var report = Atlas.selfTest();
    $("selftest").textContent = report.ok ? "self-test ok (" + report.checks.length + " checks)" : "self-test FAILED";

    var read = Atlas.readBundle($("atlas-bundle").textContent);
    if (!read.ok) throw new Error("Bundle invalid: " + read.diagnostics.map(function (d) { return d.message; }).join("; "));
    var state = read.state;
    var assets = function (p) { return read.assets[p]; };
    var random = Atlas.createSeededRandom("demo");
    var undoStack = [];
    var sceneOptions = { showAreas: true };

    var view = Atlas.renderer.createMapView($("map"), state, { map: "archipelago", assets: assets });
    view.setObjectStates("northhaven", ["current"]);
    window.atlasDemo = { view: view, getState: function () { return state; } };

    var log = function (type, payload) {
      var li = document.createElement("li");
      li.textContent = type + " " + JSON.stringify(payload);
      $("log").prepend(li);
      while ($("log").children.length > 8) $("log").lastChild.remove();
    };
    var currentMap = function () {
      return state.maps.filter(function (m) { return m.id === mapId; })[0];
    };
    var mapId = "archipelago";

    var showSelection = function (id) {
      var o = id && currentMap().objects.filter(function (x) { return x.id === id; })[0];
      if (!o) { $("selection").textContent = "Nothing selected."; return; }
      var rows = [["Name", o.name], ["ID", o.id], ["Type", o.type], ["Geometry", o.geometry.type]];
      Object.keys(o.metadata || {}).forEach(function (k) { rows.push([k, JSON.stringify(o.metadata[k])]); });
      var html = "<dl>" + rows.map(function (r) { return "<dt>" + text(r[0]) + "</dt><dd>" + text(r[1]) + "</dd>"; }).join("") + "</dl>";
      (o.links || []).forEach(function (l) {
        if (l.rel === "detail" && l.map) html += '<p><button data-open="' + text(l.map) + '">Open ' + text(l.map) + "</button></p>";
      });
      $("selection").innerHTML = html;
    };
    $("selection").addEventListener("click", function (e) {
      var target = e.target.closest("[data-open]");
      if (!target) return;
      mapId = target.getAttribute("data-open");
      view.setMap(mapId);
      $("back").hidden = false;
    });
    $("back").addEventListener("click", function () {
      mapId = "archipelago";
      view.setMap(mapId);
      view.setObjectStates("northhaven", ["current"]);
      $("back").hidden = true;
    });

    ["hover", "focus", "select", "activate", "camera"].forEach(function (ev) {
      view.on(ev, function (e) {
        if (ev === "camera") log(ev, { zoom: Math.round(e.camera.zoom * 100) / 100 });
        else log(ev, e);
        if (ev === "select") showSelection(e.id);
      });
    });

    $("fit").addEventListener("click", function () { view.fit("map"); });
    $("zoom-in").addEventListener("click", function () { view.zoomTo(view.getCamera().zoom * 1.25); });
    $("zoom-out").addEventListener("click", function () { view.zoomTo(view.getCamera().zoom * 0.8); });
    var toggle = function (key, option) {
      $(key).addEventListener("change", function () {
        sceneOptions[option] = option === "grid" ? ($(key).checked ? 50 : undefined) : $(key).checked;
        if (sceneOptions[option] === undefined) delete sceneOptions[option];
        view.setSceneOptions(sceneOptions);
      });
    };
    toggle("grid", "grid");
    toggle("ids", "showIds");
    toggle("areas", "showAreas");

    var counter = 0;
    $("add").addEventListener("click", function () {
      var map = state.maps.filter(function (m) { return m.id === "archipelago"; })[0];
      var land = map.areas.filter(function (a) { return a.type === "land"; });
      var p = null;
      for (var i = 0; i < 200 && !p; i++) {
        var c = [Atlas.randomFloat(random, 20, map.bounds.width - 20), Atlas.randomFloat(random, 20, map.bounds.height - 20)];
        if (!land.some(function (a) { return Atlas.pointInPolygon(c, a.geometry); })) p = c;
      }
      if (!p) return;
      var result = Atlas.applyOperations(state, [{
        op: "object.create",
        map: "archipelago",
        value: { id: "demo-waypoint-" + ++counter, type: "waypoint", name: "Waypoint " + counter,
                 geometry: { type: "Point", coordinates: [Math.round(p[0]), Math.round(p[1])] } }
      }]);
      if (!result.ok) { $("error").textContent = result.error.message; return; }
      undoStack.push(result.inverse);
      state = result.state;
      view.setState(state);
      $("undo").disabled = false;
      log("operation", { revision: result.revision });
    });
    $("undo").addEventListener("click", function () {
      var inverse = undoStack.pop();
      if (!inverse) return;
      var result = Atlas.applyOperations(state, inverse);
      if (!result.ok) { $("error").textContent = result.error.message; return; }
      state = result.state;
      view.setState(state);
      $("undo").disabled = undoStack.length === 0;
      log("undo", { revision: result.revision });
    });
  } catch (e) {
    $("error").textContent = String(e && e.message || e);
  }
})();
</script>
</body>
</html>
`;
}
