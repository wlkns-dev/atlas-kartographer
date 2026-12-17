/**
 * @module editor/project/paths
 * Project-relative paths in the browser. Same rules as the Node sandbox of
 * atlas-kartographer-tools: no absolute paths, drives, backslashes, control
 * characters or "."/".." segments (also percent-encoded).
 * @since 0.5.0
 */

import { AtlasError } from "atlas-kartographer";

/** Path segments of a project-relative path; throws ATLAS_PATH_OUTSIDE_PROJECT. */
export function pathSegments(path: string): string[] {
  const reject = (why: string): never => {
    throw new AtlasError("ATLAS_PATH_OUTSIDE_PROJECT", `Path '${path}' is not allowed: ${why}`, {
      details: { path },
      hint: "Use a project-relative path such as assets/map.png.",
    });
  };
  if (path === "") reject("empty");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(path)) reject("control characters");
  if (path.includes("\\")) reject("backslash");
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) reject("absolute");
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    reject("invalid percent encoding");
  }
  const segments = path.split("/");
  for (const s of [...segments, ...decoded.split("/")]) {
    if (s === "" || s === "." || s === "..") reject(`segment '${s}'`);
  }
  return segments;
}
