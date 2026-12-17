/**
 * @module editor/store
 * Editor state: the open project, its source, the current map and the
 * selection. Every change goes through operations (ADR-0007); the store
 * keeps the snapshot of the last load/save to know what is unsaved.
 * @since 0.5.0
 */

import {
  applyOperations,
  computeRevision,
  type Diagnostic,
  type Operation,
  type OperationResult,
  type ProjectState,
} from "atlas-kartographer";
import { planSave, validateWithAssets, type ProjectSnapshot } from "./project/snapshot.js";
import type { ProjectSource } from "./project/source.js";

export interface StoreEvents {
  /** A project was opened or created. */
  open: { readonly name: string };
  /** The project state changed (operations, save). */
  change: { readonly revision: string };
  map: { readonly map: string | null };
  selection: { readonly id: string | null };
  saved: { readonly written: readonly string[] };
}

type Listener<T> = (e: T) => void;

export interface OpenProject {
  readonly snapshot: ProjectSnapshot;
  /** null: new or uploaded project without a place to save in place. */
  readonly source: ProjectSource | null;
  /** File or directory name for the title. */
  readonly name: string;
}

export class EditorStore {
  #open: OpenProject | null = null;
  #state: ProjectState | null = null;
  #diagnostics: readonly Diagnostic[] = [];
  #map: string | null = null;
  #selection: string | null = null;
  readonly #listeners = new Map<keyof StoreEvents, Set<Listener<never>>>();

  on<K extends keyof StoreEvents>(event: K, listener: Listener<StoreEvents[K]>): () => void {
    let set = this.#listeners.get(event);
    if (!set) this.#listeners.set(event, (set = new Set()));
    set.add(listener as Listener<never>);
    return () => set.delete(listener as Listener<never>);
  }

  #emit<K extends keyof StoreEvents>(event: K, e: StoreEvents[K]): void {
    for (const l of this.#listeners.get(event) ?? []) (l as Listener<StoreEvents[K]>)(e);
  }

  get project(): OpenProject | null {
    return this.#open;
  }
  get state(): ProjectState | null {
    return this.#state;
  }
  get diagnostics(): readonly Diagnostic[] {
    return this.#diagnostics;
  }
  get map(): string | null {
    return this.#map;
  }
  get selection(): string | null {
    return this.#selection;
  }
  get revision(): string | null {
    return this.#state ? computeRevision(this.#state) : null;
  }
  get assets(): ReadonlyMap<string, Uint8Array> {
    return this.#open?.snapshot.assets ?? new Map();
  }

  /** Unsaved changes: files that differ from the last load/save (always true for new projects). */
  get dirty(): boolean {
    if (!this.#open || !this.#state) return false;
    if (!this.#open.source) return true;
    const plan = planSave(this.#open.snapshot, this.#state);
    return plan.writes.length > 0 || plan.removes.length > 0;
  }

  open(project: OpenProject): void {
    this.#open = project;
    this.#state = project.snapshot.state;
    this.#diagnostics = project.snapshot.diagnostics;
    this.#selection = null;
    this.#map = project.snapshot.state.maps[0]?.id ?? null;
    this.#emit("open", { name: project.name });
    this.#emit("map", { map: this.#map });
    this.#emit("selection", { id: null });
    this.#emit("change", { revision: this.revision! });
  }

  close(): void {
    this.#open = null;
    this.#state = null;
    this.#diagnostics = [];
    this.#map = null;
    this.#selection = null;
    this.#emit("map", { map: null });
    this.#emit("selection", { id: null });
  }

  /** After saving: the saved snapshot becomes the baseline. */
  saved(snapshot: ProjectSnapshot, source: ProjectSource, written: readonly string[]): void {
    if (!this.#open) return;
    this.#open = { snapshot, source, name: source.name };
    this.#emit("saved", { written });
    this.#emit("change", { revision: this.revision! });
  }

  /** Applies operations atomically; on failure nothing changes. */
  apply(ops: readonly Operation[]): OperationResult {
    if (!this.#state) throw new Error("No project is open");
    const r = applyOperations(this.#state, ops);
    if (!r.ok) return r;
    this.#state = r.state;
    this.#diagnostics = validateWithAssets(r.state, this.assets);
    if (this.#map !== null && !r.state.maps.some((m) => m.id === this.#map)) this.setMap(r.state.maps[0]?.id ?? null);
    if (this.#selection !== null && !this.#exists(this.#selection)) this.select(null);
    this.#emit("change", { revision: r.revision });
    return r;
  }

  setMap(id: string | null): void {
    if (id === this.#map) return;
    if (id !== null && !this.#state?.maps.some((m) => m.id === id)) throw new Error(`Unknown map '${id}'`);
    this.#map = id;
    this.#selection = null;
    this.#emit("map", { map: id });
    this.#emit("selection", { id: null });
  }

  select(id: string | null): void {
    if (id === this.#selection) return;
    this.#selection = id;
    this.#emit("selection", { id });
  }

  #exists(id: string): boolean {
    const map = this.#state?.maps.find((m) => m.id === this.#map);
    return !!map && [...map.objects, ...map.areas, ...map.regions].some((x) => x.id === id);
  }
}
