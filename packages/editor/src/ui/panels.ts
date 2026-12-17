/**
 * @module editor/ui/panels
 * Left sidebar (maps, regions, layers, objects, areas with search) and
 * right sidebar (editable properties of the selection or the map). Every
 * edit becomes an operation through the panel context.
 * @since 0.5.0
 */

import type { Area, Geometry, MapDefinition, MapObject, Operation, Region } from "atlas-kartographer";
import { formatPoints, parsePoints } from "../edit/geometry.js";
import { filterItems, moveLayer, objectTypesFor, sortedLayers, type Filter } from "../edit/ops.js";
import type { EditorStore } from "../store.js";
import { clear, h } from "./dom.js";
import { T } from "./text.js";

export interface PanelContext {
  readonly store: EditorStore;
  /** Test mode: lists show the merged runtime state, definitions are read-only. */
  readonly testing: boolean;
  /** The map as displayed (with the test overlay in test mode). */
  displayMap(): MapDefinition | undefined;
  toggleLayer(id: string): void;
  /** Current search filter of the object and area lists. */
  readonly filter: Filter;
  /** Layer that receives new objects. */
  readonly activeLayer: string | null;
  setActiveLayer(id: string): void;
  /** Selects an item from a list (and brings it into view). */
  focusItem(id: string): void;
  /** Fits a region into view. */
  focusRegion(id: string): void;
  /** Applies operations as one undo step; false (with a notice) on failure. */
  apply(ops: readonly Operation[], label: string): boolean;
  /** Shows a short message in the status bar. */
  notify(text: string): void;
  addMap(): void;
  addRegion(): void;
  addLayer(): void;
  renameLayer(id: string): void;
  importBackground(regionId: string): void;
  deleteItem(id: string): void;
}

function section(title: string, count: string | number, body: HTMLElement, action?: HTMLElement): HTMLElement {
  return h(
    "section",
    { class: "ae-section" },
    h("h3", {}, title, h("span", { class: "ae-count" }, String(count)), action ?? null),
    body,
  );
}

function list<I>(items: readonly I[], render: (item: I, index: number) => HTMLElement): HTMLElement {
  return items.length
    ? h("ul", { class: "ae-list" }, ...items.map(render))
    : h("p", { class: "ae-empty" }, T.panels.none);
}

const addButton = (label: string, action: string, onclick: () => void) =>
  h("button", { type: "button", class: "ae-add", "data-action": action, onclick }, label);

const iconButton = (label: string, title: string, action: string, onclick: () => void, disabled = false) =>
  h(
    "button",
    { type: "button", class: "ae-icon", title, "aria-label": title, "data-action": action, onclick, disabled },
    label,
  );

export const currentMap = (store: EditorStore): MapDefinition | undefined =>
  store.state?.maps.find((m) => m.id === store.map);

export function renderLeft(el: HTMLElement, ctx: PanelContext): void {
  clear(el);
  const { store } = ctx;
  const state = store.state;
  if (!state) return;
  const map = ctx.displayMap();
  const editable = !ctx.testing;
  const add = (label: string, action: string, onclick: () => void) =>
    editable ? addButton(label, action, onclick) : undefined;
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
      add(T.panels.addMap, "add-map", () => ctx.addMap()),
    ),
  );
  if (!map) return;
  const layers = sortedLayers(map).reverse(); // top layer first, like the drawing order seen on screen
  const layerRow = (l: (typeof layers)[number], i: number) =>
    h(
      "li",
      { class: `ae-layer${l.id === ctx.activeLayer ? " ae-selected" : ""}`, "data-layer": l.id },
      h(
        "button",
        {
          type: "button",
          class: "ae-layer-name",
          title: T.panels.activeLayer,
          "aria-pressed": l.id === ctx.activeLayer ? "true" : "false",
          onclick: () => ctx.setActiveLayer(l.id),
          ondblclick: () => ctx.renameLayer(l.id),
        },
        h("span", { class: "ae-item-name" }, l.name),
        h("span", { class: "ae-item-detail" }, l.visible === false ? T.panels.hidden : l.id),
      ),
      iconButton(l.visible === false ? "◌" : "●", T.panels.toggleLayer, "layer-visible", () => ctx.toggleLayer(l.id)),
      ...(editable
        ? [
            iconButton(
              "↑",
              T.panels.layerUp,
              "layer-up",
              () => ctx.apply(moveLayer(map, l.id, 1), T.history.layerOrder(l.name)),
              i === 0,
            ),
            iconButton(
              "↓",
              T.panels.layerDown,
              "layer-down",
              () => ctx.apply(moveLayer(map, l.id, -1), T.history.layerOrder(l.name)),
              i === layers.length - 1,
            ),
            iconButton("✎", T.panels.renameLayer, "layer-rename", () => ctx.renameLayer(l.id)),
            iconButton("×", T.panels.removeLayer, "layer-remove", () =>
              ctx.apply([{ op: "layer.remove", map: map.id, id: l.id }], T.history.layerRemove(l.name)),
            ),
          ]
        : []),
    );
  const { objects, areas } = filterItems(map, ctx.filter);
  const filtering = !!(ctx.filter.query?.trim() || ctx.filter.type);
  const count = (shown: number, total: number) => (filtering ? T.panels.filtered(shown, total) : total);
  el.append(
    section(
      T.panels.regions,
      map.regions.length,
      list(map.regions, (r) => itemButton(r.id, r.name, r.background ? "Bild" : "", () => ctx.focusRegion(r.id))),
      add(T.panels.addRegion, "add-region", () => ctx.addRegion()),
    ),
    section(
      T.panels.layers,
      map.layers.length,
      list(layers, layerRow),
      add(T.panels.addLayer, "add-layer", () => ctx.addLayer()),
    ),
    section(
      T.panels.objects,
      count(objects.length, map.objects.length),
      list(objects, (o) => itemButton(o.id, o.name, o.type, () => ctx.focusItem(o.id))),
    ),
    section(
      T.panels.areas,
      count(areas.length, map.areas.length),
      list(areas, (a) => itemButton(a.id, a.name, a.type, () => ctx.focusItem(a.id))),
    ),
  );
}

// ---- properties

type Commit<V> = (value: V) => void;

function row(label: string, input: HTMLElement, wide = false): HTMLElement {
  return h("label", { class: `ae-field${wide ? " ae-wide" : ""}` }, h("span", {}, label), input);
}

function textInput(field: string, value: string, commit: Commit<string>, required = false): HTMLInputElement {
  const input = h("input", { type: "text", value, "data-field": field, required });
  input.addEventListener("change", () => {
    const v = input.value.trim();
    if (required && !v) {
      input.value = value;
      return;
    }
    if (v !== value) commit(v);
  });
  return input;
}

function numberInput(field: string, value: number, commit: Commit<number>): HTMLInputElement {
  const input = h("input", { type: "number", step: "any", value: String(value), "data-field": field });
  input.addEventListener("change", () => {
    const v = Number(input.value);
    if (input.value.trim() === "" || !Number.isFinite(v)) input.value = String(value);
    else if (v !== value) commit(v);
  });
  return input;
}

function selectInput(
  field: string,
  value: string,
  options: readonly (readonly [string, string])[],
  commit: Commit<string>,
): HTMLSelectElement {
  const select = h(
    "select",
    { "data-field": field },
    ...options.map(([v, label]) => h("option", { value: v, selected: v === value }, label)),
  );
  select.addEventListener("change", () => {
    if (select.value !== value) commit(select.value);
  });
  return select;
}

function checkbox(field: string, checked: boolean, commit: Commit<boolean>): HTMLInputElement {
  const input = h("input", { type: "checkbox", checked, "data-field": field });
  input.addEventListener("change", () => commit(input.checked));
  return input;
}

function textArea(field: string, value: string, rows: number, commit: Commit<string>): HTMLTextAreaElement {
  const area = h("textarea", { rows, "data-field": field, spellcheck: "false" });
  area.value = value;
  area.addEventListener("change", () => {
    if (area.value !== value) commit(area.value);
  });
  return area;
}

/** Parses metadata text: empty → null (remove), otherwise a JSON object. */
export function parseMetadata(text: string): Record<string, unknown> | null | undefined {
  if (!text.trim()) return null;
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

const metaText = (m: Readonly<Record<string, unknown>> | undefined) =>
  m && Object.keys(m).length ? JSON.stringify(m, null, 2) : "";

function staticRow(label: string, value: string): HTMLElement {
  return h("div", { class: "ae-field ae-static" }, h("span", {}, label), h("code", {}, value));
}

export function renderRight(el: HTMLElement, ctx: PanelContext): void {
  clear(el);
  const { store } = ctx;
  const map = currentMap(store);
  el.append(h("h2", { class: "ae-panel-title" }, T.panels.properties));
  if (!map) return;
  const id = store.selection;
  const object = map.objects.find((o) => o.id === id);
  const area = map.areas.find((a) => a.id === id);
  const region = map.regions.find((r) => r.id === id);
  const diagnostics = store.diagnostics.filter((d) => d.id === id && id !== null);
  const form = h("div", { class: "ae-form" });
  if (object) objectForm(form, ctx, map, object);
  else if (area) areaForm(form, ctx, map, area);
  else if (region) regionForm(form, ctx, map, region);
  else {
    el.append(h("p", { class: "ae-empty" }, T.panels.nothingSelected), h("h3", {}, T.panels.map));
    mapForm(form, ctx, map);
  }
  el.append(form);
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

function geometryFields(form: HTMLElement, ctx: PanelContext, g: Geometry, commit: (g: Geometry) => void): void {
  if (g.type === "Point") {
    const [x, y] = g.coordinates;
    form.append(
      h(
        "div",
        { class: "ae-row" },
        row(
          T.props.x,
          numberInput("x", x, (v) => commit({ type: "Point", coordinates: [v, y] })),
        ),
        row(
          T.props.y,
          numberInput("y", y, (v) => commit({ type: "Point", coordinates: [x, v] })),
        ),
      ),
    );
    return;
  }
  const text = formatPoints(g);
  form.append(
    row(
      `${T.props.points} (${T.props.pointsHint})`,
      textArea("points", text, Math.min(8, text.split("\n").length + 1), (v) => {
        const parsed = parsePoints(g.type, v);
        if (parsed) commit(parsed);
        else ctx.notify(T.edit.invalidPoints);
      }),
      true,
    ),
  );
}

function metadataField(
  form: HTMLElement,
  ctx: PanelContext,
  value: Readonly<Record<string, unknown>> | undefined,
  commit: Commit<Record<string, unknown> | null>,
) {
  form.append(
    row(
      T.props.metadata,
      textArea("metadata", metaText(value), 3, (v) => {
        const parsed = parseMetadata(v);
        if (parsed === undefined) ctx.notify(T.edit.invalidJson);
        else commit(parsed);
      }),
      true,
    ),
  );
}

function deleteButton(ctx: PanelContext, id: string): HTMLElement {
  return h(
    "div",
    { class: "ae-form-actions" },
    h(
      "button",
      { type: "button", class: "ae-btn ae-danger", "data-action": "delete-item", onclick: () => ctx.deleteItem(id) },
      T.props.deleteItem,
    ),
  );
}

function objectForm(form: HTMLElement, ctx: PanelContext, map: MapDefinition, o: MapObject): void {
  const state = ctx.store.state!;
  const update = (set: Extract<Operation, { op: "object.update" }>["set"], field: string) =>
    ctx.apply([{ op: "object.update", map: map.id, id: o.id, set }], T.history.edit(o.name, field));
  const types = objectTypesFor(state, o.geometry.type);
  if (!types.some((t) => t.id === o.type)) types.unshift({ id: o.type, name: o.type, geometry: [o.geometry.type] });
  form.append(
    staticRow(T.props.kind, `${T.props.object} · ${o.geometry.type}`),
    staticRow(T.props.id, o.id),
    row(
      T.props.name,
      textInput("name", o.name, (v) => update({ name: v }, T.props.name), true),
    ),
    row(
      T.props.type,
      selectInput(
        "type",
        o.type,
        types.map((t) => [t.id, t.name] as const),
        (v) => update({ type: v }, T.props.type),
      ),
    ),
    row(
      T.props.layer,
      selectInput(
        "layer",
        o.layer ?? "",
        [["", T.props.none], ...sortedLayers(map).map((l) => [l.id, l.name] as const)],
        (v) => update({ layer: v || null }, T.props.layer),
      ),
    ),
    row(
      T.props.region,
      selectInput(
        "region",
        o.region ?? "",
        [["", T.props.none], ...map.regions.map((r) => [r.id, r.name] as const)],
        (v) => update({ region: v || null }, T.props.region),
      ),
    ),
    row(
      T.props.label,
      textInput("label", o.label ?? "", (v) => update({ label: v || null }, T.props.label)),
    ),
    row(
      T.props.state,
      textInput("state", o.state ?? "", (v) => update({ state: v || null }, T.props.state)),
    ),
    h(
      "label",
      { class: "ae-check" },
      checkbox("visible", o.visible !== false, (v) => update({ visible: v ? null : false }, T.props.visible)),
      h("span", {}, T.props.visible),
    ),
  );
  geometryFields(form, ctx, o.geometry, (g) => update({ geometry: g }, T.props.geometry));
  metadataField(form, ctx, o.metadata, (m) => update({ metadata: m }, T.props.metadata));
  form.append(deleteButton(ctx, o.id));
}

function areaForm(form: HTMLElement, ctx: PanelContext, map: MapDefinition, a: Area): void {
  const update = (set: Extract<Operation, { op: "area.update" }>["set"], field: string) =>
    ctx.apply([{ op: "area.update", map: map.id, id: a.id, set }], T.history.edit(a.name, field));
  const types = [...(ctx.store.state!.project.areaTypes ?? [])];
  if (!types.some((t) => t.id === a.type)) types.unshift({ id: a.type, name: a.type });
  form.append(
    staticRow(T.props.kind, T.props.area),
    staticRow(T.props.id, a.id),
    row(
      T.props.name,
      textInput("name", a.name, (v) => update({ name: v }, T.props.name), true),
    ),
    row(
      T.props.type,
      selectInput(
        "type",
        a.type,
        types.map((t) => [t.id, t.name] as const),
        (v) => update({ type: v }, T.props.type),
      ),
    ),
    h(
      "label",
      { class: "ae-check" },
      checkbox("visible", a.visible !== false, (v) => update({ visible: v ? null : false }, T.props.visible)),
      h("span", {}, T.props.visible),
    ),
  );
  geometryFields(form, ctx, a.geometry, (g) => {
    if (g.type === "Polygon") update({ geometry: g }, T.props.geometry);
  });
  metadataField(form, ctx, a.metadata, (m) => update({ metadata: m }, T.props.metadata));
  form.append(deleteButton(ctx, a.id));
}

function boundsFields(
  form: HTMLElement,
  bounds: { x: number; y: number; width: number; height: number },
  commit: (b: { x: number; y: number; width: number; height: number }) => void,
): void {
  const field = (key: "x" | "y" | "width" | "height", label: string) =>
    row(
      label,
      numberInput(`bounds-${key}`, bounds[key], (v) => commit({ ...bounds, [key]: v })),
    );
  form.append(
    h("div", { class: "ae-row" }, field("x", T.props.x), field("y", T.props.y)),
    h("div", { class: "ae-row" }, field("width", T.props.width), field("height", T.props.height)),
  );
}

function regionForm(form: HTMLElement, ctx: PanelContext, map: MapDefinition, r: Region): void {
  const update = (set: Extract<Operation, { op: "region.update" }>["set"], field: string) =>
    ctx.apply([{ op: "region.update", map: map.id, id: r.id, set }], T.history.edit(r.name, field));
  form.append(
    staticRow(T.props.kind, T.props.regionKind),
    staticRow(T.props.id, r.id),
    row(
      T.props.name,
      textInput("name", r.name, (v) => update({ name: v }, T.props.name), true),
    ),
  );
  boundsFields(form, r.bounds, (b) => update({ bounds: b }, T.props.bounds));
  const bg = r.background;
  form.append(
    h("h3", {}, T.props.background),
    bg
      ? staticRow(T.props.background, `${bg.asset} (${bg.width} × ${bg.height})`)
      : h("p", { class: "ae-empty" }, T.panels.none),
    bg
      ? row(
          T.props.opacity,
          numberInput("opacity", bg.opacity ?? 1, (v) =>
            update({ background: { ...bg, opacity: Math.min(1, Math.max(0, v)) } }, T.props.opacity),
          ),
        )
      : "",
    h(
      "div",
      { class: "ae-form-actions" },
      h(
        "button",
        { type: "button", class: "ae-btn", "data-action": "import-image", onclick: () => ctx.importBackground(r.id) },
        T.props.importImage,
      ),
      bg
        ? h(
            "button",
            {
              type: "button",
              class: "ae-btn",
              "data-action": "remove-image",
              onclick: () =>
                ctx.apply(
                  [{ op: "region.update", map: map.id, id: r.id, set: { background: null } }],
                  T.history.background(r.name),
                ),
            },
            T.props.removeImage,
          )
        : "",
    ),
  );
  metadataField(form, ctx, r.metadata, (m) => update({ metadata: m }, T.props.metadata));
  form.append(deleteButton(ctx, r.id));
}

function mapForm(form: HTMLElement, ctx: PanelContext, map: MapDefinition): void {
  const update = (set: Extract<Operation, { op: "map.update" }>["set"]) =>
    ctx.apply([{ op: "map.update", map: map.id, set }], T.history.mapEdit(map.name));
  form.append(
    staticRow(T.props.id, map.id),
    row(
      T.props.name,
      textInput("name", map.name, (v) => update({ name: v }), true),
    ),
    row(
      T.props.description,
      textInput("description", map.description ?? "", (v) => update({ description: v || null })),
    ),
    h("h3", {}, T.props.bounds),
  );
  boundsFields(form, map.bounds, (b) => update({ bounds: b }));
}
