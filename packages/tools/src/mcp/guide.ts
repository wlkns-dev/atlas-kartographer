/**
 * @module tools/mcp/guide
 * Agent guide served as atlas://guide. Generated from docs/mcp/SKILL.md by
 * scripts/sync-data.mjs (npm run schemas) – do not edit by hand.
 * @since 0.4.0
 */

export const AGENT_GUIDE = `# Atlas maps – agent skill

Atlas stores 2D game maps as JSON: a project (types, styles, list of maps) and one file per map (bounds, regions with background images, layers, objects, areas). You work through the MCP tools of \`atlas-mcp\`. You never edit the JSON files directly and never need the graphical editor.

## Setup

The server works on exactly one project directory, which must exist (it may be empty). Use absolute paths:

\`\`\`json
{ "mcpServers": { "atlas": { "command": "atlas-mcp", "args": ["--project", "/path/to/project"] } } }
\`\`\`

Without a global install the command is \`node\` with \`/path/to/atlas-kartographer/packages/tools/bin/atlas-mcp.js\` as first argument. Setup for Claude Code, Claude Desktop, Codex, VS Code, Gemini CLI and Cursor: \`docs/handbuch/06-mcp.md\`. Add \`--read-only\` to only look. The resource \`atlas://guide\` serves this text.

## The model in one minute

- **World coordinates:** every coordinate is a world coordinate \`[x, y]\` (y grows downwards) unless a tool says otherwise. The map \`bounds\` is the playable rectangle.
- **Regions:** parts of a map, optionally with a background image placed into the world.
- **Layers:** draw order (\`order\`, low first). Objects name their \`layer\`.
- **Objects** have a \`type\` and a geometry:
  - \`Point\` for places,
  - \`LineString\` for routes and roads,
  - \`Polygon\` for buildings.
- **Areas** are typed polygons for land, reefs, zones and so on. Polygon rings are **closed**: the last point repeats the first.
- **Types** (\`objectTypes\`, \`areaTypes\`) must exist before you use them. An object type lists the geometries it allows.
- **Ids** are stable and match \`^[a-z0-9][a-z0-9_-]*$\`. Ids cannot be renamed; delete and create instead.
- **Operations:** every change is an operation (\`object.create\`, \`area.update\`, \`objectType.upsert\`, …). The project has a content \`revision\`. Files are written canonically and atomically, and every write is journaled in \`.atlas/journal.jsonl\`.

## Workflow

1. **Inspect or create:** call \`atlas_project_inspect\`. If there is no project, call \`atlas_project_create { name, id }\`.
2. **Types:** one \`atlas_batch\` with \`objectType.upsert\` / \`areaType.upsert\`:
   \`{ op: "objectType.upsert", value: { id: "town", name: "Town", geometry: ["Point"], defaultLayer: "places" } }\`
3. **Map:** \`atlas_map_create { id, name, bounds: {x, y, width, height}, layers: [{id, name, order}] }\`.
4. **Images:** the image must already lie inside the project, e.g. \`assets/bay.png\`. Ask the user to copy it there; there is no import tool.
   - Call \`atlas_region_create { map, id, name, background: { asset } }\`. Without \`bounds\`, the region covers the map and the image is stretched over it; the server reads the image size.
   - Other fits use \`background.placement\`: \`rect\`, \`affine\` or \`controlPoints\` (pairs of image \`[u, v]\` and world point).
5. **Read positions off the image:** collect pixel positions, then convert them with \`atlas_coords_transform { from: "pixel", to: "world", region, points }\`. Round the results to a sensible precision.
6. **Areas:** \`atlas_area_create { map, area: { id, type, name, geometry: Polygon } }\`, or many at once with \`atlas_batch\`.
7. **Objects:** \`atlas_object_create { map, object: { id, type, name, geometry, layer? } }\`. A route is an object with a \`LineString\` geometry.
8. **Check a spot:** \`atlas_position_validate { map, position, constraints }\`. Every constraint is reported with \`ok\`.
9. **Random places:** \`atlas_position_random { map, seed, count, constraints, minSpacing }\`.
   - The same seed gives the same positions.
   - Create the objects afterwards with \`atlas_batch\`.
10. **Look at it:** \`atlas_map_preview { map, grid: true, ids: true, diagnostics: true }\` (see below). Fix what looks wrong.
11. **Validate:** \`atlas_validate { strict: true }\`. Fix every finding, then validate again until \`valid: true\`.
12. **Export:** \`atlas_export { embedAssets: true }\` writes \`exports/<project>.bundle.json\`. \`format: "project"\` writes a project copy instead.

A complete run of these steps with every call and result is in [\`TRANSCRIPT.md\`](TRANSCRIPT.md).

## Look at your work

\`atlas_map_preview\` renders the map with the real renderer and returns a PNG.

- **Options:**
  - \`view\`: \`"map"\`, \`{ region }\`, \`{ objects: [...] }\`, \`{ areas: [...] }\` or a world rectangle \`{x, y, width, height}\`.
  - \`width\` (default 1000), \`layers\`, \`grid\` (world coordinates on the axes), \`ids\`, \`areas\`.
  - \`diagnostics\`: numbered badges on findings.
- **\`result.legend\`:** lists the numbered findings (\`n\`, \`id\`, \`codes\`). \`result.warnings\` names findings that lie outside the rendered view. Something you placed but cannot see is usually outside the bounds or on a hidden layer.
- **Pixels in the preview:** to turn a pixel of the preview into a world position, call \`atlas_coords_transform { from: "preview", to: "world", previewProjection: result.projection.worldToPixel, points }\`.
- Previews are kept as resources \`atlas://previews/{file}\`.

## Control images (masks for image generators)

\`atlas_control_image\` renders only shapes: no labels, markers, styles or backgrounds.

- **\`kind\`:** \`"mask"\` (selected shapes white on black), \`"lines"\` (outlines and lines) or \`"segments"\` (one colour per type; \`result.legend\` maps type → colour).
- **Selection:** \`areaTypes\` (default: all on the map, later on top) and \`objectTypes\` (polygons and lines; points are never drawn).
- **Size:** any \`width\`/\`height\` up to 8192. With both, \`fit\` decides: \`"contain"\` (default, letterbox), \`"cover"\` (crop) or \`"stretch"\`.
- **\`result.worldBounds\`** is the world rectangle the whole image covers. A picture generated from the image is placed back as region background with \`placement: { type: "affine", matrix: [width, 0, 0, height, x, y] }\` of these bounds.
- Use it when the user wants a template for an image generator (e.g. ControlNet) or a mask for a game engine.

## Write safely

- **\`dryRun: true\`** shows \`changes\` and \`diagnostics\` without writing. Its \`revision\` is the revision the change **would** produce.
- **\`expectedRevision\`** must be the revision you last **read**, from inspect, query, validate or the last write. Do not use the one from a dry run. On a mismatch, \`ATLAS_REVISION_CONFLICT\` changes nothing; read again and repeat.
- **\`atlas_batch\`** takes up to 500 operations and applies all or nothing. Later operations see earlier ones. By default, a new validation **error** aborts the batch (\`validation: "errors"\`). Findings that existed before do not block it.
- **Several things that belong together** go in one batch, e.g. moving a lighthouse and the end of its road. That keeps the project consistent and is one journal entry.
- **Updates** (\`atlas_object_update\`, \`atlas_area_update\`, \`atlas_region_update\`, \`atlas_map_update\`) use \`set\`. Listed keys are replaced, and \`null\` removes an optional key. Geometry is replaced as a whole.

## Errors and how to fix them

Every error has \`code\`, \`message\`, often \`details\` and a \`hint\` that says what to do. Schema errors of tool arguments come from the MCP SDK as text "Input validation error …": fix the argument shape.

| Code | Typical cause | Fix |
|---|---|---|
| \`ATLAS_ARGUMENT_INVALID\` | no project yet, missing region for pixel coordinates, bad option | follow the hint; \`atlas_project_create\` for an empty directory |
| \`ATLAS_VALIDATION_FAILED\` | the write would add a validation error; \`details.errors\` holds the findings | fix the finding, nothing was written |
| \`ATLAS_REF_UNKNOWN\` | unknown type, layer, region or map | the hint lists the known ids; create the type or use a known one |
| \`ATLAS_ID_DUPLICATE\` / \`ATLAS_ID_INVALID\` | id taken or malformed | choose another id: lowercase, digits, \`-\`, \`_\` |
| \`ATLAS_GEOMETRY_INVALID\` | ring not closed, too few points | close polygon rings, at least 3 distinct points |
| \`ATLAS_GEOMETRY_TYPE_NOT_ALLOWED\` | geometry not allowed by the object type | use a type that allows it, or add the geometry to the type |
| \`ATLAS_OBJECT_OUT_OF_BOUNDS\` (warning) | object outside the map bounds | move it inside, or extend the map with \`atlas_map_update\` |
| \`ATLAS_OBJECT_UNKNOWN\` / \`ATLAS_MAP_UNKNOWN\` | wrong id | \`atlas_object_query\` or \`atlas_project_inspect\` |
| \`ATLAS_ASSET_MISSING\` / \`ATLAS_ASSET_PATH_INVALID\` | image not in the project or bad path | ask the user to copy the image into the project; use a relative path such as \`assets/x.png\` |
| \`ATLAS_PATH_OUTSIDE_PROJECT\` | absolute path, \`..\`, link outside | only project-relative paths |
| \`ATLAS_PLACEMENT_EXHAUSTED\` | no position satisfies the constraints | read \`rejectedBy\`, loosen the constraint that rejects most |
| \`ATLAS_REVISION_CONFLICT\` | project changed since you read it | read again (\`atlas_project_inspect\`), repeat the change |
| \`ATLAS_WRITE_WOULD_OVERWRITE\` | export target exists | \`overwrite: true\` if intended, or another \`target\` |

## Recipes

- **Route between two places:**
  \`atlas_object_create { map, object: { id: "road-1", type: "route", name: "Road", geometry: { type: "LineString", coordinates: [[x1, y1], [x2, y2]] } } }\`
- **Places on land, away from reefs and from each other:**
  \`atlas_position_random { map, seed: "villages", count: 5, constraints: { inAreaTypes: ["land"], notInAreaTypes: ["reef"], minDistanceToObjects: { distance: 60 } }, minSpacing: 60 }\`
  Then create one \`object.create\` per position in one batch. If a position fails, \`rejectedBy\` tells which constraint is too strict.
- **Find things:** \`atlas_object_query { map, types, regions, layers, text, within, sort }\`.
  - \`within\` is one of \`{ circle: { center, radius } }\`, \`{ area }\`, \`{ areaType }\`, \`{ bbox }\` or \`{ polygon }\`.
  - \`mode: "contains"\` keeps only lines and polygons that lie completely inside.
  - \`sort: "distance"\` needs a circle.
  - Results are paged: pass \`cursor\` for the next page.
- **Bigger map:** \`atlas_map_update { map, set: { bounds } }\`, or \`atlas_region_create\` with \`extendBounds\` through a batch \`region.create\`.
- **Remove:** \`atlas_object_delete { map, ids }\`, \`atlas_area_delete { map, ids }\`.

## Rules

- Stay inside the project directory. Images come from the user and must already lie in the project. Exports go to \`exports/\` only.
- Do not invent types: inspect first (\`atlas://types\`), then create the missing ones explicitly.
- Prefer one batch over many single calls for related changes. Use \`dryRun\` for anything large.
- Check visually after placing things, and validate before you report success.

## Before you finish

1. \`atlas_validate { strict: true }\` returns \`valid: true\`, or you explain each remaining warning.
2. A preview of each changed map shows what you intended.
3. You report the revision, the changed maps and objects, and the export file if you made one.

## Resources

\`atlas://project\`, \`atlas://maps/{map}\` (bounds, regions, layers), \`atlas://maps/{map}/objects\`, \`atlas://maps/{map}/areas\`, \`atlas://types\`, \`atlas://schemas/{name}\` (\`project\`, \`map\`, \`runtime-state\`, \`operations\`), \`atlas://validation\`, \`atlas://previews/{file}\`, \`atlas://guide\`.
`;
