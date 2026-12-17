import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { MapDefinition, ProjectDefinition, ProjectState, RuntimeState } from "atlas-kartographer";

export const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
export const readText = (rel: string) => readFileSync(repoRoot + rel, "utf8");
export const readJson = <T = unknown>(rel: string): T => JSON.parse(readText(rel)) as T;

const ex = "examples/neutral-archipelago/";
export const EXAMPLE_FILES = {
  project: ex + "atlas.project.json",
  archipelago: ex + "maps/archipelago.map.json",
  harborTown: ex + "maps/harbor-town.map.json",
  state: ex + "runtime/sample.state.json",
};

/** Fresh, mutable copies of the neutral example. */
export function loadExample(): { state: ProjectState; runtime: RuntimeState } {
  return {
    state: {
      project: readJson<ProjectDefinition>(EXAMPLE_FILES.project),
      maps: [readJson<MapDefinition>(EXAMPLE_FILES.archipelago), readJson<MapDefinition>(EXAMPLE_FILES.harborTown)],
    },
    runtime: readJson<RuntimeState>(EXAMPLE_FILES.state),
  };
}

/** Deep clone that allows arbitrary edits in tests. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const mutable = <T>(v: T): any => JSON.parse(JSON.stringify(v));
