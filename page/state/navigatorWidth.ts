// The file navigator's width belongs to the Code resource, not to one tab: every tab of a resource
// (the primary one and those opened with "Open in New Tab") shows and changes the same width, live.
// One module-level store per resource keeps open tabs in step; the value persists through the
// Applet's view state (`ctx.sdk.viewState`) under `code:navigatorWidth:<resourceId>`.

import { useCallback, useEffect, useSyncExternalStore } from "react";

interface ViewStateLike {
  get?: (key: string) => Promise<unknown>;
  set?: (key: string, value: unknown) => Promise<void>;
}

const MIN_WIDTH = 120;
const widths = new Map<string, number>();
const loading = new Set<string>();
/** Resources whose saved width was read and found missing. */
const unsaved = new Set<string>();
const listeners = new Set<() => void>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function keyFor(resourceId: string) {
  return `code:navigatorWidth:${resourceId}`;
}

function valid(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= MIN_WIDTH;
}

/**
 * The resource's navigator width and its setter. Until the saved width is read, and when none was
 * saved, it shows `fallback` (the tab's own former width), so an existing layout does not jump.
 * When nothing was saved for the resource, a tab with `seed` (the primary tab, once its own state is
 * restored) makes its former width the resource's, so the other tabs take it too.
 */
export function useResourceNavigatorWidth(
  viewState: ViewStateLike | undefined,
  resourceId: string | undefined,
  fallback: number,
  seed = false,
): [number, (width: number) => void] {
  const stored = useSyncExternalStore(subscribe, () => (resourceId ? widths.get(resourceId) : undefined));
  const isUnsaved = useSyncExternalStore(subscribe, () => (resourceId ? unsaved.has(resourceId) : false));

  useEffect(() => {
    if (!resourceId || widths.has(resourceId) || loading.has(resourceId) || typeof viewState?.get !== "function") return;
    loading.add(resourceId);
    viewState.get(keyFor(resourceId))
      .then((saved) => {
        if (widths.has(resourceId)) return;
        if (valid(saved)) widths.set(resourceId, saved);
        else unsaved.add(resourceId);
        notify();
      })
      .catch((error) => console.warn("[code] navigator width load failed", error instanceof Error ? error.message : String(error)))
      .finally(() => loading.delete(resourceId));
  }, [viewState, resourceId]);

  useEffect(() => {
    if (!seed || !resourceId || !isUnsaved || widths.has(resourceId) || !valid(fallback)) return;
    unsaved.delete(resourceId);
    widths.set(resourceId, fallback);
    notify();
    void viewState?.set?.(keyFor(resourceId), fallback)
      ?.catch((error) => console.warn("[code] navigator width save failed", error instanceof Error ? error.message : String(error)));
  }, [seed, resourceId, isUnsaved, fallback, viewState]);

  const setWidth = useCallback((width: number) => {
    if (!resourceId || !valid(width)) return;
    widths.set(resourceId, width);
    notify();
    if (typeof viewState?.set !== "function") return;
    const pending = saveTimers.get(resourceId);
    if (pending) clearTimeout(pending);
    saveTimers.set(resourceId, setTimeout(() => {
      saveTimers.delete(resourceId);
      viewState.set!(keyFor(resourceId), widths.get(resourceId))
        .catch((error) => console.warn("[code] navigator width save failed", error instanceof Error ? error.message : String(error)));
    }, 300));
  }, [viewState, resourceId]);

  return [stored ?? fallback, setWidth];
}
