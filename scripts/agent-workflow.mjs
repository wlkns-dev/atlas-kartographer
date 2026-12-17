/**
 * @module scripts/agent-workflow
 * End-to-end agent workflow (brief §19, steps 1–11) against the built
 * `atlas-mcp` over real STDIO, as an MCP client would run it following
 * docs/mcp/SKILL.md. Every step is checked; the calls and results become
 * the example transcript docs/mcp/TRANSCRIPT.md.
 *
 *   node scripts/agent-workflow.mjs           check: run and compare with the committed transcript
 *   node scripts/agent-workflow.mjs --write   run and rewrite the transcript and its preview images
 *
 * The run is deterministic: fixed ids, seeds and content revisions; no
 * clock or temporary path appears in the transcript.
 * @since 0.6.0
 */
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const TRANSCRIPT = join(root, "docs", "mcp", "TRANSCRIPT.md");
const IMAGES = join(root, "docs", "mcp", "images");
const write = process.argv.includes("--write");

// ---------------------------------------------------------------------------
// The "user" side: an empty project directory and a drawn map image.

/** A hand-drawn style bay: sea, one island, a reef. Pixel coordinates are what an agent reads off the image. */
const BAY_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600" viewBox="0 0 1200 800">
  <rect width="1200" height="800" fill="#9fc8dc"/>
  <path d="M240 200 L620 160 L700 420 L460 600 L200 480 Z" fill="#d9c79a" stroke="#8a7346" stroke-width="4"/>
  <path d="M820 520 L940 500 L960 600 L840 620 Z" fill="#7fb0c4" stroke="#4d7f94" stroke-width="3" stroke-dasharray="10 6"/>
</svg>
`;
/** Outlines as an agent would trace them on the 2400 × 1600 image (pixels). */
const ISLAND_PIXELS = [
  [481, 399],
  [1241, 321],
  [1399, 841],
  [919, 1201],
  [401, 959],
];
const REEF_PIXELS = [
  [1641, 1039],
  [1879, 1001],
  [1921, 1199],
  [1681, 1241],
];
/** Agents round transformed coordinates to a sensible precision. */
const round = (points) => points.map((p) => p.map((v) => Math.round(v * 10) / 10));

const dir = mkdtempSync(join(tmpdir(), "atlas-agent-"));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(root, "packages/tools/bin/atlas-mcp.js"), "--project", dir],
  stderr: "pipe",
});
const client = new Client({ name: "atlas-agent-workflow", version: "1.0.0" });

// ---------------------------------------------------------------------------
// transcript

const lines = [];
const images = new Map();
let step = 0;
const md = (...l) => lines.push(...l);
/** One-line JSON with spaces after ':' and ','. */
const oneLine = (v) =>
  Array.isArray(v)
    ? `[${v.map(oneLine).join(", ")}]`
    : v && typeof v === "object"
      ? `{${Object.entries(v)
          .filter(([, x]) => x !== undefined)
          .map(([k, x]) => `${JSON.stringify(k)}: ${oneLine(x)}`)
          .join(", ")}}`
      : JSON.stringify(v ?? null);

/** JSON with short objects and arrays on one line (readable transcripts). */
function compactJson(value, indent = "") {
  const flat = oneLine(value);
  if (flat.length + indent.length <= 100 || value === null || typeof value !== "object") return flat;
  const inner = `${indent}  `;
  if (Array.isArray(value)) return `[\n${value.map((v) => inner + compactJson(v, inner)).join(",\n")}\n${indent}]`;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  return `{\n${entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${compactJson(v, inner)}`).join(",\n")}\n${indent}}`;
}

function heading(title, note) {
  step++;
  md(`## ${step}. ${title}`, "", ...(note ? [note, ""] : []));
}
const say = (text) => md(`> **Agent:** ${text}`, "");

function fail(message) {
  throw new Error(`agent workflow: ${message}`);
}
function expect(condition, message) {
  if (!condition) fail(message);
}

/**
 * Calls a tool and records call and (summarised) result. `show` picks what
 * the transcript shows of `result`; the envelope fields are always listed.
 */
async function call(name, args = {}, { show = (r) => r, expectError = false } = {}) {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.find((c) => c.type === "text")?.text ?? "";
  let envelope = r.structuredContent;
  if (!envelope) {
    try {
      envelope = JSON.parse(text);
    } catch {
      envelope = { ok: false, error: { message: text } };
    }
  }
  const image = r.content?.find((c) => c.type === "image");
  md(`**Call** \`${name}\``, "", "```json", compactJson(args), "```", "");
  if (envelope.ok) {
    const shown = {
      ok: true,
      revision: envelope.revision,
      ...(envelope.dryRun ? { dryRun: true } : {}),
      result: show(envelope.result),
      ...(envelope.changes?.length
        ? { changes: envelope.changes.map((c) => `${c.action} ${c.kind} ${c.map ? `${c.map}/` : ""}${c.id}`) }
        : {}),
      ...(envelope.diagnostics?.length
        ? {
            diagnostics: envelope.diagnostics.map((d) => `${d.severity} ${d.code} ${d.id ?? ""} – ${d.message}`.trim()),
          }
        : {}),
    };
    md("**Result**", "", "```json", compactJson(shown), "```", "");
  } else {
    md("**Result** (`isError`)", "", "```json", compactJson(envelope), "```", "");
  }
  if (expectError) expect(!envelope.ok, `${name} should fail`);
  else expect(envelope.ok, `${name} failed: ${JSON.stringify(envelope.error)}`);
  return { ...envelope, image };
}

// ---------------------------------------------------------------------------
// the workflow

const point = (x, y) => ({ type: "Point", coordinates: [x, y] });
const ring = (points) => ({ type: "Polygon", coordinates: [[...points, points[0]]] });

async function run() {
  await client.connect(transport);
  const guide = await client.readResource({ uri: "atlas://guide" });
  expect(guide.contents[0].text.includes("atlas_project_inspect"), "guide resource");

  md(
    "# Atlas – example agent transcript",
    "",
    "Generated by `scripts/agent-workflow.mjs` against the real `atlas-mcp` server over STDIO; `npm run smoke` checks that it is up to date. The agent follows [`SKILL.md`](SKILL.md) through the workflow of the project brief (§19, steps 1–11): create a project, register a map image, define regions and areas, place objects, validate positions, generate random objects, look at a preview, fix the errors, validate again and export.",
    "",
    "Results are shortened to the fields the agent uses; `revision` is the content revision of the project after the call.",
    "",
  );

  // 1. project ---------------------------------------------------------------
  heading("Create the project");
  say("I start by looking at the project directory.");
  const first = await call("atlas_project_inspect", {}, { expectError: true });
  expect(first.error.code === "ATLAS_ARGUMENT_INVALID", "empty directory");
  say("There is no project yet; the hint names `atlas_project_create`.");
  await call("atlas_project_create", { name: "Harbor Bay", id: "harbor-bay" }, { show: (r) => ({ files: r.files }) });
  say("The map needs object and area types. Types are created with `atlas_batch`, all at once.");
  await call("atlas_batch", {
    operations: [
      { op: "objectType.upsert", value: { id: "town", name: "Town", geometry: ["Point"], defaultLayer: "places" } },
      {
        op: "objectType.upsert",
        value: { id: "lighthouse", name: "Lighthouse", geometry: ["Point"], defaultLayer: "places" },
      },
      {
        op: "objectType.upsert",
        value: { id: "route", name: "Route", geometry: ["LineString"], defaultLayer: "routes" },
      },
      { op: "areaType.upsert", value: { id: "land", name: "Land" } },
      { op: "areaType.upsert", value: { id: "reef", name: "Reef" } },
    ],
  });
  await call("atlas_map_create", {
    id: "bay",
    name: "Harbor Bay",
    bounds: { x: 0, y: 0, width: 1200, height: 800 },
    layers: [
      { id: "areas", name: "Areas", order: 0 },
      { id: "routes", name: "Routes", order: 1 },
      { id: "places", name: "Places", order: 2 },
    ],
  });

  // 2. asset -------------------------------------------------------------------
  heading(
    "Register the map image",
    "The user copied the drawn map to `assets/bay.svg` inside the project (the server only reads images from the project directory).",
  );
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "assets", "bay.svg"), BAY_SVG);

  // 3. regions -----------------------------------------------------------------
  heading("Define regions");
  say("I attach the image as the background of a region covering the whole map; the server reads its size.");
  const region = await call(
    "atlas_region_create",
    { map: "bay", id: "bay", name: "Harbor Bay", background: { asset: "assets/bay.svg" } },
    { show: (r) => r },
  );
  void region;

  // 4. areas ---------------------------------------------------------------------
  heading("Define areas");
  say(
    "I traced the island and the reef on the image (2400 × 1600 pixels) and convert the pixels to world coordinates, rounded to 0.1.",
  );
  const island = await call(
    "atlas_coords_transform",
    { map: "bay", from: "pixel", to: "world", region: "bay", points: ISLAND_PIXELS },
    { show: (r) => ({ points: r.points }) },
  );
  const reef = await call(
    "atlas_coords_transform",
    { map: "bay", from: "pixel", to: "world", region: "bay", points: REEF_PIXELS },
    { show: (r) => ({ points: r.points }) },
  );
  const areaOps = [
    {
      op: "area.create",
      map: "bay",
      value: { id: "ash-isle", type: "land", name: "Ash Isle", geometry: ring(round(island.result.points)) },
    },
    {
      op: "area.create",
      map: "bay",
      value: { id: "teeth", type: "reef", name: "The Teeth", geometry: ring(round(reef.result.points)) },
    },
  ];
  say("Both areas in one batch. First a dry run to see the changes.");
  const dry = await call("atlas_batch", { operations: areaOps, dryRun: true });
  expect(dry.revision !== reef.revision, "dry run reports the revision it would produce");
  say(
    "Looks right. Now for real, with `expectedRevision` set to the revision I last read (the dry run reports the revision the change *would* produce).",
  );
  await call("atlas_batch", { operations: areaOps, expectedRevision: reef.revision });

  // 5. objects ----------------------------------------------------------------
  heading("Place objects");
  say("A village on the island – I use a type name I assumed.");
  const wrongType = await call(
    "atlas_object_create",
    { map: "bay", object: { id: "port-ash", type: "village", name: "Port Ash", geometry: point(450, 380) } },
    { expectError: true },
  );
  expect(
    wrongType.error.code === "ATLAS_VALIDATION_FAILED" &&
      wrongType.error.details.errors[0].code === "ATLAS_REF_UNKNOWN",
    `unknown type: ${JSON.stringify(wrongType.error)}`,
  );
  say(
    "Nothing was written. The finding `ATLAS_REF_UNKNOWN` and its hint list the known types; `town` is the right one.",
  );
  await call("atlas_object_create", {
    map: "bay",
    object: { id: "port-ash", type: "town", name: "Port Ash", geometry: point(450, 380) },
  });
  say("The lighthouse stands on the eastern cape; I read its position off the image (and misread the x value).");
  await call("atlas_object_create", {
    map: "bay",
    object: { id: "east-light", type: "lighthouse", name: "East Light", geometry: point(1290, 410) },
  });
  await call("atlas_object_create", {
    map: "bay",
    object: {
      id: "lamp-road",
      type: "route",
      name: "Lamp Road",
      geometry: {
        type: "LineString",
        coordinates: [
          [450, 380],
          [1290, 410],
        ],
      },
    },
  });

  // 6. positions --------------------------------------------------------------
  heading("Validate positions");
  say("Before adding a harbour master's house: is this spot on land and off the reef?");
  const pos = await call("atlas_position_validate", {
    map: "bay",
    position: [880, 560],
    constraints: { inAreaTypes: ["land"], notInAreaTypes: ["reef"] },
  });
  expect(pos.result.valid === false, "reef position is invalid");
  say("No: it is in the water, on the reef. I let Atlas find valid places instead.");

  // 7. random objects -----------------------------------------------------------
  heading("Generate random objects");
  const random = await call(
    "atlas_position_random",
    {
      map: "bay",
      seed: "hamlets",
      count: 3,
      constraints: { inAreaTypes: ["land"], notInAreaTypes: ["reef"], minDistanceToObjects: { distance: 60 } },
      minSpacing: 60,
    },
    {
      show: (r) => ({
        ok: r.ok,
        positions: r.results.map((x) => x.position),
        attempts: r.results.map((x) => x.attempts),
      }),
    },
  );
  expect(random.result.ok, "random positions");
  await call("atlas_batch", {
    operations: random.result.results.map((r, i) => ({
      op: "object.create",
      map: "bay",
      value: { id: `hamlet-${i + 1}`, type: "town", name: `Hamlet ${i + 1}`, geometry: point(...r.position) },
    })),
  });

  // 8. preview ------------------------------------------------------------------
  heading("Look at the result");
  say("Preview with grid, ids and numbered findings.");
  const before = await call(
    "atlas_map_preview",
    { map: "bay", width: 600, grid: true, ids: true, diagnostics: true },
    {
      show: (r) => ({ width: r.width, height: r.height, gridStep: r.gridStep, legend: r.legend, warnings: r.warnings }),
    },
  );
  expect(before.image?.mimeType === "image/png", "preview image");
  images.set("transcript-before.png", Buffer.from(before.image.data, "base64"));
  md("![Preview before the fix](images/transcript-before.png)", "");
  say(
    "The road runs off the right edge (badge 2) and the lighthouse is not in the picture at all; the legend lists it as finding 1. Both are out of bounds.",
  );
  expect(
    before.result.legend.some((l) => l.id === "east-light"),
    `legend: ${JSON.stringify(before.result.legend)}`,
  );

  // 9. fix -----------------------------------------------------------------------
  heading("Fix the errors");
  const report = await call("atlas_validate", { strict: true });
  expect(report.result.valid === false, "invalid before the fix");
  expect(
    report.diagnostics.some((d) => d.code === "ATLAS_OBJECT_OUT_OF_BOUNDS" && d.id === "east-light"),
    "out of bounds",
  );
  say(
    "The cape is at x≈700 on the map, not 1290. I find the exact point from the island outline and move lighthouse and road end together.",
  );
  const cape = round(island.result.points)[2];
  await call("atlas_batch", {
    operations: [
      { op: "object.update", map: "bay", id: "east-light", set: { geometry: point(...cape) } },
      {
        op: "object.update",
        map: "bay",
        id: "lamp-road",
        set: { geometry: { type: "LineString", coordinates: [[450, 380], cape] } },
      },
    ],
    expectedRevision: report.revision,
  });

  // 10. validate again ------------------------------------------------------------
  heading("Validate again");
  const again = await call("atlas_validate", { strict: true });
  expect(again.result.valid === true, "valid after the fix");
  const after = await call(
    "atlas_map_preview",
    { map: "bay", width: 600, grid: true, ids: true, diagnostics: true },
    { show: (r) => ({ width: r.width, height: r.height, legend: r.legend, warnings: r.warnings }) },
  );
  images.set("transcript-after.png", Buffer.from(after.image.data, "base64"));
  md("![Preview after the fix](images/transcript-after.png)", "");
  say("Everything is inside the map, on land and off the reef.");

  // 11. export --------------------------------------------------------------------
  heading("Export");
  const exported = await call(
    "atlas_export",
    { embedAssets: true },
    { show: (r) => ({ file: r.file, bytes: r.bytes }) },
  );
  const bundle = JSON.parse(readFileSync(join(dir, exported.result.file), "utf8"));
  expect(bundle.maps[0].objects.length === 6, "6 objects exported");
  expect(Object.keys(bundle.assets ?? {}).join() === "assets/bay.svg", "asset embedded");
  say(
    "Done. `exports/harbor-bay.bundle.json` holds the project, the map and the embedded image; every change is listed in `.atlas/journal.jsonl`.",
  );
}

let code = 0;
try {
  await run();
  const text = `${lines.join("\n").trimEnd()}\n`;
  if (write) {
    writeFileSync(TRANSCRIPT, text);
    mkdirSync(IMAGES, { recursive: true });
    for (const [name, bytes] of images) writeFileSync(join(IMAGES, name), bytes);
    console.log(`agent workflow ok: wrote ${TRANSCRIPT.slice(root.length)} (${step} steps)`);
  } else if (!existsSync(TRANSCRIPT) || readFileSync(TRANSCRIPT, "utf8") !== text) {
    if (process.env.ATLAS_DEBUG) writeFileSync(join(tmpdir(), "transcript.md"), text);
    console.error(
      "agent workflow: docs/mcp/TRANSCRIPT.md is out of date – run node scripts/agent-workflow.mjs --write",
    );
    code = 1;
  } else {
    console.log(`agent workflow ok (${step} steps, transcript up to date)`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  code = 1;
} finally {
  await client.close().catch(() => {});
  rmSync(dir, { recursive: true, force: true });
}
process.exit(code);
