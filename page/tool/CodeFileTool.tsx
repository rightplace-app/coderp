// Code as a tool: one text file of a Local Folder, edited and saved in its place, or, with no file handed
// over, a folder the person opens for this tab. Neither is a Code Resource: nothing is added to the project.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CodeEditor, type EditorStatus } from "@rightplace/code-editor";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { Button, ContextMenu, type ContextMenuState } from "@rightplace/ui";
import { ClipboardPaste, Copy, Save, Scissors, Terminal } from "lucide-react";

import { useGlobalFooter } from "../lib/footer-sync.js";
import { useSyncTabToFile } from "../lib/tab-file-sync.js";
import { useEditorPreferences } from "../state/editorPreferences.js";
import { CodeFolder } from "../pages/CodePage.js";
import { ChooseFolder, useToolFolder } from "./ChooseFolder.js";
import { tabMemory, type Draft, type Remembered } from "./tab-memory.js";
import { errorText, isGone, languageOf, readToolFile, saveToolFile, sha256, shownText, textToSave, toolFileOf, type ToolFile } from "./tool-file.js";

export default function CodeFileTool({ ctx }: { ctx: AppletCtx }) {
  const memory = useMemo(() => tabMemory(ctx), [ctx]);
  // The hand-over is read once; the tab remembers its file for the next time it loads.
  const [opened, setOpened] = useState<Remembered | "nothing" | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([
      Promise.resolve(ctx.sdk.workspaces?.takeSeed?.()).catch(() => null),
      memory.read().catch((error) => { console.warn("[code] the tab's file could not be recalled:", error); return null; }),
    ]).then(([seed, remembered]) => {
      if (!live) return;
      const given = toolFileOf(seed);
      if (given) void memory.write({ file: given }).catch((error) => console.warn("[code] the tab's file could not be kept:", error));
      setOpened(given ? { file: given } : remembered ?? "nothing");
    });
    return () => { live = false; };
  }, [ctx, memory]);

  if (!opened) return null;
  if (opened === "nothing") return <FolderTool ctx={ctx} />;
  return <OpenFile ctx={ctx} file={opened.file} draft={opened.draft} memory={memory} />;
}

/** Nothing was handed over: the person opens a folder, and its code in this tab. */
function FolderTool({ ctx }: { ctx: AppletCtx }) {
  const { folder, error, choose } = useToolFolder(ctx, "code-root");
  if (folder === undefined) return null;
  if (folder) return <CodeFolder key={folder.path} ctx={ctx} folderPath={folder.path} view={ctx.resourceId ?? ""} />;
  return (
    <ChooseFolder ctx={ctx} title="Open a folder of code" note="Choose a folder on this computer, or drop one here. It opens in this tab only and is not added to the project." error={error} onChoose={choose} />
  );
}

type Problem = { kind: "changed" | "gone" | "failed"; text: string };

const KEEP_DRAFT_AFTER_MS = 400;

function OpenFile({ ctx, file, draft, memory }: { ctx: AppletCtx; file: ToolFile; draft?: Draft; memory: ReturnType<typeof tabMemory> }) {
  const tab = useSyncTabToFile(ctx);
  const { settings } = useEditorPreferences(ctx);
  const [text, setText] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [status, setStatus] = useState<EditorStatus | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  /** The file's text as last read or saved, and what the editor holds. */
  const base = useRef("");
  const held = useRef("");
  const busy = useRef(false);
  const keeping = useRef<ReturnType<typeof setTimeout> | null>(null);

  const mark = useCallback(() => {
    const now = textToSave(held.current, base.current) !== base.current;
    setDirty(now);
    tab.onDirtyChange(now);
    if (keeping.current) clearTimeout(keeping.current);
    const keep = async () => {
      const text = held.current;
      const draft = textToSave(text, base.current) === base.current ? undefined : { text, baseSha256: await sha256(base.current) };
      // Saved or typed on while the hash was made: the later call writes.
      if (draft && (held.current !== text || textToSave(text, base.current) === base.current)) return;
      await memory.write({ file, ...(draft ? { draft } : {}) });
    };
    const failed = (error: unknown) => console.warn("[code] the unsaved text could not be kept:", error);
    // Nothing unsaved: what was kept goes at once.
    if (!now) void keep().catch(failed);
    else keeping.current = setTimeout(() => void keep().catch(failed), KEEP_DRAFT_AFTER_MS);
  }, [file, memory, tab]);
  useEffect(() => () => { if (keeping.current) clearTimeout(keeping.current); }, []);
  const show = useCallback((content: string) => {
    base.current = content;
    held.current = shownText(content);
    setText(held.current);
    setProblem(null);
    mark();
  }, [mark]);

  useEffect(() => {
    let live = true;
    tab.onFileOpen(file.name);
    // Text from before the page was loaded again, over the file as it was then.
    const recall = (kept: Draft, over: string) => {
      base.current = over;
      held.current = kept.text;
      setText(kept.text);
      mark();
    };
    void readToolFile(file).then(
      async (content) => {
        const same = draft && await sha256(content) === draft.baseSha256;
        if (!live) return;
        if (!draft) return show(content);
        // What the file held then is not known any more: over "" no save goes through until the person chose.
        recall(draft, same ? content : "");
        if (!same) setProblem({ kind: "changed", text: `${file.name} was changed elsewhere. Your text is not saved yet.` });
      },
      (error) => {
        if (!live) return;
        const gone = isGone(error);
        if (!draft) return setFailed(gone ? `${file.name} was moved or deleted.` : `${file.name} could not be opened: ${errorText(error)}`);
        recall(draft, "");
        setProblem(gone
          ? { kind: "gone", text: `${file.name} was moved or deleted. Your text is not saved.` }
          : { kind: "failed", text: `${file.name} could not be read: ${errorText(error)}` });
      },
    );
    return () => { live = false; };
  }, [draft, file, mark, show, tab]);

  const save = useCallback(async () => {
    const next = textToSave(held.current, base.current);
    if (busy.current || next === base.current) return;
    busy.current = true;
    setSaving(true);
    try {
      const result = await saveToolFile(file, next, base.current);
      if (result === "saved") {
        base.current = next;
        setProblem(null);
      } else if (result === "changed") setProblem({ kind: "changed", text: `${file.name} was changed elsewhere. Your text is not saved yet.` });
      else setProblem({ kind: "gone", text: `${file.name} was moved or deleted. Your text is not saved.` });
    } catch (error) {
      setProblem({ kind: "failed", text: `${file.name} was not saved: ${errorText(error)}` });
    } finally {
      busy.current = false;
      setSaving(false);
      mark();
    }
  }, [file, mark]);

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "s" || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      event.preventDefault();
      void save();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [save]);

  // RightPlace must not put a tab with unsaved text to sleep.
  useEffect(() => ctx.viewActivity?.registerExitGuard?.(async () => {
    if (busy.current) return { safe: false, reason: "pending-write" as const };
    return textToSave(held.current, base.current) === base.current ? { safe: true } : { safe: false, reason: "dirty" as const };
  }), [ctx]);
  useEffect(() => { ctx.viewActivity?.notifyExitStateChanged?.(); }, [ctx, dirty, saving]);

  // What another program or an agent writes shows here, unless there is text of the person's own.
  const loaded = text !== null;
  useEffect(() => {
    if (!loaded) return;
    const own = () => busy.current || textToSave(held.current, base.current) !== base.current;
    const every = window.setInterval(() => {
      if (document.hidden || own()) return;
      void readToolFile(file).then((content) => { if (!own() && content !== base.current) show(content); }, () => {});
    }, 4000);
    return () => window.clearInterval(every);
  }, [file, loaded, show]);

  const useFiles = async () => {
    try {
      show(await readToolFile(file));
    } catch (error) {
      setProblem({ kind: "failed", text: `${file.name} could not be read: ${errorText(error)}` });
    }
  };
  const keepMine = async () => {
    try {
      base.current = await readToolFile(file);
      setProblem(null);
      await save();
      mark();
    } catch (error) {
      setProblem({ kind: "failed", text: `${file.name} was not saved: ${errorText(error)}` });
    }
  };

  const saveLabel = saving ? "Saving…" : problem?.kind === "failed" ? "Save failed" : dirty ? "Unsaved" : "Saved";
  useGlobalFooter(ctx, loaded ? {
    label: file.name,
    items: [
      { text: saveLabel, tone: saveLabel === "Save failed" ? "attention" : saveLabel === "Saved" ? "muted" : "default" },
      ...(status ? [
        { text: `Ln ${status.cursorLine}, Col ${status.cursorCol}`, title: "Line and column" },
        { text: status.eolSequence, title: "Line endings", tone: "muted" as const },
      ] : []),
      { text: languageOf(file.name), title: "Language" },
    ],
  } : null);

  if (failed) return <p role="alert" className="comp-code-tool__failed p-4 opacity-70">{failed}</p>;
  return (
    <div className="comp-code-tool comp-code-tool--file flex h-full w-full flex-col bg-background">
      {problem && (
        <div role="alert" className="comp-code-tool__problem flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
          <span className="min-w-0 flex-1 break-words">{problem.text}</span>
          {problem.kind === "changed" && <Button size="sm" variant="outline" onClick={() => void useFiles()}>Use the file's</Button>}
          {problem.kind === "changed" && <Button size="sm" variant="outline" onClick={() => void keepMine()}>Keep mine</Button>}
          {problem.kind === "failed" && <Button size="sm" variant="outline" onClick={() => void save()}>Try again</Button>}
        </div>
      )}
      <div className="comp-code-tool__text relative flex min-h-0 flex-1 flex-col">
        {text === null ? <p className="comp-code-tool__loading p-4 opacity-70">Opening {file.name}…</p> : (
          <CodeEditor
            className="min-h-0 flex-1"
            value={text}
            language={languageOf(file.name)}
            filePath={file.path}
            {...settings}
            hideStatusBar
            onStatusChange={setStatus}
            // As in a Code Resource; Save stands here because this page has no file tree with it.
            onEditorContextMenu={(event, actions) => setMenu({ x: event.clientX, y: event.clientY, items: [
              { label: "Save", icon: Save, shortcut: "⌘S", disabled: textToSave(held.current, base.current) === base.current, onAction: () => void save() },
              { label: "", separator: true, onAction: () => {} },
              { label: "Cut", icon: Scissors, shortcut: "⌘X", disabled: !actions.selectedText, onAction: actions.cut },
              { label: "Copy", icon: Copy, shortcut: "⌘C", disabled: !actions.selectedText, onAction: actions.copy },
              { label: "Paste", icon: ClipboardPaste, shortcut: "⌘V", onAction: actions.paste },
              { label: "", separator: true, onAction: () => {} },
              { label: "Command Palette", icon: Terminal, shortcut: "⇧⌘P", onAction: () => { setMenu(null); actions.triggerCommandPalette(); } },
            ] })}
            onChange={(value) => {
              held.current = value;
              setText(value);
              mark();
            }}
          />
        )}
      </div>
      <ContextMenu state={menu} onClose={() => setMenu(null)} />
    </div>
  );
}
