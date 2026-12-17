/**
 * @module tools/mcp/schemas
 * zod input schemas for the MCP tools, derived from the same format
 * definitions as `schemas/*.schema.json` (generateOperationsSchema), so the
 * tool descriptions and the files never disagree.
 * @since 0.4.0
 */

import { generateOperationsSchema } from "atlas-kartographer";
import { z } from "zod";

type JsonSchema = Record<string, unknown>;

const operations = generateOperationsSchema() as JsonSchema & { $defs: Record<string, JsonSchema> };
const $defs = operations.$defs;

/** zod schema for a definition of the format, e.g. "mapObject". */
export function fromDefinition(
  name: string,
  options: { optional?: readonly string[]; omit?: readonly string[]; description?: string } = {},
): z.ZodType {
  const def = $defs[name];
  if (!def) throw new Error(`Unknown schema definition '${name}'`);
  const properties = { ...(def.properties as Record<string, unknown> | undefined) };
  for (const key of options.omit ?? []) delete properties[key];
  const required = ((def.required as string[] | undefined) ?? []).filter(
    (k) => !(options.optional ?? []).includes(k) && !(options.omit ?? []).includes(k),
  );
  const schema: JsonSchema = def.properties ? { ...def, properties, required } : { ...def };
  if (options.description) schema.description = options.description;
  return z.fromJSONSchema({ ...schema, $defs } as Parameters<typeof z.fromJSONSchema>[0]);
}

/** A partial "set" object for an update: every property optional, id excluded. */
export const updateOf = (name: string, description: string): z.ZodType =>
  fromDefinition(name, { optional: Object.keys(($defs[name]?.properties as object) ?? {}), omit: ["id"], description });

export const id = fromDefinition("id");
export const vec2 = z.tuple([z.number(), z.number()]).describe("[x, y]");
export const rect = z
  .object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() })
  .strict();

export const writeOptions = {
  dryRun: z.boolean().optional().describe("Simulate: report the changes without writing files"),
  expectedRevision: z
    .string()
    .optional()
    .describe("Optimistic lock: fail with ATLAS_REVISION_CONFLICT if the project has another revision"),
};

const distance = z.object({ point: vec2, distance: z.number().min(0) }).strict();

export const constraints = z
  .object({
    bounds: rect.optional().describe("sampling rectangle (default: map bounds)"),
    regions: z.array(id).optional().describe("inside one of these regions"),
    inAreas: z.array(id).optional().describe("inside one of these areas"),
    inAreaTypes: z.array(id).optional().describe("inside an area of one of these types"),
    notInAreas: z.array(id).optional(),
    notInAreaTypes: z.array(id).optional(),
    minDistanceToObjects: z
      .object({
        distance: z.number().min(0),
        types: z.array(id).optional(),
        origin: z.enum(["static", "dynamic", "any"]).optional(),
      })
      .strict()
      .optional(),
    minDistanceTo: z.array(distance).optional(),
    maxDistanceTo: z.array(distance).optional(),
  })
  .strict()
  .describe("Placement constraints; all must hold");

export const queryWithin = z
  .union([
    z.object({ circle: z.object({ center: vec2, radius: z.number().min(0) }).strict() }).strict(),
    z.object({ area: id }).strict(),
    z.object({ areaType: id }).strict(),
    z.object({ bbox: rect }).strict(),
    z.object({ polygon: z.array(vec2).min(3) }).strict(),
  ])
  .describe("Spatial filter: one of circle, area, areaType, bbox, polygon");

export const placement = fromDefinition("placement");
