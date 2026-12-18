/**
 * @module scripts/lib/integration
 * Integration example for Gold & Gischt (ATLAS-023): an offline page with a
 * tiny stand-in for the game that drives the adapter template
 * examples/integration/adapter.js with the Karibik bundle. Works via file://
 * without a server. The library is either referenced (`{ src }`, committed
 * page) or inlined (`{ inline }`, dist page).
 * @since 0.7.0
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
export const readKaribikBundle = () => readFileSync(root + "examples/karibik/exports/karibik.bundle.json", "utf8");
export const readAdapter = () => readFileSync(root + "examples/integration/adapter.js", "utf8");

const scriptSafeJson = (json) => JSON.stringify(JSON.parse(json)).replace(/</g, "\\u003c");
const scriptSafe = (code, what) => {
  if (/<\/script/i.test(code)) throw new Error(`${what} contains </script`);
  return code;
};

/**
 * @param {{ atlas: { src: string } | { inline: string }, adapter: string, bundle: string }} o
 */
export function renderIntegration(o) {
  const lib =
    "src" in o.atlas
      ? `<script src="${o.atlas.src}"></script>`
      : `<script>\n${scriptSafe(o.atlas.inline, "library")}\n</script>`;
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Atlas – Integrationsbeispiel Gold &amp; Gischt</title>
<style>
  html, body { margin: 0; height: 100%; font: 14px/1.4 system-ui, sans-serif; color: #1a202c; background: #f4f1ea; }
  body { display: grid; grid-template-rows: auto 1fr; }
  header { padding: 8px 16px; background: #1f3b57; color: #fff; display: flex; gap: 16px; align-items: baseline; }
  header h1 { font-size: 16px; margin: 0; }
  header small { opacity: .8; }
  main { display: grid; grid-template-columns: 1fr 320px; min-height: 0; }
  #map { min-height: 300px; }
  aside { padding: 12px; border-left: 1px solid #d6cdb8; overflow: auto; background: #fffdf7; }
  aside h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .04em; margin: 16px 0 6px; color: #5a4a32; }
  button { font: inherit; margin: 0 4px 4px 0; padding: 4px 8px; }
  #plan { margin: 0; padding-left: 20px; }
  #log { font: 12px/1.5 ui-monospace, monospace; margin: 0; padding: 0; list-style: none; }
  #error { color: #9b1c1c; white-space: pre-wrap; }
  .note { color: #5a4a32; font-size: 12px; }
  @media (max-width: 760px) { main { grid-template-columns: 1fr; grid-template-rows: 1fr auto; } aside { border-left: 0; } }
</style>
${lib}
<script>
${scriptSafe(o.adapter, "adapter")}
</script>
</head>
<body>
<header><h1>Atlas – Integrationsbeispiel Gold &amp; Gischt</h1><small>Vorlage für den Adapter (examples/integration/adapter.js)</small></header>
<main>
  <div id="map"></div>
  <aside>
    <div id="error"></div>
    <p class="note">Ein Klick auf einen Ort plant einen Stopp, wie im Spiel. Reisedauer und Regeln gehören dem Spiel und sind hier nur angedeutet.</p>
    <h2>Aktueller Ort</h2>
    <div><b id="current"></b> <button id="town">Stadt betreten</button><button id="world" hidden>Zur Seekarte</button></div>
    <h2>Geplante Reise</h2>
    <ol id="plan"></ol>
    <div><button id="travel" disabled>Reise antreten</button><button id="clear" disabled>Plan verwerfen</button></div>
    <h2>Mission</h2>
    <div><button id="mission">Missionsmarker setzen</button><span id="mission-pos"></span></div>
    <h2>Spielstand</h2>
    <div><button id="save">Speichern</button><button id="load" disabled>Laden</button></div>
    <h2>Ereignisse</h2>
    <ul id="log"></ul>
  </aside>
</main>
<script type="application/json" id="atlas-bundle">${scriptSafeJson(o.bundle)}</script>
<script>
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var log = function (text) {
    var li = document.createElement("li");
    li.textContent = text;
    $("log").prepend(li);
    while ($("log").children.length > 10) $("log").lastChild.remove();
  };
  try {
    if (typeof Atlas === "undefined") throw new Error("Atlas-Bibliothek fehlt. Zuerst \\"npm run build\\" ausführen.");

    // --- Platzhalter für das Spiel (in Gold & Gischt: s, towns, routeDays, PCG32) ---
    var towns = [];
    var s = { p: 0, plan: [], missions: 0, atlas: null };
    var saved = null;
    var routeDays = function (a, b) {
      if ((a === 0 && b === 1) || (a === 1 && b === 0)) return 1; // Landweg
      var p = towns[a], q = towns[b];
      return 2 + Math.floor(Math.hypot(p.x - q.x, p.y - q.y) / 19);
    };

    // --- Adapter ---
    var map = createGameMap({
      element: $("map"),
      bundle: $("atlas-bundle").textContent,
      random: Atlas.createSeededRandom("gold-gischt"), // im Spiel: die PCG32-Quelle
      onPlace: function (slot, o) {
        if (slot === (s.plan.length ? s.plan[s.plan.length - 1] : s.p)) return;
        s.plan.push(slot);
        log("Ort angeklickt: " + o.id + " (Slot " + slot + ")");
        render();
      },
      onBuilding: function (gameId, o) {
        log("Gebäude geöffnet: " + gameId + " – " + o.name);
      },
    });
    map.atlas.map("karibik").objects.list().forEach(function (o) {
      if (o.metadata && typeof o.metadata.slot === "number") {
        towns[o.metadata.slot] = { name: o.name, x: o.geometry.coordinates[0], y: o.geometry.coordinates[1] };
      }
    });

    var render = function () {
      map.setCurrent(s.p);
      map.setPlan(s.plan);
      $("current").textContent = towns[s.p].name;
      var from = s.p;
      $("plan").innerHTML = "";
      s.plan.forEach(function (slot) {
        var li = document.createElement("li");
        li.textContent = towns[slot].name + " (" + routeDays(from, slot) + " Tage)";
        $("plan").appendChild(li);
        from = slot;
      });
      $("travel").disabled = $("clear").disabled = s.plan.length === 0;
      var inTown = map.currentMap() !== "karibik";
      $("town").hidden = inTown;
      $("world").hidden = !inTown;
    };

    $("travel").addEventListener("click", function () {
      s.p = s.plan[s.plan.length - 1];
      s.plan = [];
      log("Angekommen in " + towns[s.p].name);
      render();
    });
    $("clear").addEventListener("click", function () { s.plan = []; render(); });
    $("mission").addEventListener("click", function () {
      var id = "mission-" + ++s.missions;
      var pos = map.placeMission(id, "Mission " + s.missions);
      $("mission-pos").textContent = pos ? " " + id + " bei " + pos.map(function (v) { return v.toFixed(1); }).join(", ") : " kein Platz gefunden";
      log(pos ? "Missionsmarker " + id : "Missionsmarker: kein Platz");
    });
    $("town").addEventListener("click", function () {
      var opened = map.openTown(s.p);
      log(opened ? "Stadt geöffnet: " + opened : towns[s.p].name + " hat noch keine Stadtansicht");
      render();
    });
    $("world").addEventListener("click", function () { map.openWorld(); render(); });
    $("save").addEventListener("click", function () {
      s.atlas = map.snapshot();
      saved = JSON.stringify(s);
      try { localStorage.setItem("atlas-integration", saved); } catch (e) { /* file:// ohne Speicher */ }
      $("load").disabled = false;
      log("Gespeichert");
    });
    $("load").addEventListener("click", function () {
      var text = saved;
      try { text = localStorage.getItem("atlas-integration") || saved; } catch (e) { /* ignorieren */ }
      if (!text) return;
      s = JSON.parse(text);
      var problems = map.restore(s.atlas);
      log("Geladen" + (problems.length ? " (" + problems.length + " Hinweise)" : ""));
      render();
    });

    window.gameDemo = { map: map, game: function () { return s; } };
    render();
  } catch (e) {
    $("error").textContent = String((e && e.message) || e);
  }
})();
</script>
</body>
</html>
`;
}
