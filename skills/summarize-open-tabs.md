# Summarize what files are currently open in the editor

Read-only digest of open tabs. Group by language, flag dirty ones, surface anything that looks stale. Useful before context-switching projects or proposing close-all.

## When to use this skill

- "What do I have open?" / "What was I working on?"
- Before a context switch — check what's unsaved.
- Before clearing tabs — see what would be lost.

## Steps

1. **List tabs.** Call `@rightplace/code.listOpenTabs`. If empty, tell the user no tabs are open and stop.

2. **Bucket by language.** Group `items[]` by `language` (default to "unknown" when null). Report counts per group.

3. **Flag dirty.** List every tab where `is_dirty === true` separately — these have unsaved changes.

4. **Highlight active.** The single tab with `is_active === true` is the user's current focus — call it out at the top.

5. **Optional drill-in.** If user wants details on a single tab, call `@rightplace/code.getActiveFile` (for the active one) or skip — `list_open_tabs` already has the metadata.

## Constraints

- Read-only. Never call `@rightplace/code.writeFile`, `@rightplace/code.openFile`, or `@rightplace/code.deleteFile` from this skill.
- Don't fetch file contents (`@rightplace/code.readFile`) just to summarise — metadata is enough.
- If the user has 50+ tabs open, group by language only and skip the per-tab list.
