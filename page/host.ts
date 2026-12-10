// The Code page's reach into RightPlace (in-app layout): everything goes through ctx.sdk
// and this Applet's own methods. Set once by mount().

import type { AppletCtx } from "@rightplace/applet-sdk/v2";

let current: AppletCtx | null = null;

export function setCodeCtx(ctx: AppletCtx): void {
  current = ctx;
}

export function codeCtx(): AppletCtx {
  if (!current) throw new Error("code: the page has no ctx yet");
  return current;
}

/** The page always runs in a frame now; the browser-tab variant is gone. */
export function isAppletBrowserMode(): boolean {
  return false;
}

type Method = (params: unknown) => Promise<unknown>;
const method = (name: string): Method =>
  (codeCtx().methods as unknown as Record<string, Method>)[`@rightplace/code.${name}`];

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  svg: "image/svg+xml", bmp: "image/bmp", ico: "image/x-icon", avif: "image/avif",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4", ogg: "video/ogg",
};

/** A blob URL for a file inside the Code folder (image and video previews). */
export async function fileUrl(path: string, basePath: string): Promise<string> {
  const b64 = String(await method("readBase64")({ path, basePath }));
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return URL.createObjectURL(new Blob([bytes], { type: MIME[ext] ?? "application/octet-stream" }));
}

export async function revealItemInDir(path: string): Promise<void> {
  await codeCtx().sdk.localFiles?.reveal(path);
}

export async function startDrag(paths: string[]): Promise<void> {
  await codeCtx().sdk.drag?.start(paths);
}

/** Files dropped on the page from outside: the absolute paths, once per drop. */
export function onFileDrop(cb: (paths: string[]) => void): () => void {
  const ctx = codeCtx();
  return ctx.sdk.drops?.on(async (drop) => {
    const claimed = await ctx.sdk.localFiles?.claimDrop(drop.receiptId);
    const paths = [...(claimed?.files ?? []), ...(claimed?.directories ?? [])];
    if (paths.length > 0) cb(paths);
  }) ?? (() => {});
}

/** Choose a new Code folder and save it with its folder grant. Returns the path, or null. */
export async function chooseRootFolder(resourceId: string): Promise<string | null> {
  const sdk = codeCtx().sdk;
  const picked = await sdk.localFs?.pickDirectory?.({ profileId: "code-root" });
  if (!picked) return null;
  const current = await sdk.resource!.getConfigWithRevision(resourceId);
  await sdk.resource!.compareAndSetConfig(resourceId, current.revision, { rootPath: picked.path }, {
    rootOperationId: picked.operationId,
    rootSelections: [{ profileId: "code-root", selectionId: picked.selectionId }],
  });
  return picked.path;
}

/** Agent methods answered by the open editor (ctx.sdk.methodTarget). Returns the release. */
export async function registerMethodTarget(
  methods: string[],
  handler: (method: string, params: unknown) => unknown | Promise<unknown>,
): Promise<() => void> {
  const api = codeCtx().sdk.methodTarget;
  if (!api) return () => {};
  return api.register(methods, handler);
}
