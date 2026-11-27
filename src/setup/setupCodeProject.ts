import type { ProjectSetupHandle } from "@rightplace/code-editor";

export interface PreparedCodeEngine {
  ensureWorkersReady(): Promise<void>;
}

const readinessByEngine = new WeakMap<PreparedCodeEngine, Promise<void>>();

function ensurePreparedEngineOnce(engine: PreparedCodeEngine): Promise<void> {
  const existing = readinessByEngine.get(engine);
  if (existing) return existing;

  const readiness = Promise.resolve().then(() => engine.ensureWorkersReady());
  readinessByEngine.set(engine, readiness);
  return readiness;
}

/**
 * Consume Core's resource-independent Monaco preparation before project models
 * and compiler defaults are applied. Project setup can replace the prepared
 * workers, so probing again after configuration would wait on project-wide
 * model synchronization and turn optional warmup into a mount delay.
 */
export async function setupCodeProject(
  preparedEngine: PreparedCodeEngine | undefined,
  setup: () => Promise<ProjectSetupHandle>,
  isCurrent: () => boolean,
): Promise<ProjectSetupHandle | null> {
  if (preparedEngine) {
    try {
      await ensurePreparedEngineOnce(preparedEngine);
    } catch {
      // Preparation is an optimization; retain the established cold setup path.
      console.warn("Monaco engine preparation unavailable; continuing with project setup");
    }
  }

  if (!isCurrent()) return null;
  return setup();
}
