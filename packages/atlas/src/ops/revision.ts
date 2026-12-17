/**
 * @module ops/revision
 * Content revision of a project state: a hash of its canonical serialization.
 * Equal content ⇒ equal revision, independent of array/key order. Used for
 * optimistic locking and change detection; not a security hash.
 * `$schema` is a file-level reference, not content, and is ignored.
 * @since 0.1.0
 */

import { serializeDocument } from "../core/model/serialize.js";
import type { ProjectState } from "../core/model/types.js";

export function computeRevision(state: ProjectState): string {
  let text = serializeDocument("project", withoutSchemaRef(state.project));
  const maps = [...state.maps].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const m of maps) text += "\u0000" + serializeDocument("map", withoutSchemaRef(m));
  return `r-${hash53(text).toString(16).padStart(14, "0")}`;
}

function withoutSchemaRef<T extends object>(doc: T): Omit<T, "$schema"> {
  const { $schema: _ignored, ...rest } = doc as T & { $schema?: string };
  return rest;
}

/** cyrb53: fast, well-distributed 53-bit string hash (public domain). */
function hash53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
