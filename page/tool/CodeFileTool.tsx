// Code as a tool: one text file of a Local Folder, edited and saved in its place. What belongs to a Code
// Resource (the file tree, search, the project's types, the methods for agents) is not here.

import { useCallback, useEffect, useRef, useState } from "react";
import { CodeEditor, type EditorStatus } from "@rightplace/code-editor";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { Button, useStatefulId } from "@rightplace/ui";

import { useGlobalFooter } from "../lib/footer-sync.js";
import { useSyncTabToFile } from "../lib/tab-file-sync.js";
import { useEditorPreferences } from "../state/editorPreferences.js";
import { errorText, languageOf, readToolFile, saveToolFile, shownText, textToSave, toolFileOf, type ToolFile } from "./tool-file.js";

export default function CodeFileTool({ ctx }: { ctx: AppletCtx }) {
  // The hand-over is read once; the tab remembers its file for the next time it loads.
  const [file, setFile, ready] = useStatefulId<ToolFile | null>(`code-tool:${ctx.resourceId ?? "_"}:file`, null);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!ready || asked) return;
    let live = true;
    void Promise.resolve(ctx.sdk.workspaces?.takeSeed?.()).catch(() => null).then((seed) => {
      if (!live) return;
      const given = toolFileOf(seed);
      if (given) setFile(given);
      setAsked(true);
    });
    return () => { live = false; };
  }, [asked, ctx, ready, setFile]);

  if (!asked) return null;
  if (!file) {
    return (
      <div className="comp-code-tool comp-code-tool--empty flex h-full flex-col items-center justify-center gap-2 bg-background p-6 text-center">
        <h2 className="comp-code-tool__title text-lg font-medium">Open a file with Code</h2>
        <p className="comp-code-tool__note max-w-md opacity-70">
          In a Local Folder, right-click a code or text file and choose Open with, then Code.
        </p>
      </div>
    );
  }
  return <OpenFile key={file.path} ctx={ctx} file={file} />;
}

type Problem = { kind: "changed" | "gone" | "failed"; text: string };

function OpenFile({ ctx, file }: { ctx: AppletCtx; file: ToolFile }) {
  const tab = useSyncTabToFile(ctx);
  const { settings } = useEditorPreferences(ctx);
  const [text, setText] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [status, setStatus] = useState<EditorStatus | null>(null);
  /** The file's text as last read or saved, and what the editor holds. */
  const base = useRef("");
  const held = useRef("");
  const busy = useRef(false);

  const mark = useCallback(() => {
    const now = textToSave(held.current, base.current) !== base.current;
    setDirty(now);
    tab.onDirtyChange(now);
    return now;
  }, [tab]);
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
    void readToolFile(file).then(
      (content) => { if (live) show(content); },
      (error) => { if (live) setFailed(`${file.name} could not be opened: ${errorText(error)}`); },
    );
    return () => { live = false; };
  }, [file, show, tab]);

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
            onChange={(value) => {
              held.current = value;
              setText(value);
              mark();
            }}
          />
        )}
      </div>
    </div>
  );
}
