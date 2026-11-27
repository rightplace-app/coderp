// applets/code/src/state/atoms.ts
//
// Module-scope jotai atoms persisted via `defineAppletState` (Pattern C).
// One per-session snapshot keyed `code:doc:<sessionKey>` — restores the
// editor's open file, navigator state, and scroll positions across
// remounts and host reloads. Cascade-deletes with the resource.

import { atom } from "jotai";

export const selectedFileAtom = atom<string[]>([]);
export const expandedFoldersAtom = atom<string[]>([]);
export const openFilePathAtom = atom<string | null>(null);
export const editorScrollTopAtom = atom<number>(0);
export const navScrollTopAtom = atom<number>(0);
export const navigatorWidthAtom = atom<number>(220);
export const navigatorCollapsedAtom = atom<boolean>(false);
