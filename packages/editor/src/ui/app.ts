/**
 * @module editor/ui/app
 * The editor shell (brief §15): toolbar, left sidebar, interactive map,
 * properties, status bar; opening and saving projects.
 * @since 0.5.0
 */

import { isAtlasError, type Geometry, type Operation, type Vec2 } from "atlas-kartographer";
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
import {
  assetPath,
  createLayer,
  createRegion,
  itemOf,
  objectTypesFor,
  removeItem,
  setBackground,
  slugify,
  sortedLayers,
  uniqueId,
  usedIds,
  type Filter,
} from "../edit/ops.js";
import { bundleSource, directorySource, type ProjectSource } from "../project/source.js";
import { EditorStore } from "../store.js";
import { choose, diagnosticsList, formDialog, message, newProjectDialog, validationDialog } from "./dialogs.js";
import { clear, h } from "./dom.js";
import { currentMap, renderLeft, renderRight, type PanelContext } from "./panels.js";
import type { Platform } from "./platform.js";
import { T } from "./text.js";
import { createTools, isDrawTool, TOOLS, type ToolId, type Tools } from "./tools.js";
import { TestSession } from "../test-mode.js";
import { renderTestPanel, type TestPanel, type TestPanelState } from "./test-panel.js";

export interface EditorOptions {
  readonly platform: Platform;
  /** Bundle of the example project (neutral archipelago). */
  readonly example?: unknown;
}

export interface Editor {
  readonly store: EditorStore;
  /** The test session while the test mode is on. */
  test(): TestSession | null;
  readonly actions: EditorActions;
  readonly tools: Tools;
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
  undo(): void;
  redo(): void;
  /** Deletes the selected object, area or region. */
  deleteSelection(): void;
  /** Enters or leaves the isolated test mode. */
  toggleTestMode(): void;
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
  const toolTitles: Record<ToolId, readonly [string, string]> = {
    select: [T.tools.select, T.tools.selectTitle],
    move: [T.tools.move, T.tools.moveTitle],
    marker: [T.tools.marker, T.tools.markerTitle],
    line: [T.tools.line, T.tools.lineTitle],
    area: [T.tools.area, T.tools.areaTitle],
  };
  const toolButtons = TOOLS.map((tool) =>
    h(
      "button",
      {
        type: "button",
        class: `ae-btn ae-tool${tool === "select" ? " ae-active" : ""}`,
        "data-tool": tool,
        "aria-pressed": tool === "select" ? "true" : "false",
        title: toolTitles[tool][1],
        disabled: true,
        onclick: () => setTool(tool),
      },
      toolTitles[tool][0],
    ),
  );
  const typeSelect = h("select", {
    class: "ae-tool-type",
    title: T.tools.type,
    "aria-label": T.tools.type,
    hidden: true,
  });
  const toolGroup = h(
    "div",
    { class: "ae-group", role: "toolbar", "aria-label": "Werkzeuge" },
    ...toolButtons,
    typeSelect,
  );
  const undoButton = button("↶", T.edit.undoTitle(null), "undo", () => actions.undo(), {
    disabled: true,
    "aria-label": T.edit.undo,
  });
  const redoButton = button("↷", T.edit.redoTitle(null), "redo", () => actions.redo(), {
    disabled: true,
    "aria-label": T.edit.redo,
  });
  const deleteButton = button("🗑", T.edit.deleteTitle, "delete", () => actions.deleteSelection(), {
    disabled: true,
    "aria-label": T.edit.delete,
  });
  const editGroup = h(
    "div",
    { class: "ae-group", role: "group", "aria-label": "Bearbeiten" },
    undoButton,
    redoButton,
    deleteButton,
  );
  const zoomGroup = h(
    "div",
    { class: "ae-map-controls", role: "group", "aria-label": "Ansicht" },
    button("−", T.view.zoomOut, "zoom-out", () => zoomBy(1 / 1.25)),
    button("+", T.view.zoomIn, "zoom-in", () => zoomBy(1.25)),
    button("⤢", T.view.fit, "fit", () => view?.fit()),
  );
  const testButton = button(T.test.mode, T.test.modeTitle, "test-mode", () => actions.toggleTestMode(), {
    disabled: true,
    "aria-pressed": "false",
  });
  const toolbar = h(
    "header",
    { class: "ae-toolbar" },
    h("div", { class: "ae-brand" }, h("strong", {}, "Atlas"), projectName, dirtyDot),
    fileGroup,
    saveGroup,
    editGroup,
    toolGroup,
    h("div", { class: "ae-group" }, testButton),
  );
  const filter: { query: string; type: string } = { query: "", type: "" };
  const searchInput = h("input", {
    type: "search",
    class: "ae-search",
    placeholder: T.panels.search,
    "aria-label": T.panels.search,
  });
  const filterType = h("select", { class: "ae-filter-type", "aria-label": T.props.type });
  searchInput.addEventListener("input", () => {
    filter.query = searchInput.value;
    renderPanels();
  });
  filterType.addEventListener("change", () => {
    filter.type = filterType.value;
    renderPanels();
  });
  const searchBar = h("div", { class: "ae-searchbar", hidden: true }, searchInput, filterType);
  const leftBody = h("div", { class: "ae-left-body" });
  const left = h("aside", { class: "ae-left", "aria-label": "Projekt" }, searchBar, leftBody);
  const right = h("aside", { class: "ae-right", "aria-label": T.panels.properties });
  const mapHost = h("div", { class: "ae-map-host" });
  const overlay = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  overlay.setAttribute("class", "ae-overlay");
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
  const center = h("main", { class: "ae-map", "aria-label": "Karte" }, mapHost, overlay, welcome, zoomGroup);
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
    view = createMapView(mapHost, displayState()!, { map, assets: assetHref, idPrefix: "ae-map" });
    view.on("select", (e) => {
      if (syncing) return;
      // Drawing tools click into the map: keep the store's selection.
      if (isDrawTool(tools.tool)) syncViewSelection();
      else store.select(e.id);
    });
    view.on("camera", (e) => {
      zoom.textContent = `${Math.round(e.camera.zoom * 100)} %`;
      tools.refresh();
    });
    zoom.textContent = `${Math.round(view.getCamera().zoom * 100)} %`;
  }
  // On the whole map area: the overlay with handles lies above the map host.
  center.addEventListener("pointermove", (e) => {
    if (!view) return;
    const r = mapHost.getBoundingClientRect();
    const [x, y] = view.screenToWorld([e.clientX - r.left, e.clientY - r.top]);
    coords.textContent = `${Math.round(x * 10) / 10}, ${Math.round(y * 10) / 10}`;
  });
  center.addEventListener("pointerleave", () => (coords.textContent = "–"));

  // ---- editing
  let activeLayer: string | null = null;
  function applyOps(ops: readonly Operation[], label: string): boolean {
    if (!store.state || ops.length === 0) return false;
    if (session) {
      notify(T.test.locked);
      return false;
    }
    const r = store.apply(ops, label);
    if (!r.ok) {
      notify(T.edit.failed(r.error.message));
      return false;
    }
    return true;
  }
  const typeOptions = (tool: ToolId): (readonly [string, string])[] => {
    const state = store.state;
    if (!state) return [];
    if (tool === "area") {
      const types = state.project.areaTypes ?? [];
      return types.length ? types.map((t) => [t.id, t.name] as const) : [["", T.tools.newType("Gebiet")]];
    }
    const geometry = tool === "marker" ? "Point" : "LineString";
    const types = objectTypesFor(state, geometry);
    return types.length
      ? types.map((t) => [t.id, t.name] as const)
      : [["", T.tools.newType(tool === "marker" ? "Marker" : "Linie")]];
  };
  const chosenType: Partial<Record<ToolId, string>> = {};
  function renderTypeSelect() {
    const tool = tools.tool;
    typeSelect.hidden = !isDrawTool(tool) || !store.state;
    if (typeSelect.hidden) return;
    const options = typeOptions(tool);
    const value = options.some(([v]) => v === chosenType[tool]) ? chosenType[tool]! : (options[0]?.[0] ?? "");
    typeSelect.replaceChildren(...options.map(([v, label]) => h("option", { value: v, selected: v === value }, label)));
    typeSelect.value = value;
  }
  typeSelect.addEventListener("change", () => (chosenType[tools.tool] = typeSelect.value));
  function setTool(tool: ToolId) {
    tools.setTool(tool);
    for (const b of toolButtons) {
      const on = b.dataset.tool === tool;
      b.classList.toggle("ae-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    }
    renderTypeSelect();
    notify("");
  }
  function syncViewSelection() {
    if (!view) return;
    const map = currentMap(store);
    const id = store.selection;
    // Only objects and areas are selectable in the view; regions are highlighted in the list.
    syncing = true;
    try {
      view.select(map && id && [...map.objects, ...map.areas].some((x) => x.id === id) ? id : null);
    } finally {
      syncing = false;
    }
  }
  const imageSize = (bytes: Uint8Array, type: string): Promise<{ width: number; height: number }> =>
    new Promise((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(T.edit.imageUnreadable));
      };
      img.src = url;
    });

  const ctx: PanelContext = {
    store,
    get testing() {
      return session !== null;
    },
    displayMap() {
      return session && store.map ? session.map(store.map).view() : currentMap(store);
    },
    toggleLayer(id) {
      const map = currentMap(store);
      const layer = map?.layers.find((l) => l.id === id);
      if (!map || !layer) return;
      if (session) {
        session.toggleLayer(map.id, id);
        testChanged();
        return;
      }
      ctx.apply(
        [{ op: "layer.update", map: map.id, id, set: { visible: layer.visible === false ? null : false } }],
        T.history.layerVisible(layer.name),
      );
    },
    get filter(): Filter {
      return filter;
    },
    get activeLayer() {
      return activeLayer;
    },
    setActiveLayer(id) {
      activeLayer = id;
      renderPanels();
    },
    focusItem(id: string) {
      store.select(id);
      const map = currentMap(store);
      const item = map?.objects.find((o) => o.id === id) ?? map?.areas.find((a) => a.id === id);
      if (view && item) view.centerOn(centreOf(item.geometry));
    },
    focusRegion(id: string) {
      store.select(id);
      view?.fit({ region: id });
    },
    apply(ops, label) {
      panelEdit = true;
      try {
        return applyOps(ops, label);
      } finally {
        panelEdit = false;
      }
    },
    notify,
    addMap() {
      void run(async () => {
        const v = await formDialog(T.panels.addMap.replace("+ ", ""), [
          { name: "name", label: T.props.name, value: "Neue Karte" },
          { name: "width", label: T.props.width, type: "number", value: 1000, row: 1 },
          { name: "height", label: T.props.height, type: "number", value: 1000, row: 1 },
        ]);
        const state = store.state;
        if (!v || !state) return;
        const name = String(v.name);
        const mapId = uniqueId(slugify(name, "map"), usedIds(state));
        if (
          applyOps(
            [
              {
                op: "map.create",
                value: { id: mapId, name, bounds: { x: 0, y: 0, width: Number(v.width), height: Number(v.height) } },
              },
            ],
            T.history.mapCreate(name),
          )
        )
          store.setMap(mapId);
      });
    },
    addRegion() {
      void run(async () => {
        const map = currentMap(store);
        if (!map) return;
        const b = map.bounds;
        const v = await formDialog(T.panels.addRegion.replace("+ ", ""), [
          { name: "name", label: T.props.name, value: `Region ${map.regions.length + 1}` },
          { name: "x", label: T.props.x, type: "number", value: b.x, row: 1 },
          { name: "y", label: T.props.y, type: "number", value: b.y, row: 1 },
          { name: "width", label: T.props.width, type: "number", value: b.width, row: 2 },
          { name: "height", label: T.props.height, type: "number", value: b.height, row: 2 },
          { name: "extend", label: T.props.extend, type: "checkbox", value: true },
        ]);
        if (!v || !store.state) return;
        const created = createRegion(
          store.state,
          map.id,
          String(v.name),
          { x: Number(v.x), y: Number(v.y), width: Number(v.width), height: Number(v.height) },
          v.extend === true,
        );
        if (applyOps(created.ops, T.history.regionCreate(String(v.name)))) store.select(created.id);
      });
    },
    addLayer() {
      const state = store.state;
      const map = currentMap(store);
      if (!state || !map) return;
      const created = createLayer(state, map.id);
      const name = (created.ops[0] as { value: { name: string } }).value.name;
      if (applyOps(created.ops, T.history.layerCreate(name))) ctx.setActiveLayer(created.id);
    },
    renameLayer(id) {
      void run(async () => {
        const map = currentMap(store);
        const layer = map?.layers.find((l) => l.id === id);
        if (!map || !layer) return;
        const v = await formDialog(
          T.panels.renameLayer,
          [{ name: "name", label: T.props.name, value: layer.name }],
          T.props.apply,
        );
        if (v && String(v.name) && v.name !== layer.name)
          applyOps(
            [{ op: "layer.update", map: map.id, id, set: { name: String(v.name) } }],
            T.history.layerRename(String(v.name)),
          );
      });
    },
    importBackground(regionId) {
      void run(async () => {
        const map = currentMap(store);
        const region = map?.regions.find((r) => r.id === regionId);
        if (!map || !region) return;
        const file = await platform.pickFile("image/png,image/jpeg,image/webp,image/svg+xml");
        if (!file) return;
        const path = assetPath(file.name, store.assets.keys());
        if (!path) {
          notify(T.edit.invalidImage);
          return;
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const type = MEDIA_TYPES[path.split(".").pop()!] ?? "application/octet-stream";
        const size = await imageSize(bytes, type);
        store.addAsset(path, bytes);
        rebuildAssets();
        applyOps([setBackground(map, regionId, path, size.width, size.height)], T.history.background(region.name));
      });
    },
    deleteItem(id) {
      const map = currentMap(store);
      const found = map ? itemOf(map, id) : null;
      const op = map ? removeItem(map, id) : null;
      if (op && found) applyOps([op], T.history.remove(found.item.name));
    },
  };
  // ---- test mode (ATLAS-019): a separate Atlas instance; the store is never changed
  let session: TestSession | null = null;
  let testPanel: TestPanel | null = null;
  let testPanelMap: string | null = null;
  const testState: TestPanelState = {
    conditions: {},
    count: 5,
    seed: "1",
    type: "",
    showConditions: true,
    result: null,
    probe: null,
  };
  const displayState = () => session?.state() ?? store.state;
  function testChanged() {
    if (session && store.map && testState.probe) {
      testState.probe = {
        point: testState.probe.point,
        check: session.validate(store.map, testState.probe.point, testState.conditions),
      };
    }
    if (view && session) view.setState(session.state());
    renderPanels();
    tools.refresh();
  }
  const SVG = "http://www.w3.org/2000/svg";
  function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
    const el = document.createElementNS(SVG, tag) as SVGElement;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }
  function decorate(screen: (p: Vec2) => Vec2): SVGElement[] {
    if (!session || !store.map || !view) return [];
    const out: SVGElement[] = [];
    if (testState.showConditions) {
      const shapes = session.shapes(store.map, testState.conditions);
      const scale = view.getCamera().zoom;
      const path = (rings: readonly (readonly Vec2[])[]) =>
        rings.map((r) => `M${r.map((p) => screen(p).join(",")).join("L")}Z`).join("");
      for (const r of shapes.regions) {
        const [x, y] = screen([r.x, r.y]);
        out.push(svgEl("rect", { x, y, width: r.width * scale, height: r.height * scale, class: "ae-cond-region" }));
      }
      for (const rings of shapes.include) out.push(svgEl("path", { d: path(rings), class: "ae-cond-include" }));
      for (const rings of shapes.exclude) out.push(svgEl("path", { d: path(rings), class: "ae-cond-exclude" }));
      for (const c of shapes.circles) {
        const [cx, cy] = screen(c.center);
        out.push(svgEl("circle", { cx, cy, r: c.radius * scale, class: "ae-cond-distance", "data-around": c.id }));
      }
    }
    if (testState.probe) {
      const [cx, cy] = screen(testState.probe.point);
      out.push(
        svgEl("circle", { cx, cy, r: 7, class: `ae-probe ${testState.probe.check.valid ? "ae-ok" : "ae-error"}` }),
      );
    }
    return out;
  }
  function renderTestRight() {
    if (!session || !store.map) return;
    if (testPanel && testPanelMap === store.map) {
      testPanel.update();
      return;
    }
    testPanelMap = store.map;
    testPanel = renderTestPanel(right, {
      session,
      map: store.map,
      state: testState,
      selection: () => store.selection,
      select: (id) => store.select(id),
      changed: testChanged,
      generate() {
        if (!session || !store.map) return;
        const r = session.generate(
          store.map,
          testState.conditions,
          { count: testState.count, ...(testState.type ? { type: testState.type } : {}) },
          testState.seed || undefined,
        );
        testState.result = r;
        notify(T.test.placed(r.created.length, r.requested, r.attempts));
        testChanged();
      },
      toggleVisible(id) {
        if (session && store.map && session.toggleVisible(store.map, id)) testChanged();
      },
      remove(id) {
        if (session && store.map && session.remove(store.map, id)) {
          store.select(null);
          testChanged();
        }
      },
      reset() {
        session?.reset();
        testState.result = null;
        testState.probe = null;
        if (store.selection && store.map && !currentMap(store)?.objects.some((o) => o.id === store.selection))
          store.select(null);
        testChanged();
      },
      exit: () => actions.toggleTestMode(),
    });
  }

  const tools = createTools({
    store,
    view: () => view,
    container: mapHost,
    overlay,
    typeFor: (tool) => (isDrawTool(tool) && typeSelect.value ? typeSelect.value : undefined),
    activeLayer: () => activeLayer,
    apply: applyOps,
    notify,
    test: {
      active: () => session !== null,
      movable: (id) =>
        session && store.map && session.isTestObject(store.map, id)
          ? session.map(store.map).objects.get(id)
          : undefined,
      move(id, geometry) {
        if (!session || !store.map || !session.move(store.map, id, geometry)) return;
        view?.setState(session.state());
        testPanel?.update();
      },
      probe(p) {
        if (!session || !store.map) return;
        store.select(null);
        testState.probe = { point: p, check: session.validate(store.map, p, testState.conditions) };
        testPanel?.update();
        tools.refresh();
      },
      decorate,
    },
  });

  // ---- rendering
  function renderChrome() {
    const p = store.project;
    projectName.textContent = store.state ? store.state.project.name : T.status.noProject;
    document.title = store.state ? `${store.state.project.name} – ${T.appName}` : T.appName;
    dirtyDot.hidden = !store.dirty;
    saveButton.disabled = !p;
    saveAsButton.disabled = !p || !platform.pickDirectory;
    downloadButton.disabled = !p;
    for (const b of toolButtons)
      b.disabled = !store.map || (!!session && b.dataset.tool !== "select" && b.dataset.tool !== "move");
    testButton.disabled = !store.map;
    testButton.setAttribute("aria-pressed", session ? "true" : "false");
    testButton.classList.toggle("ae-active", !!session);
    app.classList.toggle("ae-testing", !!session);
    undoButton.disabled = !store.canUndo || !!session;
    redoButton.disabled = !store.canRedo || !!session;
    undoButton.title = T.edit.undoTitle(store.undoLabel);
    redoButton.title = T.edit.redoTitle(store.redoLabel);
    deleteButton.disabled =
      !store.selection || (!!session && !(store.map && session.isTestObject(store.map, store.selection)));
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
    if (!store.diagnostics.length) return;
    void run(async () => {
      const d = await validationDialog(
        `${T.dialog.validationTitle}: ${validation.textContent ?? ""}`,
        store.diagnostics,
      );
      if (d) jumpTo(d.map!, d.id!);
    });
  });
  /** Shows a finding: its map, the item selected and in view. */
  function jumpTo(mapId: string, id: string) {
    if (!store.state?.maps.some((m) => m.id === mapId)) return;
    if (store.map !== mapId) store.setMap(mapId);
    const map = currentMap(store)!;
    const found = itemOf(map, id);
    if (found?.kind === "region") ctx.focusRegion(id);
    else if (found) ctx.focusItem(id);
    else {
      store.select(null);
      notify(`${id} (${mapId})`);
    }
  }
  /**
   * Re-renders the sidebars. After an edit from the panels, the properties
   * panel showing the same item is kept (its inputs already show the edit and
   * Tab moves on; browsers commit `change` after the focus left the field) and
   * re-rendered once the focus is outside of it.
   */
  let rightKey = "";
  let rightStale = false;
  let panelEdit = false;
  const refreshStaleRight = () => {
    if (rightStale && !right.contains(document.activeElement)) {
      rightKey = "";
      renderPanels();
    }
  };
  const renderPanels = () => {
    const map = currentMap(store);
    if (map && !map.layers.some((l) => l.id === activeLayer)) activeLayer = sortedLayers(map).at(-1)?.id ?? null;
    searchBar.hidden = !map;
    const types = map ? [...new Set([...map.objects, ...map.areas].map((x) => x.type))].sort() : [];
    if (filter.type && !types.includes(filter.type)) filter.type = "";
    filterType.replaceChildren(
      h("option", { value: "" }, T.panels.allTypes),
      ...types.map((t) => h("option", { value: t, selected: t === filter.type }, t)),
    );
    filterType.value = filter.type;
    renderLeft(leftBody, ctx);
    if (session) {
      renderTestRight();
      return;
    }
    const key = `${store.map}/${store.selection}`;
    if (key === rightKey && (panelEdit || right.contains(document.activeElement))) {
      rightStale = true;
      setTimeout(refreshStaleRight, 0);
      return;
    }
    rightKey = key;
    rightStale = false;
    renderRight(right, ctx);
  };
  right.addEventListener("focusout", () => setTimeout(refreshStaleRight, 0));

  store.on("open", () => {
    if (session) leaveTest();
    rebuildAssets();
    setTool("select");
  });
  store.on("map", () => {
    tools.cancel();
    activeLayer = null;
    mountView();
    renderPanels();
    tools.refresh();
  });
  store.on("change", () => {
    if (view && store.state) view.setState(displayState()!);
    renderPanels();
    renderChrome();
    renderTypeSelect();
    tools.refresh();
  });
  store.on("selection", (e) => {
    if (view && view.getSelection() !== e.id) syncViewSelection();
    renderPanels();
    renderChrome();
    tools.refresh();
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
        const r = await saveToSource(p.source, p.snapshot, state, { assets: store.assets });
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
          const r = await saveToSource(p.source, p.snapshot, state, { force: true, assets: store.assets });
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
      const r = await saveToSource(source, { ...p.snapshot, raw: new Map() }, state, {
        force: true,
        full: true,
        assets: store.assets,
      });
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
    undo() {
      if (tools.cancel()) return;
      const label = store.undo();
      if (label !== null) notify(T.edit.undone(label));
    },
    redo() {
      const label = store.redo();
      if (label !== null) notify(T.edit.redone(label));
    },
    deleteSelection() {
      const id = store.selection;
      if (!id) return;
      if (session) {
        if (store.map && session.remove(store.map, id)) {
          store.select(null);
          testChanged();
        }
        return;
      }
      ctx.deleteItem(id);
    },
    toggleTestMode() {
      if (session) {
        leaveTest();
        return;
      }
      if (!store.state || !store.map) return;
      tools.cancel();
      setTool("select");
      session = new TestSession(store.state, testState.seed || 1);
      testState.result = null;
      testState.probe = null;
      testPanel = null;
      notify(T.test.banner);
      view?.setState(session.state());
      renderPanels();
      renderChrome();
      tools.refresh();
    },
  };
  function leaveTest() {
    session = null;
    testPanel = null;
    testState.probe = null;
    testState.result = null;
    const map = currentMap(store);
    if (store.selection && map && !itemOf(map, store.selection)) store.select(null);
    rightKey = "";
    if (view && store.state) view.setState(store.state);
    notify("");
    renderPanels();
    renderChrome();
    tools.refresh();
  }

  // ---- keyboard and leaving
  const TOOL_KEYS: Record<string, ToolId> = { v: "select", m: "move", p: "marker", l: "line", g: "area" };
  const onKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    const typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    if (document.querySelector("dialog[open]")) return;
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        void run(actions.save);
      } else if (key === "o") {
        e.preventDefault();
        void run(actions.openDirectory);
      } else if (session && !typing && (key === "z" || key === "y")) {
        e.preventDefault();
        notify(T.test.locked);
      } else if (!typing && store.state && ((key === "z" && e.shiftKey) || key === "y")) {
        e.preventDefault();
        actions.redo();
      } else if (!typing && store.state && key === "z") {
        e.preventDefault();
        actions.undo();
      }
      return;
    }
    if (typing || e.altKey || !store.map) return;
    if (e.key === "Escape") {
      if (session && testState.probe) {
        testState.probe = null;
        testPanel?.update();
        tools.refresh();
      } else if (!tools.cancel()) store.select(null);
    } else if (e.key.toLowerCase() === "t" && !e.shiftKey) {
      actions.toggleTestMode();
    } else if (e.key === "Enter" && tools.draft.length) {
      e.preventDefault();
      tools.finish();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      actions.deleteSelection();
    } else if (TOOL_KEYS[e.key.toLowerCase()] && !e.shiftKey) {
      const tool = TOOL_KEYS[e.key.toLowerCase()]!;
      if (!session || tool === "select" || tool === "move") setTool(tool);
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
    tools,
    test: () => session,
    view: () => view,
    destroy() {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
      tools.destroy();
      view?.destroy();
      for (const url of assetUrls.values()) URL.revokeObjectURL(url);
      app.remove();
    },
  };
}
