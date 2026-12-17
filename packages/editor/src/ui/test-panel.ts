/**
 * @module editor/ui/test-panel
 * Right sidebar in test mode: conditions, random positions, position check,
 * test objects and visibility. Works on the TestSession only.
 * @since 0.5.0
 */

import type { PositionCheck, Vec2 } from "atlas-kartographer";
import type { GenerateResult, TestConditions, TestSession } from "../test-mode.js";
import { clear, fmt, h } from "./dom.js";
import { T } from "./text.js";

export interface TestPanelState {
  conditions: TestConditions;
  count: number;
  seed: string;
  type: string;
  showConditions: boolean;
  result: GenerateResult | null;
  probe: { point: Vec2; check: PositionCheck } | null;
}

export interface TestPanelContext {
  readonly session: TestSession;
  readonly map: string;
  readonly state: TestPanelState;
  selection(): string | null;
  select(id: string | null): void;
  /** Conditions or display changed: redraw overlay, re-check the probe. */
  changed(): void;
  generate(): void;
  toggleVisible(id: string): void;
  remove(id: string): void;
  reset(): void;
  exit(): void;
}

export interface TestPanel {
  /** Refreshes results, probe, objects and selection. */
  update(): void;
}

type ListKey = "regions" | "inAreaTypes" | "notInAreaTypes" | "minDistanceTypes";

function checkList(
  ctx: TestPanelContext,
  key: ListKey,
  label: string,
  options: readonly (readonly [string, string])[],
): HTMLElement {
  const selected = new Set(ctx.state.conditions[key] ?? []);
  return h(
    "fieldset",
    { class: "ae-checks", "data-condition": key },
    h("legend", {}, label),
    ...(options.length
      ? options.map(([value, name]) => {
          const input = h("input", { type: "checkbox", value, checked: selected.has(value) });
          input.addEventListener("change", () => {
            if (input.checked) selected.add(value);
            else selected.delete(value);
            ctx.state.conditions = { ...ctx.state.conditions, [key]: [...selected] };
            ctx.changed();
          });
          return h("label", { class: "ae-check" }, input, h("span", {}, name));
        })
      : [h("span", { class: "ae-muted" }, T.test.none)]),
  );
}

const rejectedText = (rejectedBy: Readonly<Record<string, number>>) =>
  Object.entries(rejectedBy)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${T.test.constraint[k] ?? k} ${n}×`)
    .join(", ");

export function renderTestPanel(el: HTMLElement, ctx: TestPanelContext): TestPanel {
  clear(el);
  const map = ctx.session.map(ctx.map);
  const view = map.view();
  const areaTypes = [...new Set(view.areas.map((a) => a.type))].sort();
  const objectTypes = [...new Set(view.objects.map((o) => o.type))].sort();
  const pointTypes = ctx.session.pointTypes();
  if (!pointTypes.some((t) => t.id === ctx.state.type)) ctx.state.type = pointTypes[0]?.id ?? "";

  const minDistance = h("input", {
    type: "number",
    min: 0,
    step: "any",
    value: String(ctx.state.conditions.minDistance ?? 0),
    "data-field": "min-distance",
  });
  minDistance.addEventListener("change", () => {
    ctx.state.conditions = { ...ctx.state.conditions, minDistance: Math.max(0, Number(minDistance.value) || 0) };
    ctx.changed();
  });
  const show = h("input", { type: "checkbox", checked: ctx.state.showConditions, "data-field": "show-conditions" });
  show.addEventListener("change", () => {
    ctx.state.showConditions = show.checked;
    ctx.changed();
  });

  const count = h("input", { type: "number", min: 1, max: 500, value: String(ctx.state.count), "data-field": "count" });
  count.addEventListener(
    "change",
    () => (ctx.state.count = Math.min(500, Math.max(1, Math.floor(Number(count.value) || 1)))),
  );
  const seed = h("input", { type: "text", value: ctx.state.seed, "data-field": "seed" });
  seed.addEventListener("change", () => (ctx.state.seed = seed.value.trim()));
  const type = h(
    "select",
    { "data-field": "test-type" },
    ...pointTypes.map((t) => h("option", { value: t.id, selected: t.id === ctx.state.type }, t.name)),
  );
  type.addEventListener("change", () => (ctx.state.type = type.value));

  const result = h("div", { class: "ae-test-result", role: "status" });
  const probe = h("div", { class: "ae-test-probe" });
  const objects = h("div", { class: "ae-test-objects" });
  const selection = h("div", { class: "ae-test-selection" });

  el.append(
    h("h2", { class: "ae-panel-title" }, T.test.mode),
    h("p", { class: "ae-test-banner" }, T.test.banner),
    h(
      "div",
      { class: "ae-form-actions" },
      h(
        "button",
        { type: "button", class: "ae-btn", "data-action": "test-exit", onclick: () => ctx.exit() },
        T.test.exit,
      ),
    ),
    h("h3", {}, T.test.conditions),
    h(
      "div",
      { class: "ae-form" },
      checkList(
        ctx,
        "regions",
        T.test.regions,
        map.regions.list().map((r) => [r.id, r.name] as const),
      ),
      checkList(
        ctx,
        "inAreaTypes",
        T.test.inAreaTypes,
        areaTypes.map((t) => [t, t] as const),
      ),
      checkList(
        ctx,
        "notInAreaTypes",
        T.test.notInAreaTypes,
        areaTypes.map((t) => [t, t] as const),
      ),
      h("label", { class: "ae-field" }, h("span", {}, T.test.minDistance), minDistance),
      checkList(
        ctx,
        "minDistanceTypes",
        T.test.minDistanceTypes,
        objectTypes.map((t) => [t, t] as const),
      ),
      h("label", { class: "ae-check" }, show, h("span", {}, T.test.showConditions)),
    ),
    h("h3", {}, T.test.generate),
    h(
      "div",
      { class: "ae-form" },
      h(
        "div",
        { class: "ae-row" },
        h("label", { class: "ae-field" }, h("span", {}, T.test.count), count),
        h("label", { class: "ae-field" }, h("span", {}, T.test.seed), seed),
      ),
      h("label", { class: "ae-field" }, h("span", {}, T.test.type), type),
      h(
        "div",
        { class: "ae-form-actions" },
        h(
          "button",
          { type: "button", class: "ae-btn ae-primary", "data-action": "test-generate", onclick: () => ctx.generate() },
          T.test.run,
        ),
      ),
      result,
    ),
    h("h3", {}, T.test.probe),
    probe,
    h("h3", {}, T.test.objects),
    objects,
    selection,
    h(
      "div",
      { class: "ae-form-actions" },
      h(
        "button",
        { type: "button", class: "ae-btn ae-danger", "data-action": "test-reset", onclick: () => ctx.reset() },
        T.test.reset,
      ),
    ),
  );

  function update() {
    // generation result
    clear(result);
    const r = ctx.state.result;
    if (r) {
      const placed = r.created.length;
      result.append(h("p", {}, T.test.placed(placed, r.requested, r.attempts)));
      const failed = r.results.find((x) => !x.ok);
      if (failed && !failed.ok)
        result.append(h("p", { class: "ae-diag ae-warning" }, T.test.rejected(rejectedText(failed.rejectedBy))));
    }
    // probe
    clear(probe);
    const p = ctx.state.probe;
    if (!p) probe.append(h("p", { class: "ae-muted" }, T.test.probeHint));
    else {
      probe.append(
        h(
          "p",
          { class: `ae-probe-verdict ${p.check.valid ? "ae-ok" : "ae-error"}` },
          `${fmt(p.point[0])}, ${fmt(p.point[1])}: ${p.check.valid ? T.test.valid : T.test.invalid}`,
        ),
        p.check.checks.length
          ? h(
              "ul",
              { class: "ae-checklist" },
              ...p.check.checks.map((c) =>
                h(
                  "li",
                  { class: c.ok ? "ae-ok" : "ae-error", "data-constraint": c.constraint },
                  `${c.ok ? "✓" : "✗"} ${T.test.constraint[c.constraint] ?? c.constraint}`,
                  c.detail !== undefined ? h("span", { class: "ae-muted" }, ` ${JSON.stringify(c.detail)}`) : null,
                ),
              ),
            )
          : h("p", { class: "ae-muted" }, T.test.noConditions),
      );
    }
    // test objects
    clear(objects);
    const list = ctx.session.testObjects(ctx.map);
    const sel = ctx.selection();
    objects.append(
      list.length
        ? h(
            "ul",
            { class: "ae-list" },
            ...list.map((o) =>
              h(
                "li",
                {},
                h(
                  "button",
                  {
                    type: "button",
                    class: `ae-item${o.id === sel ? " ae-selected" : ""}`,
                    "data-test-id": o.id,
                    onclick: () => ctx.select(o.id),
                  },
                  h("span", { class: "ae-item-name" }, o.name),
                  h(
                    "span",
                    { class: "ae-item-detail" },
                    o.visible === false
                      ? "verborgen"
                      : o.geometry.type === "Point"
                        ? `${fmt(o.geometry.coordinates[0])}, ${fmt(o.geometry.coordinates[1])}`
                        : o.type,
                  ),
                ),
              ),
            ),
          )
        : h("p", { class: "ae-empty" }, T.test.none),
    );
    // selection
    clear(selection);
    const o = sel ? map.objects.get(sel) : undefined;
    if (o && sel) {
      const isTest = ctx.session.isTestObject(ctx.map, sel);
      selection.append(
        h("h3", {}, T.test.selected),
        h(
          "p",
          {},
          h("strong", {}, o.name),
          " ",
          h("span", { class: "ae-muted" }, isTest ? o.id : `${o.id} – ${T.test.staticObject}`),
        ),
        h(
          "div",
          { class: "ae-form-actions" },
          h(
            "button",
            { type: "button", class: "ae-btn", "data-action": "test-visible", onclick: () => ctx.toggleVisible(sel) },
            `${T.test.toggleVisible} (${o.visible === false ? "aus" : "an"})`,
          ),
          isTest
            ? h(
                "button",
                { type: "button", class: "ae-btn", "data-action": "test-remove", onclick: () => ctx.remove(sel) },
                T.test.remove,
              )
            : "",
        ),
      );
    }
  }
  update();
  return { update };
}
