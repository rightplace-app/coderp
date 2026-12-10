import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { readFileContent, writeFileContent, searchContent } from "../compat/tauriFsSource.js";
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

// ── Types ──────────────────────────────────────────────────────────

interface SearchMatchLine {
  line: number;
  content: string;
  ranges: [number, number][];
}

interface FileSearchResult {
  filePath: string;
  fileName: string;
  matches: SearchMatchLine[];
}

interface SearchResultData {
  files: FileSearchResult[];
  totalMatches: number;
}

type ResultRow =
  | { type: "header"; file: FileSearchResult }
  | { type: "match"; file: FileSearchResult; match: SearchMatchLine };

// ── Helpers ────────────────────────────────────────────────────────

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseIncludePatterns(
  input: string,
  defaultExtensions?: string[],
): string[] {
  if (!input.trim()) return defaultExtensions ?? [];
  const parts = input
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const exts: string[] = [];
  for (const part of parts) {
    if (part.startsWith("*.")) exts.push("." + part.slice(2));
    else if (part.startsWith(".")) exts.push(part);
  }
  return exts.length > 0 ? exts : defaultExtensions ?? [];
}

function parseExcludePatterns(
  input: string,
  defaultExclude?: string[],
): string[] {
  const base = [...(defaultExclude ?? [])];
  if (!input.trim()) return base;
  const parts = input
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return [...base, ...parts];
}

const ROW_HEIGHT_HEADER = 28;
const ROW_HEIGHT_MATCH = 24;

// ── Component ──────────────────────────────────────────────────────

interface SidebarSearchProps {
  folderPath: string;
  extensions?: string[];
  exclude?: string[];
  onResultClick: (
    filePath: string,
    lineNumber?: number,
    column?: number,
    endColumn?: number,
  ) => void;
}

export function SidebarSearch({
  folderPath,
  extensions,
  exclude,
  onResultClick,
}: SidebarSearchProps) {
  const [query, setQuery] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [showReplace, setShowReplace] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [includePattern, setIncludePattern] = useState("");
  const [excludePattern, setExcludePattern] = useState("");
  const [results, setResults] = useState<SearchResultData | null>(null);
  const [searching, setSearching] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(new Set());

  const inputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const scrollParentRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchIdRef = useRef(0);

  // Focus input on mount
  useEffect(() => {
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  // ── Search logic ─────────────────────────────────────────────────

  const doSearch = useCallback(
    async (
      q: string,
      cs: boolean,
      ww: boolean,
      inc: string,
      exc: string,
    ) => {
      if (!q.trim()) {
        setResults(null);
        setSearching(false);
        return;
      }

      const id = ++searchIdRef.current;
      setSearching(true);

      try {
        const data = await searchContent<SearchResultData>({
          folderPath,
          basePath: folderPath,
          query: q,
          caseSensitive: cs,
          wholeWord: ww,
          extensions: parseIncludePatterns(inc, extensions),
          exclude: parseExcludePatterns(exc, exclude),
        });
        if (id === searchIdRef.current) {
          setResults(data);
          setCollapsedFiles(new Set());
        }
      } catch (e) {
        console.error("Search failed:", e);
        if (id === searchIdRef.current) {
          setResults({ files: [], totalMatches: 0 });
        }
      } finally {
        if (id === searchIdRef.current) {
          setSearching(false);
        }
      }
    },
    [folderPath, extensions, exclude],
  );

  const scheduleSearch = useCallback(
    (q: string, cs: boolean, ww: boolean, inc: string, exc: string) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(
        () => doSearch(q, cs, ww, inc, exc),
        300,
      );
    },
    [doSearch],
  );

  // ── Input handlers ───────────────────────────────────────────────

  const handleQueryChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const q = e.target.value;
      setQuery(q);
      scheduleSearch(q, caseSensitive, wholeWord, includePattern, excludePattern);
    },
    [caseSensitive, wholeWord, includePattern, excludePattern, scheduleSearch],
  );

  const handleClear = useCallback(() => {
    setQuery("");
    setResults(null);
    inputRef.current?.focus();
  }, []);

  const toggleCaseSensitive = useCallback(() => {
    const next = !caseSensitive;
    setCaseSensitive(next);
    scheduleSearch(query, next, wholeWord, includePattern, excludePattern);
  }, [caseSensitive, query, wholeWord, includePattern, excludePattern, scheduleSearch]);

  const toggleWholeWord = useCallback(() => {
    const next = !wholeWord;
    setWholeWord(next);
    scheduleSearch(query, caseSensitive, next, includePattern, excludePattern);
  }, [wholeWord, query, caseSensitive, includePattern, excludePattern, scheduleSearch]);

  const handleIncludeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value;
      setIncludePattern(v);
      scheduleSearch(query, caseSensitive, wholeWord, v, excludePattern);
    },
    [query, caseSensitive, wholeWord, excludePattern, scheduleSearch],
  );

  const handleExcludeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value;
      setExcludePattern(v);
      scheduleSearch(query, caseSensitive, wholeWord, includePattern, v);
    },
    [query, caseSensitive, wholeWord, includePattern, scheduleSearch],
  );

  const handleSearchKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (debounceRef.current) clearTimeout(debounceRef.current);
        doSearch(query, caseSensitive, wholeWord, includePattern, excludePattern);
      }
    },
    [query, caseSensitive, wholeWord, includePattern, excludePattern, doSearch],
  );

  // ── Replace logic ───────────────────────────────────────────────

  const buildReplaceRegex = useCallback(
    (q: string) => {
      let pattern = escapeRegExp(q);
      if (wholeWord) pattern = `\\b${pattern}\\b`;
      return new RegExp(pattern, caseSensitive ? "g" : "gi");
    },
    [caseSensitive, wholeWord],
  );

  const handleReplaceInFile = useCallback(
    async (filePath: string) => {
      if (!query.trim()) return;
      setReplacing(true);
      try {
        const content = await readFileContent(filePath, folderPath);
        const re = buildReplaceRegex(query);
        const newContent = content.replace(re, replaceText);
        if (newContent !== content) {
          await writeFileContent(filePath, folderPath, newContent);
        }
      } catch (e) {
        console.error("Replace in file failed:", e);
      } finally {
        setReplacing(false);
      }
      // Re-search to update results
      try {
        await doSearch(query, caseSensitive, wholeWord, includePattern, excludePattern);
      } catch { /* already handled inside doSearch */ }
    },
    [query, replaceText, folderPath, caseSensitive, wholeWord, includePattern, excludePattern, buildReplaceRegex, doSearch],
  );

  const handleReplaceAll = useCallback(async () => {
    if (!query.trim() || !results?.files.length) return;
    setReplacing(true);
    try {
      const re = buildReplaceRegex(query);
      for (const file of results.files) {
        try {
          const content = await readFileContent(file.filePath, folderPath);
          const newContent = content.replace(re, replaceText);
          if (newContent !== content) {
            await writeFileContent(file.filePath, folderPath, newContent);
          }
        } catch (e) {
          console.error(`Replace failed for ${file.filePath}:`, e);
        }
      }
    } catch (e) {
      console.error("Replace all failed:", e);
    } finally {
      setReplacing(false);
    }
    // Re-search to update results
    try {
      await doSearch(query, caseSensitive, wholeWord, includePattern, excludePattern);
    } catch { /* already handled inside doSearch */ }
  }, [query, replaceText, results, folderPath, caseSensitive, wholeWord, includePattern, excludePattern, buildReplaceRegex, doSearch]);

  // ── Collapse / expand ────────────────────────────────────────────

  const toggleFileCollapsed = useCallback((filePath: string) => {
    setCollapsedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  }, []);

  // ── Virtualized flat list ────────────────────────────────────────

  const flatRows = useMemo<ResultRow[]>(() => {
    if (!results) return [];
    const rows: ResultRow[] = [];
    for (const file of results.files) {
      rows.push({ type: "header", file });
      if (!collapsedFiles.has(file.filePath)) {
        for (const match of file.matches) {
          rows.push({ type: "match", file, match });
        }
      }
    }
    return rows;
  }, [results, collapsedFiles]);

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
                  value={replaceText}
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
