/**
 * @module editor/ui/tools
 * Map tools (brief §15): select (with vertex handles), move by drag & drop,
 * marker, line and area. Pointer input is read on the map container in the
 * capture phase; the MapView keeps panning and zooming. Drags are previewed
 * on a copy of the state and committed as one operation (one undo step).
 * @since 0.5.0
 */

import { applyOperations, type Geometry, type MapObject, type Operation, type Vec2 } from "atlas-kartographer";
import type { MapView } from "atlas-kartographer/renderer";
import {
  gridStep,
  inRect,
  insertVertex,
  midpoints,
  moveVertex,
  removeVertex,
  snapPoint,
  translateGeometry,
  vertices,
  type VertexRef,
} from "../edit/geometry.js";
import { createArea, createObject, itemOf, setGeometry } from "../edit/ops.js";
import type { EditorStore } from "../store.js";
import { currentMap } from "./panels.js";
import { T } from "./text.js";

export type ToolId = "select" | "move" | "marker" | "line" | "area";
export const TOOLS: readonly ToolId[] = ["select", "move", "marker", "line", "area"];
export const isDrawTool = (t: ToolId): boolean => t === "marker" || t === "line" || t === "area";

export interface ToolHost {
  readonly store: EditorStore;
  view(): MapView | null;
  /** Element holding the MapView. */
  readonly container: HTMLElement;
  /** Overlay for handles and drafts (same box as the container). */
  readonly overlay: SVGSVGElement;
  /** Type id chosen for new elements of a tool (undefined: default). */
  typeFor(tool: ToolId): string | undefined;
  activeLayer(): string | null;
  apply(ops: readonly Operation[], label: string): boolean;
  notify(text: string): void;
  /** Test mode (ATLAS-019): drags move test objects in the session, clicks check positions. */
  readonly test?: TestHost;
}

export interface TestHost {
  active(): boolean;
  /** A test object of the current map (static objects cannot be moved at runtime). */
  movable(id: string): MapObject | undefined;
  move(id: string, geometry: Geometry): void;
  /** A click on free map space (world coordinates). */
  probe(p: Vec2): void;
  /** Overlay elements for the conditions and the checked position. */
  decorate(screen: (p: Vec2) => Vec2): SVGElement[];
}

export interface Tools {
  readonly tool: ToolId;
  setTool(tool: ToolId): void;
  /** Points of the line or area being drawn. */
  readonly draft: readonly Vec2[];
  /** Finishes the line or area being drawn (Enter). */
  finish(): void;
  /** Drops the current drawing (Esc); false if nothing was drawn. */
  cancel(): boolean;
  /** Redraws handles and drafts (after camera, state or selection changes). */
  refresh(): void;
  destroy(): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const CLICK_DISTANCE = 4;
const CLOSE_DISTANCE = 8;

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

type Drag =
  | {
      kind: "move";
      id: string;
      name: string;
      original: Geometry;
      start: Vec2;
      geometry: Geometry | null;
      previewed?: boolean;
    }
  | {
      kind: "vertex";
      id: string;
      name: string;
      original: Geometry;
      ref: VertexRef;
      geometry: Geometry | null;
      previewed?: boolean;
    };

export function createTools(host: ToolHost): Tools {
  const { store, container, overlay } = host;
  let tool: ToolId = "select";
  let draft: Vec2[] = [];
  let cursor: Vec2 | null = null;
  let down: Vec2 | null = null;
  let drag: Drag | null = null;

  const local = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = container.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const step = () => gridStep(currentMap(store)?.bounds ?? { x: 0, y: 0, width: 1000, height: 1000 });
  const toWorld = (p: Vec2): Vec2 => snapPoint(host.view()!.screenToWorld(p), step());
  const testing = () => host.test?.active() === true;

  // ---- previews: a copy of the state with the dragged geometry
  function preview(geometry: Geometry | null) {
    const view = host.view();
    const map = currentMap(store);
    if (!view || !map || !drag) return;
    if (testing()) {
      // The session is the sandbox: move directly, nothing to commit.
      if (geometry) host.test!.move(drag.id, geometry);
      render();
      return;
    }
    drag.geometry = geometry;
    drag.previewed = true;
    const op = geometry ? setGeometry(map, drag.id, geometry) : null;
    const r = op ? applyOperations(store.state!, [op]) : null;
    view.setState(r?.ok ? r.state : store.state!);
    render();
  }
  function commitDrag() {
    const d = drag;
    drag = null;
    overlay.classList.remove("ae-dragging");
    const map = currentMap(store);
    if (!d || !map) return;
    if (testing()) {
      render();
      return;
    }
    const op = d.geometry ? setGeometry(map, d.id, d.geometry) : null;
    if (op) host.apply([op], d.kind === "move" ? T.history.move(d.name) : T.history.vertex(d.name));
    else if (d.previewed) {
      host.view()?.setState(store.state!);
      render();
    }
    // Nothing previewed: keep the handles (a double click on them must reach the same element).
  }

  // ---- overlay
  function render() {
    overlay.replaceChildren();
    const view = host.view();
    const map = currentMap(store);
    if (!view || !map) return;
    const screen = (p: Vec2) => view.worldToScreen(p);
    if (testing()) {
      overlay.append(...host.test!.decorate(screen));
      return;
    }
    if (tool === "line" || tool === "area") {
      const pts = [...draft, ...(cursor ? [cursor] : [])].map(screen);
      if (pts.length >= 2) {
        const attrs = { points: pts.map((p) => p.join(",")).join(" "), class: "ae-draft" };
        overlay.append(tool === "area" && pts.length >= 3 ? svg("polygon", attrs) : svg("polyline", attrs));
      }
      draft.forEach((p, i) => {
        const [x, y] = screen(p);
        overlay.append(
          svg("circle", {
            cx: x,
            cy: y,
            r: i === 0 && tool === "area" ? 6 : 4,
            class: `ae-draft-point${i === 0 ? " ae-first" : ""}`,
          }),
        );
      });
      return;
    }
    if (tool !== "select" && tool !== "move") return;
    const id = drag?.id ?? store.selection;
    const found = id ? itemOf(map, id) : null;
    if (!found || found.kind === "region") return;
    const geometry = drag?.geometry ?? found.item.geometry;
    if (geometry.type !== "Point") {
      for (const m of midpoints(geometry)) {
        const [x, y] = screen(m.point);
        const c = svg("circle", {
          cx: x,
          cy: y,
          r: 4,
          class: "ae-handle ae-mid",
          "data-mid": `${m.ref.ring}:${m.ref.index}`,
        });
        c.addEventListener("pointerdown", (e) =>
          startVertex(e, found.item.id, found.item.name, geometry, m.ref, m.point),
        );
        overlay.append(c);
      }
    }
    for (const v of vertices(geometry)) {
      const [x, y] = screen(v.point);
      const c = svg("circle", {
        cx: x,
        cy: y,
        r: 6,
        class: "ae-handle",
        "data-vertex": `${v.ref.ring}:${v.ref.index}`,
      });
      c.addEventListener("pointerdown", (e) => {
        pressed = { id: found.item.id, ref: v.ref };
        startVertex(e, found.item.id, found.item.name, geometry, v.ref, null);
      });
      overlay.append(c);
    }
  }

  function startVertex(
    e: PointerEvent,
    id: string,
    name: string,
    geometry: Geometry,
    ref: VertexRef,
    insertAt: Vec2 | null,
  ) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    let original = geometry;
    let target = ref;
    if (insertAt) {
      const g = insertVertex(geometry, ref, snapPoint(insertAt, step()));
      if (!g) return;
      original = g;
      target = { ring: ref.ring, index: ref.index + 1 };
    }
    drag = { kind: "vertex", id, name, original, ref: target, geometry: insertAt ? original : null };
    overlay.classList.add("ae-dragging");
    try {
      overlay.setPointerCapture(e.pointerId);
    } catch {
      // synthetic events have no active pointer
    }
  }
  // Double click on a vertex removes it. With pointer capture the event targets the overlay itself,
  // so the vertex pressed last is used.
  let pressed: { id: string; ref: VertexRef } | null = null;
  overlay.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    const map = currentMap(store);
    const found = pressed && map ? itemOf(map, pressed.id) : null;
    if (!pressed || !found || found.kind === "region") return;
    const g = removeVertex(found.item.geometry, pressed.ref);
    const op = g ? setGeometry(map!, found.item.id, g) : null;
    pressed = null;
    if (op) host.apply([op], T.history.vertex(found.item.name));
    else host.notify(T.tools.tooFew);
  });
  overlay.addEventListener("pointermove", (e) => {
    if (drag?.kind !== "vertex") return;
    preview(moveVertex(drag.original, drag.ref, toWorld(local(e))));
  });
  overlay.addEventListener("pointerup", () => {
    if (drag?.kind === "vertex") commitDrag();
  });
  overlay.addEventListener("pointercancel", () => {
    if (!drag) return;
    drag.geometry = null;
    commitDrag();
  });

  // ---- map container (capture phase: before the MapView pans)
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !host.view()) return;
    const p = local(e);
    down = p;
    if (tool !== "move") return;
    const view = host.view()!;
    const map = currentMap(store);
    const id = view.hitTest(p, 3);
    if (testing()) {
      if (!id) return;
      const o = host.test!.movable(id);
      if (!o) {
        host.notify(T.test.notMovable);
        return;
      }
      e.stopPropagation();
      e.preventDefault();
      store.select(id);
      drag = { kind: "move", id, name: o.name, original: o.geometry, start: view.screenToWorld(p), geometry: null };
      try {
        container.setPointerCapture(e.pointerId);
      } catch {
        // synthetic events have no active pointer
      }
      return;
    }
    const found = id && map ? itemOf(map, id) : null;
    if (!found || found.kind === "region") return;
    e.stopPropagation();
    e.preventDefault();
    store.select(found.item.id);
    drag = {
      kind: "move",
      id: found.item.id,
      name: found.item.name,
      original: found.item.geometry,
      start: view.screenToWorld(p),
      geometry: null,
    };
    try {
      container.setPointerCapture(e.pointerId);
    } catch {
      // synthetic events have no active pointer
    }
  };
  const onMove = (e: PointerEvent) => {
    const view = host.view();
    if (!view) return;
    if (drag?.kind === "move") {
      const [x, y] = view.screenToWorld(local(e));
      preview(translateGeometry(drag.original, x - drag.start[0], y - drag.start[1], step()));
      return;
    }
    if (tool === "line" || tool === "area") {
      cursor = toWorld(local(e));
      render();
    }
  };
  const onUp = (e: PointerEvent) => {
    if (drag?.kind === "move") {
      commitDrag();
      return;
    }
    const start = down;
    down = null;
    if (!start || !host.view()) return;
    const p = local(e);
    if (Math.hypot(p[0] - start[0], p[1] - start[1]) > CLICK_DISTANCE) return; // panned
    if (testing()) {
      if (!host.view()!.hitTest(p, 3)) host.test!.probe(toWorld(p));
      return;
    }
    if (isDrawTool(tool)) click(p);
  };
  const onDblClick = (e: MouseEvent) => {
    if (tool === "line" || tool === "area") {
      e.stopPropagation();
      api.finish();
    }
  };
  container.addEventListener("pointerdown", onDown, true);
  container.addEventListener("pointermove", onMove, true);
  container.addEventListener("pointerup", onUp, true);
  container.addEventListener("dblclick", onDblClick, true);

  function click(p: Vec2) {
    const map = currentMap(store);
    const view = host.view();
    if (!map || !view) return;
    const at = toWorld(p);
    if (!inRect(at, map.bounds)) {
      host.notify(T.tools.outside);
      return;
    }
    if (tool === "marker") {
      create(() => createObject(store.state!, map.id, { type: "Point", coordinates: at }, options("marker")));
      return;
    }
    if (tool === "area" && draft.length >= 3) {
      const first = view.worldToScreen(draft[0]!);
      if (Math.hypot(p[0] - first[0], p[1] - first[1]) <= CLOSE_DISTANCE) {
        api.finish();
        return;
      }
    }
    const last = draft[draft.length - 1];
    if (!last || last[0] !== at[0] || last[1] !== at[1]) draft.push(at);
    host.notify(tool === "line" ? T.tools.hintLine(draft.length) : T.tools.hintArea(draft.length));
    render();
  }

  function options(t: ToolId) {
    const type = host.typeFor(t);
    const layer = host.activeLayer();
    return { ...(type ? { type } : {}), ...(layer ? { layer } : {}) };
  }

  function create(build: () => { id: string; ops: Operation[] }) {
    let created: { id: string; ops: Operation[] };
    try {
      created = build();
    } catch (e) {
      host.notify(T.edit.failed((e as Error).message));
      return;
    }
    const last = created.ops[created.ops.length - 1] as { value: { name: string } };
    if (host.apply(created.ops, T.history.create(last.value.name))) store.select(created.id);
  }

  const api: Tools = {
    get tool() {
      return tool;
    },
    get draft() {
      return draft;
    },
    setTool(t) {
      if (t === tool) return;
      api.cancel();
      tool = t;
      container.dataset.tool = t;
      render();
    },
    finish() {
      const map = currentMap(store);
      const points = draft;
      if (!map || (tool !== "line" && tool !== "area")) return;
      const min = tool === "line" ? 2 : 3;
      if (points.length < min) {
        host.notify(T.tools.tooFew);
        return;
      }
      draft = [];
      cursor = null;
      if (tool === "line")
        create(() => createObject(store.state!, map.id, { type: "LineString", coordinates: points }, options("line")));
      else create(() => createArea(store.state!, map.id, points, options("area")));
      render();
    },
    cancel() {
      const had = draft.length > 0 || drag !== null;
      draft = [];
      cursor = null;
      if (drag) {
        drag.geometry = null;
        commitDrag();
      }
      render();
      return had;
    },
    refresh: render,
    destroy() {
      container.removeEventListener("pointerdown", onDown, true);
      container.removeEventListener("pointermove", onMove, true);
      container.removeEventListener("pointerup", onUp, true);
      container.removeEventListener("dblclick", onDblClick, true);
      overlay.replaceChildren();
    },
  };
  container.dataset.tool = tool;
  return api;
}
