/**
 * @module tools/project/sandbox
 * Path checks for everything that reads or writes inside a project root
 * (MCP contract, "Sicherheit"). Paths are project-relative with "/".
 * Rejected: empty, absolute, drive letters, backslashes, NUL and control
 * characters, "." / ".." segments (also percent-encoded), and symlinks that
 * resolve outside the root.
 * @since 0.4.0
 */

import { lstat, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { AtlasError } from "atlas-kartographer";

const outside = (path: unknown, reason: string): AtlasError =>
  new AtlasError("ATLAS_PATH_OUTSIDE_PROJECT", `Path ${JSON.stringify(path)} is not allowed: ${reason}`, {
    details: { path, reason },
    hint: "Use a project-relative path with '/' separators and no '..' segments, e.g. 'assets/map.png'.",
  });

/**
 * Checks the syntax of a project-relative path and returns it normalized
 * (duplicate slashes removed). Throws ATLAS_PATH_OUTSIDE_PROJECT.
 */
export function checkRelativePath(path: unknown): string {
  if (typeof path !== "string" || path.length === 0) throw outside(path, "empty or not a string");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(path)) throw outside(path, "contains control characters");
  if (path.includes("\\")) throw outside(path, "contains a backslash");
  if (isAbsolute(path) || path.startsWith("/") || /^[A-Za-z]:/.test(path)) throw outside(path, "absolute path");
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    throw outside(path, "invalid percent-encoding");
  }
  const segments = path.split("/").filter((s) => s.length > 0);
  const decodedSegments = decoded.split(/[/\\]/);
  if (segments.length === 0) throw outside(path, "empty");
  if ([...segments, ...decodedSegments].some((s) => s === "." || s === ".."))
    throw outside(path, "'.' or '..' segment");
  return segments.join("/");
}

export interface ProjectSandbox {
  /** Real path of the project root. */
  readonly root: string;
  /**
   * Absolute path for a project-relative path. Checks syntax and, for the
   * longest existing prefix, that symlinks do not leave the root.
   */
  resolve(path: string): Promise<string>;
  /** Project-relative path ("/" separators) for an absolute path inside the root. */
  relativeOf(absolute: string): string;
}

const inside = (root: string, p: string): boolean => {
  const rel = relative(root, p);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

async function exists(p: string): Promise<boolean> {
  try {
    await lstat(p);
    return true;
  } catch {
    return false;
  }
}

/** Creates a sandbox for an existing directory. */
export async function createSandbox(rootDir: string): Promise<ProjectSandbox> {
  let root: string;
  try {
    root = await realpath(rootDir);
  } catch {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", `Project directory '${rootDir}' does not exist`, {
      details: { root: rootDir },
    });
  }
  return {
    root,
    async resolve(path) {
      const rel = checkRelativePath(path);
      const target = join(root, ...rel.split("/"));
      // Resolve the longest existing prefix; symlinks anywhere on it must stay inside.
      let probe = target;
      while (!(await exists(probe)) && probe !== root) probe = dirname(probe);
      const real = await realpath(probe);
      if (!inside(root, real)) throw outside(path, "resolves outside the project (symlink)");
      return target;
    },
    relativeOf(absolute) {
      if (!inside(root, absolute)) throw outside(absolute, "outside the project");
      return relative(root, absolute).split(sep).join("/");
    },
  };
}
