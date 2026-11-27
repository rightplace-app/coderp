# Open a file in the editor at a specific line

Resolve a file reference (path, error trace, lint output, search hit) and open the editor at the right line. Confirms before navigating away from a dirty buffer.

## When to use this skill

- "Take me to where X is defined."
- "Open the file from this stack trace."
- "Jump to line 142 in `foo.ts`."

## Steps

1. **Parse the reference.** The user may give:
   - A bare path: `src/lib/foo.ts` → no line.
   - Path + line: `src/lib/foo.ts:142` or `src/lib/foo.ts:142:7`.
   - A stack frame: `at fn (src/lib/foo.ts:142:7)` — extract the path:line:col.

2. **Validate.** Call `@rightplace/code.readFile` with `{ rel_path, max_bytes: 1 }` to confirm the file exists. If not, tell the user the path didn't resolve and stop — don't guess.

3. **Check active buffer.** Call `@rightplace/code.getActiveFile`. If `is_dirty === true` AND the active file differs from the target, warn the user that the dirty file will stay dirty in its tab. Only block if the user asked for confirmation; otherwise just note it.

4. **Open.** Call `@rightplace/code.openFile` with `{ rel_path, line?, column? }`. Report back: "Opened <rel_path> at line <line>." If line wasn't supplied, just confirm the open.

## Constraints

- `@rightplace/code.openFile` is a UI-trigger and counts as a write (it changes editor state). Run it without per-call confirmation in this skill, but don't loop — one open per skill invocation.
- Never call `@rightplace/code.writeFile` or `@rightplace/code.deleteFile` from this skill.
- Line numbers are 1-based per the schema. If the user gives a 0-based number, convert it and mention you did.
- If the user pastes a giant log, extract the FIRST file reference and ask whether to open that or pick a different one. Don't open multiple files in one shot.
