import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  CodeEditor,
  setupMonacoProject,
  type EditorStatus,
  type EditorContextActions,
  type ProjectSetupHandle,
} from "@rightplace/code-editor";
import { createTauriProjectFs } from "../compat/tauriProjectFs.js";
import { FileNavigator, useAsyncTree, findNodeById } from "@rightplace/file-navigator";
import { FileBreadcrumbs } from "@rightplace/file-navigator";
import { useIsTabActive } from "../host-stubs/pane-stubs.js";
import type { FileNode } from "@rightplace/file-navigator";
import { ContextMenu } from "@rightplace/ui";
import type { ContextMenuState, ContextMenuItem } from "@rightplace/ui";
import { fileUrl, onFileDrop, registerMethodTarget, revealItemInDir, startDrag } from "../host.js";
import {
  createTauriFsSource,
  readFileContent,
  writeFileContent,
  createFile,
  createFolder,
  deleteEntry,
  renameEntry,
  copyFiles,
  moveFiles,
  statEntry,
} from "../compat/tauriFsSource.js";
import { copyFilesToClipboard, readFilesFromClipboard, cutFilesToClipboard, consumeCutPaths } from "../compat/clipboardFiles.js";
import { useSidebarHost } from "@rightplace/applet-sdk/v2";
import type {
  AppletCtx,
  AppletRenderDiagnostics,
  AppletRenderOperation,
  AppletRenderStage,
  SidebarModel,
} from "@rightplace/applet-sdk/v2";
// (resolveResource lifted to @shared/host-invoke alongside other tauri surfaces)
import {
  selectedFileAtom,
  expandedFoldersAtom,
  openFilePathAtom,
  editorScrollTopAtom,
  navScrollTopAtom,
  navigatorWidthAtom,
  navigatorCollapsedAtom,
} from "../state/atoms.js";
// (getCurrentWebview, revealItemInDir lifted to @shared/host-invoke above)
import { FilePlus, FolderPlus, Loader2, Pencil, Trash2, RefreshCw, Copy, Clipboard, ClipboardPaste, ExternalLink, Scissors, Terminal, Save, SquareArrowOutUpRight } from "lucide-react";
import { useCommonPaneMenu } from "../host-stubs/use-common-pane-menu.js";
import { SidebarSearch } from "../compat/SidebarSearch.js";
import { useCodeSearch } from "../compat/useCodeSearch.js";
import {
  buildCodeHostSidebarModel,
  dispatchCodeSidebarAction,
  folderErrorText,
  type CodeSidebarIndex,
  type CodeSidebarMode,
} from "../lib/code-host-sidebar.js";
import { displayPath, pathBasename, pathDirname, pathJoin, trimTrailingSep } from "../host-stubs/path-utils.js";
import type { EditorPreferences } from "../state/editorPreferences";
import { setupCodeProject } from "../setup/setupCodeProject";
import { useMaybeAppletCtx } from "./appletCtx.js";
import { useGlobalFooter, type GlobalFooter } from "../lib/footer-sync.js";
import { useResourceNavigatorWidth } from "../state/navigatorWidth";

/** Get path segments using the file tree's path IDs, from the root to the file. */
function getFilePathSegments(root: string, file: string): string[] {
  const normalizedRoot = displayPath(trimTrailingSep(root));
  const segments: string[] = [];
  let current = file;
  while (current && displayPath(trimTrailingSep(current)) !== normalizedRoot) {
    const parent = pathDirname(current);
    if (parent === current || parent === ".") return [];
    segments.push(current);
    current = parent;
  }
  return current ? segments.reverse() : [];
}

const EXT_TO_LANG: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  json: "json",
  html: "html",
  css: "css",
  scss: "scss",
  md: "markdown",
  yaml: "yaml",
  yml: "yaml",
  xml: "xml",
  sql: "sql",
  py: "python",
  rs: "rust",
  go: "go",
  toml: "ini",
  sh: "shell",
  bash: "shell",
  php: "php",
  rb: "ruby",
  java: "java",
  c: "c",
  cpp: "cpp",
  h: "c",
  hpp: "cpp",
  swift: "swift",
  kt: "kotlin",
  lua: "lua",
  r: "r",
  svg: "xml",
};

const LANGUAGE_LABELS: Record<string, string> = {
  plaintext: "Plain Text",
  javascript: "JavaScript",
  typescript: "TypeScript",
  json: "JSON",
  html: "HTML",
  css: "CSS",
  scss: "SCSS",
  xml: "XML",
  sql: "SQL",
  yaml: "YAML",
};

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg", "avif"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);

function detectMediaType(filename: string): "image" | "video" | null {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_EXTS.has(ext)) return "image";
  if (VIDEO_EXTS.has(ext)) return "video";
  return null;
}

function detectLanguage(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TO_LANG[ext] ?? "plaintext";
}

function createDiagnosticToken(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `opaque-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

interface BufferEntry {
  content: string;
  savedContent: string;
  language: string;
  scrollTop?: number;
}

interface FileActivity {
  path: string;
  phase: "pending" | "error";
}

interface HomeEditorPanelProps {
  preferences: EditorPreferences;
  folderPath: string;
  /** Unique key for persisting this editor session's state (open file, expanded folders, etc.). */
  sessionId?: string;
  /** True once the parent's `useCodeAppletState` has finished its first
   *  hydrate. Initial-restore effects (open file, scroll positions) gate
   *  on this so they snapshot persisted values, not defaults. */
  hydrated?: boolean;
  renderDiagnostics?: AppletRenderDiagnostics;
  /** Core-provided, resource-independent Monaco handle; optional for old hosts. */
  preparedEngine?: { ensureWorkersReady(): Promise<void> };
  appletVisibility?: "visible" | "hidden";
  /** The file a tab opened with "Open in New Tab" starts on (only while it has no saved open file). */
  initialFilePath?: string;
  /** The Code resource: the navigator width is kept per resource, shared by all its tabs. */
  resourceId?: string;
  /** The Applet's view-state store (`ctx.sdk.viewState`) that keeps that width. */
  viewState?: { get?: (key: string) => Promise<unknown>; set?: (key: string, value: unknown) => Promise<void> };
  /** Opens a file in a new tab; absent on a host that cannot, so the menu item is hidden. */
  onOpenInNewTab?: (filePath: string) => void;
  onFileOpen?: (filename: string, ext: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  /** Fires when any file in the editor (current or cached) has unsaved changes. Used for close-tab confirmation. */
  onDirtyBuffersChange?: (dirty: boolean, fileNames: string[]) => void;
  onExitStateChange?: (status: { known: boolean; dirty: boolean; pending: boolean; unsafeHistory: boolean }) => void;
}

/** Inline name input for creating files/folders or renaming. */
interface InlineInput {
  parentPath: string;
  type: "file" | "folder" | "rename";
  /** Original path when renaming */
  originalPath?: string;
  originalName?: string;
}

async function traceAsync<T>(
  diagnostics: AppletRenderDiagnostics | undefined,
  stage: AppletRenderStage,
  operation: AppletRenderOperation,
  errorCode: string,
  action: () => Promise<T>,
  count?: (result: T) => number,
): Promise<T> {
  const startedAt = performance.now();
  diagnostics?.record(stage, operation, "start");
  try {
    const result = await action();
    diagnostics?.record(stage, operation, "end", {
      durationMs: performance.now() - startedAt,
      ...(count ? { count: count(result) } : {}),
    });
    return result;
  } catch (error) {
    diagnostics?.record(stage, operation, "error", {
      durationMs: performance.now() - startedAt,
      errorCode,
    });
    throw error;
  }
}

export default function HomeEditorPanel({
  folderPath,
  preferences,
  hydrated = true,
  renderDiagnostics,
  preparedEngine,
  appletVisibility = "visible",
  initialFilePath,
  resourceId,
  viewState,
  onOpenInNewTab,
  onFileOpen,
  onDirtyChange,
  onDirtyBuffersChange,
  onExitStateChange,
}: HomeEditorPanelProps) {
  const [value, setValue] = useState("");
  const [language, setLanguage] = useState("plaintext");
  const [editorStatus, setEditorStatus] = useState<EditorStatus | null>(null);
  const [fileLoad, setFileLoad] = useState<FileActivity | null>(null);
  const fileLoadRef = useRef<FileActivity | null>(null);
  const openRequestRef = useRef(0);
  const restoredRef = useRef(false);
  const [fileSave, setFileSave] = useState<FileActivity | null>(null);
  const updateFileLoad = useCallback((status: FileActivity | null) => {
    fileLoadRef.current = status;
    setFileLoad(status);
  }, []);
  const [mediaFile, setMediaFile] = useState<{
    path: string;
    type: "image" | "video";
    size?: number;
    width?: number;
    height?: number;
  } | null>(null);
  // Resolved asset URL for the current mediaFile. Async because hostConvertFileSrc
  // takes a host roundtrip in iframe/web-shell tier (rule WS — no static @tauri-apps imports).
  const [mediaSrc, setMediaSrc] = useState<string>("");
  useEffect(() => {
    if (!mediaFile) {
      setMediaSrc("");
      return;
    }
    let cancelled = false;
    let made = "";
    fileUrl(mediaFile.path, folderPathRef.current).then((url) => {
      made = url;
      if (!cancelled) setMediaSrc(url);
      else URL.revokeObjectURL(url);
    }).catch((e) => console.error("Preview failed:", e));
    return () => { cancelled = true; if (made) URL.revokeObjectURL(made); };
  }, [mediaFile]);
  // Persisted UI state — backed by `defineAppletState` atoms via the
  // parent CodePage's Provider. Plain jotai hooks resolve to that scoped
  // store automatically because we're rendered inside its <Provider>.
  const [selectedFile, setSelectedFile] = useAtom(selectedFileAtom);
  const [expandedFolders, setExpandedFolders] = useAtom(expandedFoldersAtom);
  // Per tab before; now per resource. The tab's own former width is the fallback until one is saved.
  const sessionNavWidth = useAtomValue(navigatorWidthAtom);
  const [navWidth, setNavWidth] = useResourceNavigatorWidth(viewState, resourceId, sessionNavWidth, hydrated && !initialFilePath);
  const [navCollapsed, setNavCollapsed] = useAtom(navigatorCollapsedAtom);
  const persistedOpenFilePath = useAtomValue(openFilePathAtom);
  const setPersistedOpenFilePath = useSetAtom(openFilePathAtom);
  const editorScrollTop = useAtomValue(editorScrollTopAtom);
  const setEditorScrollTop = useSetAtom(editorScrollTopAtom);
  const navScrollTop = useAtomValue(navScrollTopAtom);
  const setNavScrollTop = useSetAtom(navScrollTopAtom);
  // Snapshots so callbacks can read the *current* persisted scroll
  // without re-binding when these change every keystroke / scroll tick.
  const editorScrollTopRef = useRef(editorScrollTop);
  editorScrollTopRef.current = editorScrollTop;
  const navScrollTopRef = useRef(navScrollTop);
  navScrollTopRef.current = navScrollTop;
  // Hydration snapshot — captured once when the parent's first
  // `hydrate()` resolves. Restore reads from these instead of the live
  // atom refs so Monaco's initial `onDidScrollChange` (scrollTop=0,
  // 300ms-debounced) can't clobber the persisted value before the file
  // tree finishes loading.
  const persistedEditorScrollRef = useRef<number | null>(null);
  const persistedNavScrollRef = useRef<number | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    if (persistedEditorScrollRef.current === null) {
      persistedEditorScrollRef.current = editorScrollTopRef.current;
    }
    if (persistedNavScrollRef.current === null) {
      persistedNavScrollRef.current = navScrollTopRef.current;
    }
    // Fallback arm for the "no persisted open file" case — restore effect
    // never runs, so its arming branch never fires. Delay long enough
    // for Monaco's initial layout events to drain.
    const id = setTimeout(() => {
      editorScrollPersistArmedRef.current = true;
      navScrollPersistArmedRef.current = true;
    }, 500);
    return () => clearTimeout(id);
  }, [hydrated]);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [inlineInput, setInlineInput] = useState<InlineInput | null>(null);
  const [initialRestoreComplete, setInitialRestoreComplete] = useState(false);
  const { buildMenu } = useCommonPaneMenu();
  const [sidebarMode, setSidebarMode] = useState<CodeSidebarMode>("nav");
  const search = useCodeSearch({ folderPath });

  // Mirror the persisted open-file path into a ref so synchronous read
  // sites (callbacks, scroll-restore branches) don't have to re-render
  // through the atom every time. Updated whenever the atom changes.
  const openFileRef = useRef<string | null>(persistedOpenFilePath);
  useEffect(() => {
    openFileRef.current = persistedOpenFilePath;
  }, [persistedOpenFilePath]);

  // Monaco editor instance ref (via onMount)
  const editorInstanceRef = useRef<any>(null);
  // Navigator scroll container ref
  const navScrollRef = useRef<HTMLUListElement>(null);
  // The visibility the scroll listeners read now (the Monaco listener is bound once at mount).
  const visibilityRef = useRef(appletVisibility);
  visibilityRef.current = appletVisibility;
  // Last scroll offsets seen while the view was shown. A hidden tab lays out at zero size, which
  // resets Monaco and the navigator to the top and reports 0 (or -1): those reports are not saved,
  // and these offsets are put back when the tab shows again.
  const lastEditorScrollRef = useRef<number | null>(null);
  const lastNavScrollRef = useRef<number | null>(null);
  const viewShown = useCallback(() => {
    const root = panelRootRef.current;
    return visibilityRef.current === "visible" && !!root && root.isConnected && root.offsetHeight > 0;
  }, []);
  useEffect(() => {
    if (appletVisibility !== "visible" || !editorInstanceRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const editor = editorInstanceRef.current;
      editor?.layout?.();
      if (lastEditorScrollRef.current != null && editor?.getScrollTop?.() !== lastEditorScrollRef.current) {
        editor?.setScrollTop?.(lastEditorScrollRef.current);
      }
      const nav = navScrollRef.current;
      if (nav && lastNavScrollRef.current != null && nav.scrollTop !== lastNavScrollRef.current) {
        nav.scrollTop = lastNavScrollRef.current;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [appletVisibility]);

  // Buffer cache for preserving unsaved edits across file switches
  const bufferCacheRef = useRef<Map<string, BufferEntry>>(new Map());
  const valueRef = useRef(value);
  valueRef.current = value;
  const languageRef = useRef(language);
  languageRef.current = language;
  const mediaFileRef = useRef(mediaFile);
  mediaFileRef.current = mediaFile;

  // Monaco project setup: load tsconfig, @types, project sources; lazy-load package types on open
  const projectHandleRef = useRef<ProjectSetupHandle | null>(null);
  const projectSetupReadyRef = useRef(false);
  const pendingFileOpsRef = useRef(0);
  const pendingSaveRef = useRef(false);
  const activeFileDirtyRef = useRef(false);
  const exitStatusReporterRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const projectFs = createTauriProjectFs(signal);
    const measuredProjectFs = {
      ...projectFs,
      collectTsProject: (rootPath: string) => traceAsync(
        renderDiagnostics,
        "project",
        "collect",
        "APPLET_PROJECT_SETUP_FAILED",
        () => projectFs.collectTsProject(rootPath),
        (bundle) => bundle.at_types.length + bundle.project_sources.length,
      ),
    };
    projectSetupReadyRef.current = false;
    exitStatusReporterRef.current?.();
    projectHandleRef.current?.dispose();
    projectHandleRef.current = null;
    const startedAt = performance.now();
    renderDiagnostics?.record("project", "configuration", "start");
    setupCodeProject(
      preparedEngine,
      () => setupMonacoProject(folderPath, measuredProjectFs, { signal }),
      () => !signal.aborted,
    )
      .then((handle) => {
        if (signal.aborted) {
          handle?.dispose();
          return;
        }
        projectHandleRef.current = handle;
        projectSetupReadyRef.current = true;
        exitStatusReporterRef.current?.();
        renderDiagnostics?.record("project", "configuration", "end", {
          durationMs: performance.now() - startedAt,
        });
      })
      .catch(() => {
        if (signal.aborted) return;
        projectSetupReadyRef.current = false;
        exitStatusReporterRef.current?.();
        renderDiagnostics?.record("project", "configuration", "error", {
          durationMs: performance.now() - startedAt,
          errorCode: "APPLET_PROJECT_SETUP_FAILED",
        });
        console.warn("Monaco project setup failed");
      });
    return () => {
      controller.abort();
      projectHandleRef.current?.dispose();
      projectHandleRef.current = null;
      renderDiagnostics?.record("project", "dispose", "end");
    };
  }, [folderPath, preparedEngine, renderDiagnostics]);

  const source = useMemo(() => createTauriFsSource(folderPath), [folderPath]);
  const tracedSource = useMemo(() => ({
    fetchRoots: (options?: Parameters<typeof source.fetchRoots>[0]) => traceAsync(
      renderDiagnostics,
      "tree",
      "load",
      "APPLET_TREE_LOAD_FAILED",
      () => source.fetchRoots(options),
      (nodes) => nodes.length,
    ),
    fetchChildren: (folderId: string, options?: Parameters<typeof source.fetchChildren>[1]) => traceAsync(
      renderDiagnostics,
      "tree",
      "load",
      "APPLET_TREE_LOAD_FAILED",
      () => source.fetchChildren(folderId, options),
      (nodes) => nodes.length,
    ),
  }), [source, renderDiagnostics]);
  const { data, loadingIds, rootsLoading, errors, loadChildren, reloadFolder } = useAsyncTree({
    source: tracedSource,
  });

  const lifecycleReadinessRef = useRef({ hydrated: false, rootsReady: false, treeLoading: true, initialRestoreComplete: false });
  lifecycleReadinessRef.current = {
    hydrated,
    rootsReady: !rootsLoading && !errors.has("__roots__"),
    treeLoading: loadingIds.size > 0,
    initialRestoreComplete,
  };

  const tracedReadFileContent = useCallback(
    async (filePath: string) => {
      pendingFileOpsRef.current += 1;
      exitStatusReporterRef.current?.();
      try {
        return await traceAsync(
          renderDiagnostics,
          "file",
          "load",
          "APPLET_FILE_LOAD_FAILED",
          () => readFileContent(filePath, folderPath),
          (content) => content.length,
        );
      } finally {
        pendingFileOpsRef.current = Math.max(0, pendingFileOpsRef.current - 1);
        exitStatusReporterRef.current?.();
      }
    },
    [folderPath, renderDiagnostics],
  );

  // Drop target ref — written by FileNavigator when a folder is hovered during drag
  const dropTargetRef = useRef<string | null>(null);

  // Tauri system file drop (from Finder) — routes to the hovered folder via dropTargetRef
  const isTabActive = useIsTabActive();
  const panelRootRef = useRef<HTMLDivElement | null>(null);
  const panelMountedAtRef = useRef(performance.now());
  const usableReportedRef = useRef(false);
  const reportUsable = useCallback(() => {
    if (usableReportedRef.current || !isTabActive) return;
    const root = panelRootRef.current;
    if (!root?.isConnected) return;
    const rect = root.getBoundingClientRect();
    const style = window.getComputedStyle(root);
    if (rect.width <= 0 || rect.height <= 0 || style.visibility === "hidden" || style.display === "none") {
      return;
    }
    usableReportedRef.current = true;
    renderDiagnostics?.record("usable", "restore", "end", {
      durationMs: performance.now() - panelMountedAtRef.current,
    });
  }, [isTabActive, renderDiagnostics]);
  const [isDragOver, setIsDragOver] = useState(false);
  const folderPathRef = useRef(folderPath);
  folderPathRef.current = folderPath;
  const reloadFolderRef = useRef(reloadFolder);
  reloadFolderRef.current = reloadFolder;

  useEffect(() => {
    if (!isTabActive) return;

    let cancelled = false;
    let unlisten: (() => void) | undefined;

    const stop = onFileDrop((paths) => {
      if (cancelled) return;
      setIsDragOver(false);
      // Use the folder being hovered in the tree, or fall back to root
      const target = dropTargetRef.current;
      const dest = (target != null && target !== "") ? target : folderPathRef.current;
      // Skip self-drop
      const sourceDir = paths[0].substring(0, paths[0].lastIndexOf("/"));
      if (sourceDir === dest) return;
      copyFiles(paths, dest, folderPathRef.current)
        .then(() => reloadFolderRef.current(dest))
        .catch((e) => console.error("Drop copy failed:", e));
    });
    unlisten = stop;

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [isTabActive]);

  // Track dirty state (unsaved changes)
  const [isDirty, setIsDirty] = useState(false);
  const unsafeHistoryRef = useRef(false);
  const savedValueRef = useRef(value);

  // Save current editor buffer to cache (call before switching files)
  const saveCurrentToBuffer = useCallback(() => {
    const filePath = openFileRef.current;
    if (!filePath || mediaFileRef.current || fileLoadRef.current?.path === filePath || !restoredRef.current) return;
    bufferCacheRef.current.set(filePath, {
      content: valueRef.current,
      savedContent: savedValueRef.current,
      language: languageRef.current,
      scrollTop: editorInstanceRef.current?.getScrollTop?.() ?? 0,
    });
  }, []);

  // Notify both per-file dirty (for dot) and aggregate dirty (for close confirmation)
  const notifyDirtyState = useCallback((currentFileDirty: boolean) => {
    activeFileDirtyRef.current = currentFileDirty;
    onDirtyChange?.(currentFileDirty);
    // Collect names of all dirty files (current + cached)
    const dirtyNames: string[] = [];
    if (currentFileDirty && openFileRef.current) {
      dirtyNames.push(pathBasename(openFileRef.current));
    }
    for (const [path, entry] of bufferCacheRef.current) {
      if (entry.content !== entry.savedContent) {
        dirtyNames.push(pathBasename(path));
      }
    }
    const hasDirtyBuffer = dirtyNames.length > 0;
    onDirtyBuffersChange?.(hasDirtyBuffer, dirtyNames);
    const readiness = lifecycleReadinessRef.current;
    onExitStateChange?.({
      known: readiness.hydrated && readiness.rootsReady && projectSetupReadyRef.current
        && (!openFileRef.current || readiness.initialRestoreComplete || mediaFileRef.current !== null),
      dirty: hasDirtyBuffer,
      pending: pendingFileOpsRef.current > 0 || pendingSaveRef.current || readiness.treeLoading,
      unsafeHistory: unsafeHistoryRef.current,
    });
  }, [onDirtyChange, onDirtyBuffersChange, onExitStateChange]);
  exitStatusReporterRef.current = () => notifyDirtyState(activeFileDirtyRef.current);

  const applyFileContent = useCallback((content: string, savedContent = content) => {
    valueRef.current = content;
    savedValueRef.current = savedContent;
    setValue(content);
    const dirty = content !== savedContent;
    setIsDirty(dirty);
    notifyDirtyState(dirty);
  }, [notifyDirtyState]);

  useEffect(() => {
    exitStatusReporterRef.current?.();
  }, [hydrated, rootsLoading, errors, loadingIds, initialRestoreComplete, mediaFile]);

  useEffect(() => {
    onExitStateChange?.({ known: false, dirty: false, pending: true, unsafeHistory: false });
  }, [onExitStateChange]);

  // Restore previously open file on first data load. Wait for hydrate
  // so `openFileRef.current` reflects the persisted value (the parent's
  // `useCodeAppletState` flips `hydrated` when the slot's first hydrate
  // resolves; until then atoms are at their defaults).
  useEffect(() => {
    if (!hydrated || rootsLoading || restoredRef.current || data.length === 0 || !openFileRef.current) return;
    restoredRef.current = true;
    const filePath = openFileRef.current;
    const request = ++openRequestRef.current;
    const filename = pathBasename(filePath);
    const ext = filename.split(".").pop()?.toLowerCase() ?? "";
    onFileOpen?.(filename, ext);

    // Highlight the open file in the navigator
    setSelectedFile([filePath]);

    // Auto-expand ancestor folders so the file is visible in the navigator
    const ancestors = getFilePathSegments(folderPath, filePath).slice(0, -1);
    if (ancestors.length > 0) {
      setExpandedFolders((prev) => {
        const set = new Set(prev);
        for (const a of ancestors) set.add(a);
        return Array.from(set);
      });
    }

    const media = detectMediaType(filename);
    if (media) {
      setMediaFile({ path: filePath, type: media });
      setInitialRestoreComplete(true);
      statEntry<number>(filePath, folderPath)
        .then((size) => setMediaFile((prev) => prev?.path === filePath ? { ...prev, size } : prev))
        .catch(() => {});
      return;
    }

    setMediaFile(null);
    setLanguage(detectLanguage(filename));
    updateFileLoad({ path: filePath, phase: "pending" });
    const savedEditorScroll = persistedEditorScrollRef.current ?? 0;
    const restoreStartedAt = performance.now();
    renderDiagnostics?.record("file", "restore", "start");
    tracedReadFileContent(filePath)
      .then((content) => {
        if (request !== openRequestRef.current || openFileRef.current !== filePath) return;
        applyFileContent(content);
        updateFileLoad(null);
        projectHandleRef.current?.ensureImportsLoaded(content);
        // Restore editor scroll after Monaco processes the new value.
        // Double-rAF ensures the setValue effect in CodeEditor has run first.
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (request !== openRequestRef.current || openFileRef.current !== filePath) return;
            if (savedEditorScroll && savedEditorScroll > 0) {
              editorInstanceRef.current?.setScrollTop?.(savedEditorScroll);
              lastEditorScrollRef.current = savedEditorScroll;
            }
            editorScrollPersistArmedRef.current = true;
            setInitialRestoreComplete(true);
            renderDiagnostics?.record("file", "restore", "end", {
              durationMs: performance.now() - restoreStartedAt,
            });
            reportUsable();
          });
        });
      })
      .catch(() => {
        renderDiagnostics?.record("file", "restore", "error", {
          durationMs: performance.now() - restoreStartedAt,
          errorCode: "APPLET_FILE_LOAD_FAILED",
        });
        if (request !== openRequestRef.current || openFileRef.current !== filePath) return;
        updateFileLoad({ path: filePath, phase: "error" });
      });
  }, [hydrated, data, rootsLoading, folderPath, onFileOpen, applyFileContent, updateFileLoad, setSelectedFile, setExpandedFolders, renderDiagnostics, tracedReadFileContent, reportUsable]);

  useEffect(() => {
    if (!isTabActive || !hydrated || rootsLoading || errors.has("__roots__") || usableReportedRef.current) return;
    if (openFileRef.current && !mediaFile && !initialRestoreComplete) return;
    if (mediaFile && !mediaSrc) return;
    let cancelled = false;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!cancelled) reportUsable();
    }));
    return () => { cancelled = true; };
  }, [isTabActive, hydrated, rootsLoading, errors, data.length, mediaFile, mediaSrc, initialRestoreComplete, reportUsable]);

  // Re-expand folders that need async children loaded (cascading).
  // Runs on every data change: loads children for expanded folders whose
  // parent node exists in the tree but children haven't been fetched yet.
  // This cascades naturally: roots → depth-1 → depth-2 → ...
  const expandRequestedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (data.length === 0 || expandedFolders.length === 0) return;
    for (const folderId of expandedFolders) {
      if (expandRequestedRef.current.has(folderId)) continue;
      const node = findNodeById(data, folderId);
      if (node && node.type === "folder" && !node.children) {
        expandRequestedRef.current.add(folderId);
        loadChildren(folderId);
      }
    }
  }, [data, expandedFolders, loadChildren]);

  // Refresh: reload tree, re-expand folders, and re-read the open file
  const handleRefresh = useCallback(() => {
    expandRequestedRef.current = new Set();
    reloadFolder(folderPath);
    const filePath = openFileRef.current;
    if (!filePath || mediaFileRef.current || pendingSaveRef.current || activeFileDirtyRef.current
      || fileLoadRef.current?.phase === "pending") return;

    const request = openRequestRef.current;
    tracedReadFileContent(filePath)
      .then((content) => {
        if (openFileRef.current !== filePath || openRequestRef.current !== request
          || activeFileDirtyRef.current || pendingSaveRef.current) return;
        applyFileContent(content);
        updateFileLoad(null);
        setInitialRestoreComplete(true);
      })
      .catch(() => {});
  }, [reloadFolder, folderPath, applyFileContent, updateFileLoad, tracedReadFileContent]);

  // selectedFile / expandedFolders / navigatorWidth / navigatorCollapsed
  // persistence is handled by `defineAppletState` — every write to the
  // backing atom is debounced + flushed to `applet_state` automatically.

  // Persist editor scroll position on scroll (debounced).
  // Registered inside onMount since the editor instance isn't available at effect time.
  const editorScrollDisposableRef = useRef<any>(null);
  // Gate scroll-persist until the initial restore has run. Monaco fires
  // a few `onDidScrollChange` events during initial layout / model swap
  // that would otherwise overwrite the persisted scroll position with 0
  // before restore reads it.
  const editorScrollPersistArmedRef = useRef(false);
  const navScrollPersistArmedRef = useRef(false);

  // Persist navigator scroll position on scroll. Writes go straight to
  // `navScrollTopAtom` — the applet-state debounce flushes the value.
  // The navigator is not rendered while the first roots load, so attach once it is.
  const navigatorShown = !(rootsLoading && data.length === 0);
  useEffect(() => {
    const el = navScrollRef.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleScroll = () => {
      if (!navScrollPersistArmedRef.current || !viewShown()) return;
      lastNavScrollRef.current = el.scrollTop;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (viewShown()) setNavScrollTop(el.scrollTop);
      }, 200);
    };
    el.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", handleScroll);
      if (timer) clearTimeout(timer);
    };
  }, [setNavScrollTop, navigatorShown, viewShown]);

  // Restore navigator scroll position after the first tree load AND
  // after the parent state has hydrated (otherwise navScrollTopRef snaps
  // the default 0 instead of the persisted offset).
  const navScrollRestoredRef = useRef(false);
  useEffect(() => {
    if (navScrollRestoredRef.current || !hydrated || data.length === 0) return;
    const savedScrollTop = persistedNavScrollRef.current ?? 0;
    if (savedScrollTop && savedScrollTop > 0) {
      requestAnimationFrame(() => {
        if (navScrollRef.current) {
          navScrollRef.current.scrollTop = savedScrollTop;
        }
        lastNavScrollRef.current = savedScrollTop;
        navScrollRestoredRef.current = true;
        navScrollPersistArmedRef.current = true;
      });
    } else {
      navScrollRestoredRef.current = true;
      navScrollPersistArmedRef.current = true;
    }
  }, [hydrated, data]);

  // Refresh parent folder after file operation
  const refreshParent = useCallback(
    async (parentPath: string) => {
      if (parentPath === folderPath) {
        // Root level — re-fetch roots by reloading the source
        // useAsyncTree re-fetches on source change, but we can reload the folder
        reloadFolder(parentPath);
      } else {
        reloadFolder(parentPath);
      }
    },
    [folderPath, reloadFolder],
  );

  // ── Drag out to Finder ─────────────────────────────────────────
  const handleDragOut = useCallback(async (paths: string[]) => {
    try {
      await startDrag(paths);
    } catch (e) {
      console.error("Drag failed:", e);
    }
  }, []);

  // ── Drop onto folder ──────────────────────────────────────────
  const handleTreeDrop = useCallback(async (targetFolderId: string, droppedPaths: string[]) => {
    try {
      const dest = targetFolderId || folderPath;
      await moveFiles(droppedPaths, dest, folderPath);
      reloadFolder(dest);
      // Also reload the source folders
      const parentSet = new Set<string>();
      for (const p of droppedPaths) {
        const parent = p.substring(0, p.lastIndexOf("/"));
        if (parent) parentSet.add(parent);
      }
      for (const parent of parentSet) {
        reloadFolder(parent);
      }
    } catch (e) {
      console.error("Drop move failed:", e);
    }
  }, [folderPath, reloadFolder]);

  const handleExpandedChange = useCallback((ids: string[]) => {
    for (const id of ids) {
      if (!expandedFolders.includes(id)) void loadChildren(id);
    }
    setExpandedFolders(ids);
  }, [expandedFolders, loadChildren, setExpandedFolders]);

  const handleEditorChange = useCallback(
    (newValue: string) => {
      const filePath = openFileRef.current;
      if (!filePath || fileLoadRef.current || mediaFileRef.current || newValue === valueRef.current) return;
      // The shared editor can emit a content event while it swaps models.
      // Only the model for the active path may update its editing buffer.
      const uri = editorInstanceRef.current?.getModel?.()?.uri;
      const normalize = (path: string) => displayPath(path).replace(/^[A-Z]:/, (drive) => drive.toLowerCase());
      if (uri?.scheme !== "file" || normalize(uri.fsPath) !== normalize(filePath)) return;
      valueRef.current = newValue;
      setValue(newValue);
      unsafeHistoryRef.current = true;
      const dirty = newValue !== savedValueRef.current;
      setIsDirty(dirty);
      notifyDirtyState(dirty);
    },
    [notifyDirtyState],
  );

  // Save current file to disk
  const handleSave = useCallback(async () => {
    const filePath = openFileRef.current;
    if (!filePath || pendingSaveRef.current || fileLoadRef.current || mediaFileRef.current || !activeFileDirtyRef.current) return;
    const content = valueRef.current;
    pendingSaveRef.current = true;
    setFileSave({ path: filePath, phase: "pending" });
    exitStatusReporterRef.current?.();
    try {
      await writeFileContent(filePath, folderPath, content);
      const cached = bufferCacheRef.current.get(filePath);
      if (cached) cached.savedContent = content;
      if (openFileRef.current === filePath) {
        savedValueRef.current = content;
        const dirty = valueRef.current !== content;
        setIsDirty(dirty);
        notifyDirtyState(dirty);
      }
      setFileSave(null);
    } catch {
      setFileSave({ path: filePath, phase: "error" });
    } finally {
      pendingSaveRef.current = false;
      exitStatusReporterRef.current?.();
    }
  }, [folderPath, notifyDirtyState]);

  // Keyboard shortcuts: Cmd+S (save), Cmd+X (cut), Cmd+C (copy files), Cmd+V (paste)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;

      if (e.key === "s") {
        e.preventDefault();
        handleSave();
      } else if (e.key === "x") {
        // Cut — only when the active element is NOT a text input/editor
        const tag = (document.activeElement?.tagName ?? "").toLowerCase();
        if (tag === "input" || tag === "textarea") return;
        if (selectedFile.length === 0) return;
        e.preventDefault();
        cutFilesToClipboard(selectedFile);
      } else if (e.key === "v") {
        // Paste — only when the active element is NOT a text input/editor
        const tag = (document.activeElement?.tagName ?? "").toLowerCase();
        if (tag === "input" || tag === "textarea") return;
        e.preventDefault();
        // Determine destination folder
        const sel = selectedFile[0];
        const destFolder = sel
          ? (sel.includes(".") ? sel.substring(0, sel.lastIndexOf("/")) : sel)
          : folderPath;

        const cutPaths = consumeCutPaths();
        if (cutPaths && cutPaths.length > 0) {
          // Move (cut + paste)
          moveFiles(cutPaths, destFolder, folderPath).then(() => {
            reloadFolder(destFolder);
            const parentSet = new Set<string>();
            for (const p of cutPaths) {
              const parent = p.substring(0, p.lastIndexOf("/"));
              if (parent) parentSet.add(parent);
            }
            for (const parent of parentSet) {
              reloadFolder(parent);
            }
          }).catch((err) => console.error("Move failed:", err));
        } else {
          // Copy (regular paste)
          readFilesFromClipboard().then(async (paths) => {
            if (paths.length > 0) {
              await copyFiles(paths, destFolder, folderPath);
              reloadFolder(destFolder);
            }
          }).catch((err) => console.error("Paste failed:", err));
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [folderPath, handleSave, selectedFile, reloadFolder]);

  // Context menu handler
  const buildNodeMenuItems = useCallback(
    (node: FileNode): ContextMenuItem[] => {
      const items: ContextMenuItem[] = [];

      if (node.type === "folder") {
        items.push(
          {
            label: "New File",
            icon: FilePlus,
            onAction: () => {
              if (!expandedFolders.includes(node.id)) {
                setExpandedFolders((prev) => [...prev, node.id]);
                loadChildren(node.id);
              }
              setInlineInput({ parentPath: node.id, type: "file" });
            },
          },
          {
            label: "New Folder",
            icon: FolderPlus,
            onAction: () => {
              if (!expandedFolders.includes(node.id)) {
                setExpandedFolders((prev) => [...prev, node.id]);
                loadChildren(node.id);
              }
              setInlineInput({ parentPath: node.id, type: "folder" });
            },
          },
          { label: "", separator: true, onAction: () => {} },
          {
            label: "Refresh",
            icon: RefreshCw,
            onAction: () => reloadFolder(node.id),
          },
        );
      } else {
        const parentPath = node.id.substring(0, node.id.lastIndexOf("/"));
        if (onOpenInNewTab) {
          items.push(
            {
              label: "Open in New Tab",
              icon: SquareArrowOutUpRight,
              onAction: () => onOpenInNewTab(node.id),
            },
            { label: "", separator: true, onAction: () => {} },
          );
        }
        items.push(
          {
            label: "New File",
            icon: FilePlus,
            onAction: () => setInlineInput({ parentPath, type: "file" }),
          },
          {
            label: "New Folder",
            icon: FolderPlus,
            onAction: () => setInlineInput({ parentPath, type: "folder" }),
          },
        );
      }

      items.push(
        { label: "", separator: true, onAction: () => {} },
        {
          label: "Copy Path",
          icon: Copy,
          onAction: () => navigator.clipboard.writeText(node.id),
        },
      );

      if (node.type === "file") {
        items.push({
          label: "Copy Name",
          icon: Clipboard,
          onAction: () => navigator.clipboard.writeText(node.name),
        });
      }

      items.push(
        {
          label: "Reveal in Finder",
          icon: ExternalLink,
          onAction: () => revealItemInDir(node.id),
        },
        { label: "", separator: true, onAction: () => {} },
        {
          label: "Cut",
          icon: Scissors,
          onAction: () => cutFilesToClipboard([node.id]),
        },
        {
          label: "Copy",
          icon: Copy,
          onAction: () => copyFilesToClipboard([node.id]),
        },
      );

      if (node.type === "folder") {
        items.push({
          label: "Paste",
          icon: ClipboardPaste,
          onAction: async () => {
            const cutPaths = consumeCutPaths();
            if (cutPaths && cutPaths.length > 0) {
              await moveFiles(cutPaths, node.id, folderPath);
              reloadFolder(node.id);
              const parentSet = new Set<string>();
              for (const p of cutPaths) {
                const parent = p.substring(0, p.lastIndexOf("/"));
                if (parent) parentSet.add(parent);
              }
              for (const parent of parentSet) {
                reloadFolder(parent);
              }
            } else {
              const paths = await readFilesFromClipboard();
              if (paths.length > 0) {
                await copyFiles(paths, node.id, folderPath);
                reloadFolder(node.id);
              }
            }
          },
        });
      }

      items.push(
        { label: "", separator: true, onAction: () => {} },
        {
          label: "Rename",
          icon: Pencil,
          onAction: () => {
            const parentPath = node.id.substring(0, node.id.lastIndexOf("/"));
            setInlineInput({
              parentPath,
              type: "rename",
              originalPath: node.id,
              originalName: node.name,
            });
          },
        },
        {
          label: "Delete",
          icon: Trash2,
          danger: true,
          onAction: async () => {
            try {
              await deleteEntry(node.id, folderPath);
              const parentPath = node.id.substring(0, node.id.lastIndexOf("/"));
              refreshParent(parentPath);
              bufferCacheRef.current.delete(node.id);
              if (openFileRef.current === node.id) {
                openFileRef.current = null;
                setPersistedOpenFilePath(null);
                setSelectedFile([]);
                updateFileLoad(null);
                setMediaFile(null);
                setLanguage("plaintext");
                applyFileContent("");
              } else {
                notifyDirtyState(activeFileDirtyRef.current);
              }
            } catch (e) {
              console.error("Delete failed:", e);
            }
          },
        },
      );

      return items;
    },
    [folderPath, expandedFolders, loadChildren, refreshParent, reloadFolder, notifyDirtyState, setPersistedOpenFilePath, setSelectedFile, updateFileLoad, applyFileContent, onOpenInNewTab],
  );

  const handleContextMenu = useCallback((node: FileNode, event: React.MouseEvent) => {
    event.stopPropagation();
    setCtxMenu({ x: event.clientX, y: event.clientY, items: buildNodeMenuItems(node) });
  }, [buildNodeMenuItems]);

  // Empty-space context menu (New File / New Folder / Refresh)
  const buildEmptyMenuItems = useCallback(
    (): ContextMenuItem[] => {
      const parentPath = folderPath;
      const items: ContextMenuItem[] = [
        {
          label: "New File",
          icon: FilePlus,
          onAction: () => setInlineInput({ parentPath, type: "file" }),
        },
        {
          label: "New Folder",
          icon: FolderPlus,
          onAction: () => setInlineInput({ parentPath, type: "folder" }),
        },
        { label: "", separator: true, onAction: () => {} },
        {
          label: "Refresh",
          icon: RefreshCw,
          onAction: () => reloadFolder(parentPath),
        },
        { label: "", separator: true, onAction: () => {} },
        {
          label: "Paste",
          icon: ClipboardPaste,
          onAction: async () => {
            const cutPaths = consumeCutPaths();
            if (cutPaths && cutPaths.length > 0) {
              await moveFiles(cutPaths, parentPath, folderPath);
              reloadFolder(parentPath);
              const parentSet = new Set<string>();
              for (const p of cutPaths) {
                const parent = p.substring(0, p.lastIndexOf("/"));
                if (parent) parentSet.add(parent);
              }
              for (const parent of parentSet) {
                reloadFolder(parent);
              }
            } else {
              const paths = await readFilesFromClipboard();
              if (paths.length > 0) {
                await copyFiles(paths, parentPath, folderPath);
                reloadFolder(parentPath);
              }
            }
          },
        },
        { label: "", separator: true, onAction: () => {} },
        {
          label: "Reveal in Finder",
          icon: ExternalLink,
          onAction: () => revealItemInDir(parentPath),
        },
      ];
      return items;
    },
    [folderPath, reloadFolder],
  );

  const handleEmptyContextMenu = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setCtxMenu({ x: e.clientX, y: e.clientY, items: buildEmptyMenuItems() });
  }, [buildEmptyMenuItems]);

  // Editor area context menu (replaces Monaco's built-in menu)
  const handleEditorContextMenu = useCallback(
    (event: MouseEvent, actions: EditorContextActions) => {
      const dismiss = () => setCtxMenu(null);
      const hasSel = actions.selectedText.length > 0;
      const items: ContextMenuItem[] = [
        {
          label: "Cut",
          icon: Scissors,
          shortcut: "⌘X",
          disabled: !hasSel,
          onAction: () => actions.cut(),
        },
        {
          label: "Copy",
          icon: Copy,
          shortcut: "⌘C",
          disabled: !hasSel,
          onAction: () => actions.copy(),
        },
        {
          label: "Paste",
          icon: ClipboardPaste,
          shortcut: "⌘V",
          onAction: () => actions.paste(),
        },
        { label: "", separator: true, onAction: () => {} },
        {
          label: "Command Palette",
          icon: Terminal,
          shortcut: "⇧⌘P",
          onAction: () => {
            dismiss();
            actions.triggerCommandPalette();
          },
        },
      ];

      setCtxMenu({ x: event.clientX, y: event.clientY, items: buildMenu(dismiss, items) });
    },
    [buildMenu],
  );

  // ── Callbacks for FileNavigator inline create / rename ──────────
  const handleCreate = useCallback(
    async (name: string, type?: "file" | "folder") => {
      if (!inlineInput) return;
      const trimmed = name.trim();
      if (!trimmed) { setInlineInput(null); return; }
      const kind = type ?? (inlineInput.type === "folder" ? "folder" : "file");
      try {
        if (kind === "file") {
          const filePath = `${inlineInput.parentPath}/${trimmed}`;
          await createFile(filePath, folderPath);
          refreshParent(inlineInput.parentPath);
          saveCurrentToBuffer();
          ++openRequestRef.current;
          restoredRef.current = true;
          openFileRef.current = filePath;
          setMediaFile(null);
          updateFileLoad(null);
          applyFileContent("");
          setInitialRestoreComplete(true);
          setLanguage(detectLanguage(trimmed));
          setSelectedFile([filePath]);
          setPersistedOpenFilePath(filePath);
          onFileOpen?.(trimmed, trimmed.split(".").pop()?.toLowerCase() ?? "");
        } else {
          const dirPath = `${inlineInput.parentPath}/${trimmed}`;
          await createFolder(dirPath, folderPath);
          refreshParent(inlineInput.parentPath);
        }
      } catch (e) {
        console.error(`Create ${kind} failed:`, e);
      }
      setInlineInput(null);
    },
    [inlineInput, folderPath, onFileOpen, refreshParent, setSelectedFile, setPersistedOpenFilePath, saveCurrentToBuffer, updateFileLoad, applyFileContent],
  );

  const handleInlineCancel = useCallback(() => setInlineInput(null), []);

  // Reveal a search match in the Monaco editor: scroll the line to the middle,
  // move the cursor to the column, and select the match range so it stands out.
  // Ranges from the Rust search use 0-indexed offsets; Monaco is 1-indexed.
  const revealSearchMatch = useCallback(
    (filePath: string, lineNumber?: number, column?: number, endColumn?: number) => {
      const editor = editorInstanceRef.current;
      if (!editor || !lineNumber) return;
      const startCol = typeof column === "number" ? column + 1 : 1;
      const endCol = typeof endColumn === "number" ? endColumn + 1 : startCol;
      const hasRange = endCol > startCol;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const ed = editorInstanceRef.current;
          if (!ed || openFileRef.current !== filePath) return;
          // Monaco is imported by the CodeEditor package — access via the editor's
          // model to build a range without a direct monaco import here.
          const model = ed.getModel?.();
          if (!model) return;
          const maxLine = model.getLineCount?.() ?? lineNumber;
          const safeLine = Math.max(1, Math.min(lineNumber, maxLine));
          const lineMaxCol = model.getLineMaxColumn?.(safeLine) ?? startCol;
          const safeStart = Math.max(1, Math.min(startCol, lineMaxCol));
          const safeEnd = Math.max(safeStart, Math.min(endCol, lineMaxCol));

          if (hasRange) {
            ed.setSelection({
              startLineNumber: safeLine,
              startColumn: safeStart,
              endLineNumber: safeLine,
              endColumn: safeEnd,
            });
            ed.revealRangeInCenter?.({
              startLineNumber: safeLine,
              startColumn: safeStart,
              endLineNumber: safeLine,
              endColumn: safeEnd,
            });
          } else {
            ed.setPosition?.({ lineNumber: safeLine, column: safeStart });
            ed.revealLineInCenter?.(safeLine);
          }
          ed.focus?.();
        });
      });
    },
    [],
  );

  const openFile = useCallback((
    filePath: string,
    match?: { line?: number; column?: number; endColumn?: number },
  ) => {
    const filename = pathBasename(filePath);
    setSelectedFile([filePath]);
    if (initialRestoreComplete && openFileRef.current === filePath && !fileLoadRef.current) {
      if (match && !mediaFileRef.current) revealSearchMatch(filePath, match.line, match.column, match.endColumn);
      return;
    }

    const request = ++openRequestRef.current;
    const isCurrent = () => openRequestRef.current === request && openFileRef.current === filePath;
    saveCurrentToBuffer();
    restoredRef.current = true;
    openFileRef.current = filePath;
    setPersistedOpenFilePath(filePath);
    setEditorScrollTop(0);
    lastEditorScrollRef.current = null;
    onFileOpen?.(filename, filename.split(".").pop()?.toLowerCase() ?? "");

    const ancestors = getFilePathSegments(folderPath, filePath).slice(0, -1);
    if (ancestors.length > 0) {
      setExpandedFolders((current) => Array.from(new Set([...current, ...ancestors])));
    }

    const media = detectMediaType(filename);
    if (media) {
      updateFileLoad(null);
      setMediaFile({ path: filePath, type: media });
      setIsDirty(false);
      notifyDirtyState(false);
      setInitialRestoreComplete(true);
      statEntry<number>(filePath, folderPath)
        .then((size) => setMediaFile((current) => current?.path === filePath ? { ...current, size } : current))
        .catch(() => {});
      return;
    }

    setMediaFile(null);
    const showContent = (scrollTop: number) => {
      setInitialRestoreComplete(true);
      updateFileLoad(null);
      if (match) {
        revealSearchMatch(filePath, match.line, match.column, match.endColumn);
      } else {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (isCurrent()) editorInstanceRef.current?.setScrollTop?.(scrollTop);
        }));
      }
    };

    const cached = bufferCacheRef.current.get(filePath);
    if (cached) {
      bufferCacheRef.current.delete(filePath);
      setLanguage(cached.language);
      applyFileContent(cached.content, cached.savedContent);
      showContent(cached.scrollTop ?? 0);
      return;
    }

    updateFileLoad({ path: filePath, phase: "pending" });
    setLanguage(detectLanguage(filename));
    applyFileContent("");
    tracedReadFileContent(filePath)
      .then((content) => {
        if (!isCurrent()) return;
        applyFileContent(content);
        projectHandleRef.current?.ensureImportsLoaded(content);
        showContent(0);
      })
      .catch(() => {
        if (isCurrent()) updateFileLoad({ path: filePath, phase: "error" });
      });
  }, [folderPath, initialRestoreComplete, onFileOpen, setSelectedFile, revealSearchMatch, saveCurrentToBuffer, setPersistedOpenFilePath, setEditorScrollTop, setExpandedFolders, updateFileLoad, notifyDirtyState, applyFileContent, tracedReadFileContent]);

  const handleRename = useCallback(
    async (id: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed) { setInlineInput(null); return; }
      if (pendingSaveRef.current && fileSave?.path === id) {
        setInlineInput(null);
        return;
      }
      const parentPath = id.substring(0, id.lastIndexOf("/"));
      const newPath = `${parentPath}/${trimmed}`;
      try {
        await renameEntry(id, newPath, folderPath);
        refreshParent(parentPath);
        // Move buffer cache entry from old path to new path
        const cached = bufferCacheRef.current.get(id);
        if (cached) {
          bufferCacheRef.current.delete(id);
          bufferCacheRef.current.set(newPath, cached);
        }
        if (openFileRef.current === id) {
          if (fileLoadRef.current?.path === id) {
            openFile(newPath);
          } else {
            openFileRef.current = newPath;
            setPersistedOpenFilePath(newPath);
            setSelectedFile([newPath]);
            setMediaFile((current) => current?.path === id ? { ...current, path: newPath } : current);
            setFileSave((current) => current?.path === id ? { ...current, path: newPath } : current);
            setLanguage(detectLanguage(trimmed));
            onFileOpen?.(trimmed, trimmed.split(".").pop()?.toLowerCase() ?? "");
          }
        }
      } catch (e) {
        console.error("Rename failed:", e);
      }
      setInlineInput(null);
    },
    [folderPath, onFileOpen, refreshParent, openFile, setPersistedOpenFilePath, setSelectedFile, fileSave],
  );

  // A tab opened with "Open in New Tab" starts on its file once, and only while it has no saved open
  // file: after that the tab's own saved state (restored above) is its truth.
  const initialFileOpenedRef = useRef(false);
  useEffect(() => {
    if (!initialFilePath || initialFileOpenedRef.current) return;
    if (!hydrated || rootsLoading || data.length === 0) return;
    initialFileOpenedRef.current = true;
    if (openFileRef.current) return;
    openFile(initialFilePath);
  }, [initialFilePath, hydrated, rootsLoading, data.length, openFile]);

  const handleFileSelect = useCallback((_ids: string[], node: FileNode) => {
    if (node.type === "file") openFile(node.id);
    else setSelectedFile([node.id]);
  }, [openFile, setSelectedFile]);

  const handleSearchResultClick = useCallback((path: string, line?: number, column?: number, endColumn?: number) => {
    openFile(path, { line, column, endColumn });
  }, [openFile]);

  const navigatorCreating = inlineInput && inlineInput.type !== "rename"
    ? { parentId: inlineInput.parentPath, type: inlineInput.type as "file" | "folder" }
    : null;
  const navigatorRenamingId = inlineInput?.type === "rename" ? (inlineInput.originalPath ?? null) : null;
  const editorObjectTokensRef = useRef(new Map<"editor" | "model", string>());

  const handleEditorLifecycle = useCallback((event: { object: "editor" | "model"; action: "create" | "dispose" }) => {
    const tokens = editorObjectTokensRef.current;
    const objectToken = event.action === "create"
      ? createDiagnosticToken()
      : tokens.get(event.object) ?? createDiagnosticToken();
    if (event.action === "create") tokens.set(event.object, objectToken);
    try {
      renderDiagnostics?.record(
        "editor",
        event.action,
        // CodeEditor emits create only after Monaco has returned the object;
        // this is a completed lifecycle observation, not an open operation.
        "end",
        { objectKind: event.object, objectToken },
      );
    } catch {
      // Diagnostics must never prevent editor creation or disposal.
    }
    if (event.action === "dispose") tokens.delete(event.object);
  }, [renderDiagnostics]);

  const activeFile = persistedOpenFilePath;

  // ── Agent methods answered by this open editor (applet.json handler "frontend") ──
  // Paths are relative to the Code folder. Reads and writes go through the same helpers the
  // editor uses; the editor methods work on the file open here.
  const agentStateRef = useRef({ folderPath, openFile, isDirty, activeFile });
  agentStateRef.current = { folderPath, openFile, isDirty, activeFile };
  useEffect(() => {
    const toRel = (abs: string | null | undefined) => {
      const base = agentStateRef.current.folderPath;
      if (!abs) return null;
      const norm = (p: string) => p.replace(/\\/g, "/");
      const root = norm(base).replace(/\/+$/, "") + "/";
      return norm(abs).startsWith(root) ? norm(abs).slice(root.length) : null;
    };
    const toAbs = (rel: unknown) => {
      if (typeof rel !== "string" || rel.length === 0 || rel.split(/[\\/]/).includes("..")) {
        throw new Error("rel_path must be a path inside the Code folder");
      }
      return pathJoin(agentStateRef.current.folderPath, ...rel.split(/[\\/]/));
    };
    const model = () => editorInstanceRef.current?.getModel?.() ?? null;
    const languageOf = () => (model()?.getLanguageId?.() as string | undefined) ?? null;
    const handler = async (method: string, raw: unknown) => {
      const params = (raw ?? {}) as Record<string, unknown>;
      const { activeFile: open, isDirty: dirty } = agentStateRef.current;
      const verb = method.slice(method.lastIndexOf(".") + 1);
      switch (verb) {
        case "listOpenTabs":
          return { items: open ? [{ rel_path: toRel(open), language: languageOf(), is_active: true, is_dirty: dirty }] : [] };
        case "getActiveFile":
          if (!open) return { found: false };
          return { found: true, rel_path: toRel(open), language: languageOf(), line_count: model()?.getLineCount?.() ?? null, is_dirty: dirty };
        case "getSelection": {
          const editor = editorInstanceRef.current;
          const sel = editor?.getSelection?.();
          if (!open || !sel || !model()) return { found: false };
          return {
            found: true,
            text: model().getValueInRange(sel),
            rel_path: toRel(open),
            start_line: sel.startLineNumber, start_col: sel.startColumn,
            end_line: sel.endLineNumber, end_col: sel.endColumn,
          };
        }
        case "readFile": {
          const abs = toAbs(params.rel_path);
          let content: string;
          try {
            content = await readFileContent(abs, agentStateRef.current.folderPath);
          } catch {
            return { found: false };
          }
          const max = typeof params.max_bytes === "number" ? params.max_bytes : 5_000_000;
          const bytes = new TextEncoder().encode(content).length;
          const truncated = bytes > max;
          return { found: true, content: truncated ? content.slice(0, max) : content, bytes, truncated };
        }
        case "openFile": {
          const abs = toAbs(params.rel_path);
          const line = typeof params.line === "number" ? params.line : undefined;
          const column = typeof params.column === "number" ? params.column : undefined;
          agentStateRef.current.openFile(abs, line ? { line, column } : undefined);
          return { ok: true };
        }
        case "writeFile": {
          const abs = toAbs(params.rel_path);
          const content = String(params.content ?? "");
          if (params.create_if_missing === false) {
            try {
              await readFileContent(abs, agentStateRef.current.folderPath);
            } catch {
              throw new Error("The file does not exist");
            }
          }
          await writeFileContent(abs, agentStateRef.current.folderPath, content);
          if (abs === open) setValue(content);
          return { ok: true, bytes_written: new TextEncoder().encode(content).length };
        }
        case "replaceSelection": {
          const editor = editorInstanceRef.current;
          const sel = editor?.getSelection?.();
          if (!editor || !sel) throw new Error("No editor selection");
          const text = String(params.text ?? "");
          editor.executeEdits("agent", [{ range: sel, text, forceMoveMarkers: true }]);
          return { ok: true, replaced_chars: text.length };
        }
        case "formatFile": {
          const target = params.rel_path ? toAbs(params.rel_path) : open;
          if (!target || target !== open) throw new Error("Open the file first to format it");
          const editor = editorInstanceRef.current;
          const before = model()?.getValue?.();
          await editor?.getAction?.("editor.action.formatDocument")?.run?.();
          return { ok: true, rel_path: toRel(target), changed: model()?.getValue?.() !== before };
        }
        case "deleteFile": {
          const abs = toAbs(params.rel_path);
          await deleteEntry(abs, agentStateRef.current.folderPath);
          return { ok: true };
        }
        default:
          throw new Error(`${method} is not answered by the editor`);
      }
    };
    const names = ["listOpenTabs", "getActiveFile", "getSelection", "readFile", "openFile", "writeFile", "replaceSelection", "formatFile", "deleteFile"]
      .map((verb) => `@rightplace/code.${verb}`);
    let release: (() => void) | null = null;
    let live = true;
    void registerMethodTarget(names, handler)
      .then((off) => { if (live) release = off; else off(); })
      .catch((error) => console.warn("[code] agent methods are unavailable:", error));
    return () => { live = false; release?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const breadcrumbPath = useMemo<FileNode[]>(() => {
    const path: FileNode[] = [{ id: folderPath, name: pathBasename(folderPath, "Files"), type: "folder" }];
    if (activeFile) {
      for (const id of getFilePathSegments(folderPath, activeFile)) {
        path.push({ id, name: pathBasename(id), type: id === activeFile ? "file" : "folder" });
      }
    }
    return path;
  }, [folderPath, activeFile]);
  // The folder listing failed: the file kept from last time is never read, so say why
  // instead of waiting on it.
  const rootsFailure = !rootsLoading && data.length === 0 ? errors.get("__roots__") : undefined;
  const rootsError = rootsFailure ? folderErrorText(rootsFailure) : null;
  const loadPhase = fileLoad && fileLoad.path === activeFile ? fileLoad.phase
    : activeFile && !initialRestoreComplete && !mediaFile ? (rootsError ? "error" : "pending")
    : undefined;
  const savePhase = fileSave?.path === activeFile ? fileSave?.phase : undefined;
  const saveLabel = savePhase === "pending" ? "Saving…" : savePhase === "error" ? "Save failed" : isDirty ? "Unsaved" : "Saved";
  const statusLanguage = editorStatus?.language ?? language;

  // The editor status lives in the host's global footer (`ctx.sdk.workspaces.setFooter`), not in a bar of
  // this page's own: the open file after the Applet name, the status on the right.
  const appletCtx = useMaybeAppletCtx();
  let footer: GlobalFooter | null = null;
  if (activeFile && !loadPhase) {
    const fileType = activeFile.split(".").pop() ?? "";
    footer = mediaFile
      ? {
          label: pathBasename(activeFile),
          items: [
            { text: fileType.toUpperCase(), title: "File type" },
            ...(mediaFile.width != null && mediaFile.height != null
              ? [{ text: `${mediaFile.width} × ${mediaFile.height}`, title: "Dimensions" }] : []),
            ...(mediaFile.size != null ? [{ text: formatFileSize(mediaFile.size), title: "File size" }] : []),
          ],
        }
      : {
          label: pathBasename(activeFile),
          items: [
            { text: saveLabel, tone: savePhase === "error" ? "attention" : saveLabel === "Saved" ? "muted" : "default" },
            ...(editorStatus
              ? [
                  { text: `Ln ${editorStatus.cursorLine}, Col ${editorStatus.cursorCol}`, title: "Line and column" },
                  { text: `Tab: ${editorStatus.tabSize}`, title: "Tab size", tone: "muted" as const },
                  { text: "UTF-8", title: "Text encoding", tone: "muted" as const },
                  { text: editorStatus.eolSequence, title: "Line endings", tone: "muted" as const },
                ]
              : []),
            { text: LANGUAGE_LABELS[statusLanguage] ?? statusLanguage, title: "Language" },
          ],
        };
  }
  useGlobalFooter(appletCtx, footer);

  const sidebarCapabilities = appletCtx?.sdk?.workspaces?.capabilities;
  const sidebarIndexRef = useRef<CodeSidebarIndex>({
    matchRefs: new Map(),
    filePaths: new Map(),
  });
  const sidebarModel = useMemo<SidebarModel | null>(() => buildCodeHostSidebarModel({
    sidebarMode,
    folderPath,
    data,
    rootsLoading,
    rootsError,
    selectedFile,
    expandedFolders,
    loadingIds,
    inlineInput,
    isDirty,
    fileSave,
    search,
  }, sidebarCapabilities, sidebarIndexRef.current), [
    sidebarCapabilities, sidebarMode, folderPath, data, rootsLoading, rootsError,
    selectedFile, expandedFolders, loadingIds, inlineInput, isDirty, fileSave,
    search.query, search.replaceText, search.caseSensitive, search.wholeWord,
    search.showReplace, search.showFilters, search.includePattern, search.excludePattern,
    search.results, search.searching, search.replacing, search.collapsedFiles,
  ]);

  const { hostSidebar } = useSidebarHost({
    ctx: appletCtx ?? ({} as AppletCtx),
    model: sidebarModel,
    onAction: (action, host) => dispatchCodeSidebarAction(action, {
      data,
      search,
      index: sidebarIndexRef.current,
      handlers: {
        setSidebarMode,
        handleSave,
        handleRefresh,
        toggleReplace: () => search.setShowReplace((prev) => !prev),
        toggleFilters: () => search.setShowFilters((prev) => !prev),
        changeQuery: search.changeQuery,
        submitQuery: search.submitQuery,
        setReplaceText: search.setReplaceText,
        changeIncludePattern: search.changeIncludePattern,
        changeExcludePattern: search.changeExcludePattern,
        toggleCaseSensitive: search.toggleCaseSensitive,
        toggleWholeWord: search.toggleWholeWord,
        handleReplaceAll: search.handleReplaceAll,
        handleSearchResultClick,
        setCollapsedFiles: search.setCollapsedFiles,
        handleReplaceInFile: search.handleReplaceInFile,
        handleFileSelect,
        handleExpandedChange,
        loadChildren,
        handleTreeDrop,
        handleRename,
        handleCreate,
        handleInlineCancel,
        buildNodeMenuItems,
        buildEmptyMenuItems,
      },
      presentMenu: (token, items) => host.presentMenu(token, items),
    }),
  });

  return (
    <div ref={panelRootRef} className="comp-code-editor-panel absolute inset-0 flex" data-applet-visibility={appletVisibility}>
      {isDragOver && <div className="absolute inset-0 z-50 border-2 border-primary/40 pointer-events-none" />}
      {!hostSidebar && (rootsLoading && data.length === 0 ? (
        <div className="comp-code-editor-panel__navigator-loading shrink-0 border-r-[0.5px] border-header-border" style={{ width: navWidth }}>
          <div className="flex items-center gap-2 px-3 py-4 text-muted-foreground" role="status">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Loading…
          </div>
        </div>
      ) : rootsError ? (
        <div className="comp-code-editor-panel__navigator-error shrink-0 border-r-[0.5px] border-header-border" style={{ width: navWidth }}>
          <div className="px-3 py-4 text-muted-foreground" role="status">{rootsError}</div>
        </div>
      ) : (
        <FileNavigator
          data={data}
          loadingIds={loadingIds}
          selected={selectedFile}
          onSelect={handleFileSelect}
          expanded={expandedFolders}
          onExpand={handleExpandedChange}
          onContextMenu={handleContextMenu}
          onEmptyContextMenu={handleEmptyContextMenu}
          multiSelect
          onDragOutStart={handleDragOut}
          onDrop={handleTreeDrop}
          dropTargetRef={dropTargetRef}
          fitParent
          resizable
          resizeEdge="right"
          width={navWidth}
          onResize={setNavWidth}
          scrollRef={navScrollRef}
          collapsible
          collapsed={navCollapsed}
          onCollapsedChange={setNavCollapsed}
          creating={navigatorCreating}
          onCreate={handleCreate}
          onCreateCancel={handleInlineCancel}
          renamingId={navigatorRenamingId}
          onRename={handleRename}
          onRenameCancel={handleInlineCancel}
          lockFlyout={!!inlineInput}
          sidebarModes
          headerActions={
            <>
              {isDirty && (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={fileSave?.phase === "pending"}
                  className="comp-editor-sidebar-save flex items-center justify-center w-6 h-6 rounded-md opacity-70 hover:opacity-100 hover:bg-foreground/[0.06]"
                  title="Save (⌘S)"
                >
                  <Save size={16} />
                </button>
              )}
              <button
                type="button"
                onClick={handleRefresh}
                className="comp-editor-sidebar-refresh flex items-center justify-center w-6 h-6 rounded-md opacity-70 hover:opacity-100 hover:bg-foreground/[0.06]"
                title="Refresh"
                disabled={loadingIds.has(folderPath)}
              >
                <RefreshCw size={16} className={loadingIds.has(folderPath) ? "animate-spin" : ""} />
              </button>
            </>
          }
          searchContent={<SidebarSearch search={search} onResultClick={handleSearchResultClick} />}
        />
      ))}
      <div className="comp-code-editor-panel__editor flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <FileBreadcrumbs
          path={breadcrumbPath}
          data={data}
          loadingIds={loadingIds}
          errors={errors}
          rootsLoading={rootsLoading}
          loadChildren={loadChildren}
          onOpenFile={openFile}
        />
        <div className="comp-code-editor-panel__content relative min-h-0 flex-1">
          <CodeEditor
            className="min-h-0"
            value={value}
            readOnly={!activeFile || !!loadPhase}
            language={language}
            {...preferences}
            onChange={handleEditorChange}
            onLifecycle={handleEditorLifecycle}
            onMount={(editor: any) => {
              editorInstanceRef.current = editor;
              // Listen for scroll changes and persist to session (debounced)
              editorScrollDisposableRef.current?.dispose?.();
              let scrollTimer: ReturnType<typeof setTimeout> | null = null;
              editorScrollDisposableRef.current = editor.onDidScrollChange?.(() => {
                if (!editorScrollPersistArmedRef.current || !viewShown()) return;
                if ((editor.getLayoutInfo?.()?.height ?? 1) <= 0) return;
                lastEditorScrollRef.current = editor.getScrollTop();
                if (scrollTimer) clearTimeout(scrollTimer);
                scrollTimer = setTimeout(() => {
                  if (!viewShown() || (editor.getLayoutInfo?.()?.height ?? 1) <= 0) return;
                  setEditorScrollTop(Math.max(0, editor.getScrollTop()));
                }, 300);
              });
            }}
            onEditorContextMenu={handleEditorContextMenu}
            filePath={loadPhase ? undefined : activeFile ?? undefined}
            contentOverride={mediaFile ? (
              <div className="flex items-center justify-center w-full h-full bg-background p-4">
                {mediaFile.type === "image" ? (
                  <img
                    src={mediaSrc}
                    alt={pathBasename(mediaFile.path)}
                    className="max-w-full max-h-full object-contain cursor-grab"
                    draggable
                    onDragStart={(e) => {
                      e.preventDefault();
                      handleDragOut([mediaFile.path]);
                    }}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      setMediaFile((prev) => prev ? { ...prev, width: img.naturalWidth, height: img.naturalHeight } : prev);
                    }}
                  />
                ) : (
                  <video
                    src={mediaSrc}
                    controls
                    className="max-w-full max-h-full"
                    onLoadedMetadata={(e) => {
                      const vid = e.currentTarget;
                      setMediaFile((prev) => prev ? { ...prev, width: vid.videoWidth, height: vid.videoHeight } : prev);
                    }}
                  />
                )}
              </div>
            ) : undefined}
            hideStatusBar
            onStatusChange={setEditorStatus}
          />
          {(loadPhase || rootsError) && (
            <div className="comp-code-editor-panel__file-message absolute inset-0 flex items-center justify-center bg-background px-4 text-center" role="status">
              {rootsError ?? (loadPhase === "pending" ? "Opening file…" : "Could not open file")}
            </div>
          )}
        </div>
      </div>

      {/* Context menu */}
      <ContextMenu state={ctxMenu} onClose={() => setCtxMenu(null)} />
    </div>
  );
}
