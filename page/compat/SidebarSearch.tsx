import { useEffect } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Search,
  X,
  CaseSensitive,
  ALargeSmall,
  ChevronRight,
  ChevronDown,
  FileText,
  Replace,
  ReplaceAll,
  Filter,
} from "lucide-react";
import type { FileSearchResult, SearchMatchLine, useCodeSearch } from "./useCodeSearch.js";

const ROW_HEIGHT_HEADER = 28;
const ROW_HEIGHT_MATCH = 24;

// ── Component ──────────────────────────────────────────────────────

interface SidebarSearchProps {
  search: ReturnType<typeof useCodeSearch>;
  onResultClick: (
    filePath: string,
    lineNumber?: number,
    column?: number,
    endColumn?: number,
  ) => void;
}

export function SidebarSearch({
  search,
  onResultClick,
}: SidebarSearchProps) {
  const {
    query,
    setReplaceText,
    caseSensitive,
    wholeWord,
    showReplace,
    setShowReplace,
    showFilters,
    setShowFilters,
    includePattern,
    excludePattern,
    results,
    searching,
    replacing,
    collapsedFiles,
    inputRef,
    replaceInputRef,
    scrollParentRef,
    handleQueryChange,
    handleClear,
    toggleCaseSensitive,
    toggleWholeWord,
    handleIncludeChange,
    handleExcludeChange,
    handleSearchKeyDown,
    handleReplaceInFile,
    handleReplaceAll,
    toggleFileCollapsed,
    flatRows,
  } = search;

  // Focus input on mount
  useEffect(() => {
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [inputRef]);

  // ── Virtualized flat list ────────────────────────────────────────

  const virtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: (i) =>
      flatRows[i].type === "header" ? ROW_HEIGHT_HEADER : ROW_HEIGHT_MATCH,
    overscan: 20,
  });

  const fileCount = results?.files.length ?? 0;
  const matchCount = results?.totalMatches ?? 0;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Search controls */}
      <div className="shrink-0 px-2 pt-2 pb-1.5 flex flex-col gap-1">
        {/* Search row */}
        <div className="flex items-start gap-1">
          {/* Replace accordion toggle */}
          <button
            onClick={() => setShowReplace((p) => !p)}
            className="flex items-center justify-center w-4 h-7 shrink-0 opacity-70 hover:opacity-100"
            title={showReplace ? "Hide replace" : "Show replace"}
          >
            <ChevronRight
              size={12}
              className={`transition-transform ${showReplace ? "rotate-90" : ""}`}
            />
          </button>

          <div className="flex-1 min-w-0 flex flex-col gap-1">
            {/* Search input */}
            <div className="relative flex items-center">
              <Search className="absolute left-2 size-3.5 text-muted-foreground pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={handleQueryChange}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search"
                spellCheck={false}
                className="h-7 w-full rounded-md border border-foreground/[0.06] bg-muted/30 pl-7 pr-[4.5rem] placeholder:text-muted-foreground/70 focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <div className="absolute right-1 flex items-center gap-0.5">
                <button
                  onClick={toggleCaseSensitive}
                  title="Match Case"
                  className={`flex items-center justify-center w-5 h-5 rounded-sm ${
                    caseSensitive
                      ? "bg-foreground/10 text-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-foreground/5"
                  }`}
                >
                  <CaseSensitive size={14} />
                </button>
                <button
                  onClick={toggleWholeWord}
                  title="Match Whole Word"
                  className={`flex items-center justify-center w-5 h-5 rounded-sm ${
                    wholeWord
                      ? "bg-foreground/10 text-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-foreground/5"
                  }`}
                >
                  <ALargeSmall size={14} />
                </button>
                {query && (
                  <button
                    onClick={handleClear}
                    title="Clear"
                    className="flex items-center justify-center w-5 h-5 rounded-sm text-muted-foreground hover:text-foreground hover:bg-foreground/5"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>

            {/* Replace input (accordion) */}
            {showReplace && (
              <div className="relative flex items-center gap-1">
                <input
                  ref={replaceInputRef}
                  type="text"
                  value={search.replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                  placeholder="Replace"
                  spellCheck={false}
                  className="h-7 flex-1 min-w-0 rounded-md border border-foreground/[0.06] bg-muted/30 pl-2.5 pr-2 placeholder:text-muted-foreground/70 focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <button
                  onClick={handleReplaceAll}
                  disabled={!query.trim() || !results?.files.length || replacing}
                  title="Replace All"
                  className="flex items-center justify-center w-6 h-6 shrink-0 rounded-sm text-muted-foreground hover:text-foreground hover:bg-foreground/5 disabled:opacity-70 disabled:pointer-events-none"
                >
                  <ReplaceAll size={14} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Filter toggle */}
        <div className="flex items-center pl-5">
          <button
            onClick={() => setShowFilters((p) => !p)}
            title={showFilters ? "Hide filters" : "Show filters"}
            className={`flex items-center justify-center w-5 h-5 rounded-sm ${
              showFilters || includePattern || excludePattern
                ? "bg-foreground/10 text-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-foreground/5"
            }`}
          >
            <Filter size={12} />
          </button>
        </div>

        {/* Include / Exclude filters */}
        {showFilters && (
          <div className="flex flex-col gap-1 pl-5">
            <input
              type="text"
              value={includePattern}
              onChange={handleIncludeChange}
              placeholder="files to include  e.g. *.ts, *.tsx"
              spellCheck={false}
              className="h-7 w-full rounded-md border border-foreground/[0.06] bg-muted/30 px-2.5 placeholder:text-muted-foreground/70 focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <input
              type="text"
              value={excludePattern}
              onChange={handleExcludeChange}
              placeholder="files to exclude  e.g. node_modules, dist"
              spellCheck={false}
              className="h-7 w-full rounded-md border border-foreground/[0.06] bg-muted/30 px-2.5 placeholder:text-muted-foreground/70 focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
        )}
      </div>

      {/* Summary / status */}
      {results && !searching && (
        <div className="shrink-0 px-2.5 pb-1 text-muted-foreground">
          {matchCount === 0
            ? "No results found"
            : `${matchCount} result${matchCount !== 1 ? "s" : ""} in ${fileCount} file${fileCount !== 1 ? "s" : ""}`}
        </div>
      )}

      {searching && (
        <div className="shrink-0 flex items-center gap-2 px-2.5 py-1.5 text-muted-foreground">
          <svg
            className="size-3 animate-spin"
            viewBox="0 0 24 24"
            fill="none"
          >
            <circle
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="50 20"
            />
          </svg>
          Searching...
        </div>
      )}

      {/* Virtualized results */}
      <div ref={scrollParentRef} className="flex-1 min-h-0 overflow-y-auto">
        {flatRows.length > 0 ? (
          <div
            style={{
              height: virtualizer.getTotalSize(),
              position: "relative",
              width: "100%",
            }}
          >
            {virtualizer.getVirtualItems().map((vItem) => {
              const row = flatRows[vItem.index];
              return (
                <div
                  key={vItem.key}
                  data-index={vItem.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${vItem.start}px)`,
                  }}
                >
                  {row.type === "header" ? (
                    <FileHeader
                      file={row.file}
                      collapsed={collapsedFiles.has(row.file.filePath)}
                      onToggle={toggleFileCollapsed}
                      showReplace={showReplace}
                      onReplace={handleReplaceInFile}
                      replacing={replacing}
                    />
                  ) : (
                    <MatchRow
                      file={row.file}
                      match={row.match}
                      onClick={onResultClick}
                    />
                  )}
                </div>
              );
            })}
          </div>
        ) : !query && !results ? (
          <div className="px-2.5 pt-4 text-xs text-muted-foreground/50 text-center">
            Type to search file contents
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ── Sub-components ─────────────────────────────────────────────────

function FileHeader({
  file,
  collapsed,
  onToggle,
  showReplace,
  onReplace,
  replacing,
}: {
  file: FileSearchResult;
  collapsed: boolean;
  onToggle: (fp: string) => void;
  showReplace: boolean;
  onReplace: (fp: string) => void;
  replacing: boolean;
}) {
  return (
    <div className="flex items-center group">
      <button
        onClick={() => onToggle(file.filePath)}
        className="flex items-center gap-1 flex-1 min-w-0 px-1 py-0.5 hover:bg-foreground/[0.04] text-left"
      >
        {collapsed ? (
          <ChevronRight size={14} className="shrink-0 opacity-70" />
        ) : (
          <ChevronDown size={14} className="shrink-0 opacity-70" />
        )}
        <FileText size={14} className="shrink-0 text-muted-foreground" />
        <span className="truncate font-medium">{file.fileName}</span>
        <span className="ml-auto shrink-0 text-muted-foreground opacity-70 pr-1">
          {file.matches.length}
        </span>
      </button>
      {showReplace && (
        <button
          onClick={() => onReplace(file.filePath)}
          disabled={replacing}
          title="Replace all in this file"
          className="shrink-0 mr-1 flex items-center justify-center w-5 h-5 rounded-sm opacity-0 group-hover:opacity-100 hover:!opacity-100 hover:bg-foreground/5 text-muted-foreground disabled:pointer-events-none"
        >
          <Replace size={12} />
        </button>
      )}
    </div>
  );
}

function MatchRow({
  file,
  match,
  onClick,
}: {
  file: FileSearchResult;
  match: SearchMatchLine;
  onClick: (fp: string, line?: number, col?: number, endCol?: number) => void;
}) {
  const firstRange = match.ranges[0];
  const startCol = firstRange ? firstRange[0] : undefined;
  const endCol = firstRange ? firstRange[1] : undefined;
  return (
    <button
      onClick={() => onClick(file.filePath, match.line, startCol, endCol)}
      className="flex items-start gap-1.5 w-full pl-7 pr-2 py-px hover:bg-foreground/[0.04] text-left"
    >
      <span className="shrink-0 w-7 text-right text-muted-foreground/60 tabular-nums pt-px">
        {match.line}
      </span>
      <span className="flex-1 min-w-0 truncate">
        <HighlightedLine content={match.content} ranges={match.ranges} />
      </span>
    </button>
  );
}

function HighlightedLine({
  content,
  ranges,
}: {
  content: string;
  ranges: [number, number][];
}) {
  if (ranges.length === 0) return <>{content}</>;

  const parts: React.ReactNode[] = [];
  let cursor = 0;

  for (let i = 0; i < ranges.length; i++) {
    const [start, end] = ranges[i];
    if (start > cursor) {
      parts.push(
        <span key={`t${i}`} className="opacity-70">
          {content.slice(cursor, start)}
        </span>,
      );
    }
    parts.push(
      <span
        key={`m${i}`}
        className="bg-amber-500/25 text-foreground rounded-[2px]"
      >
        {content.slice(start, end)}
      </span>,
    );
    cursor = end;
  }

  if (cursor < content.length) {
    parts.push(
      <span key="tail" className="opacity-70">
        {content.slice(cursor)}
      </span>,
    );
  }

  return <>{parts}</>;
}
