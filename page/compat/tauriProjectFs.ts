import { isAppletBrowserMode } from "../host.js";
import { callCode } from "./codeMethods";
import type { ProjectFs, TextFile, TsProjectBundle } from "@rightplace/code-editor";

interface FilePage {
  nextCursor?: Record<string, unknown> | null;
}

async function* readPages<T extends FilePage | TextFile[]>(
  folderPath: string,
  verb: string,
  params: Record<string, unknown>,
  signal: AbortSignal,
): AsyncGenerator<T> {
  let cursor: FilePage["nextCursor"];
  do {
    signal.throwIfAborted();
    const page = await callCode<T>(folderPath, verb, {
      ...params,
      folderPath,
      page: cursor ? { cursor } : {},
    });
    signal.throwIfAborted();
    yield page;
    cursor = Array.isArray(page) ? null : page.nextCursor;
  } while (cursor);
}

export function createTauriProjectFs(signal: AbortSignal): ProjectFs {
  return {
    async collectTsProject(folderPath) {
      const bundle: TsProjectBundle = { tsconfig: null, at_types: [], project_sources: [] };
      // Project-wide types are not loaded in the in-app layout: the editor types the open files.
      void folderPath;
      return bundle;
    },
    async loadPackageTypes(folderPath, packageName) {
      const files: TextFile[] = [];
      void folderPath;
      void packageName;
      return files;
    },
  };
}
