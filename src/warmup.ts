import * as codeEditor from "@rightplace/code-editor";
import type {
  AppletRenderDiagnostics,
  AppletWarmupV1,
} from "@rightplace/applet-sdk/v2";
import type {
  MonacoEngineObservation,
  PreparedMonacoEngine,
  PrepareMonacoEngineOptions,
} from "@rightplace/code-editor";

type PrepareMonacoEngine = (options: PrepareMonacoEngineOptions) => Promise<PreparedMonacoEngine>;

// The host externalizes this namespace. Resolve the additive API at runtime so
// a newer Code bundle still mounts cold against an older external editor shim.
const prepareMonacoEngine = Reflect.get(codeEditor, "prepareMonacoEngine") as PrepareMonacoEngine | undefined;

function reportObservation(
  diagnostics: AppletRenderDiagnostics | undefined,
  event: MonacoEngineObservation,
): void {
  if (!diagnostics) return;
  try {
    if (event.type === "worker-created") {
      diagnostics.record("engine", "worker-create", "end", {
        objectToken: event.objectToken,
        language: event.category === "typescript" || event.category === "javascript"
          ? event.category
          : "other",
      });
      return;
    }
    if (event.type === "worker-probe") {
      diagnostics.record("engine", "worker-probe", event.disposition, {
        objectToken: event.objectToken,
        language: event.language,
        ...(event.durationMs === undefined ? {} : { durationMs: event.durationMs }),
        ...(event.errorCode === undefined ? {} : { errorCode: event.errorCode }),
      });
    }
  } catch {
    // Diagnostics must not change engine preparation or cleanup.
  }
}

export const warmup: AppletWarmupV1<PreparedMonacoEngine> | undefined =
  typeof prepareMonacoEngine === "function"
    ? {
        version: 1,
        kind: "monaco-core",
        prepare: async ({ signal, diagnostics }) => {
          const engine = await prepareMonacoEngine({
            signal,
            observe: (event) => reportObservation(diagnostics, event),
          });
          return { value: engine, dispose: () => engine.dispose() };
        },
      }
    : undefined;
