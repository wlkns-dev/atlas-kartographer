/**
 * @module tools/project/journal
 * Append-only change journal `.atlas/journal.jsonl` (MCP contract): one
 * JSON line per write with time, tool, operations and revisions.
 * @since 0.4.0
 */

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Operation } from "atlas-kartographer";

export const JOURNAL_PATH = ".atlas/journal.jsonl";

export interface JournalEntry {
  /** ISO 8601. */
  readonly time: string;
  /** Who wrote: e.g. "api", "cli:object create", "mcp:atlas_batch". */
  readonly tool: string;
  readonly action: "operations" | "asset.import" | "export" | "project.create" | "project.import";
  readonly operations?: readonly Operation[];
  readonly revisionBefore?: string;
  readonly revisionAfter?: string;
  /** Project-relative files written or removed. */
  readonly files: readonly string[];
}

export async function appendJournal(path: string, entry: JournalEntry): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `${JSON.stringify(entry)}\n`, "utf8");
}

/** Reads all journal entries (skips lines that are not valid JSON). */
export async function readJournal(path: string): Promise<JournalEntry[]> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  const out: JournalEntry[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as JournalEntry);
    } catch {
      // A torn last line (crash during append) must not make the journal unreadable.
    }
  }
  return out;
}
