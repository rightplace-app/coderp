# Explain the highlighted code selection

Pull the active selection plus the surrounding file context, then explain what the code does. Read-only — never modifies the buffer.

## When to use this skill

- "What does this do?" with code highlighted in the editor.
- Onboarding a new file — agent walks user through what they're looking at.
- Before refactoring — confirm understanding first.

## Steps

1. **Grab selection.** Call `@rightplace/code.getSelection`. If `found === false` or `text` is empty, tell the user to highlight something first and stop.

2. **Pull surrounding context.** Call `@rightplace/code.readFile` with `{ rel_path, max_bytes: 100000 }` so the selection isn't explained in isolation. If the file is larger than `max_bytes`, work with the truncated content and warn the user.

3. **Explain.** Render:
   - File: `rel_path` (lines `start_line`-`end_line`)
   - What it does, in plain English. Skip line-by-line transliteration; explain intent.
   - Inputs / outputs / side effects.
   - Anything surprising — non-obvious deps, error paths, mutations.

4. **Optional follow-up.** Ask if the user wants suggestions (refactor, tests, etc.). Don't propose edits unsolicited.

## Constraints

- Read-only. Never call `@rightplace/code.writeFile`, `@rightplace/code.replaceSelection`, or `@rightplace/code.formatFile` from this skill.
- Selection might be huge (hundreds of lines). If `text` length > 5000 chars, summarise instead of quoting back.
- Don't read other files unless the selection clearly imports / references them and the user asks.
- Respect dirty-buffer state — the on-disk content from `read_file` may differ from what's in the editor. Note that if there's a mismatch.
