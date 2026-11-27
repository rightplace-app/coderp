import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  hasPrepare: true,
  prepareMonacoEngine: vi.fn(),
}));

describe("Code Applet Monaco warmup declaration", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.hasPrepare = true;
    mocks.prepareMonacoEngine.mockReset();
    vi.doMock("@rightplace/code-editor", () => mocks.hasPrepare
      ? { prepareMonacoEngine: mocks.prepareMonacoEngine }
      : {});
  });

  it("prepares the shared engine and reports worker identity/probe events", async () => {
    const engine = {
      kind: "monaco-core",
      workerFactoryOwnership: "package",
      ensureWorkersReady: vi.fn(async () => undefined),
      dispose: vi.fn(),
    };
    mocks.prepareMonacoEngine.mockImplementation(async ({ observe }) => {
      observe({ type: "worker-created", objectToken: "worker-token", category: "typescript" });
      observe({
        type: "worker-probe",
        objectToken: "proxy-token",
        language: "typescript",
        disposition: "end",
        durationMs: 12,
      });
      return engine;
    });
    const { warmup } = await import("./warmup");
    const record = vi.fn();

    expect(warmup).toMatchObject({ version: 1, kind: "monaco-core" });
    const prepared = await warmup!.prepare({ signal: new AbortController().signal, diagnostics: { record } });

    expect(mocks.prepareMonacoEngine).toHaveBeenCalledTimes(1);
    expect(prepared.value).toBe(engine);
    expect(record).toHaveBeenCalledWith("engine", "worker-create", "end", {
      objectToken: "worker-token",
      language: "typescript",
    });
    expect(record).toHaveBeenCalledWith("engine", "worker-probe", "end", {
      objectToken: "proxy-token",
      language: "typescript",
      durationMs: 12,
    });

    prepared.dispose();
    expect(engine.dispose).toHaveBeenCalledTimes(1);
  });

  it("keeps the optional namespace API compatible with an older host shim", async () => {
    mocks.hasPrepare = false;
    vi.resetModules();
    vi.doMock("@rightplace/code-editor", () => ({ prepareMonacoEngine: undefined }));
    const { warmup } = await import("./warmup");
    expect(warmup).toBeUndefined();
  });
});
