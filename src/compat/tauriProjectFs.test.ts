import { describe, expect, it, vi } from "vitest";
import { bindCodeMethods } from "./codeMethods";
import { createTauriProjectFs } from "./tauriProjectFs";

describe("Code project types", () => {
  it("combines pages before returning the project configuration", async () => {
    const folder = "/project";
    const nextCursor = { group: "source", path: "/project/a.ts", totalBytes: 3, totalFiles: 2 };
    const config = { path: "/project/tsconfig.json", content: "{}" };
    const a = { path: "/project/a.ts", content: "a" };
    const b = { path: "/project/b.ts", content: "b" };
    const collect = vi.fn()
      .mockResolvedValueOnce({ tsconfig: config, at_types: [], project_sources: [a], nextCursor })
      .mockResolvedValueOnce({ tsconfig: null, at_types: [], project_sources: [b], nextCursor: null });
    bindCodeMethods(folder, { "@rightplace/code.collectTsProject": collect }, "resource");

    const fs = createTauriProjectFs(new AbortController().signal);
    await expect(fs.collectTsProject(folder)).resolves.toEqual({
      tsconfig: config,
      at_types: [],
      project_sources: [a, b],
    });
    expect(collect.mock.calls).toEqual([
      [{ folderPath: folder, resourceId: "resource", page: {} }],
      [{ folderPath: folder, resourceId: "resource", page: { cursor: nextCursor } }],
    ]);
  });

  it("stops before requesting another page when the view closes", async () => {
    const folder = "/closed-project";
    const controller = new AbortController();
    const load = vi.fn(async () => {
      controller.abort();
      return { files: [], nextCursor: {} };
    });
    bindCodeMethods(folder, { "@rightplace/code.loadPackageTypes": load }, "resource");

    await expect(createTauriProjectFs(controller.signal).loadPackageTypes(folder, "package"))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(load).toHaveBeenCalledTimes(1);
  });
});
