/**
 * @module editor/project/source
 * Where a project comes from and goes to: a directory (File System Access
 * API or the origin private file system) or a single bundle file.
 * @since 0.5.0
 */

import { pathSegments } from "./paths.js";

/** Minimal structural subset of the File System Access API (also met by test fakes). */
export interface FileHandleLike {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<{ text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> }>;
  createWritable(): Promise<{ write(data: string | Uint8Array): Promise<void>; close(): Promise<void> }>;
}
export interface DirectoryHandleLike {
  readonly kind: "directory";
  readonly name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>;
  removeEntry(name: string): Promise<void>;
  values(): AsyncIterable<FileHandleLike | DirectoryHandleLike>;
  requestPermission?(descriptor: { mode: "read" | "readwrite" }): Promise<"granted" | "denied" | "prompt">;
}

export interface ProjectSource {
  readonly kind: "directory" | "bundle";
  /** Directory or file name, for the title bar. */
  readonly name: string;
  readText(path: string): Promise<string | undefined>;
  readBytes(path: string): Promise<Uint8Array | undefined>;
  /** Only directories can be written in place. */
  readonly writable: boolean;
  write(path: string, data: string | Uint8Array): Promise<void>;
  remove(path: string): Promise<void>;
  /** Names of visible entries in the root (to check that a target is empty). */
  list(): Promise<string[]>;
}

const notFound = (e: unknown) => e instanceof Error && (e.name === "NotFoundError" || e.name === "TypeMismatchError");

/** A project directory behind a directory handle. */
export function directorySource(root: DirectoryHandleLike): ProjectSource {
  const dirOf = async (segments: readonly string[], create: boolean) => {
    let dir = root;
    for (const s of segments) dir = await dir.getDirectoryHandle(s, { create });
    return dir;
  };
  const file = async (path: string) => {
    const segments = pathSegments(path);
    try {
      const dir = await dirOf(segments.slice(0, -1), false);
      return await dir.getFileHandle(segments[segments.length - 1]!);
    } catch (e) {
      if (notFound(e)) return undefined;
      throw e;
    }
  };
  return {
    kind: "directory",
    name: root.name,
    writable: true,
    async readText(path) {
      const h = await file(path);
      return h ? (await h.getFile()).text() : undefined;
    },
    async readBytes(path) {
      const h = await file(path);
      return h ? new Uint8Array(await (await h.getFile()).arrayBuffer()) : undefined;
    },
    async write(path, data) {
      const segments = pathSegments(path);
      const dir = await dirOf(segments.slice(0, -1), true);
      const h = await dir.getFileHandle(segments[segments.length - 1]!, { create: true });
      const w = await h.createWritable();
      await w.write(data);
      await w.close();
    },
    async remove(path) {
      const segments = pathSegments(path);
      try {
        const dir = await dirOf(segments.slice(0, -1), false);
        await dir.removeEntry(segments[segments.length - 1]!);
      } catch (e) {
        if (!notFound(e)) throw e;
      }
    },
    async list() {
      const names: string[] = [];
      for await (const entry of root.values()) if (!entry.name.startsWith(".")) names.push(entry.name);
      return names.sort();
    },
  };
}

/** A read-only source for a bundle file; its assets come from the bundle. */
export function bundleSource(name: string): ProjectSource {
  const readOnly = () => Promise.reject(new Error("A bundle cannot be written in place"));
  return {
    kind: "bundle",
    name,
    writable: false,
    readText: () => Promise.resolve(undefined),
    readBytes: () => Promise.resolve(undefined),
    write: readOnly,
    remove: readOnly,
    list: () => Promise.resolve([]),
  };
}
