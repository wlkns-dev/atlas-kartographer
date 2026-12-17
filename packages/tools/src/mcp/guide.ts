/**
 * @module tools/mcp/guide
 * Compact agent guide served as atlas://guide. The full skill follows in
 * ATLAS-020 (docs/mcp/SKILL.md).
 * @since 0.4.0
 */

export const AGENT_GUIDE = `# Atlas – agent guide

Atlas stores 2D game maps as JSON: a project (types, styles, map list) and one file per map
(bounds, regions with background images, layers, objects, areas). All coordinates are world
coordinates unless a tool says otherwise. Every change is an operation; files are written
canonically and atomically, and every write is journaled in .atlas/journal.jsonl.

## Workflow
1. atlas_project_inspect (or atlas_project_create if there is no project yet).
2. Images must already be inside the project directory (e.g. assets/sea.png).
   atlas_region_create with background { asset } reads the image size itself.
3. Regions and areas: atlas_region_create, atlas_area_create (Polygon, closed rings).
4. Objects: atlas_object_create (Point, LineString for routes, Polygon). Types must exist –
   add them with atlas_batch { op: "objectType.upsert", value: { id, name, geometry: [...] } }.
5. Check positions: atlas_position_validate; generate: atlas_position_random (seed → same result).
6. Look at the result: atlas_map_preview with grid: true, ids: true, diagnostics: true.
   To read a position off the image use atlas_coords_transform from "preview" with the
   preview's projection.worldToPixel.
7. atlas_validate, fix the findings, validate again.
8. atlas_export (bundle or project copy, only under exports/).

## Rules
- Use dryRun: true to see the changes first; pass expectedRevision to avoid lost updates.
- Many related changes: one atlas_batch (atomic, max 500 operations).
- Errors carry a code, details and a hint that says how to fix the call.
- Unknown ids: the error lists the known ones; use atlas_object_query to search.
- Resources: atlas://project, atlas://maps/{map}, atlas://maps/{map}/objects,
  atlas://maps/{map}/areas, atlas://types, atlas://schemas/{name}, atlas://validation,
  atlas://previews/{file}.
`;
