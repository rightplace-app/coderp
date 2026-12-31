// applets/code/src/state/use-code-applet-state.ts
//
// Per-session defineAppletState slot — keyed `code:doc:<sessionKey>`.
// Cascade-deletes with the resource. Returns both the state api and a
// `hydrated` flag callers can gate their initial-restore effects on.

import { useEffect, useRef, useState } from "react";
import {
  createAppletStore,
  createCtxStorage,
  defineAppletState,
  type AppletCtx,
  type AppletStateApi,
  type AppletStateStorage,
} from "@rightplace/applet-sdk/v2";

import {
  selectedFileAtom,
  expandedFoldersAtom,
  openFilePathAtom,
  editorScrollTopAtom,
  navScrollTopAtom,
  navigatorWidthAtom,
  navigatorCollapsedAtom,
} from "./atoms.js";

export interface UseCodeAppletStateResult {
  state: AppletStateApi;
  /** False until the first `hydrate()` resolves. Components that need
   *  to read persisted values once on mount (e.g. snap a saved scroll
   *  position) should gate on this. */
  hydrated: boolean;
  hydrationError: boolean;
  retryHydration(): void;
}

type TabViewState = {
  capabilities?: { tabScope?: boolean };
  get(key: string, options?: { scope?: "tab" }): Promise<unknown>;
  set(key: string, value: unknown, options?: { scope?: "tab" }): Promise<void>;
};

/** Host tab-scoped view state (`ctx.sdk.viewState` `{ scope: "tab" }`); null on a host without it. */
export function createTabStorage(ctx: AppletCtx): AppletStateStorage | null {
  const viewState = (ctx.sdk as unknown as { viewState?: TabViewState } | undefined)?.viewState;
  if (viewState?.capabilities?.tabScope !== true) return null;
  return {
    async get(scopeKey) {
      const value = await viewState.get(scopeKey, { scope: "tab" });
      return typeof value === "string" ? value : null;
    },
    async set(scopeKey, value) {
      await viewState.set(scopeKey, value, { scope: "tab" });
    },
  };
}

export function useCodeAppletState(
  ctx: AppletCtx,
  /** `code:doc:<sessionKey>` */
  key: string,
  /** Keep this view's state with its host tab (removed when the tab closes) instead of the Resource. */
  options?: { tabScoped?: boolean },
): UseCodeAppletStateResult {
  const stateRef = useRef<AppletStateApi | null>(null);
  if (stateRef.current == null) {
    const store = ctx.appletStore ?? createAppletStore();
    stateRef.current = defineAppletState({
      store,
      storage: (options?.tabScoped && createTabStorage(ctx)) || createCtxStorage(ctx, { resourceId: ctx.resourceId ?? "" }),
      key,
      atoms: {
        selectedFile: selectedFileAtom,
        expandedFolders: expandedFoldersAtom,
        openFilePath: openFilePathAtom,
        editorScrollTop: editorScrollTopAtom,
        navScrollTop: navScrollTopAtom,
        navigatorWidth: navigatorWidthAtom,
        navigatorCollapsed: navigatorCollapsedAtom,
      },
      debounceMs: 300,
    });
  }
  const state = stateRef.current;
  const diagnosticsRef = useRef(ctx.renderDiagnostics);
  diagnosticsRef.current = ctx.renderDiagnostics;
  const [hydrated, setHydrated] = useState(false);
  const [hydrationError, setHydrationError] = useState(false);
  const [hydrationAttempt, setHydrationAttempt] = useState(0);

  const retryHydration = () => {
    setHydrated(false);
    setHydrationError(false);
    setHydrationAttempt((attempt) => attempt + 1);
  };

  useEffect(() => {
    let cancelled = false;
    let settled = false;
    const startedAt = performance.now();
    diagnosticsRef.current?.record("hydrate", "restore", "start");
    state.hydrate().then(() => {
      if (cancelled) return;
      settled = true;
      diagnosticsRef.current?.record("hydrate", "restore", "end", {
        durationMs: performance.now() - startedAt,
      });
      setHydrated(true);
    }).catch(() => {
      if (cancelled) return;
      settled = true;
      diagnosticsRef.current?.record("hydrate", "restore", "error", {
        durationMs: performance.now() - startedAt,
        errorCode: "APPLET_STATE_HYDRATE_FAILED",
      });
      setHydrationError(true);
    });
    return () => {
      cancelled = true;
      if (!settled) {
        diagnosticsRef.current?.record("hydrate", "restore", "cancel", {
          durationMs: performance.now() - startedAt,
        });
      }
      // Cleanup may run for StrictMode dev double-invoke (not a real
      // unmount). `flush()` is safe; `dispose()` would kill the persister
      // permanently and break persistence after first remount.
      void state.flush();
    };
  }, [state, hydrationAttempt]);

  return { state, hydrated, hydrationError, retryHydration };
}
