/**
 * @module editor/ui/platform
 * Browser services the editor needs (pickers, download). Replaceable, so
 * tests can inject an origin-private directory instead of the picker.
 * @since 0.5.0
 */

import type { DirectoryHandleLike } from "../project/source.js";

export interface Platform {
  /** null: the browser has no directory access (File System Access API). */
  readonly pickDirectory: (() => Promise<DirectoryHandleLike | null>) | null;
  pickFile(accept: string): Promise<File | null>;
  download(name: string, text: string, type?: string): void;
}

type PickerWindow = Window & {
  showDirectoryPicker?: (o?: { mode?: "read" | "readwrite"; id?: string }) => Promise<DirectoryHandleLike>;
};

const aborted = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

export function browserPlatform(win: Window = window): Platform {
  const picker = (win as PickerWindow).showDirectoryPicker;
  return {
    pickDirectory: picker
      ? async () => {
          try {
            return await picker.call(win, { mode: "readwrite", id: "atlas-project" });
          } catch (e) {
            if (aborted(e)) return null;
            throw e;
          }
        }
      : null,
    pickFile(accept) {
      return new Promise((resolve) => {
        const input = win.document.createElement("input");
        input.type = "file";
        input.accept = accept;
        input.addEventListener("change", () => resolve(input.files?.[0] ?? null), { once: true });
        input.addEventListener("cancel", () => resolve(null), { once: true });
        input.click();
      });
    },
    download(name, text, type = "application/json") {
      const url = URL.createObjectURL(new Blob([text], { type }));
      const a = win.document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}
