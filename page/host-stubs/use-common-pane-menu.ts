// Bundle-local stub for the host's `useCommonPaneMenu`. Returns the
// host-shaped object (`{ getCommonItems, buildMenu }`) so cp'd pages
// don't have to refactor. Host's buildMenu(dismiss, items) merges
// common pane items (split, close, etc.) with caller-supplied items;
// bundle has no pane concept so it just returns the caller's items.
// Host React hooks CANNOT be forwarded via the bridge — they depend on
// host-only contexts (Router, etc.) and crash inside the bundle tree.

import type { ContextMenuItem } from "@rightplace/ui";

export function useCommonPaneMenu(_opts?: unknown): {
  getCommonItems: () => ContextMenuItem[];
  buildMenu: (
    dismiss: () => void,
    items: ContextMenuItem[],
  ) => ContextMenuItem[];
} {
  return {
    getCommonItems: () => [],
    buildMenu: (_dismiss, items) => items,
  };
}
