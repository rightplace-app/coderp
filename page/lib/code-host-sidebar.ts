// Pure host-sidebar model builder and action dispatch for Code.
// The page keeps all file/tree/search state and handlers; this module maps the
// current state to the general sidebar model and routes host actions back.
import type { SidebarAction, SidebarBlock, SidebarField, SidebarItem, SidebarModel, SidebarToolbarItem } from "@rightplace/applet-sdk/v2";
import { findNodeById, type FileNode } from "@rightplace/file-navigator";
import type { ContextMenuItem } from "@rightplace/ui";
import type { SearchResultData } from "../compat/useCodeSearch.js";

export type CodeSidebarMode = "nav" | "search";

export interface CodeSidebarInlineInput {
  parentPath: string;
  type: "file" | "folder" | "rename";
  originalPath?: string;
  originalName?: string;
}

export interface CodeSidebarSearchState {
  query: string;
  replaceText: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  showReplace: boolean;
  showFilters: boolean;
  includePattern: string;
  excludePattern: string;
  results: SearchResultData | null;
  searching: boolean;
  replacing: boolean;
  collapsedFiles: ReadonlySet<string>;
}

export interface BuildCodeSidebarModelInput {
  sidebarMode: CodeSidebarMode;
  folderPath: string;
  data: FileNode[];
  rootsLoading: boolean;
  /** Why the folder could not be listed; shown in place of an empty tree. */
  rootsError?: string | null;
  selectedFile: string[];
  expandedFolders: string[];
  loadingIds: ReadonlySet<string>;
  inlineInput: CodeSidebarInlineInput | null;
  isDirty: boolean;
  fileSave: { path: string; phase: "pending" | "error" } | null;
  search: CodeSidebarSearchState;
}

/**
 * What to say when the Resource's folder could not be listed. Core's own reason is
 * kept when it gives one (for example that the folder cannot be opened from where
 * the page runs), so the page never waits on a file it will not get.
 */
export function folderErrorText(error: unknown): string {
  const reason = error instanceof Error ? error.message.trim()
    : typeof error === "string" ? error.trim()
    : "";
  return reason ? `Could not open this folder. ${reason}` : "Could not open this folder.";
}

export function codeSidebarFeaturesSupported(features: readonly string[] | undefined): boolean {
  return Array.isArray(features)
    && features.includes("fields")
    && features.includes("highlights")
    && features.includes("itemActions");
}

export function buildCodeHostSidebarModel(
  input: BuildCodeSidebarModelInput,
  capabilities: { sidebarFeatures?: readonly string[] } | undefined,
  index?: CodeSidebarIndex,
): SidebarModel | null {
  if (!codeSidebarFeaturesSupported(capabilities?.sidebarFeatures)) {
    if (index) {
      index.matchRefs.clear();
      index.filePaths.clear();
    }
    return null;
  }
  return buildCodeSidebarModel(input, index);
}

export interface CodeSearchMatchRef {
  filePath: string;
  line: number;
  ranges: [number, number][];
}

export interface CodeSidebarIndex {
  matchRefs: Map<string, CodeSearchMatchRef>;
  filePaths: Map<string, string>;
}

export const MAX_RESULT_MATCH_LEAVES = 2000;

const MODE_OPTIONS: Extract<SidebarToolbarItem, { type: "segmented" }> = {
  type: "segmented",
  id: "mode",
  label: "Sidebar",
  value: "nav",
  options: [
    { id: "nav", label: "File explorer", icon: "FolderTree" },
    { id: "search", label: "Search files", icon: "Search" },
  ],
};

function mapFileNode(node: FileNode): SidebarItem {
  const item: SidebarItem = {
    id: node.id,
    label: node.name,
    kind: node.type === "folder" ? "group" : "leaf",
  };
  if (node.children !== undefined) item.children = node.children.map(mapFileNode);
  return item;
}

function buildSearchFields(search: CodeSidebarSearchState): SidebarField[] {
  const fields: SidebarField[] = [{
    id: "query",
    placeholder: "Search",
    value: search.query,
    clearable: true,
    buttons: [
      { id: "matchCase", icon: "CaseSensitive", label: "Match Case", pressed: search.caseSensitive },
      { id: "wholeWord", icon: "ALargeSmall", label: "Match Whole Word", pressed: search.wholeWord },
    ],
  }];
  if (search.showReplace) {
    fields.push({
      id: "replace",
      placeholder: "Replace",
      value: search.replaceText,
      buttons: [{
        id: "replaceAll",
        icon: "ReplaceAll",
        label: "Replace All",
        disabled: !search.query.trim() || !search.results?.files.length || search.replacing,
      }],
    });
  }
  if (search.showFilters) {
    fields.push({
      id: "include",
      placeholder: "files to include  e.g. *.ts, *.tsx",
      value: search.includePattern,
    });
    fields.push({
      id: "exclude",
      placeholder: "files to exclude  e.g. node_modules, dist",
      value: search.excludePattern,
    });
  }
  return fields;
}

function buildResultsBlock(
  search: CodeSidebarSearchState,
  index?: CodeSidebarIndex,
): { block: SidebarBlock; capCut: boolean } {
  const items: SidebarItem[] = [];
  let leafCount = 0;
  let capCut = false;
  const results = search.results;
  if (results) {
    for (const file of results.files) {
      if (leafCount >= MAX_RESULT_MATCH_LEAVES) {
        capCut = true;
        break;
      }
      const fileId = `file:${file.filePath}`;
      index?.filePaths.set(fileId, file.filePath);
      const matchItems: SidebarItem[] = [];
      for (let i = 0; i < file.matches.length; i++) {
        if (leafCount >= MAX_RESULT_MATCH_LEAVES) {
          capCut = true;
          break;
        }
        const match = file.matches[i];
        const matchId = `match:${file.filePath}:${i}`;
        index?.matchRefs.set(matchId, { filePath: file.filePath, line: match.line, ranges: match.ranges });
        matchItems.push({
          id: matchId,
          label: match.content,
          highlights: { label: match.ranges },
          icon: "Dot",
          iconTone: "muted",
          trailing: String(match.line),
        });
        leafCount++;
      }
      items.push({
        id: fileId,
        label: file.fileName,
        kind: "group",
        icon: "FileText",
        trailing: String(file.matches.length),
        ...(search.showReplace
          ? { actions: [{ id: "replaceInFile", icon: "Replace", label: "Replace all in this file" }] }
          : {}),
        children: matchItems,
      });
      if (capCut) break;
    }
  }
  const expanded = (results?.files ?? [])
    .filter((file) => !search.collapsedFiles.has(file.filePath))
    .map((file) => `file:${file.filePath}`);
  return {
    block: {
      type: "tree",
      id: "results",
      items,
      expanded,
    },
    capCut,
  };
}

export function buildCodeSidebarModel(
  input: BuildCodeSidebarModelInput,
  index?: CodeSidebarIndex,
): SidebarModel | null {
  if (index) {
    index.matchRefs.clear();
    index.filePaths.clear();
  }
  const modeItem: SidebarToolbarItem = { ...MODE_OPTIONS, value: input.sidebarMode };
  let toolbarItems: SidebarToolbarItem[];
  let body: SidebarBlock[];
  let notice: SidebarModel["notice"];
  let editing: SidebarModel["editing"];

  if (input.inlineInput?.type === "rename") {
    if (input.inlineInput.originalPath) {
      editing = { blockId: "files", kind: "rename", id: input.inlineInput.originalPath };
    }
  } else if (input.inlineInput) {
    editing = {
      blockId: "files",
      kind: "create",
      parentId: input.inlineInput.parentPath === input.folderPath ? "" : input.inlineInput.parentPath,
      itemKind: input.inlineInput.type === "folder" ? "group" : "leaf",
    };
  }

  if (input.sidebarMode === "nav") {
    toolbarItems = [modeItem, { type: "separator" }];
    if (input.isDirty) {
      toolbarItems.push({
        type: "button",
        id: "save",
        icon: "Save",
        label: "Save (⌘S)",
        disabled: input.fileSave?.phase === "pending",
      });
    }
    toolbarItems.push({
      type: "button",
      id: "refresh",
      icon: "RefreshCw",
      label: "Refresh",
      disabled: input.loadingIds.has(input.folderPath),
    });

    if (input.rootsLoading && input.data.length === 0) {
      notice = { text: "Loading…" };
      body = [];
    } else if (input.rootsError && input.data.length === 0) {
      notice = { text: input.rootsError };
      body = [];
    } else {
      body = [{
        type: "tree",
        id: "files",
        items: input.data.map(mapFileNode),
        selected: input.selectedFile,
        expanded: input.expandedFolders,
        loading: [...input.loadingIds],
        multiSelect: true,
        draggable: false,
        flyout: true,
      }];
    }
  } else {
    toolbarItems = [
      modeItem,
      { type: "separator" },
      {
        type: "button",
        id: "toggleReplace",
        icon: "Replace",
        label: input.search.showReplace ? "Hide replace" : "Show replace",
        pressed: input.search.showReplace,
      },
      {
        type: "button",
        id: "toggleFilters",
        icon: "Filter",
        label: input.search.showFilters ? "Hide filters" : "Show filters",
        pressed: input.search.showFilters,
      },
    ];
    const { block, capCut } = buildResultsBlock(input.search, index);
    body = [
      { type: "fields", id: "search", fields: buildSearchFields(input.search) },
      block,
    ];
    if (input.search.searching) {
      notice = { text: "Searching..." };
    } else if (input.search.results) {
      const matchCount = input.search.results.totalMatches;
      const fileCount = input.search.results.files.length;
      let text = matchCount === 0
        ? "No results found"
        : `${matchCount} result${matchCount !== 1 ? "s" : ""} in ${fileCount} file${fileCount !== 1 ? "s" : ""}`;
      if (capCut) text += " (first 2000 shown)";
      notice = { text };
    }
  }

  return {
    toolbar: { items: toolbarItems },
    ...(notice ? { notice } : {}),
    density: "compact",
    body,
    ...(editing ? { editing } : {}),
  };
}

export interface CodeSidebarHandlers {
  setSidebarMode(mode: CodeSidebarMode): void;
  handleSave(): void;
  handleRefresh(): void;
  toggleReplace(): void;
  toggleFilters(): void;
  changeQuery(value: string): void;
  submitQuery(): void;
  setReplaceText(value: string): void;
  changeIncludePattern(value: string): void;
  changeExcludePattern(value: string): void;
  toggleCaseSensitive(): void;
  toggleWholeWord(): void;
  handleReplaceAll(): void | Promise<void>;
  handleSearchResultClick(path: string, line?: number, column?: number, endColumn?: number): void;
  setCollapsedFiles(files: Set<string>): void;
  handleReplaceInFile(filePath: string): void | Promise<void>;
  handleFileSelect(ids: string[], node: FileNode, modified: boolean): void;
  handleExpandedChange(expanded: string[]): void;
  loadChildren(id: string): void;
  handleTreeDrop(targetId: string, ids: string[]): void;
  handleRename(id: string, name: string): void;
  handleCreate(name: string): void;
  handleInlineCancel(): void;
  buildNodeMenuItems(node: FileNode): ContextMenuItem[];
  buildEmptyMenuItems(): ContextMenuItem[];
}

export interface CodeSidebarDispatchContext {
  data: FileNode[];
  search: CodeSidebarSearchState;
  index: CodeSidebarIndex;
  handlers: CodeSidebarHandlers;
  presentMenu(token: string, items: ContextMenuItem[]): void;
}

export function dispatchCodeSidebarAction(action: SidebarAction, context: CodeSidebarDispatchContext): void {
  const { handlers } = context;
  switch (action.type) {
    case "toolbar":
      if (action.id === "mode") {
        if (action.value === "nav" || action.value === "search") handlers.setSidebarMode(action.value);
      } else if (action.id === "save") {
        handlers.handleSave();
      } else if (action.id === "refresh") {
        handlers.handleRefresh();
      } else if (action.id === "toggleReplace") {
        handlers.toggleReplace();
      } else if (action.id === "toggleFilters") {
        handlers.toggleFilters();
      }
      return;
    case "select":
      if (action.blockId === "files") {
        const node = findNodeById(context.data, action.id);
        if (node) handlers.handleFileSelect(action.ids, node, action.modified);
      } else if (action.blockId === "results") {
        const match = context.index.matchRefs.get(action.id);
        if (match) {
          handlers.handleSearchResultClick(
            match.filePath,
            match.line,
            match.ranges[0]?.[0],
            match.ranges[0]?.[1],
          );
        }
      }
      return;
    case "expand":
      if (action.blockId === "files") {
        handlers.handleExpandedChange(action.expanded);
      } else if (action.blockId === "results") {
        const expanded = new Set(action.expanded);
        const collapsed = new Set<string>();
        for (const file of context.search.results?.files ?? []) {
          if (!expanded.has(`file:${file.filePath}`)) collapsed.add(file.filePath);
        }
        handlers.setCollapsedFiles(collapsed);
      }
      return;
    case "loadChildren":
      if (action.blockId === "files") handlers.loadChildren(action.id);
      return;
    case "drop":
      if (action.blockId === "files") handlers.handleTreeDrop(action.targetId, action.ids);
      return;
    case "rename":
      if (action.blockId === "files") handlers.handleRename(action.id, action.name);
      return;
    case "create":
      if (action.blockId === "files") handlers.handleCreate(action.name);
      return;
    case "editCancel":
      handlers.handleInlineCancel();
      return;
    case "contextMenu":
      if (action.blockId === "files") {
        if (action.id === null) {
          context.presentMenu(action.token, handlers.buildEmptyMenuItems());
        } else {
          const node = findNodeById(context.data, action.id);
          context.presentMenu(action.token, node ? handlers.buildNodeMenuItems(node) : handlers.buildEmptyMenuItems());
        }
      }
      return;
    case "fieldInput":
      if (action.blockId !== "search") return;
      if (action.fieldId === "query") handlers.changeQuery(action.value);
      else if (action.fieldId === "replace") handlers.setReplaceText(action.value);
      else if (action.fieldId === "include") handlers.changeIncludePattern(action.value);
      else if (action.fieldId === "exclude") handlers.changeExcludePattern(action.value);
      return;
    case "fieldSubmit":
      if (action.blockId === "search" && action.fieldId === "query") handlers.submitQuery();
      return;
    case "fieldButton":
      if (action.blockId !== "search") return;
      if (action.fieldId === "query" && action.id === "matchCase") handlers.toggleCaseSensitive();
      else if (action.fieldId === "query" && action.id === "wholeWord") handlers.toggleWholeWord();
      else if (action.fieldId === "replace" && action.id === "replaceAll") handlers.handleReplaceAll();
      return;
    case "itemAction":
      if (action.blockId === "results" && action.actionId === "replaceInFile") {
        const filePath = context.index.filePaths.get(action.id);
        if (filePath) handlers.handleReplaceInFile(filePath);
      }
      return;
    default:
      return;
  }
}
