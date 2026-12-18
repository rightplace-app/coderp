import { describe, expect, it, vi } from "vitest";
import type { FileNode } from "@rightplace/file-navigator";
import type { ContextMenuItem } from "@rightplace/ui";
import {
  buildCodeHostSidebarModel,
  buildCodeSidebarModel,
  codeSidebarFeaturesSupported,
  dispatchCodeSidebarAction,
  folderErrorText,
  type BuildCodeSidebarModelInput,
  type CodeSidebarHandlers,
  type CodeSidebarIndex,
  type CodeSidebarSearchState,
} from "./code-host-sidebar.js";

const tree: FileNode[] = [
  {
    id: "/root/src", name: "src", type: "folder", children: [
      { id: "/root/src/a.ts", name: "a.ts", type: "file" },
      { id: "/root/src/empty", name: "empty", type: "folder", children: [] },
    ],
  },
  { id: "/root/unloaded", name: "unloaded", type: "folder" },
];

function searchState(overrides: Partial<CodeSidebarSearchState> = {}): CodeSidebarSearchState {
  return {
    query: "",
    replaceText: "",
    caseSensitive: false,
    wholeWord: false,
    showReplace: false,
    showFilters: false,
    includePattern: "",
    excludePattern: "",
    results: null,
    searching: false,
    replacing: false,
    collapsedFiles: new Set<string>(),
    ...overrides,
  };
}

function baseInput(overrides: Partial<BuildCodeSidebarModelInput> = {}): BuildCodeSidebarModelInput {
  return {
    sidebarMode: "nav",
    folderPath: "/root",
    data: tree,
    rootsLoading: false,
    selectedFile: ["/root/src/a.ts"],
    expandedFolders: ["/root/src"],
    loadingIds: new Set<string>(),
    inlineInput: null,
    isDirty: false,
    fileSave: null,
    search: searchState(),
    ...overrides,
  };
}

const results = {
  files: [
    {
      filePath: "/root/src/a.ts",
      fileName: "a.ts",
      matches: [
        { line: 3, content: "const foo = 1;", ranges: [[6, 9] as [number, number]] },
        { line: 7, content: "foo();", ranges: [[0, 3] as [number, number]] },
      ],
    },
    {
      filePath: "/root/src/b.ts",
      fileName: "b.ts",
      matches: [{ line: 1, content: "bar(foo);", ranges: [[4, 7] as [number, number]] }],
    },
  ],
  totalMatches: 3,
};

describe("buildCodeSidebarModel", () => {
  it("builds the nav mode toolbar and folder tree", () => {
    const model = buildCodeSidebarModel(baseInput({
      isDirty: true,
      fileSave: { path: "/root/src/a.ts", phase: "pending" },
      loadingIds: new Set(["/root"]),
    }));
    expect(model?.toolbar).toEqual({
      items: [
        { type: "segmented", id: "mode", label: "Sidebar", value: "nav", options: [
          { id: "nav", label: "File explorer", icon: "FolderTree" },
          { id: "search", label: "Search files", icon: "Search" },
        ] },
        { type: "separator" },
        { type: "button", id: "save", icon: "Save", label: "Save (⌘S)", disabled: true },
        { type: "button", id: "refresh", icon: "RefreshCw", label: "Refresh", disabled: true },
      ],
    });
    expect(model?.body).toEqual([{
      type: "tree",
      id: "files",
      items: [
        {
          id: "/root/src", label: "src", kind: "group", children: [
            { id: "/root/src/a.ts", label: "a.ts", kind: "leaf" },
            { id: "/root/src/empty", label: "empty", kind: "group", children: [] },
          ],
        },
        { id: "/root/unloaded", label: "unloaded", kind: "group" },
      ],
      selected: ["/root/src/a.ts"],
      expanded: ["/root/src"],
      loading: ["/root"],
      multiSelect: true,
      draggable: false,
      flyout: true,
    }]);
    expect(model?.editing).toBeUndefined();
  });

  it("omits Save when not dirty, shows loading notice and edits", () => {
    const clean = buildCodeSidebarModel(baseInput());
    expect((clean?.toolbar?.items ?? []).some((item) => item.type === "button" && item.id === "save")).toBe(false);

    const loading = buildCodeSidebarModel(baseInput({ data: [], rootsLoading: true }));
    expect(loading?.notice).toEqual({ text: "Loading…" });
    expect(loading?.body).toEqual([]);

    const refused = buildCodeSidebarModel(baseInput({ data: [], rootsError: folderErrorText(new Error("Not available here.")) }));
    expect(refused?.notice).toEqual({ text: "Could not open this folder. Not available here." });
    expect(refused?.body).toEqual([]);
    expect(folderErrorText(undefined)).toBe("Could not open this folder.");
    // A listing that came back is shown even when an older error is still recorded.
    expect(buildCodeSidebarModel(baseInput({ rootsError: "Could not open this folder." }))?.notice).toBeUndefined();

    const rename = buildCodeSidebarModel(baseInput({
      inlineInput: { parentPath: "/root/src", type: "rename", originalPath: "/root/src/a.ts", originalName: "a.ts" },
    }));
    expect(rename?.editing).toEqual({ blockId: "files", kind: "rename", id: "/root/src/a.ts" });

    const createRoot = buildCodeSidebarModel(baseInput({
      inlineInput: { parentPath: "/root", type: "file" },
    }));
    expect(createRoot?.editing).toEqual({ blockId: "files", kind: "create", parentId: "", itemKind: "leaf" });
    const createFolder = buildCodeSidebarModel(baseInput({
      inlineInput: { parentPath: "/root/src", type: "folder" },
    }));
    expect(createFolder?.editing).toEqual({ blockId: "files", kind: "create", parentId: "/root/src", itemKind: "group" });
  });

  it("builds search fields with toggles and replace/filter fields", () => {
    const input = baseInput({
      sidebarMode: "search",
      search: searchState({
        query: "foo",
        replaceText: "bar",
        caseSensitive: true,
        wholeWord: true,
        showReplace: true,
        showFilters: true,
        includePattern: "*.ts",
        excludePattern: "dist",
        results,
      }),
    });
    const model = buildCodeSidebarModel(input);
    expect(model?.toolbar?.items).toEqual([
      { type: "segmented", id: "mode", label: "Sidebar", value: "search", options: [
        { id: "nav", label: "File explorer", icon: "FolderTree" },
        { id: "search", label: "Search files", icon: "Search" },
      ] },
      { type: "separator" },
      { type: "button", id: "toggleReplace", icon: "Replace", label: "Hide replace", pressed: true },
      { type: "button", id: "toggleFilters", icon: "Filter", label: "Hide filters", pressed: true },
    ]);
    expect(model?.body[0]).toEqual({
      type: "fields",
      id: "search",
      fields: [
        {
          id: "query", placeholder: "Search", value: "foo", clearable: true,
          buttons: [
            { id: "matchCase", icon: "CaseSensitive", label: "Match Case", pressed: true },
            { id: "wholeWord", icon: "ALargeSmall", label: "Match Whole Word", pressed: true },
          ],
        },
        {
          id: "replace", placeholder: "Replace", value: "bar",
          buttons: [{ id: "replaceAll", icon: "ReplaceAll", label: "Replace All", disabled: false }],
        },
        { id: "include", placeholder: "files to include  e.g. *.ts, *.tsx", value: "*.ts" },
        { id: "exclude", placeholder: "files to exclude  e.g. node_modules, dist", value: "dist" },
      ],
    });
    expect(model?.notice).toEqual({ text: "3 results in 2 files" });

    const hidden = buildCodeSidebarModel(baseInput({ sidebarMode: "search", search: searchState({ query: "x", results: null }) }));
    expect(hidden?.body[0]).toEqual({
      type: "fields",
      id: "search",
      fields: [{
        id: "query", placeholder: "Search", value: "x", clearable: true,
        buttons: [
          { id: "matchCase", icon: "CaseSensitive", label: "Match Case", pressed: false },
          { id: "wholeWord", icon: "ALargeSmall", label: "Match Whole Word", pressed: false },
        ],
      }],
    });
    expect((hidden?.toolbar?.items ?? []).slice(2)).toEqual([
      { type: "button", id: "toggleReplace", icon: "Replace", label: "Show replace", pressed: false },
      { type: "button", id: "toggleFilters", icon: "Filter", label: "Show filters", pressed: false },
    ]);
  });

  it("maps result files/matches with highlights, line numbers, actions, expansion and the match index", () => {
    const index: CodeSidebarIndex = { matchRefs: new Map(), filePaths: new Map() };
    const model = buildCodeSidebarModel(baseInput({
      sidebarMode: "search",
      search: searchState({
        query: "foo",
        showReplace: true,
        results,
        collapsedFiles: new Set(["/root/src/b.ts"]),
      }),
    }), index);
    expect(model?.body[1]).toEqual({
      type: "tree",
      id: "results",
      expanded: ["file:/root/src/a.ts"],
      items: [
        {
          id: "file:/root/src/a.ts",
          label: "a.ts",
          kind: "group",
          icon: "FileText",
          trailing: "2",
          actions: [{ id: "replaceInFile", icon: "Replace", label: "Replace all in this file" }],
          children: [
            {
              id: "match:/root/src/a.ts:0",
              label: "const foo = 1;",
              highlights: { label: [[6, 9]] },
              icon: "Dot",
              iconTone: "muted",
              trailing: "3",
            },
            {
              id: "match:/root/src/a.ts:1",
              label: "foo();",
              highlights: { label: [[0, 3]] },
              icon: "Dot",
              iconTone: "muted",
              trailing: "7",
            },
          ],
        },
        {
          id: "file:/root/src/b.ts",
          label: "b.ts",
          kind: "group",
          icon: "FileText",
          trailing: "1",
          actions: [{ id: "replaceInFile", icon: "Replace", label: "Replace all in this file" }],
          children: [
            {
              id: "match:/root/src/b.ts:0",
              label: "bar(foo);",
              highlights: { label: [[4, 7]] },
              icon: "Dot",
              iconTone: "muted",
              trailing: "1",
            },
          ],
        },
      ],
    });
    expect(index.matchRefs.get("match:/root/src/a.ts:1")).toEqual({
      filePath: "/root/src/a.ts", line: 7, ranges: [[0, 3]],
    });
    expect(index.filePaths.get("file:/root/src/b.ts")).toBe("/root/src/b.ts");

    const noActions = buildCodeSidebarModel(baseInput({
      sidebarMode: "search",
      search: searchState({ query: "foo", results }),
    }));
    expect((noActions?.body[1] as { items: { actions?: unknown }[] }).items[0].actions).toBeUndefined();
    expect(noActions?.notice).toEqual({ text: "3 results in 2 files" });
  });

  it("shows searching and no-results notices", () => {
    expect(buildCodeSidebarModel(baseInput({
      sidebarMode: "search", search: searchState({ searching: true, results }),
    }))?.notice).toEqual({ text: "Searching..." });
    expect(buildCodeSidebarModel(baseInput({
      sidebarMode: "search", search: searchState({ results: { files: [], totalMatches: 0 } }),
    }))?.notice).toEqual({ text: "No results found" });
    expect(buildCodeSidebarModel(baseInput({
      sidebarMode: "search", search: searchState({ results: null }),
    }))?.notice).toBeUndefined();
  });

  it("caps result match leaves at 2000 and notes the cut", () => {
    const matches = Array.from({ length: 2005 }, (_, i) => ({
      line: i + 1,
      content: "foo",
      ranges: [[0, 3]] as [number, number][],
    }));
    const big = { files: [{ filePath: "/root/a.ts", fileName: "a.ts", matches }], totalMatches: 2005 };
    const index: CodeSidebarIndex = { matchRefs: new Map(), filePaths: new Map() };
    const model = buildCodeSidebarModel(baseInput({
      sidebarMode: "search",
      search: searchState({ query: "foo", results: big }),
    }), index);
    const block = model?.body[1] as { items: { children: unknown[] }[] };
    expect(block.items[0].children).toHaveLength(2000);
    expect(index.matchRefs.size).toBe(2000);
    expect(model?.notice).toEqual({ text: "2005 results in 1 file (first 2000 shown)" });
  });
});

describe("buildCodeHostSidebarModel feature gate", () => {
  it("returns null without the sidebar feature marker", () => {
    expect(codeSidebarFeaturesSupported(undefined)).toBe(false);
    expect(codeSidebarFeaturesSupported(["iconImage", "dot"])).toBe(false);
    expect(buildCodeHostSidebarModel(baseInput(), undefined)).toBeNull();
    expect(buildCodeHostSidebarModel(baseInput(), { sidebarFeatures: ["iconImage", "dot", "highlights"] })).toBeNull();
    const index: CodeSidebarIndex = {
      matchRefs: new Map([["x", { filePath: "f", line: 1, ranges: [] }]]),
      filePaths: new Map([["y", "f"]]),
    };
    expect(buildCodeHostSidebarModel(baseInput(), { sidebarFeatures: undefined }, index)).toBeNull();
    expect(index.matchRefs.size).toBe(0);
    expect(index.filePaths.size).toBe(0);
    expect(buildCodeHostSidebarModel(baseInput(), {
      sidebarFeatures: ["fields", "highlights", "itemActions"],
    })).not.toBeNull();
  });
});

function fakeContext() {
  const menuItems: ContextMenuItem[] = [{ label: "Rename", onAction: () => {} }];
  const index: CodeSidebarIndex = {
    matchRefs: new Map([["match:/root/src/a.ts:0", { filePath: "/root/src/a.ts", line: 3, ranges: [[6, 9]] }]]),
    filePaths: new Map([["file:/root/src/a.ts", "/root/src/a.ts"]]),
  };
  const handlers: CodeSidebarHandlers = {
    setSidebarMode: vi.fn(),
    handleSave: vi.fn(),
    handleRefresh: vi.fn(),
    toggleReplace: vi.fn(),
    toggleFilters: vi.fn(),
    changeQuery: vi.fn(),
    submitQuery: vi.fn(),
    setReplaceText: vi.fn(),
    changeIncludePattern: vi.fn(),
    changeExcludePattern: vi.fn(),
    toggleCaseSensitive: vi.fn(),
    toggleWholeWord: vi.fn(),
    handleReplaceAll: vi.fn(),
    handleSearchResultClick: vi.fn(),
    setCollapsedFiles: vi.fn(),
    handleReplaceInFile: vi.fn(),
    handleFileSelect: vi.fn(),
    handleExpandedChange: vi.fn(),
    loadChildren: vi.fn(),
    handleTreeDrop: vi.fn(),
    handleRename: vi.fn(),
    handleCreate: vi.fn(),
    handleInlineCancel: vi.fn(),
    buildNodeMenuItems: vi.fn(() => menuItems),
    buildEmptyMenuItems: vi.fn(() => [{ label: "New File", onAction: () => {} }]),
  };
  const presentMenu = vi.fn();
  const context = {
    data: tree,
    search: searchState({ results }),
    index,
    handlers,
    presentMenu,
  };
  return { context, handlers, presentMenu, index, menuItems };
}

describe("dispatchCodeSidebarAction", () => {
  it("handles toolbar and mode actions", () => {
    const { handlers, context } = fakeContext();
    dispatchCodeSidebarAction({ type: "toolbar", id: "mode", value: "search" }, context);
    expect(handlers.setSidebarMode).toHaveBeenCalledWith("search");
    dispatchCodeSidebarAction({ type: "toolbar", id: "save" }, context);
    dispatchCodeSidebarAction({ type: "toolbar", id: "refresh" }, context);
    dispatchCodeSidebarAction({ type: "toolbar", id: "toggleReplace" }, context);
    dispatchCodeSidebarAction({ type: "toolbar", id: "toggleFilters" }, context);
    expect(handlers.handleSave).toHaveBeenCalledOnce();
    expect(handlers.handleRefresh).toHaveBeenCalledOnce();
    expect(handlers.toggleReplace).toHaveBeenCalledOnce();
    expect(handlers.toggleFilters).toHaveBeenCalledOnce();
  });

  it("routes tree actions and menus", () => {
    const { handlers, context, presentMenu, menuItems } = fakeContext();
    dispatchCodeSidebarAction({ type: "select", blockId: "files", id: "/root/src/a.ts", ids: ["/root/src/a.ts"], modified: true }, context);
    expect(handlers.handleFileSelect).toHaveBeenCalledWith(["/root/src/a.ts"], tree[0].children![0], true);
    dispatchCodeSidebarAction({ type: "expand", blockId: "files", expanded: ["/root/src"] }, context);
    expect(handlers.handleExpandedChange).toHaveBeenCalledWith(["/root/src"]);
    dispatchCodeSidebarAction({ type: "loadChildren", blockId: "files", id: "/root/src" }, context);
    expect(handlers.loadChildren).toHaveBeenCalledWith("/root/src");
    dispatchCodeSidebarAction({ type: "drop", blockId: "files", targetId: "/root/src", ids: ["/root/src/a.ts"] }, context);
    expect(handlers.handleTreeDrop).toHaveBeenCalledWith("/root/src", ["/root/src/a.ts"]);
    dispatchCodeSidebarAction({ type: "rename", blockId: "files", id: "/root/src/a.ts", name: "b.ts" }, context);
    expect(handlers.handleRename).toHaveBeenCalledWith("/root/src/a.ts", "b.ts");
    dispatchCodeSidebarAction({ type: "create", blockId: "files", parentId: "/root/src", itemKind: "leaf", name: "b.ts" }, context);
    expect(handlers.handleCreate).toHaveBeenCalledWith("b.ts");
    dispatchCodeSidebarAction({ type: "editCancel" }, context);
    expect(handlers.handleInlineCancel).toHaveBeenCalledOnce();
    dispatchCodeSidebarAction({ type: "contextMenu", token: "t1", blockId: "files", id: "/root/src", ids: ["/root/src"] }, context);
    expect(handlers.buildNodeMenuItems).toHaveBeenCalledWith(tree[0]);
    expect(presentMenu).toHaveBeenCalledWith("t1", menuItems);
    dispatchCodeSidebarAction({ type: "contextMenu", token: "t2", blockId: "files", id: null, ids: [] }, context);
    expect(handlers.buildEmptyMenuItems).toHaveBeenCalledOnce();
    expect(presentMenu).toHaveBeenLastCalledWith("t2", [{ label: "New File", onAction: expect.any(Function) }]);
  });

  it("routes search field actions and toggles", () => {
    const { handlers, context } = fakeContext();
    dispatchCodeSidebarAction({ type: "fieldInput", blockId: "search", fieldId: "query", value: "foo" }, context);
    expect(handlers.changeQuery).toHaveBeenCalledWith("foo");
    dispatchCodeSidebarAction({ type: "fieldInput", blockId: "search", fieldId: "replace", value: "bar" }, context);
    expect(handlers.setReplaceText).toHaveBeenCalledWith("bar");
    dispatchCodeSidebarAction({ type: "fieldInput", blockId: "search", fieldId: "include", value: "*.ts" }, context);
    expect(handlers.changeIncludePattern).toHaveBeenCalledWith("*.ts");
    dispatchCodeSidebarAction({ type: "fieldInput", blockId: "search", fieldId: "exclude", value: "dist" }, context);
    expect(handlers.changeExcludePattern).toHaveBeenCalledWith("dist");
    dispatchCodeSidebarAction({ type: "fieldSubmit", blockId: "search", fieldId: "query", value: "foo" }, context);
    expect(handlers.submitQuery).toHaveBeenCalledOnce();
    dispatchCodeSidebarAction({ type: "fieldButton", blockId: "search", fieldId: "query", id: "matchCase" }, context);
    expect(handlers.toggleCaseSensitive).toHaveBeenCalledOnce();
    dispatchCodeSidebarAction({ type: "fieldButton", blockId: "search", fieldId: "query", id: "wholeWord" }, context);
    expect(handlers.toggleWholeWord).toHaveBeenCalledOnce();
    dispatchCodeSidebarAction({ type: "fieldButton", blockId: "search", fieldId: "replace", id: "replaceAll" }, context);
    expect(handlers.handleReplaceAll).toHaveBeenCalledOnce();
    dispatchCodeSidebarAction({ type: "fieldSubmit", blockId: "search", fieldId: "replace", value: "x" }, context);
    expect(handlers.submitQuery).toHaveBeenCalledOnce();
  });

  it("routes search results with the match/file maps and computes collapsed files", () => {
    const { handlers, context } = fakeContext();
    dispatchCodeSidebarAction({ type: "select", blockId: "results", id: "match:/root/src/a.ts:0", ids: [], modified: false }, context);
    expect(handlers.handleSearchResultClick).toHaveBeenCalledWith("/root/src/a.ts", 3, 6, 9);
    dispatchCodeSidebarAction({ type: "select", blockId: "results", id: "file:/root/src/a.ts", ids: ["file:/root/src/a.ts"], modified: false }, context);
    expect(handlers.handleSearchResultClick).toHaveBeenCalledTimes(1);
    dispatchCodeSidebarAction({ type: "expand", blockId: "results", expanded: ["file:/root/src/a.ts"] }, context);
    expect(handlers.setCollapsedFiles).toHaveBeenLastCalledWith(new Set(["/root/src/b.ts"]));
    dispatchCodeSidebarAction({ type: "expand", blockId: "results", expanded: [] }, context);
    expect(handlers.setCollapsedFiles).toHaveBeenLastCalledWith(new Set(["/root/src/a.ts", "/root/src/b.ts"]));
    dispatchCodeSidebarAction({ type: "itemAction", blockId: "results", id: "file:/root/src/a.ts", actionId: "replaceInFile" }, context);
    expect(handlers.handleReplaceInFile).toHaveBeenCalledWith("/root/src/a.ts");
  });
});

describe("buildCodeSidebarModel density", () => {
  it("requests compact row height for the host sidebar", () => {
    expect(buildCodeSidebarModel(baseInput())?.density).toBe("compact");
  });
});
