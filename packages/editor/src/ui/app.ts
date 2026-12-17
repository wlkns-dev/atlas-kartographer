/**
 * @module editor/ui/app
 * The editor shell (brief §15): toolbar, left sidebar, interactive map,
 * properties, status bar; opening and saving projects.
 * @since 0.5.0
 */

import { isAtlasError, type Geometry, type Vec2 } from "atlas-kartographer";
import { createMapView, type MapView } from "atlas-kartographer/renderer";
import {
  bundleText,
  loadFromBundle,
  loadFromSource,
  newProject,
  saveToSource,
  type LoadResult,
  type ProjectSnapshot,
} from "../project/snapshot.js";
import { bundleSource, directorySource, type ProjectSource } from "../project/source.js";
import { EditorStore } from "../store.js";
import { choose, diagnosticsList, message, newProjectDialog } from "./dialogs.js";
import { clear, h } from "./dom.js";
import { renderLeft, renderRight } from "./panels.js";
import type { Platform } from "./platform.js";
import { T } from "./text.js";

export interface EditorOptions {
  readonly platform: Platform;
  /** Bundle of the example project (neutral archipelago). */
  readonly example?: unknown;
}

export interface Editor {
  readonly store: EditorStore;
  readonly actions: EditorActions;
  /** The current map view (null without a map). */
  view(): MapView | null;
  destroy(): void;
}

export interface EditorActions {
  newProject(): Promise<void>;
  openDirectory(): Promise<void>;
  openBundle(): Promise<void>;
  openExample(): Promise<void>;
  /** Opens a loaded project (used by the open actions and tests). */
  openSnapshot(snapshot: ProjectSnapshot, source: ProjectSource | null, name: string): void;
  save(): Promise<void>;
  saveAs(): Promise<void>;
  downloadBundle(): void;
  reload(): Promise<void>;
}

const MEDIA_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
};

/** A representative point of a geometry (point, or centre of its bounding box). */
function centreOf(g: Geometry): Vec2 {
  if (g.type === "Point") return g.coordinates;
  const pts = (g.type === "LineString" ? g.coordinates : g.coordinates.flat()) as readonly Vec2[];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

export function mountEditor(root: HTMLElement, options: EditorOptions): Editor {
  const store = new EditorStore();
  const { platform } = options;
  let view: MapView | null = null;
  let assetUrls = new Map<string, string>();
  let busy = false;
  /** True while the store pushes its selection into the view (ignore the echo). */
  let syncing = false;

  // ---- layout
  const button = (
    label: string,
    title: string,
    action: string,
    onclick: () => void,
    extra: Record<string, string | boolean> = {},
  ) => h("button", { type: "button", class: "ae-btn", title, "data-action": action, onclick, ...extra }, label);
  const projectName = h("span", { class: "ae-project-name" }, T.status.noProject);
  const dirtyDot = h("span", { class: "ae-dirty", title: T.status.unsaved, hidden: true });
  const fileGroup = h(
    "div",
    { class: "ae-group", role: "group", "aria-label": "Datei" },
    button(T.file.new, T.file.newTitle, "new", () => void run(actions.newProject)),
    button(T.file.open, T.file.openTitle, "open", () => void run(actions.openDirectory), {
      disabled: !platform.pickDirectory,
    }),
    button(T.file.openBundle, T.file.openBundleTitle, "open-bundle", () => void run(actions.openBundle)),
    options.example ? button(T.file.example, T.file.exampleTitle, "example", () => void run(actions.openExample)) : "",
  );
  const saveButton = button(T.file.save, T.file.saveTitle, "save", () => void run(actions.save), { disabled: true });
  const saveAsButton = button(T.file.saveAs, T.file.saveAsTitle, "save-as", () => void run(actions.saveAs), {
    disabled: true,
  });
  const downloadButton = button(
    T.file.download,
    T.file.downloadTitle,
    "download",
    () => void run(async () => actions.downloadBundle()),
    {
      disabled: true,
    },
  );
  const saveGroup = h(
    "div",
    { class: "ae-group", role: "group", "aria-label": "Speichern" },
    saveButton,
    saveAsButton,
    downloadButton,
  );
  const toolButton = (label: string, tool: string, active = false) =>
    h(
      "button",
      {
        type: "button",
        class: `ae-btn ae-tool${active ? " ae-active" : ""}`,
        "data-tool": tool,
        "aria-pressed": active ? "true" : "false",
        disabled: !active,
        title: active ? label : `${label} – ${T.tools.later}`,
      },
      label,
    );
  const toolGroup = h(
    "div",
    { class: "ae-group", role: "toolbar", "aria-label": "Werkzeuge" },
    toolButton(T.tools.select, "select", true),
    toolButton(T.tools.move, "move"),
    toolButton(T.tools.marker, "marker"),
    toolButton(T.tools.line, "line"),
    toolButton(T.tools.area, "area"),
  );
  const zoomGroup = h(
    "div",
    { class: "ae-map-controls", role: "group", "aria-label": "Ansicht" },
    button("−", T.view.zoomOut, "zoom-out", () => zoomBy(1 / 1.25)),
    button("+", T.view.zoomIn, "zoom-in", () => zoomBy(1.25)),
    button("⤢", T.view.fit, "fit", () => view?.fit()),
  );
  const toolbar = h(
    "header",
    { class: "ae-toolbar" },
    h("div", { class: "ae-brand" }, h("strong", {}, "Atlas"), projectName, dirtyDot),
    fileGroup,
    saveGroup,
    toolGroup,
  );
  const left = h("aside", { class: "ae-left", "aria-label": "Projekt" });
  const right = h("aside", { class: "ae-right", "aria-label": T.panels.properties });
  const mapHost = h("div", { class: "ae-map-host" });
  const welcome = h(
    "div",
    { class: "ae-welcome" },
    h("h1", {}, T.welcome.title),
    h("p", {}, T.welcome.text),
    h(
      "div",
      { class: "ae-group" },
      button(T.file.new, T.file.newTitle, "welcome-new", () => void run(actions.newProject)),
      button(T.file.open, T.file.openTitle, "welcome-open", () => void run(actions.openDirectory), {
        disabled: !platform.pickDirectory,
      }),
      button(T.file.openBundle, T.file.openBundleTitle, "welcome-bundle", () => void run(actions.openBundle)),
      options.example
        ? button(T.file.example, T.file.exampleTitle, "welcome-example", () => void run(actions.openExample))
        : "",
    ),
    platform.pickDirectory ? "" : h("p", { class: "ae-muted" }, T.dialog.noDirectoryApi),
  );
  const center = h("main", { class: "ae-map", "aria-label": "Karte" }, mapHost, welcome, zoomGroup);
  const coords = h("span", { class: "ae-coords", title: T.status.coords }, "–");
  const zoom = h("span", { class: "ae-zoom", title: T.status.zoom }, "–");
  const validation = h("button", { type: "button", class: "ae-validation", "data-action": "diagnostics" }, "–");
  const sourceInfo = h("span", { class: "ae-source" }, "");
  const notice = h("span", { class: "ae-notice", role: "status", "aria-live": "polite" }, "");
  const status = h("footer", { class: "ae-status" }, coords, zoom, validation, sourceInfo, notice);
  const app = h("div", { class: "ae-app" }, toolbar, left, center, right, status);
  root.append(app);

  // ---- helpers
  const notify = (text: string) => {
    notice.textContent = text;
  };
  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await action();
    } catch (e) {
      await message(
        T.dialog.errorTitle,
        h(
          "div",
          {},
          h("p", {}, isAtlasError(e) ? `${e.code}: ${e.message}` : String((e as Error)?.message ?? e)),
          isAtlasError(e) && e.hint ? h("p", { class: "ae-muted" }, e.hint) : "",
        ),
      );
    } finally {
      busy = false;
    }
  }
  function zoomBy(f: number) {
    if (view) view.zoomTo(view.getCamera().zoom * f);
  }
  async function confirmDiscard(): Promise<boolean> {
    if (!store.dirty) return true;
    return (
      (await choose(T.dialog.discardTitle, T.dialog.discardText, [
        { label: T.dialog.cancel, value: "cancel" },
        { label: T.dialog.discard, value: "discard", danger: true },
      ])) === "discard"
    );
  }
  async function opened(result: LoadResult, source: ProjectSource | null, name: string) {
    if (!result.ok) {
      await message(T.dialog.loadFailedTitle, diagnosticsList(result.diagnostics));
      return;
    }
    actions.openSnapshot(result.snapshot, source, name);
  }
  const assetHref = (path: string) => assetUrls.get(path);
  function rebuildAssets() {
    for (const url of assetUrls.values()) URL.revokeObjectURL(url);
    assetUrls = new Map();
    for (const [path, bytes] of store.assets) {
      const type = MEDIA_TYPES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
      assetUrls.set(path, URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type })));
    }
  }

  // ---- map view
  function mountView() {
    view?.destroy();
    view = null;
    clear(mapHost);
    const state = store.state;
    const map = store.map;
    welcome.hidden = !!state && !!map;
    zoomGroup.hidden = !welcome.hidden;
    if (state && !map) {
      clear(welcome);
      welcome.append(h("h1", {}, state.project.name), h("p", {}, T.welcome.noMaps));
    }
    if (!state || !map) {
      coords.textContent = "–";
      zoom.textContent = "–";
      return;
    }
    view = createMapView(mapHost, state, { map, assets: assetHref, idPrefix: "ae-map" });
    view.on("select", (e) => {
      if (!syncing) store.select(e.id);
    });
    view.on("camera", (e) => (zoom.textContent = `${Math.round(e.camera.zoom * 100)} %`));
    zoom.textContent = `${Math.round(view.getCamera().zoom * 100)} %`;
  }
  mapHost.addEventListener("pointermove", (e) => {
    if (!view) return;
    const r = mapHost.getBoundingClientRect();
    const [x, y] = view.screenToWorld([e.clientX - r.left, e.clientY - r.top]);
    coords.textContent = `${Math.round(x * 10) / 10}, ${Math.round(y * 10) / 10}`;
  });
  mapHost.addEventListener("pointerleave", () => (coords.textContent = "–"));

  // ---- rendering
  const callbacks = {
    focusItem(id: string) {
      store.select(id);
      const map = store.state?.maps.find((m) => m.id === store.map);
      const item = map?.objects.find((o) => o.id === id) ?? map?.areas.find((a) => a.id === id);
      if (view && item) view.centerOn(centreOf(item.geometry));
    },
    focusRegion(id: string) {
      store.select(id);
      view?.fit({ region: id });
    },
  };
  function renderChrome() {
    const p = store.project;
    projectName.textContent = store.state ? store.state.project.name : T.status.noProject;
    document.title = store.state ? `${store.state.project.name} – ${T.appName}` : T.appName;
    dirtyDot.hidden = !store.dirty;
    saveButton.disabled = !p;
    saveAsButton.disabled = !p || !platform.pickDirectory;
    downloadButton.disabled = !p;
    sourceInfo.textContent = !p
      ? ""
      : p.source?.kind === "directory"
        ? T.status.sourceDirectory(p.source.name)
        : p.source?.kind === "bundle"
          ? T.status.sourceBundle(p.name)
          : T.status.sourceNone;
    const errors = store.diagnostics.filter((d) => d.severity === "error").length;
    const warnings = store.diagnostics.filter((d) => d.severity === "warning").length;
    validation.textContent = !p
      ? "–"
      : errors + warnings === 0
        ? `✓ ${T.status.valid}`
        : [errors ? T.status.errors(errors) : "", warnings ? T.status.warnings(warnings) : ""]
            .filter(Boolean)
            .join(", ");
    validation.className = `ae-validation${errors ? " ae-error" : warnings ? " ae-warning" : ""}`;
  }
  validation.addEventListener("click", () => {
    if (store.diagnostics.length) void message(validation.textContent ?? "", diagnosticsList(store.diagnostics, 50));
  });
  const renderPanels = () => {
    renderLeft(left, store, callbacks);
    renderRight(right, store);
  };

  store.on("open", () => {
    rebuildAssets();
  });
  store.on("map", () => {
    mountView();
    renderPanels();
  });
  store.on("change", () => {
    if (view && store.state) view.setState(store.state);
    renderPanels();
    renderChrome();
  });
  store.on("selection", (e) => {
    if (view && view.getSelection() !== e.id) {
      const map = store.state?.maps.find((m) => m.id === store.map);
      // Only objects and areas are selectable in the view; regions are highlighted in the list.
      syncing = true;
      try {
        view.select(map && [...map.objects, ...map.areas].some((x) => x.id === e.id) ? e.id : null);
      } finally {
        syncing = false;
      }
    }
    renderPanels();
  });
  store.on("saved", (e) => notify(T.status.saved(e.written.length)));

  // ---- actions
  const actions: EditorActions = {
    async newProject() {
      if (!(await confirmDiscard())) return;
      const options = await newProjectDialog();
      if (options) actions.openSnapshot(newProject(options), null, options.name);
    },
    async openDirectory() {
      if (!platform.pickDirectory || !(await confirmDiscard())) return;
      const handle = await platform.pickDirectory();
      if (!handle) return;
      const source = directorySource(handle);
      await opened(await loadFromSource(source), source, source.name);
    },
    async openBundle() {
      if (!(await confirmDiscard())) return;
      const file = await platform.pickFile(".json,application/json");
      if (!file) return;
      await opened(loadFromBundle(await file.text(), file.name), bundleSource(file.name), file.name);
    },
    async openExample() {
      if (!(await confirmDiscard())) return;
      await opened(
        loadFromBundle(JSON.stringify(options.example), "neutral-archipelago.bundle.json"),
        null,
        "Beispiel",
      );
    },
    openSnapshot(snapshot, source, name) {
      store.open({ snapshot, source, name });
      notify(T.status.opened(name));
    },
    async save() {
      const p = store.project;
      const state = store.state;
      if (!p || !state) return;
      if (!p.source?.writable) {
        if (platform.pickDirectory) await actions.saveAs();
        else actions.downloadBundle();
        return;
      }
      try {
        const r = await saveToSource(p.source, p.snapshot, state);
        store.saved(r.snapshot, p.source, r.written);
      } catch (e) {
        if (!isAtlasError(e) || e.code !== "ATLAS_REVISION_CONFLICT") throw e;
        const files = (e.details as { files: string[] }).files;
        const choice = await choose(T.dialog.conflictTitle, T.dialog.conflictText(files), [
          { label: T.dialog.cancel, value: "cancel" },
          { label: T.dialog.reload, value: "reload" },
          { label: T.dialog.overwrite, value: "overwrite", danger: true },
        ]);
        if (choice === "reload") await actions.reload();
        if (choice === "overwrite") {
          const r = await saveToSource(p.source, p.snapshot, state, { force: true });
          store.saved(r.snapshot, p.source, r.written);
        }
      }
    },
    async saveAs() {
      const p = store.project;
      const state = store.state;
      if (!p || !state || !platform.pickDirectory) return;
      const handle = await platform.pickDirectory();
      if (!handle) return;
      const source = directorySource(handle);
      const entries = await source.list();
      if (entries.length) {
        const choice = await choose(T.dialog.notEmptyTitle, T.dialog.notEmptyText(source.name), [
          { label: T.dialog.cancel, value: "cancel" },
          { label: T.dialog.saveHere, value: "save", danger: true },
        ]);
        if (choice !== "save") return;
      }
      // Everything is new in the target: write all files and assets.
      const r = await saveToSource(source, { ...p.snapshot, raw: new Map() }, state, { force: true, full: true });
      store.saved(r.snapshot, source, r.written);
    },
    downloadBundle() {
      const state = store.state;
      if (!state) return;
      const name = `${state.project.id}.bundle.json`;
      platform.download(name, bundleText(state, store.assets));
      notify(T.status.downloaded(name));
    },
    async reload() {
      const p = store.project;
      if (!p?.source?.writable) return;
      await opened(await loadFromSource(p.source), p.source, p.name);
    },
  };

  // ---- keyboard and leaving
  const onKey = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === "s") {
      e.preventDefault();
      void run(actions.save);
    } else if (e.key === "o") {
      e.preventDefault();
      void run(actions.openDirectory);
    }
  };
  const onLeave = (e: BeforeUnloadEvent) => {
    if (store.dirty) e.preventDefault();
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("beforeunload", onLeave);

  mountView();
  renderChrome();

  return {
    store,
    actions,
    view: () => view,
    destroy() {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
      view?.destroy();
      for (const url of assetUrls.values()) URL.revokeObjectURL(url);
      app.remove();
    },
  };
}
