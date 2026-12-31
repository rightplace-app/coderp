// What a tool tab remembers while its page is loaded again (an Applet was updated, RightPlace restarted):
// its file, and text that is not saved yet. It is kept on this computer with the tab.

import { createCtxStorage, type AppletCtx } from "@rightplace/applet-sdk/v2";

import { createTabStorage } from "../state/use-code-applet-state.js";
import { extensionOf, toolFileOf, type ToolFile } from "./tool-file.js";

/** Text not saved yet, and the file's text it was typed over. */
export interface Draft { text: string; base: string }
export interface Remembered { file: ToolFile; draft?: Draft }

const LARGEST_DRAFT = 2_000_000;

/** A file of keys and passwords leaves no second copy of its text. */
export function keepsDraft(name: string, draft: Draft): boolean {
  return !/(^|[.])env([.]|$)/i.test(name) && extensionOf(name) !== "env" && draft.text.length + draft.base.length <= LARGEST_DRAFT;
}

export function rememberedOf(raw: string | null): Remembered | null {
  try {
    const value = JSON.parse(raw ?? "null") as { file?: object; draft?: { text?: unknown; base?: unknown } } | null;
    const file = toolFileOf({ file: { appletId: "@rightplace/local-folder", ...value?.file } });
    if (!file) return null;
    const { text, base } = value?.draft ?? {};
    return typeof text === "string" && typeof base === "string" ? { file, draft: { text, base } } : { file };
  } catch {
    return null;
  }
}

export function tabMemory(ctx: AppletCtx) {
  // The tab's own id: tool tabs of one window share the storage.
  const key = `code:tool:${ctx.resourceId ?? "_"}`;
  const storage = createTabStorage(ctx) ?? createCtxStorage(ctx, { resourceId: ctx.resourceId ?? "" });
  return {
    read: async () => rememberedOf(await storage.get(key)),
    write: ({ file, draft }: Remembered) =>
      storage.set(key, JSON.stringify(draft && keepsDraft(file.name, draft) ? { file, draft } : { file })),
  };
}
