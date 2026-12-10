// A Code file opened in a NEW tab of the same pane (right-click "Open in New Tab"). The tab's path carries
// the file in its query: `/tab/resource/<id>?codeTab=<uuid>&file=<encoded relative path>`. The host stores
// the query in the tab's path (unique per tab, restored after a restart) and hands it back as `ctx.tabPath`.
// Only a RELATIVE path to the Code folder travels (rules 16 and 17); it is resolved against this device's
// folder when the tab opens, and a path that escapes the folder is refused. Same contract as the Docs Applet.

import { pathJoin, pathSegments, trimTrailingSep } from "../host-stubs/path-utils.js";

export interface CodeTabTarget {
  /** Unique per tab: the per-tab state key. */
  codeTab: string;
  /** The file relative to the Code folder, always with `/`. */
  file: string;
}

function isSafeRelative(rel: string): boolean {
  if (!rel || rel.startsWith("/") || /^[A-Za-z]:/.test(rel) || rel.includes("\0")) return false;
  return !rel.split("/").some((part) => part === ".." || part === ".");
}

/** `file` relative to `folder`, `/`-separated; null when it is not inside the folder. */
export function toRelativePath(folder: string, file: string): string | null {
  const base = trimTrailingSep(folder).replace(/\\/g, "/");
  const full = file.replace(/\\/g, "/");
  if (!base || !full.startsWith(`${base}/`)) return null;
  const rel = full.slice(base.length + 1);
  return isSafeRelative(rel) ? rel : null;
}

export function buildCodeTabPath(resourceId: string, relativeFile: string, codeTab: string): string {
  return `/tab/resource/${resourceId}?codeTab=${encodeURIComponent(codeTab)}&file=${encodeURIComponent(relativeFile)}`;
}

/** What a tab's path asks for; null for the primary tab (no query) or a malformed one. */
export function parseCodeTabPath(tabPath: string | undefined | null): CodeTabTarget | null {
  if (!tabPath) return null;
  const q = tabPath.split("#", 1)[0];
  const at = q.indexOf("?");
  if (at < 0) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(q.slice(at + 1));
  } catch {
    return null;
  }
  const codeTab = params.get("codeTab");
  const file = params.get("file");
  if (!codeTab || !file || !isSafeRelative(file)) return null;
  return { codeTab, file };
}

/** The absolute file on this device, or null when the relative path is unsafe. */
export function resolveTabFile(folder: string, relativeFile: string): string | null {
  if (!isSafeRelative(relativeFile)) return null;
  return pathJoin(folder, ...pathSegments(relativeFile));
}

interface WorkspacesLike {
  capabilities?: { tabQuery?: unknown };
  getFocusedPaneId?: () => Promise<string | null>;
  openTab?: (args: { type: string; path?: string; resourceId?: string; paneId?: string }) => Promise<unknown>;
}

/**
 * Opens `filePath` in a new tab of the focused pane, or null when the host cannot hand the file to the new
 * tab (no `capabilities.tabQuery` or no `openTab`): the caller then hides the menu item.
 */
export function createOpenInNewTab(
  sdk: unknown,
  resourceId: string | undefined,
  folderPath: string | undefined,
  newId: () => string = () => crypto.randomUUID(),
): ((filePath: string) => Promise<void>) | null {
  const workspaces = (sdk as { workspaces?: WorkspacesLike } | undefined)?.workspaces;
  if (!resourceId || !folderPath || workspaces?.capabilities?.tabQuery !== true) return null;
  if (typeof workspaces.openTab !== "function") return null;
  return async (filePath) => {
    const relative = toRelativePath(folderPath, filePath);
    if (!relative) throw new Error("code_new_tab_file_outside_folder");
    const paneId = (await workspaces.getFocusedPaneId?.().catch(() => null)) ?? undefined;
    await workspaces.openTab!({
      type: "resource",
      resourceId,
      path: buildCodeTabPath(resourceId, relative, newId()),
      ...(paneId ? { paneId } : {}),
    });
  };
}
