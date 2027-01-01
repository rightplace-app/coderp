import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { chooseRootFolder } from "../host.js";
import { useTabParams } from "../compat/useTabParams.js";
import { useResource } from "../host-stubs/use-resource.js";
import { useSyncTabToFile } from "../lib/tab-file-sync.js";
import { useEditorPreferences } from "../state/editorPreferences";
import HomeEditorPanel from "../compat/HomeEditorPanel.js";
import { bindCodeMethods } from "../compat/codeMethods";
import { useAppletCtx } from "../compat/appletCtx.js";
import {
  flushAppletUiState,
  getAppletUiPersistenceStatus,
  useAppletVisibility,
  type AppletCtx,
  type AppletRenderDiagnostics,
} from "@rightplace/applet-sdk/v2";
import { useCodeAppletState } from "../state/use-code-applet-state.js";
import { createOpenInNewTab, parseCodeTabPath, resolveTabFile } from "../lib/codeTabPath";
import { Button } from "@rightplace/ui";
import { FolderOpen, Loader2 } from "lucide-react";

export default function ResourceCodePage() {
  const ctx = useAppletCtx();
  const preparedEngine = useMemo(() => {
    const context = ctx.preparedEngine;
    if (context?.version !== 1 || context.kind !== "monaco-core") return undefined;
    const value = context.value as { ensureWorkersReady?: unknown } | undefined;
    return value && typeof value.ensureWorkersReady === "function"
      ? value as { ensureWorkersReady(): Promise<void> }
      : undefined;
  }, [ctx.preparedEngine]);
  const { resourceId, sessionId: routeSessionId } = useTabParams<{ resourceId: string; sessionId?: string }>();
  const { resource, loading, error } = useResource(ctx, resourceId);
  const placeholderStartedAt = useRef<number | null>(null);

  useEffect(() => {
    if (!resource && loading) {
      if (placeholderStartedAt.current === null) {
        placeholderStartedAt.current = performance.now();
        ctx.renderDiagnostics?.record("resource", "placeholder", "start");
      }
      return;
    }
    if (placeholderStartedAt.current !== null) {
      ctx.renderDiagnostics?.record("resource", "placeholder", error ? "error" : "end", {
        durationMs: performance.now() - placeholderStartedAt.current,
        count: resource ? 1 : 0,
        ...(error ? { errorCode: "APPLET_RESOURCE_LOAD_FAILED" } : {}),
      });
      placeholderStartedAt.current = null;
    }
  }, [ctx, resource, loading, error]);
  // The tab shows the open file: its name and type icon (host `workspaces.updateTab`; nothing on a host without it).
  const tabSync = useSyncTabToFile(ctx);

  // Resolve folder path from resource config.
  const folderPath = (() => {
    if (!resource?.configJson) return undefined;
    try {
      const config = JSON.parse(resource.configJson);
      return config.rootPath as string | undefined;
    } catch {
      return undefined;
    }
  })();

  const handleFileOpen = useCallback((filename: string, ext?: string) => {
    tabSync.onFileOpen(filename, ext);
  }, [tabSync]);

  // A tab opened for one file ("Open in New Tab") carries it in its path query (ctx.tabPath): that tab
  // keeps its own state and starts on that file. The primary tab (no query) behaves exactly as before.
  const tabTarget = useMemo(() => parseCodeTabPath((ctx as { tabPath?: string }).tabPath), [ctx]);
  const tabFile = tabTarget && folderPath ? resolveTabFile(folderPath, tabTarget.file) : null;
  // Hidden (null) on a host that cannot hand the file to the new tab, instead of doing nothing.
  const openInNewTab = useMemo(() => {
    const open = createOpenInNewTab(ctx.sdk, resource?.id, folderPath);
    return open
      ? (filePath: string) => {
          open(filePath).catch((error) =>
            console.warn("[code] open in new tab failed", error instanceof Error ? error.message : String(error)),
          );
        }
      : undefined;
  }, [ctx.sdk, resource?.id, folderPath]);

  if (!resource) {
    return (
      <div className="page-code page-code--loading flex h-full items-center justify-center bg-background opacity-70">
        {loading ? "Loading code resource…" : `Code resource not found (id: ${resourceId ?? "<none>"}).`}
      </div>
    );
  }
  // File helpers reach this Resource's own methods by folder path.
  if (folderPath && resource) bindCodeMethods(folderPath, ctx.methods, resource.id);

  if (!folderPath) {
    return (
      <NoFolderState resourceId={resource.id} configJson={resource.configJson} />
    );
  }

  // Defer the applet-state hook to the inner shell so its sessionKey is
  // stable for the life of the slot — stateRef locks at first build.
  return (
    <CodePageInner
      ctx={ctx}
      folderPath={folderPath}
      sessionId={tabTarget && tabFile ? `${resource.id}:tab:${tabTarget.codeTab}` : (routeSessionId ?? resource.id)}
      initialFilePath={tabFile ?? undefined}
      tabScoped={!!(tabTarget && tabFile)}
      resourceId={resource.id}
      onOpenInNewTab={openInNewTab}
      onFileOpen={handleFileOpen}
      renderDiagnostics={ctx.renderDiagnostics}
      preparedEngine={preparedEngine}
    />
  );
}

/** The folder open in a tool tab (`view`), which has no Resource: its state stays with the tab. */
export function CodeFolder({ ctx, folderPath, view }: { ctx: AppletCtx; folderPath: string; view: string }) {
  const tabSync = useSyncTabToFile(ctx);
  bindCodeMethods(folderPath, ctx.methods, view);
  return (
    <CodePageInner ctx={ctx} folderPath={folderPath} sessionId={`${view}:${folderPath}`} tabScoped resourceId={view} onFileOpen={tabSync.onFileOpen} renderDiagnostics={ctx.renderDiagnostics} />
  );
}

interface CodePageInnerProps {
  ctx: AppletCtx;
  folderPath: string;
  sessionId: string;
  /** The file a tab opened with "Open in New Tab" starts on (only while it has no saved open file). */
  initialFilePath?: string;
  /** A tab opened with "Open in New Tab": its state lives with the host tab and goes when it closes. */
  tabScoped?: boolean;
  resourceId: string;
  onOpenInNewTab?: (filePath: string) => void;
  onFileOpen: (filename: string) => void;
  renderDiagnostics?: AppletRenderDiagnostics;
  preparedEngine?: { ensureWorkersReady(): Promise<void> };
}

function CodePageInner({ ctx, folderPath, sessionId, initialFilePath, tabScoped, resourceId, onOpenInNewTab, onFileOpen, renderDiagnostics, preparedEngine }: CodePageInnerProps) {
  const { settings } = useEditorPreferences(ctx);
  const { state, hydrated, hydrationError, retryHydration } = useCodeAppletState(ctx, `code:doc:${sessionId}`, { tabScoped });
  const appletVisibility = useAppletVisibility();
  const exitStateRef = useRef({ known: false, dirty: false, pending: true, unsafeHistory: false });
  const handleExitStateChange = useCallback((status: { known: boolean; dirty: boolean; pending: boolean; unsafeHistory: boolean }) => {
    exitStateRef.current = status;
    ctx.viewActivity?.notifyExitStateChanged?.();
  }, [ctx.viewActivity]);
  useEffect(() => {
    return ctx.viewActivity?.registerCloseFlush?.(async ({ signal }) => {
      await state.flush();
      await flushAppletUiState(ctx);
      const stateStatus = state.getPersistenceStatus?.();
      const uiStatus = getAppletUiPersistenceStatus(ctx);
      if (signal.aborted || !stateStatus || stateStatus.pending || stateStatus.writing || stateStatus.errorCode
        || uiStatus.hydrating || uiStatus.pending || uiStatus.writing || uiStatus.errorCode) {
        throw new Error("APPLET_STATE_FLUSH_INCOMPLETE");
      }
    });
  }, [ctx, state]);
  useEffect(() => {
    const activity = ctx.viewActivity;
    if (!activity) return;
    return activity.registerExitGuard(async ({ signal }) => {
      const current = exitStateRef.current;
      if (!current.known) return { safe: false, reason: "unknown" as const };
      if (current.pending) return { safe: false, reason: "pending-write" as const };
      if (current.dirty || current.unsafeHistory) return { safe: false, reason: "dirty" as const };
      try {
        await state.flush();
        await flushAppletUiState(ctx);
      } catch {
        return { safe: false, reason: "state-write" as const };
      }
      if (signal.aborted) return { safe: false, reason: "unknown" as const };
      const stateStatus = state.getPersistenceStatus?.();
      const uiStatus = getAppletUiPersistenceStatus(ctx);
      if (!stateStatus || stateStatus.pending || stateStatus.writing || stateStatus.errorCode
        || uiStatus.hydrating || uiStatus.pending || uiStatus.writing || uiStatus.errorCode) {
        return { safe: false, reason: "state-write" as const };
      }
      const after = exitStateRef.current;
      if (!after.known) return { safe: false, reason: "unknown" as const };
      if (after.pending) return { safe: false, reason: "pending-write" as const };
      if (after.dirty || after.unsafeHistory) return { safe: false, reason: "dirty" as const };
      return { safe: true };
    });
  }, [ctx, state]);
  return (
    <state.Provider>
      {hydrationError ? (
        <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <p>Saved code view state could not be restored. The editor is paused to protect your open file and navigation state.</p>
          <button type="button" className="rounded border px-3 py-1.5" onClick={retryHydration}>Retry restore</button>
        </div>
      ) : (
        <HomeEditorPanel
          preferences={settings}
          folderPath={folderPath}
          sessionId={sessionId}
          initialFilePath={initialFilePath}
          resourceId={resourceId}
          viewState={(ctx.sdk as unknown as { viewState?: { get?: (key: string) => Promise<unknown>; set?: (key: string, value: unknown) => Promise<void> } }).viewState}
          onOpenInNewTab={onOpenInNewTab}
          onFileOpen={onFileOpen}
          hydrated={hydrated}
          renderDiagnostics={renderDiagnostics}
          preparedEngine={preparedEngine}
          appletVisibility={appletVisibility}
          onExitStateChange={handleExitStateChange}
        />
      )}
    </state.Provider>
  );
}

function NoFolderState({ resourceId, configJson }: { resourceId: string; configJson?: string }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleChooseFolder = useCallback(async () => {
    setSaving(true);
    setError(null);
    try {
      await chooseRootFolder(resourceId);
      // Resource hook will re-fetch and folderPath will resolve — component re-renders automatically.
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [resourceId]);

  return (
    <div className="page-code page-code--no-folder flex h-full flex-col items-center justify-center gap-3 bg-background text-center px-6">
      <span className="font-medium tracking-tight opacity-70">No project folder set.</span>
      <Button variant="outline" onClick={handleChooseFolder} disabled={saving}>
        {saving ? <Loader2 size={14} className="animate-spin" /> : <FolderOpen size={14} />}
        {saving ? "Saving..." : "Choose Folder"}
      </Button>
      {error && (
        <span className="page-code__error rounded-md bg-destructive/10 px-3 py-2 text-destructive">{error}</span>
      )}
    </div>
  );
}
