/**
 * @module renderer/view/map-view
 * `createMapView`: mounts a scene into a container and adds camera control
 * (pointer drag, wheel, pinch, keyboard), hover, focus and selection with
 * typed events (ADR-0005). Interaction events never change data; the
 * consumer decides what an activation means.
 *
 * Rendering: camera, data or option changes re-render the scene; changes of
 * interaction or consumer states only replace the affected object nodes
 * (plus the label and diagnostics groups). Keyboard focus survives both.
 * @since 0.1.0
 */

import {
  fitCamera,
  screenToWorld,
  worldToScreen,
  zoomAt,
  panBy,
  type Camera,
  type Viewport,
} from "../../core/coords/camera.js";
import { AtlasError } from "../../core/errors.js";
import type { Vec2 } from "../../core/geometry/vec.js";
import type { MapDefinition, ProjectState } from "../../core/model/types.js";
import { buildSceneModel, type AssetHrefResolver, type SceneModel, type SceneOptions } from "../scene/model.js";
import type { SceneTheme } from "../scene/style.js";
import { renderSceneSvg } from "../scene/svg.js";
import {
  composeStates,
  fitTargetBounds,
  hitTest,
  keyAction,
  limitCamera,
  pinchCamera,
  wheelZoomFactor,
  zoomLimits,
  type FitTarget,
  type InteractionState,
  type ViewLimitsOptions,
} from "./logic.js";

export interface MapViewOptions extends ViewLimitsOptions {
  readonly map: string;
  /** Initial camera; default: the whole map. */
  readonly camera?: Camera;
  readonly theme?: SceneTheme;
  readonly assets?: AssetHrefResolver;
  /** Further scene options (layers, grid, showIds, diagnostics, ...). */
  readonly scene?: Omit<SceneOptions, "states" | "assets" | "idPrefix" | "cull">;
  /** All enabled by default. */
  readonly interaction?: {
    readonly pan?: boolean;
    readonly zoom?: boolean;
    readonly keyboard?: boolean;
    readonly select?: boolean;
  };
  /** Prefix of element ids; default "atlas-view-<n>". */
  readonly idPrefix?: string;
}

export interface MapViewEvents {
  hover: { readonly id: string | null };
  focus: { readonly id: string | null };
  select: { readonly id: string | null; readonly previous: string | null };
  activate: { readonly id: string; readonly via: "pointer" | "keyboard" };
  camera: { readonly camera: Camera };
}

export type Unsubscribe = () => void;

export interface MapView {
  on<K extends keyof MapViewEvents>(event: K, listener: (e: MapViewEvents[K]) => void): Unsubscribe;
  getCamera(): Camera;
  setCamera(camera: Camera): void;
  centerOn(world: Vec2, zoom?: number): void;
  /** Sets the zoom keeping `anchor` (screen point, default: centre) fixed. */
  zoomTo(zoom: number, anchor?: Vec2): void;
  fit(target?: FitTarget, options?: { padding?: number }): void;
  /** Back to the initial camera. */
  reset(): void;
  screenToWorld(p: Vec2): Vec2;
  worldToScreen(p: Vec2): Vec2;
  /** Interactive object at a screen point (topmost), or null. */
  hitTest(p: Vec2, tolerance?: number): string | null;
  select(id: string | null): void;
  getSelection(): string | null;
  /** Consumer states of an object (e.g. ["current"]), applied before interaction states. */
  setObjectStates(id: string, states: readonly string[] | null): void;
  /** New definitions (e.g. after applyOperations). Interaction state of removed objects is dropped. */
  setState(state: ProjectState): void;
  setMap(mapId: string): void;
  setTheme(theme: SceneTheme | undefined): void;
  setSceneOptions(options: MapViewOptions["scene"]): void;
  getModel(): SceneModel | null;
  refresh(): void;
  destroy(): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const DRAG_THRESHOLD = 4;
let counter = 0;

export function createMapView(container: HTMLElement, state: ProjectState, options: MapViewOptions): MapView {
  const io = { pan: true, zoom: true, keyboard: true, select: true, ...options.interaction };
  const idPrefix = options.idPrefix ?? `atlas-view-${++counter}`;
  let project = state;
  let mapId = options.map;
  let theme = options.theme;
  let sceneOptions = options.scene ?? {};
  let initialCamera = options.camera;
  const external: Record<string, readonly string[]> = {};
  let ui: InteractionState = { hover: null, focus: null, selected: null };
  let viewport: Viewport = measure();
  let camera: Camera;
  let model: SceneModel | null = null;
  let updating = false;
  let destroyed = false;
  const listeners = new Map<keyof MapViewEvents, Set<(e: never) => void>>();

  const root = document.createElementNS(SVG_NS, "svg");
  root.style.display = "block";
  root.style.touchAction = "none";
  root.style.userSelect = "none";
  root.style.outline = "none";
  container.appendChild(root);

  camera = limited(initialCamera ?? fitCamera(currentMap().bounds, safeViewport()));
  render();

  // ---------------------------------------------------------------- events
  const emit = <K extends keyof MapViewEvents>(event: K, payload: MapViewEvents[K]) => {
    for (const fn of [...(listeners.get(event) ?? [])]) (fn as (e: MapViewEvents[K]) => void)(payload);
  };

  function currentMap(): MapDefinition {
    const m = project.maps.find((x) => x.id === mapId);
    if (!m) {
      throw new AtlasError("ATLAS_MAP_UNKNOWN", `Unknown map '${mapId}'`, {
        details: { map: mapId },
        hint: `Known: ${project.maps.map((x) => x.id).join(", ")}`,
      });
    }
    return m;
  }

  function measure(): Viewport {
    return { width: container.clientWidth, height: container.clientHeight };
  }
  function safeViewport(): Viewport {
    return { width: Math.max(1, viewport.width), height: Math.max(1, viewport.height) };
  }
  function limited(c: Camera): Camera {
    return limitCamera(c, safeViewport(), currentMap(), options);
  }

  // ------------------------------------------------------------- rendering
  function buildModel(): SceneModel {
    return buildSceneModel({
      state: project,
      map: mapId,
      viewport: safeViewport(),
      camera,
      ...(theme ? { theme } : {}),
      options: {
        ...sceneOptions,
        states: composeStates(external, ui),
        ...(options.assets ? { assets: options.assets } : {}),
        idPrefix,
      },
    });
  }

  function parse(svg: string): SVGSVGElement {
    return new DOMParser().parseFromString(svg, "image/svg+xml").documentElement as unknown as SVGSVGElement;
  }

  function decorate(scope: ParentNode): void {
    if (!io.keyboard) return;
    for (const el of scope.querySelectorAll('[data-atlas-kind="object"][role="button"]'))
      el.setAttribute("tabindex", "0");
  }

  /** Runs a DOM swap, re-adds tabindex and restores keyboard focus to the element with the same id. */
  function swap(fn: () => void): void {
    const active = document.activeElement;
    const focusedId = active && root.contains(active) ? active.getAttribute("id") : null;
    const rootFocused = active === root;
    updating = true;
    try {
      fn();
      decorate(root);
      if (focusedId) (root.querySelector(`[id="${focusedId}"]`) as SVGElement | null)?.focus({ preventScroll: true });
      else if (rootFocused) root.focus({ preventScroll: true });
    } finally {
      updating = false;
    }
  }

  function render(): void {
    if (destroyed) return;
    if (viewport.width <= 0 || viewport.height <= 0) return;
    model = buildModel();
    const parsed = parse(renderSceneSvg(model));
    for (const name of ["width", "height", "viewBox", "data-atlas-map", "data-atlas-camera"]) {
      root.setAttribute(name, parsed.getAttribute(name) ?? "");
    }
    root.setAttribute("role", "application");
    root.setAttribute("aria-roledescription", "map");
    root.setAttribute("aria-label", currentMap().name);
    if (io.keyboard) root.setAttribute("tabindex", "0");
    const children = [...parsed.childNodes].map((n) => document.importNode(n, true));
    swap(() => root.replaceChildren(...children));
  }

  /** Replaces only the nodes of `ids` and the label / diagnostics groups. */
  function update(ids: readonly (string | null)[]): void {
    if (destroyed || !model) return;
    model = buildModel();
    const parsed = parse(renderSceneSvg(model));
    swap(() => {
      for (const id of new Set(ids)) {
        if (id === null) continue;
        const sel = `[id="${idPrefix}-o-${id}"]`;
        const next = parsed.querySelector(sel);
        const prev = root.querySelector(sel);
        if (next && prev) prev.replaceWith(document.importNode(next, true));
      }
      for (const cls of ["atlas-diagnostics", "atlas-labels", "atlas-debug"]) {
        const next = parsed.querySelector(`:scope > g.${cls}`);
        const prev = root.querySelector(`:scope > g.${cls}`);
        if (prev && next) prev.replaceWith(document.importNode(next, true));
        else if (prev) prev.remove();
        else if (next) root.appendChild(document.importNode(next, true));
      }
    });
  }

  function setUi(next: Partial<InteractionState>): void {
    const prev = ui;
    ui = { ...ui, ...next };
    update([prev.hover, prev.focus, prev.selected, ui.hover, ui.focus, ui.selected]);
  }

  function applyCamera(next: Camera): void {
    const c = limited(next);
    if (c.zoom === camera.zoom && c.center[0] === camera.center[0] && c.center[1] === camera.center[1]) return;
    camera = c;
    render();
    emit("camera", { camera });
  }

  // ---------------------------------------------------------------- input
  const local = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = root.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const objectIdOf = (target: EventTarget | null): string | null => {
    const el = target instanceof Element ? target.closest('[data-atlas-kind="object"][role="button"]') : null;
    return el && root.contains(el) ? el.getAttribute("data-atlas-id") : null;
  };

  const pointers = new Map<number, Vec2>();
  let press: { id: string | null; start: Vec2; moved: boolean } | null = null;

  function onPointerDown(e: PointerEvent): void {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) press = { id: objectIdOf(e.target), start: p, moved: false };
    else if (press) press.moved = true; // second finger: never a click
    try {
      root.setPointerCapture(e.pointerId);
    } catch {
      // synthetic events in tests have no active pointer
    }
  }

  function onPointerMove(e: PointerEvent): void {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    if (pointers.size >= 2 && io.zoom) {
      const ids = [...pointers.keys()].slice(0, 2);
      const before = ids.map((id) => pointers.get(id)!) as [Vec2, Vec2];
      pointers.set(e.pointerId, p);
      const after = ids.map((id) => pointers.get(id)!) as [Vec2, Vec2];
      applyCamera(
        pinchCamera(camera, safeViewport(), before, after, zoomLimits(currentMap(), safeViewport(), options)),
      );
      return;
    }
    pointers.set(e.pointerId, p);
    if (!press) return;
    if (!press.moved && Math.hypot(p[0] - press.start[0], p[1] - press.start[1]) > DRAG_THRESHOLD) press.moved = true;
    if (press.moved && io.pan) applyCamera(panBy(camera, [p[0] - prev[0], p[1] - prev[1]]));
  }

  function onPointerUp(e: PointerEvent): void {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size > 0 || !press) return;
    const p = press;
    press = null;
    if (p.moved || e.type === "pointercancel") return;
    const id = objectIdOf(e.target) ?? p.id;
    if (id !== null && id === p.id) {
      if (io.select) select(id);
      emit("activate", { id, via: "pointer" });
    } else if (io.select) {
      select(null);
    }
  }

  function onWheel(e: WheelEvent): void {
    if (!io.zoom) return;
    e.preventDefault();
    const vp = safeViewport();
    applyCamera(
      zoomAt(camera, vp, local(e), wheelZoomFactor(e.deltaY, e.deltaMode), zoomLimits(currentMap(), vp, options)),
    );
  }

  function onPointerOver(e: PointerEvent): void {
    const id = objectIdOf(e.target);
    if (id !== ui.hover) {
      setUi({ hover: id });
      emit("hover", { id });
    }
  }

  function onPointerLeave(): void {
    if (ui.hover !== null) {
      setUi({ hover: null });
      emit("hover", { id: null });
    }
  }

  function onFocusIn(e: FocusEvent): void {
    if (updating) return;
    const id = objectIdOf(e.target);
    if (id !== ui.focus) {
      setUi({ focus: id });
      emit("focus", { id });
    }
  }

  function onFocusOut(e: FocusEvent): void {
    if (updating) return;
    if (e.relatedTarget instanceof Node && root.contains(e.relatedTarget)) return; // focusin handles it
    if (ui.focus !== null) {
      setUi({ focus: null });
      emit("focus", { id: null });
    }
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (!io.keyboard || e.altKey || e.ctrlKey || e.metaKey) return;
    const id = objectIdOf(e.target);
    const action = keyAction(e.key, id !== null);
    if (!action) return;
    e.preventDefault();
    switch (action.type) {
      case "activate":
        if (io.select) select(id);
        emit("activate", { id: id!, via: "keyboard" });
        break;
      case "clear":
        if (io.select) select(null);
        break;
      case "pan":
        if (io.pan) applyCamera(panBy(camera, action.delta));
        break;
      case "zoom":
        if (io.zoom) view.zoomTo(camera.zoom * action.factor);
        break;
      case "reset":
        view.reset();
        break;
    }
  }

  const handlers: [string, EventListener, AddEventListenerOptions?][] = [
    ["pointerdown", onPointerDown as EventListener],
    ["pointermove", onPointerMove as EventListener],
    ["pointerup", onPointerUp as EventListener],
    ["pointercancel", onPointerUp as EventListener],
    ["pointerover", onPointerOver as EventListener],
    ["pointerleave", onPointerLeave as EventListener],
    ["wheel", onWheel as EventListener, { passive: false }],
    ["focusin", onFocusIn as EventListener],
    ["focusout", onFocusOut as EventListener],
    ["keydown", onKeyDown as EventListener],
  ];
  for (const [type, fn, opt] of handlers) root.addEventListener(type, fn, opt);

  const resizeObserver =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          const next = measure();
          if (next.width === viewport.width && next.height === viewport.height) return;
          viewport = next;
          if (next.width > 0 && next.height > 0) {
            camera = limited(camera);
            render();
          }
        })
      : null;
  resizeObserver?.observe(container);

  function select(id: string | null): void {
    if (id === ui.selected) return;
    const previous = ui.selected;
    setUi({ selected: id });
    emit("select", { id, previous });
  }

  /** Drops interaction states of objects that no longer exist. */
  function pruneUi(): void {
    const map = currentMap();
    const ids = new Set([...map.objects, ...map.areas].map((x) => x.id));
    const keep = (id: string | null) => (id !== null && ids.has(id) ? id : null);
    const previous = ui.selected;
    ui = { hover: keep(ui.hover), focus: keep(ui.focus), selected: keep(ui.selected) };
    if (previous !== ui.selected) emit("select", { id: null, previous });
  }

  const view: MapView = {
    on(event, listener) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      set.add(listener as (e: never) => void);
      return () => set.delete(listener as (e: never) => void);
    },
    getCamera: () => camera,
    setCamera: (c) => applyCamera(c),
    centerOn: (world, zoom) => applyCamera({ center: world, zoom: zoom ?? camera.zoom }),
    zoomTo(zoom, anchor) {
      const vp = safeViewport();
      const a = anchor ?? [vp.width / 2, vp.height / 2];
      applyCamera(zoomAt(camera, vp, a, zoom / camera.zoom, zoomLimits(currentMap(), vp, options)));
    },
    fit(target = "map", o = {}) {
      applyCamera(fitCamera(fitTargetBounds(currentMap(), target), safeViewport(), { padding: o.padding ?? 24 }));
    },
    reset() {
      applyCamera(initialCamera ?? fitCamera(currentMap().bounds, safeViewport()));
    },
    screenToWorld: (p) => screenToWorld(camera, safeViewport(), p),
    worldToScreen: (p) => worldToScreen(camera, safeViewport(), p),
    hitTest: (p, tolerance) => (model ? hitTest(model, p, tolerance) : null),
    select,
    getSelection: () => ui.selected,
    setObjectStates(id, states) {
      if (states && states.length) external[id] = [...states];
      else delete external[id];
      update([id]);
    },
    setState(next) {
      project = next;
      currentMap();
      pruneUi();
      camera = limited(camera);
      render();
    },
    setMap(id) {
      const previous = mapId;
      mapId = id;
      try {
        currentMap();
      } catch (e) {
        mapId = previous;
        throw e;
      }
      initialCamera = undefined;
      const sel = ui.selected;
      ui = { hover: null, focus: null, selected: null };
      for (const k of Object.keys(external)) delete external[k];
      camera = limited(fitCamera(currentMap().bounds, safeViewport()));
      render();
      if (sel !== null) emit("select", { id: null, previous: sel });
      emit("camera", { camera });
    },
    setTheme(t) {
      theme = t;
      render();
    },
    setSceneOptions(o) {
      sceneOptions = o ?? {};
      render();
    },
    getModel: () => model,
    refresh: () => render(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const [type, fn, opt] of handlers) root.removeEventListener(type, fn, opt);
      resizeObserver?.disconnect();
      listeners.clear();
      root.remove();
      model = null;
    },
  };
  return view;
}
