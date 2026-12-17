/**
 * @module editor/ui/panels
 * Left sidebar (maps, regions, layers, objects, areas) and right sidebar
 * (properties of the selection). Read-only in ATLAS-017; editing follows
 * with the tools (ATLAS-018).
 * @since 0.5.0
 */

import type { Area, Geometry, MapDefinition, MapObject, Region } from "atlas-kartographer";
import type { EditorStore } from "../store.js";
import { clear, fmt, h } from "./dom.js";
import { T } from "./text.js";

export interface PanelCallbacks {
  /** Selects an item from a list (and brings it into view). */
  focusItem(id: string): void;
  /** Fits a region into view. */
  focusRegion(id: string): void;
}

function section(title: string, count: number, body: HTMLElement): HTMLElement {
  return h(
    "section",
    { class: "ae-section" },
    h("h3", {}, title, h("span", { class: "ae-count" }, String(count))),
    body,
  );
}

function list<T>(items: readonly T[], render: (item: T) => HTMLElement): HTMLElement {
  return items.length
    ? h("ul", { class: "ae-list" }, ...items.map(render))
    : h("p", { class: "ae-empty" }, T.panels.none);
}

const currentMap = (store: EditorStore): MapDefinition | undefined => store.state?.maps.find((m) => m.id === store.map);

export function renderLeft(el: HTMLElement, store: EditorStore, cb: PanelCallbacks): void {
  clear(el);
  const state = store.state;
  if (!state) return;
  const map = currentMap(store);
  const flagged = new Map<string, string>();
  for (const d of store.diagnostics) {
    if (d.id !== undefined && (d.map === undefined || d.map === store.map) && flagged.get(d.id) !== "error")
      flagged.set(d.id, d.severity);
  }
  const itemButton = (id: string, label: string, detail: string, onclick: () => void) =>
    h(
      "li",
      {},
      h(
        "button",
        {
          type: "button",
          class: `ae-item${store.selection === id ? " ae-selected" : ""}`,
          "data-id": id,
          "aria-pressed": store.selection === id ? "true" : "false",
          onclick,
        },
        h("span", { class: "ae-item-name" }, label),
        h("span", { class: "ae-item-detail" }, detail),
        flagged.has(id) ? h("span", { class: `ae-flag ae-${flagged.get(id)}`, title: flagged.get(id) }) : null,
      ),
    );

  el.append(
    section(
      T.panels.maps,
      state.maps.length,
      list(state.maps, (m) =>
        h(
          "li",
          {},
          h(
            "button",
            {
              type: "button",
              class: `ae-item${m.id === store.map ? " ae-selected" : ""}`,
              "data-map": m.id,
              "aria-current": m.id === store.map ? "true" : undefined,
              onclick: () => store.setMap(m.id),
            },
            h("span", { class: "ae-item-name" }, m.name),
            h("span", { class: "ae-item-detail" }, m.id),
          ),
        ),
      ),
    ),
  );
  if (!map) return;
  el.append(
    section(
      T.panels.regions,
      map.regions.length,
      list(map.regions, (r) => itemButton(r.id, r.name, r.background ? "Bild" : "", () => cb.focusRegion(r.id))),
    ),
    section(
      T.panels.layers,
      map.layers.length,
      list(
        [...map.layers].sort((a, b) => a.order - b.order),
        (l) =>
          h(
            "li",
            { class: "ae-layer" },
            h("span", { class: "ae-item-name" }, l.name),
            h("span", { class: "ae-item-detail" }, l.visible === false ? "verborgen" : l.id),
          ),
      ),
    ),
    section(
      T.panels.objects,
      map.objects.length,
      list(map.objects, (o) => itemButton(o.id, o.name, o.type, () => cb.focusItem(o.id))),
    ),
    section(
      T.panels.areas,
      map.areas.length,
      list(map.areas, (a) => itemButton(a.id, a.name, a.type, () => cb.focusItem(a.id))),
    ),
  );
}

const point = (p: readonly number[]) => `${fmt(p[0]!)}, ${fmt(p[1]!)}`;

function geometryRows(g: Geometry): [string, string][] {
  if (g.type === "Point") return [[T.props.position, point(g.coordinates)]];
  if (g.type === "LineString") return [[T.props.points, g.coordinates.map(point).join(" → ")]];
  return [[T.props.points, g.coordinates.map((ring) => `${ring.length} Punkte`).join(", ")]];
}

function table(rows: readonly (readonly [string, string | undefined])[]): HTMLElement {
  return h(
    "dl",
    { class: "ae-props" },
    ...rows.filter(([, v]) => v !== undefined && v !== "").flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v!)]),
  );
}

export function renderRight(el: HTMLElement, store: EditorStore): void {
  clear(el);
  const map = currentMap(store);
  el.append(h("h2", { class: "ae-panel-title" }, T.panels.properties));
  if (!map) return;
  const id = store.selection;
  const object = map.objects.find((o) => o.id === id);
  const area = map.areas.find((a) => a.id === id);
  const region = map.regions.find((r) => r.id === id);
  const diagnostics = store.diagnostics.filter((d) => d.id === id && id !== null);
  if (object) el.append(objectProps(object));
  else if (area) el.append(areaProps(area));
  else if (region) el.append(regionProps(region));
  else {
    el.append(
      h("p", { class: "ae-empty" }, T.panels.nothingSelected),
      h("h3", {}, T.panels.map),
      table([
        [T.props.id, map.id],
        [T.props.name, map.name],
        [
          T.props.bounds,
          `${fmt(map.bounds.x)}, ${fmt(map.bounds.y)} · ${fmt(map.bounds.width)} × ${fmt(map.bounds.height)}`,
        ],
      ]),
    );
  }
  if (diagnostics.length) {
    el.append(
      h(
        "ul",
        { class: "ae-diag-list" },
        ...diagnostics.map((d) =>
          h("li", { class: `ae-diag ae-${d.severity}` }, h("code", {}, d.code), " ", d.message),
        ),
      ),
    );
  }
}

const yesNo = (v: boolean | undefined) => (v === false ? T.props.no : T.props.yes);
const meta = (m: Readonly<Record<string, unknown>> | undefined) =>
  m && Object.keys(m).length ? JSON.stringify(m) : undefined;

function objectProps(o: MapObject): HTMLElement {
  return table([
    [T.props.kind, T.props.object],
    [T.props.id, o.id],
    [T.props.type, o.type],
    [T.props.name, o.name],
    [T.props.layer, o.layer],
    [T.props.region, o.region],
    [T.props.geometry, o.geometry.type],
    ...geometryRows(o.geometry),
    [T.props.label, o.label ?? undefined],
    [T.props.state, o.state ?? undefined],
    [T.props.visible, yesNo(o.visible)],
    [T.props.metadata, meta(o.metadata)],
  ]);
}

function areaProps(a: Area): HTMLElement {
  return table([
    [T.props.kind, T.props.area],
    [T.props.id, a.id],
    [T.props.type, a.type],
    [T.props.name, a.name],
    ...geometryRows(a.geometry),
    [T.props.visible, yesNo(a.visible)],
    [T.props.metadata, meta(a.metadata)],
  ]);
}

function regionProps(r: Region): HTMLElement {
  return table([
    [T.props.kind, T.props.regionKind],
    [T.props.id, r.id],
    [T.props.name, r.name],
    [T.props.bounds, `${fmt(r.bounds.x)}, ${fmt(r.bounds.y)} · ${fmt(r.bounds.width)} × ${fmt(r.bounds.height)}`],
    [
      T.props.background,
      r.background ? `${r.background.asset} (${r.background.width} × ${r.background.height})` : undefined,
    ],
    [T.props.metadata, meta(r.metadata)],
  ]);
}
