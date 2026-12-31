// What a tool tab remembers while its page is loaded again (an Applet was updated, RightPlace restarted):
// its file, and text that is not saved yet. It is kept on this computer with the tab.

import { createCtxStorage, type AppletCtx } from "@rightplace/applet-sdk/v2";

import { createTabStorage } from "../state/use-code-applet-state.js";
import { extensionOf, toolFileOf, type ToolFile } from "./tool-file.js";

/** Text not saved yet, and the SHA-256 of the file's text it was typed over. */
export interface Draft { text: string; baseSha256: string }
export interface Remembered { file: ToolFile; draft?: Draft }

const LARGEST_DRAFT = 2_000_000;

const SECRET_NAME = /(^|[\\/._-])env([\\/._-]|$)|secret|credential|passw|token|service[._-]?account|wp-config|api[._-]?key|private/i;
const SECRET_TEXT = /-----BEGIN [A-Z ]*PRIVATE KEY|\b[spr]k_live_|\bsk-[\w-]{20}|\bgh[pousr]_\w{20}|\bgithub_pat_|\bAKIA[0-9A-Z]{16}|\bxox[abpr]-|\bAIza[\w-]{30}|(?:passw(?:or)?d|pwd|secret|(?:api|access)[_-]?key|token)[\w-]*["']?\s*[:=]\s*["'][^"'\s]{8}/i;
/** The same without quotes, as settings and shell files write it. In a program that is an ordinary assignment. */
const SECRET_SETTING = /(?:passw(?:or)?d|pwd|secret|(?:api|access)[_-]?key|token)[\w-]*["']?\s*[:=]\s*\S{8}/i;
const PROGRAMS = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "css", "scss", "py", "rs", "go", "php", "rb", "java", "c", "cpp", "h", "hpp", "swift", "kt", "lua", "r"]);

/** What looks like keys or passwords leaves no second copy. It is a guess, so it leans to keeping nothing. */
export function keepsDraft(path: string, text: string): boolean {
  return text.length <= LARGEST_DRAFT && !SECRET_NAME.test(path) && !SECRET_TEXT.test(text)
    && (PROGRAMS.has(extensionOf(path)) || !SECRET_SETTING.test(text));
}

/** The file's path in its folder: where the folder itself lies says nothing about the file. */
const pathBelow = (file: ToolFile) => (file.path.startsWith(file.folder) ? file.path.slice(file.folder.length) : file.path);

export function rememberedOf(raw: string | null): Remembered | null {
  try {
    const value = JSON.parse(raw ?? "null") as { file?: object; draft?: { text?: unknown; baseSha256?: unknown } } | null;
    const file = toolFileOf({ file: { appletId: "@rightplace/local-folder", ...value?.file } });
    if (!file) return null;
    const { text, baseSha256 } = value?.draft ?? {};
    return typeof text === "string" && typeof baseSha256 === "string" ? { file, draft: { text, baseSha256 } } : { file };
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
      storage.set(key, JSON.stringify(draft && keepsDraft(pathBelow(file), draft.text) ? { file, draft } : { file })),
  };
}
