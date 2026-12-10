import { codeCtx } from "../host.js";

// Copy puts the paths on the system clipboard too (for Finder / Explorer); paste
// inside the page uses what this page copied.
let browserCopiedPaths: string[] = [];

export async function copyFilesToClipboard(paths: string[]): Promise<void> {
  pendingCutPaths = null;
  browserCopiedPaths = [...paths];
  await codeCtx().sdk.localFiles?.copyToClipboard(paths);
}

export async function readFilesFromClipboard(): Promise<string[]> {
  return [...browserCopiedPaths];
}

// ── Cut/Paste support ─────────────────────────────────────────────

let pendingCutPaths: string[] | null = null;

export async function cutFilesToClipboard(paths: string[]): Promise<void> {
  browserCopiedPaths = [...paths];
  await codeCtx().sdk.localFiles?.copyToClipboard(paths);
  pendingCutPaths = paths;
}

export function consumeCutPaths(): string[] | null {
  const paths = pendingCutPaths;
  pendingCutPaths = null;
  return paths;
}
