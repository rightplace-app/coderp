// A file handed to Code as a tool: `{ file: { appletId, resourceId, folder, path, name } }`, where
// `appletId` is the Applet that holds the folder (Local Folder's "Open with").

import { codeCtx } from "../host.js";

export interface ToolFile {
  resourceId: string;
  folder: string;
  path: string;
  name: string;
}

/** The kinds of file the tool opens; the backend refuses others too (`backend/src/tool_file.rs`). */
const TEXTS = new Set([
  "txt", "md", "markdown", "html", "htm", "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "css", "scss", "py", "rs", "go", "php",
  "rb", "java", "c", "cpp", "h", "hpp", "swift", "kt", "lua", "r", "sql", "sh", "bash", "yaml", "yml", "xml", "toml", "ini", "cfg",
  "conf", "csv", "tsv", "log", "env", "gitignore", "dockerignore", "makefile", "cmake", "gradle",
]);

export function extensionOf(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

export function toolFileOf(seed: unknown): ToolFile | null {
  const o = (seed as { file?: Record<string, unknown> } | null | undefined)?.file;
  const text = (value: unknown): value is string => typeof value === "string" && value !== "";
  if (!o || o.appletId !== "@rightplace/local-folder" || !text(o.resourceId) || !text(o.folder) || !text(o.path)) return null;
  const name = o.path.split(/[\\/]/).pop();
  return name && TEXTS.has(extensionOf(name)) ? { resourceId: o.resourceId, folder: o.folder, path: o.path, name } : null;
}

const LANGUAGES: Record<string, string> = {
  ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript", json: "json",
  html: "html", htm: "html", css: "css", scss: "scss", md: "markdown", markdown: "markdown", yaml: "yaml", yml: "yaml", xml: "xml",
  sql: "sql", py: "python", rs: "rust", go: "go", toml: "ini", ini: "ini", cfg: "ini", conf: "ini", env: "ini", sh: "shell",
  bash: "shell", php: "php", rb: "ruby", java: "java", c: "c", h: "c", cpp: "cpp", hpp: "cpp", swift: "swift", kt: "kotlin",
  lua: "lua", r: "r",
};

export function languageOf(name: string): string {
  return LANGUAGES[extensionOf(name)] ?? "plaintext";
}

type Method = (params: unknown) => Promise<unknown>;

function call(verb: string, file: ToolFile, more: Record<string, unknown> = {}): Promise<unknown> {
  const method = (codeCtx().methods as unknown as Record<string, Method | undefined>)[`@rightplace/code.${verb}`];
  if (!method) return Promise.reject(new Error(`@rightplace/code.${verb} is not available`));
  return method({ hostUuid: file.resourceId, folder: file.folder, path: file.path, ...more });
}

export async function readToolFile(file: ToolFile): Promise<string> {
  const answer = await call("readToolFile", file) as { content?: unknown } | null;
  if (typeof answer?.content !== "string") throw new Error(`${file.name} is not a text file`);
  return answer.content;
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The message in whatever a method call rejects with. */
export function errorText(error: unknown): string {
  const body = (error as { error?: unknown } | null)?.error ?? error;
  const message = (body as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : typeof body === "string" ? body : "Unknown error";
}

/** Whether a read failed because the file was moved or deleted. */
export function isGone(error: unknown): boolean {
  const body = (error as { error?: unknown } | null)?.error ?? error;
  const code = (body as { code?: unknown } | null)?.code;
  return code === "resource_file_unavailable" || /(?:root|resource) (?:file|root entry|entry) is unavailable|resource_file_unavailable|no such file/i.test(errorText(error));
}

export type Saved = "saved" | "changed" | "gone";

/**
 * Saves `text` only over `base`, the text last read or saved. "changed": the file holds something else
 * now; "gone": it was moved or deleted. Nothing was written then. Any other failure is thrown.
 */
export async function saveToolFile(file: ToolFile, text: string, base: string): Promise<Saved> {
  try {
    await call("writeToolFile", file, { content: text, expectedSha256: await sha256(base) });
    return "saved";
  } catch (error) {
    // Whether the refusal names a changed file or a missing one is not relied on: one read tells.
    let now: string;
    try {
      now = await readToolFile(file);
    } catch (readError) {
      if (isGone(readError)) return "gone";
      throw readError;
    }
    if (now === text) return "saved";
    if (now === base) throw error;
    return "changed";
  }
}

const BOM = "\uFEFF";

/** What the editor shows of a file's text: it keeps no byte order mark. */
export const shownText = (text: string): string => (text.startsWith(BOM) ? text.slice(1) : text);

/** The text to save for what the editor holds: the file's own text when only line endings differ, which nobody typed. */
export function textToSave(shown: string, base: string): string {
  const plain = (value: string) => value.replace(/\r\n?/g, "\n");
  if (plain(shown) === plain(shownText(base))) return base;
  return base.startsWith(BOM) ? BOM + shown : shown;
}
