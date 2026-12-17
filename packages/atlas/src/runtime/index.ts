/**
 * @module runtime
 * Atlas Runtime: instance, dynamic overlay, model events, snapshots and
 * lifecycle (ATLAS-011). Queries and placement follow in ATLAS-012.
 * May depend on core only.
 * @since 0.3.0
 */

export * from "./atlas.js";
export {
  PLACEMENT_CONSTRAINTS,
  DEFAULT_MAX_ATTEMPTS,
  queryObjects,
  validatePosition,
  randomPosition,
  randomPositions,
  type ObjectQuery,
  type QueryWithin,
  type OriginFilter,
  type DistanceConstraint,
  type PlacementConstraintName,
  type PositionCheck,
  type PlacementResult,
  type PlacementOptions,
  type PlaceManyOptions,
  type QueryContext,
} from "./query.js";
export { runtimeSelfTest } from "./selftest.js";
