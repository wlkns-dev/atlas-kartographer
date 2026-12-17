/**
 * In-memory stand-in for the File System Access API (directory and file
 * handles), so loading and saving can be tested in Node.
 */
import type { DirectoryHandleLike, FileHandleLike } from "../../src/project/source.js";

type Entry = Uint8Array | Map<string, Entry>;

const domError = (name: string, message: string) => Object.assign(new Error(message), { name });
const enc = new TextEncoder();
const dec = new TextDecoder();

export class FakeDirectory implements DirectoryHandleLike {
  readonly kind = "directory" as const;
  /** Number of writes per path (relative to this directory). */
  readonly writes: string[] = [];
  constructor(
    readonly name: string,
    readonly entries: Map<string, Entry> = new Map(),
    private readonly prefix = "",
    private readonly log?: string[],
  ) {}

  async getDirectoryHandle(name: string, o: { create?: boolean } = {}): Promise<DirectoryHandleLike> {
    let e = this.entries.get(name);
    if (e === undefined) {
      if (!o.create) throw domError("NotFoundError", `no directory ${name}`);
      e = new Map();
      this.entries.set(name, e);
    }
    if (e instanceof Uint8Array) throw domError("TypeMismatchError", `${name} is a file`);
    return new FakeDirectory(name, e, `${this.prefix}${name}/`, this.log ?? this.writes);
  }

  async getFileHandle(name: string, o: { create?: boolean } = {}): Promise<FileHandleLike> {
    const e = this.entries.get(name);
    if (e instanceof Map) throw domError("TypeMismatchError", `${name} is a directory`);
    if (e === undefined && !o.create) throw domError("NotFoundError", `no file ${name}`);
    const entries = this.entries;
    const log = this.log ?? this.writes;
    const path = `${this.prefix}${name}`;
    return {
      kind: "file",
      name,
      async getFile() {
        const bytes = (entries.get(name) as Uint8Array | undefined) ?? new Uint8Array();
        return { text: async () => dec.decode(bytes), arrayBuffer: async () => bytes.slice().buffer };
      },
      async createWritable() {
        const parts: Uint8Array[] = [];
        return {
          async write(data: string | Uint8Array) {
            parts.push(typeof data === "string" ? enc.encode(data) : data);
          },
          async close() {
            const size = parts.reduce((n, p) => n + p.length, 0);
            const out = new Uint8Array(size);
            let o = 0;
            for (const p of parts) {
              out.set(p, o);
              o += p.length;
            }
            entries.set(name, out);
            log.push(path);
          },
        };
      },
    };
  }

  async removeEntry(name: string): Promise<void> {
    if (!this.entries.delete(name)) throw domError("NotFoundError", `no entry ${name}`);
  }

  async *values(): AsyncIterable<FileHandleLike | DirectoryHandleLike> {
    for (const [name, e] of this.entries) {
      yield e instanceof Map ? new FakeDirectory(name, e) : await this.getFileHandle(name);
    }
  }

  /** Test access: text of a file by path. */
  text(path: string): string | undefined {
    const bytes = this.bytes(path);
    return bytes ? dec.decode(bytes) : undefined;
  }

  bytes(path: string): Uint8Array | undefined {
    let dir: Map<string, Entry> = this.entries;
    const parts = path.split("/");
    for (const p of parts.slice(0, -1)) {
      const e = dir.get(p);
      if (!(e instanceof Map)) return undefined;
      dir = e;
    }
    const e = dir.get(parts[parts.length - 1]!);
    return e instanceof Uint8Array ? e : undefined;
  }

  /** Test access: writes a file by path, creating directories. */
  put(path: string, data: string | Uint8Array): void {
    let dir: Map<string, Entry> = this.entries;
    const parts = path.split("/");
    for (const p of parts.slice(0, -1)) {
      let e = dir.get(p);
      if (!(e instanceof Map)) dir.set(p, (e = new Map()));
      dir = e;
    }
    dir.set(parts[parts.length - 1]!, typeof data === "string" ? enc.encode(data) : data);
  }
}
