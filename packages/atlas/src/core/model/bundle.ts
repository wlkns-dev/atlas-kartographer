/**
 * @module core/model/bundle
 * Bundles (ADR-0009): the whole project as one JSON document, maps embedded,
 * assets optionally embedded as base64 data URIs. For consumers without file
 * system access (e.g. single-file HTML games such as Gold & Gischt).
 *
 * The core has no I/O: callers supply asset bytes through a resolver.
 * @since 0.1.0
 */

import { AtlasError } from "../errors.js";
import type { Diagnostic } from "./diagnostics.js";
import { readDocument } from "./document.js";
import { ASSET_MEDIA_TYPES } from "./formats.js";
import type { MapDefinition, ProjectDefinition, ProjectState, StyleRef } from "./types.js";
import { validateProject } from "./validate.js";
import { SCHEMA_VERSION } from "../version.js";

export interface AtlasBundle {
  readonly $schema?: string;
  readonly schemaVersion: number;
  readonly format: "atlas-bundle";
  readonly project: ProjectDefinition;
  readonly maps: readonly MapDefinition[];
  /** Project-relative asset path → `data:<type>;base64,...`. */
  readonly assets?: Readonly<Record<string, string>>;
}

/** Returns the bytes of a project-relative asset, or undefined if it does not exist. */
export type AssetBytesResolver = (path: string) => Uint8Array | undefined;

export interface CreateBundleOptions {
  /** Embed every referenced asset. Without it, the bundle references assets by path only. */
  readonly embedAssets?: AssetBytesResolver;
  /** Refuse to bundle a project with validation errors (default true). */
  readonly validate?: boolean;
}

/** All asset paths referenced by the project (backgrounds, icons), sorted and unique. */
export function collectAssetPaths(state: ProjectState): string[] {
  const out = new Set<string>();
  const style = (s: StyleRef | undefined) => {
    if (s === undefined || typeof s === "string") return;
    for (const p of [s, ...Object.values(s.states ?? {})]) if (p.marker?.icon !== undefined) out.add(p.marker.icon);
  };
  const p = state.project;
  for (const t of p.objectTypes ?? []) style(t.style);
  for (const t of p.areaTypes ?? []) style(t.style);
  for (const s of Object.values(p.styles ?? {})) style(s);
  for (const m of state.maps) {
    for (const r of m.regions) if (r.background) out.add(r.background.asset);
    for (const o of m.objects) style(o.style);
    for (const a of m.areas) style(a.style);
  }
  return [...out].sort();
}

/**
 * Builds a bundle. Throws ATLAS_VALIDATION_FAILED (details.errors) for an
 * invalid project and ATLAS_ASSET_MISSING (details.missing) if the resolver
 * cannot supply an asset. The result is canonical when serialized with
 * `serializeDocument("bundle", ...)`.
 */
export function createBundle(state: ProjectState, options: CreateBundleOptions = {}): AtlasBundle {
  if (options.validate !== false) {
    const errors = validateProject(state).filter((d) => d.severity === "error");
    if (errors.length > 0) {
      throw new AtlasError("ATLAS_VALIDATION_FAILED", `Project has ${errors.length} validation error(s)`, {
        details: { errors: errors.slice(0, 20) },
        hint: "Run `atlas validate` and fix the errors before exporting.",
      });
    }
  }
  const project = withoutSchemaRef(state.project);
  const maps = state.maps.map(withoutSchemaRef);
  if (!options.embedAssets) return { schemaVersion: SCHEMA_VERSION, format: "atlas-bundle", project, maps };

  const assets: Record<string, string> = {};
  const missing: string[] = [];
  for (const path of collectAssetPaths(state)) {
    const bytes = options.embedAssets(path);
    if (bytes === undefined) missing.push(path);
    else assets[path] = toDataUri(path, bytes);
  }
  if (missing.length > 0) {
    throw new AtlasError("ATLAS_ASSET_MISSING", `Missing asset(s): ${missing.join(", ")}`, {
      details: { missing },
      hint: "Paths are relative to the project directory and use '/'.",
    });
  }
  return { schemaVersion: SCHEMA_VERSION, format: "atlas-bundle", project, maps, assets };
}

export type ReadBundleResult =
  | {
      readonly ok: true;
      readonly bundle: AtlasBundle;
      readonly state: ProjectState;
      /** Embedded assets (empty if none). */
      readonly assets: Readonly<Record<string, string>>;
      /** Semantic findings; errors do not make the read fail, the consumer decides. */
      readonly diagnostics: readonly Diagnostic[];
    }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

/**
 * Parses and checks a bundle: structure (fails the read), then project
 * semantics. If assets are embedded, every referenced asset must be present.
 * Never throws for bad input.
 */
export function readBundle(input: string | unknown, options: { file?: string } = {}): ReadBundleResult {
  const read = readDocument("bundle", input, options);
  if (!read.ok) return read;
  const bundle = read.value;
  const state: ProjectState = { project: bundle.project, maps: bundle.maps };
  const assets = bundle.assets ?? {};
  const diagnostics = validateProject(state, bundle.assets ? { assetExists: (p) => Object.hasOwn(assets, p) } : {}).map(
    (d) => (options.file !== undefined ? { ...d, file: options.file } : d),
  );
  return { ok: true, bundle, state, assets, diagnostics };
}

/** Media type by file extension; throws ATLAS_ASSET_PATH_INVALID for unsupported types. */
export function mediaTypeOf(path: string): string {
  const ext = /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase();
  const type = ext !== undefined ? ASSET_MEDIA_TYPES[ext] : undefined;
  if (type === undefined) {
    throw new AtlasError("ATLAS_ASSET_PATH_INVALID", `Unsupported asset type: '${path}'`, {
      details: { path },
      hint: `Supported: ${Object.keys(ASSET_MEDIA_TYPES).join(", ")}.`,
    });
  }
  return type;
}

export const toDataUri = (path: string, bytes: Uint8Array): string =>
  `data:${mediaTypeOf(path)};base64,${encodeBase64(bytes)}`;

/** Decodes a base64 data URI (as produced by bundles). Throws ATLAS_ARGUMENT_INVALID. */
export function fromDataUri(uri: string): { mediaType: string; bytes: Uint8Array } {
  const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(uri);
  if (!m || m[2]!.length % 4 !== 0) throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Not a base64 data URI");
  return { mediaType: m[1]!, bytes: decodeBase64(m[2]!) };
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function encodeBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2]! + B64[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    out += b === undefined ? "=" : B64[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
    out += c === undefined ? "=" : B64[c & 63]!;
  }
  return out;
}

export function decodeBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let o = 0;
  for (const ch of clean) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new AtlasError("ATLAS_ARGUMENT_INVALID", `Invalid base64 character '${ch}'`);
    value = (value << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (value >> bits) & 255;
    }
  }
  return out;
}

function withoutSchemaRef<T extends object>(doc: T): T {
  const { $schema: _ignored, ...rest } = doc as T & { $schema?: string };
  return rest as T;
}
