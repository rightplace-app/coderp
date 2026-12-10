import { describe, expect, it, vi } from "vitest";
import type { ProjectSetupHandle } from "@rightplace/code-editor";
import { setupCodeProject, type PreparedCodeEngine } from "./setupCodeProject";

function createHandle(): ProjectSetupHandle {
  return { dispose() {}, async ensureImportsLoaded() {} };
}

describe("setupCodeProject", () => {
  it("consumes a prepared engine before project setup and only once per engine", async () => {
    const order: string[] = [];
    const engine: PreparedCodeEngine = {
      ensureWorkersReady: vi.fn(async () => { order.push("engine"); }),
    };
    const setup = vi.fn(async () => {
      order.push("project");
      return createHandle();
    });

    await setupCodeProject(engine, setup, () => true);
    await setupCodeProject(engine, setup, () => true);

    expect(order).toEqual(["engine", "project", "project"]);
    expect(engine.ensureWorkersReady).toHaveBeenCalledTimes(1);
    expect(setup).toHaveBeenCalledTimes(2);
  });

  it("continues with project setup when optional engine preparation fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const handle = createHandle();
    const engine: PreparedCodeEngine = {
      ensureWorkersReady: vi.fn(async () => { throw new Error("worker unavailable"); }),
    };
    const setup = vi.fn(async () => handle);

    try {
      await expect(setupCodeProject(engine, setup, () => true)).resolves.toBe(handle);
      expect(setup).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        "Monaco engine preparation unavailable; continuing with project setup",
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("does not configure project models after the caller has been disposed", async () => {
    let active = true;
    let finishPreparation!: () => void;
    const engine: PreparedCodeEngine = {
      ensureWorkersReady: () => new Promise<void>((resolve) => { finishPreparation = resolve; }),
    };
    const setup = vi.fn(async () => createHandle());
    const pending = setupCodeProject(engine, setup, () => active);

    await Promise.resolve();
    active = false;
    finishPreparation();

    await expect(pending).resolves.toBeNull();
    expect(setup).not.toHaveBeenCalled();
  });
});
