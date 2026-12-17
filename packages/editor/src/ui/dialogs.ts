/**
 * @module editor/ui/dialogs
 * Modal dialogs on <dialog>: choices and the "new project" form.
 * @since 0.5.0
 */

import type { Diagnostic } from "atlas-kartographer";
import type { NewProjectOptions } from "../project/snapshot.js";
import { h } from "./dom.js";
import { T } from "./text.js";

function modal(): HTMLDialogElement {
  const dialog = h("dialog", { class: "ae-dialog" });
  document.body.append(dialog);
  dialog.addEventListener("close", () => setTimeout(() => dialog.remove(), 0));
  return dialog;
}

/** Shows a message with buttons; resolves to the chosen value or null (Escape). */
export function choose<V extends string>(
  title: string,
  text: string | Node,
  buttons: readonly { label: string; value: V; primary?: boolean; danger?: boolean }[],
): Promise<V | null> {
  const dialog = modal();
  return new Promise((resolve) => {
    let result: V | null = null;
    dialog.append(
      h("h2", {}, title),
      typeof text === "string" ? h("p", {}, text) : text,
      h(
        "div",
        { class: "ae-dialog-buttons" },
        ...buttons.map((b) =>
          h(
            "button",
            {
              type: "button",
              class: b.primary ? "ae-primary" : b.danger ? "ae-danger" : undefined,
              "data-value": b.value,
              onclick: () => {
                result = b.value;
                dialog.close();
              },
            },
            b.label,
          ),
        ),
      ),
    );
    dialog.addEventListener("close", () => resolve(result), { once: true });
    dialog.showModal();
  });
}

export const message = (title: string, text: string | Node): Promise<unknown> =>
  choose(title, text, [{ label: T.dialog.ok, value: "ok", primary: true }]);

export function diagnosticsList(diagnostics: readonly Diagnostic[], max = 12): HTMLElement {
  const items = diagnostics
    .slice(0, max)
    .map((d) =>
      h(
        "li",
        { class: `ae-diag ae-${d.severity}` },
        h("code", {}, d.code),
        " ",
        d.message,
        d.file ? h("span", { class: "ae-muted" }, ` (${d.file}${d.path ? ` ${d.path}` : ""})`) : null,
      ),
    );
  if (diagnostics.length > max) items.push(h("li", { class: "ae-muted" }, `… ${diagnostics.length - max} weitere`));
  return h("ul", { class: "ae-diag-list" }, ...items);
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[^a-z0-9]+|-+$/g, "") || "projekt";

/** The "new project" form; resolves to the options or null. */
export function newProjectDialog(): Promise<NewProjectOptions | null> {
  const dialog = modal();
  const name = h("input", { name: "name", required: true, value: "Neues Projekt", autofocus: true });
  const id = h("input", { name: "id", required: true, pattern: "[a-z0-9][a-z0-9_-]{0,127}", value: "neues-projekt" });
  const map = h("input", { name: "map", required: true, value: "Weltkarte" });
  const width = h("input", { name: "width", type: "number", min: 1, value: 1000, required: true });
  const height = h("input", { name: "height", type: "number", min: 1, value: 1000, required: true });
  let touchedId = false;
  id.addEventListener("input", () => (touchedId = true));
  name.addEventListener("input", () => {
    if (!touchedId) id.value = slug(name.value);
  });
  const row = (label: string, input: HTMLElement) => h("label", {}, h("span", {}, label), input);
  const form = h(
    "form",
    { method: "dialog" },
    h("h2", {}, T.file.newTitle),
    row(T.dialog.projectName, name),
    row(T.dialog.projectId, id),
    row(T.dialog.mapName, map),
    h("div", { class: "ae-row" }, row(T.dialog.mapWidth, width), row(T.dialog.mapHeight, height)),
    h(
      "div",
      { class: "ae-dialog-buttons" },
      h("button", { type: "button", value: "cancel", onclick: () => dialog.close() }, T.dialog.cancel),
      h("button", { type: "submit", value: "create", class: "ae-primary" }, T.dialog.create),
    ),
  );
  dialog.append(form);
  return new Promise((resolve) => {
    let result: NewProjectOptions | null = null;
    form.addEventListener("submit", () => {
      result = {
        id: id.value,
        name: name.value,
        map: { id: slug(map.value), name: map.value, width: Number(width.value), height: Number(height.value) },
      };
    });
    dialog.addEventListener("close", () => resolve(result), { once: true });
    dialog.showModal();
  });
}

export interface FormField {
  readonly name: string;
  readonly label: string;
  readonly type?: "text" | "number" | "checkbox";
  readonly value?: string | number | boolean;
  readonly required?: boolean;
  /** Fields with the same row number share a line. */
  readonly row?: number;
}

export type FormValues = Record<string, string | number | boolean>;

/** A small form dialog; resolves to the values (numbers as numbers) or null. */
export function formDialog(
  title: string,
  fields: readonly FormField[],
  submit: string = T.dialog.create,
): Promise<FormValues | null> {
  const dialog = modal();
  const inputs = fields.map((f) => {
    const input =
      f.type === "checkbox"
        ? h("input", { name: f.name, type: "checkbox", checked: f.value === true })
        : h("input", {
            name: f.name,
            type: f.type ?? "text",
            value: f.value === undefined ? "" : String(f.value),
            required: f.required ?? true,
            step: f.type === "number" ? "any" : undefined,
          });
    return { field: f, input };
  });
  const rows: HTMLElement[] = [];
  const grouped = new Map<number, HTMLElement>();
  for (const { field, input } of inputs) {
    const label =
      field.type === "checkbox"
        ? h("label", { class: "ae-check" }, input, h("span", {}, field.label))
        : h("label", {}, h("span", {}, field.label), input);
    if (field.row === undefined) rows.push(label);
    else {
      let row = grouped.get(field.row);
      if (!row) {
        row = h("div", { class: "ae-row" });
        grouped.set(field.row, row);
        rows.push(row);
      }
      row.append(label);
    }
  }
  const form = h(
    "form",
    { method: "dialog" },
    h("h2", {}, title),
    ...rows,
    h(
      "div",
      { class: "ae-dialog-buttons" },
      h("button", { type: "button", value: "cancel", onclick: () => dialog.close() }, T.dialog.cancel),
      h("button", { type: "submit", value: "ok", class: "ae-primary" }, submit),
    ),
  );
  dialog.append(form);
  inputs[0]?.input.setAttribute("autofocus", "");
  return new Promise((resolve) => {
    let result: FormValues | null = null;
    form.addEventListener("submit", () => {
      result = {};
      for (const { field, input } of inputs) {
        result[field.name] =
          field.type === "checkbox"
            ? input.checked
            : field.type === "number"
              ? Number(input.value)
              : input.value.trim();
      }
    });
    dialog.addEventListener("close", () => resolve(result), { once: true });
    dialog.showModal();
  });
}

/**
 * The validation list: every finding, errors first; findings with a map and
 * an id are buttons. Resolves to the finding to jump to, or null.
 */
export function validationDialog(title: string, diagnostics: readonly Diagnostic[]): Promise<Diagnostic | null> {
  const dialog = modal();
  dialog.classList.add("ae-validation-dialog");
  const order = { error: 0, warning: 1, info: 2 } as Record<string, number>;
  const sorted = [...diagnostics].sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));
  return new Promise((resolve) => {
    let result: Diagnostic | null = null;
    const item = (d: Diagnostic) => {
      const body = [
        h("code", {}, d.code),
        " ",
        d.message,
        h("span", { class: "ae-muted" }, ` ${[d.map, d.id].filter(Boolean).join(" · ") || d.file || ""}`),
        d.hint ? h("div", { class: "ae-muted ae-hint" }, d.hint) : null,
      ];
      const jumpable = d.map !== undefined && d.id !== undefined;
      return h(
        "li",
        { class: `ae-diag ae-${d.severity}` },
        jumpable
          ? h(
              "button",
              {
                type: "button",
                class: "ae-jump",
                "data-jump": `${d.map}/${d.id}`,
                title: T.dialog.jump,
                onclick: () => {
                  result = d;
                  dialog.close();
                },
              },
              ...body,
            )
          : h("div", {}, ...body),
      );
    };
    dialog.append(
      h("h2", {}, title),
      h("ul", { class: "ae-diag-list ae-diag-scroll" }, ...sorted.map(item)),
      h(
        "div",
        { class: "ae-dialog-buttons" },
        h(
          "button",
          { type: "button", class: "ae-primary", "data-value": "ok", onclick: () => dialog.close() },
          T.dialog.ok,
        ),
      ),
    );
    dialog.addEventListener("close", () => resolve(result), { once: true });
    dialog.showModal();
  });
}
