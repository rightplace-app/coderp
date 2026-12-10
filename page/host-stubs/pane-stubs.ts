// Bundle-local stubs for host pane-context hooks.
// Context-based hooks (usePaneId, useIsTabActive, etc.) return safe
// defaults because bundle applets mount via createRoot() — host React
// contexts don't propagate.  Host React hooks CANNOT be forwarded via
// the bridge because they depend on host-only contexts (Router, etc.)
// and will crash inside the bundle's separate React tree.

import { createContext } from "react";

export const PaneIdContext = createContext<string | null>(null);
export const TabIdContext = createContext<string | null>(null);
export const ActiveTabIdContext = createContext<string | null>(null);
export const ResourceDetailActiveTabContext = createContext<string | null>(null);
export const TabProjectCtx = createContext<{ id: string; name: string; folderPath?: string } | null>(null);

export function useIsTabActive(): boolean {
  return true;
}

export function usePaneId(): string | null {
  return null;
}

export function useTabId(): string | null {
  return null;
}

export interface TabProjectContext {
  id: string;
  name: string;
  folderPath: string;
}

export function useTabProject(): TabProjectContext | undefined {
  return undefined;
}

interface PaneActions {
  splitPane: (...args: unknown[]) => void;
  closeTab: (...args: unknown[]) => void;
  closePane: (...args: unknown[]) => void;
  updateTabMeta: (...args: unknown[]) => void;
  newTab: (...args: unknown[]) => void;
  focusPane: (...args: unknown[]) => void;
  openTab: (...args: unknown[]) => void;
}

const noOpPaneActions: PaneActions = {
  splitPane: () => {},
  closeTab: () => {},
  closePane: () => {},
  updateTabMeta: () => {},
  newTab: () => {},
  focusPane: () => {},
  openTab: () => {},
};

export function usePaneActions(): PaneActions {
  return noOpPaneActions;
}

export function usePaneTransparency(): (transparent: boolean) => void {
  return () => {};
}
