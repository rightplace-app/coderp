import { isAppletBrowserMode } from "@rightplace/applet-host-compat/host-invoke";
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
      // Project types are available only in the desktop Code Applet.
      if (isAppletBrowserMode()) return bundle;
      for await (const page of readPages<TsProjectBundle & FilePage>(folderPath, "collectTsProject", {}, signal)) {
        bundle.tsconfig ??= page.tsconfig;
        bundle.at_types.push(...page.at_types);
        bundle.project_sources.push(...page.project_sources);
      }
      return bundle;
    },
    async loadPackageTypes(folderPath, packageName) {
      const files: TextFile[] = [];
      if (isAppletBrowserMode()) return files;
      for await (const page of readPages<(FilePage & { files: TextFile[] }) | TextFile[]>(folderPath, "loadPackageTypes", { packageName }, signal)) {
        files.push(...(Array.isArray(page) ? page : page.files));
      }
      return files;
    },
  };
}
