// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

const mocks = vi.hoisted(() => ({
  searchContent: vi.fn(),
  readFileContent: vi.fn(),
  writeFileContent: vi.fn(),
}));

vi.mock("./tauriFsSource.js", () => ({
  searchContent: mocks.searchContent,
  readFileContent: mocks.readFileContent,
  writeFileContent: mocks.writeFileContent,
}));

import { useCodeSearch } from "./useCodeSearch.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function renderHook<T>(useHook: () => T) {
  let current!: T;
  function Harness() {
    current = useHook();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => {
    root.render(createElement(Harness));
  });
  return {
    get current() { return current; },
    unmount: () => act(() => root.unmount()),
  };
}

describe("useCodeSearch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.searchContent.mockReset();
    mocks.searchContent.mockResolvedValue({ files: [], totalMatches: 0 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("searches with the same options as the in-page search after the query debounce", async () => {
    const hook = renderHook(() => useCodeSearch({
      folderPath: "/root",
      extensions: [".ts"],
      exclude: ["node_modules"],
    }));
    act(() => {
      hook.current.changeQuery("foo");
    });
    expect(hook.current.query).toBe("foo");
    expect(mocks.searchContent).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });
    expect(mocks.searchContent).toHaveBeenCalledTimes(1);
    expect(mocks.searchContent).toHaveBeenCalledWith({
      folderPath: "/root",
      basePath: "/root",
      query: "foo",
      caseSensitive: false,
      wholeWord: false,
      extensions: [".ts"],
      exclude: ["node_modules"],
    });
    hook.unmount();
  });

  it("submits immediately on Enter and uses changed replace/case/word/include/exclude state", async () => {
    const hook = renderHook(() => useCodeSearch({
      folderPath: "/root",
      extensions: [".ts"],
      exclude: ["node_modules"],
    }));
    act(() => {
      hook.current.setShowReplace(true);
      hook.current.setShowFilters(true);
      hook.current.setReplaceText("bar");
      hook.current.changeIncludePattern("*.ts, *.tsx");
      hook.current.changeExcludePattern("dist");
      hook.current.toggleCaseSensitive();
      hook.current.toggleWholeWord();
      hook.current.changeQuery("foo");
    });
    act(() => {
      hook.current.submitQuery();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mocks.searchContent).toHaveBeenCalledWith({
      folderPath: "/root",
      basePath: "/root",
      query: "foo",
      caseSensitive: true,
      wholeWord: true,
      extensions: [".ts", ".tsx"],
      exclude: ["node_modules", "dist"],
    });
    // Enter cancelled the pending debounced search.
    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });
    expect(mocks.searchContent).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("keeps replace, collapse and flat row behavior in the hook", async () => {
    mocks.searchContent.mockResolvedValue({
      files: [{
        filePath: "/root/a.ts",
        fileName: "a.ts",
        matches: [{ line: 2, content: "foo", ranges: [[0, 3]] }],
      }],
      totalMatches: 1,
    });
    const hook = renderHook(() => useCodeSearch({ folderPath: "/root" }));
    act(() => {
      hook.current.setQuery("foo");
    });
    await act(async () => {
      hook.current.submitQuery();
      await Promise.resolve();
    });
    expect(hook.current.results?.totalMatches).toBe(1);
    expect(hook.current.flatRows.map((row) => row.type)).toEqual(["header", "match"]);
    act(() => {
      hook.current.toggleFileCollapsed("/root/a.ts");
    });
    expect(hook.current.collapsedFiles.has("/root/a.ts")).toBe(true);
    expect(hook.current.flatRows.map((row) => row.type)).toEqual(["header"]);
    hook.unmount();
  });
});
