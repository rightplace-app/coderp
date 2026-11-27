import { hostInvoke as invoke, isAppletBrowserMode } from "@rightplace/applet-host-compat/host-invoke";

// Core puts file paths on the OS clipboard. A browser tab has no OS file
// clipboard, so copy/cut/paste of files works within the page instead.
let browserCopiedPaths: string[] = [];

export async function copyFilesToClipboard(paths: string[]): Promise<void> {
  pendingCutPaths = null;
  if (isAppletBrowserMode()) { browserCopiedPaths = [...paths]; return; }
  await invoke("cmd_clipboard_copy_files", { paths });
}

export async function readFilesFromClipboard(): Promise<string[]> {
  if (isAppletBrowserMode()) return [...browserCopiedPaths];
  return invoke<string[]>("cmd_clipboard_read_files");
}

// ── Cut/Paste support ─────────────────────────────────────────────

let pendingCutPaths: string[] | null = null;

export async function cutFilesToClipboard(paths: string[]): Promise<void> {
  if (isAppletBrowserMode()) browserCopiedPaths = [...paths];
  else await invoke("cmd_clipboard_copy_files", { paths });
  pendingCutPaths = paths;
}

export function consumeCutPaths(): string[] | null {
  const paths = pendingCutPaths;
  pendingCutPaths = null;
  return paths;
}
