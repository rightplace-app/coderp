import { isAppletBrowserMode } from "@rightplace/applet-host-compat/host-invoke";
import { callCode } from "./codeMethods";

// A browser tab may replace a file only if it still holds what this page
// last read or wrote (compare-and-save). Core writes directly.
const knownContent = new Map<string, string>();
import type { AsyncFileSource, FileNode } from "@rightplace/file-navigator";

function tagIgnored(entries: FileNode[], ignoredNames: string[]): FileNode[] {
  if (ignoredNames.length === 0) return entries;
  const set = new Set(ignoredNames);
  return entries.map((e) =>
    set.has(e.name) ? { ...e, ignored: true } : e
  );
}

export function createTauriFsSource(basePath: string): AsyncFileSource {
  return {
    async fetchRoots(opts) {
      const [entries, ignored] = await Promise.all([
        callCode<FileNode[]>(basePath, "listEntries", {
          path: basePath,
          basePath,
          depth: 1,
          foldersOnly: opts?.foldersOnly ?? false,
        }),
        callCode<string[]>(basePath, "gitIgnoredPaths", { path: basePath, basePath }).catch(() => []),
      ]);
      return tagIgnored(entries, ignored);
    },
    async fetchChildren(folderId, opts) {
      const [entries, ignored] = await Promise.all([
        callCode<FileNode[]>(basePath, "listEntries", {
          path: folderId,
          basePath,
          depth: 1,
          foldersOnly: opts?.foldersOnly ?? false,
        }),
        callCode<string[]>(basePath, "gitIgnoredPaths", { path: folderId, basePath }).catch(() => []),
      ]);
      return tagIgnored(entries, ignored);
    },
  };
}

export async function readFileContent(
  path: string,
  basePath: string,
): Promise<string> {
  const result = await callCode<{ content: string }>(basePath, "readText", {
    path,
    basePath,
  });
  knownContent.set(path, result.content);
  return result.content;
}

export async function writeFileContent(
  path: string,
  basePath: string,
  content: string,
): Promise<void> {
  const expected = isAppletBrowserMode() ? knownContent.get(path) : undefined;
  await callCode(basePath, "writeText", {
    path, basePath, content, ...(expected === undefined ? {} : { __rpExpectedContent: expected }),
  });
  knownContent.set(path, content);
}

export async function createFile(
  path: string,
  basePath: string,
): Promise<void> {
  await callCode(basePath, "createFile", { path, basePath });
  knownContent.set(path, "");
}

export async function createFolder(
  path: string,
  basePath: string,
): Promise<void> {
  await callCode(basePath, "createFolder", { path, basePath });
}

export async function deleteEntry(
  path: string,
  basePath: string,
): Promise<void> {
  await callCode(basePath, "remove", { path, basePath });
}

export async function renameEntry(
  oldPath: string,
  newPath: string,
  basePath: string,
): Promise<void> {
  await callCode(basePath, "rename", { oldPath, newPath, basePath });
}

export async function copyFiles(
  sourcePaths: string[],
  destDir: string,
  basePath: string,
): Promise<string[]> {
  return callCode<string[]>(basePath, "copyFiles", { sources: sourcePaths, destDir, basePath });
}

export async function moveFiles(
  sourcePaths: string[],
  destDir: string,
  basePath: string,
): Promise<string[]> {
  return callCode<string[]>(basePath, "moveFiles", { sources: sourcePaths, destDir, basePath });
}

export async function writeBinaryFile(
  path: string,
  basePath: string,
  data: number[],
): Promise<void> {
  await callCode(basePath, "writeBinary", { path, basePath, data });
}

/** File metadata (Core's `cmd_fs_stat` shape). */
export function statEntry<T = unknown>(path: string, basePath: string): Promise<T> {
  return callCode<T>(basePath, "stat", { path, basePath });
}

/** Content search under `folderPath` (Core's `cmd_fs_search_content` shape). */
export function searchContent<T = unknown>(params: {
  folderPath: string;
  basePath: string;
  query: string;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  extensions?: string[];
  exclude?: string[];
}): Promise<T> {
  return callCode<T>(params.basePath, "searchContent", params);
}
