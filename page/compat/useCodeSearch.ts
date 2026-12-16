// Search state and actions of Code's sidebar search, split from SidebarSearch
// so the page keeps the state while the host sidebar is shown.
import { useState, useCallback, useRef, useMemo } from "react";
import { readFileContent, writeFileContent, searchContent } from "../compat/tauriFsSource.js";

// ── Types ──────────────────────────────────────────────────────────

export interface SearchMatchLine {
  line: number;
  content: string;
  ranges: [number, number][];
}

export interface FileSearchResult {
  filePath: string;
  fileName: string;
  matches: SearchMatchLine[];
}

export interface SearchResultData {
  files: FileSearchResult[];
  totalMatches: number;
}

export type ResultRow =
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

export interface UseCodeSearchOptions {
  folderPath: string;
  extensions?: string[];
  exclude?: string[];
}

export function useCodeSearch({ folderPath, extensions, exclude }: UseCodeSearchOptions) {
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

  const changeQuery = useCallback(
    (q: string) => {
      setQuery(q);
      scheduleSearch(q, caseSensitive, wholeWord, includePattern, excludePattern);
    },
    [caseSensitive, wholeWord, includePattern, excludePattern, scheduleSearch],
  );

  const handleQueryChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      changeQuery(e.target.value);
    },
    [changeQuery],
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

  const changeIncludePattern = useCallback(
    (v: string) => {
      setIncludePattern(v);
      scheduleSearch(query, caseSensitive, wholeWord, v, excludePattern);
    },
    [query, caseSensitive, wholeWord, excludePattern, scheduleSearch],
  );

  const handleIncludeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      changeIncludePattern(e.target.value);
    },
    [changeIncludePattern],
  );

  const changeExcludePattern = useCallback(
    (v: string) => {
      setExcludePattern(v);
      scheduleSearch(query, caseSensitive, wholeWord, includePattern, v);
    },
    [query, caseSensitive, wholeWord, includePattern, scheduleSearch],
  );

  const handleExcludeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      changeExcludePattern(e.target.value);
    },
    [changeExcludePattern],
  );

  const submitQuery = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    doSearch(query, caseSensitive, wholeWord, includePattern, excludePattern);
  }, [query, caseSensitive, wholeWord, includePattern, excludePattern, doSearch]);

  const handleSearchKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitQuery();
      }
    },
    [submitQuery],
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

  return {
    query,
    setQuery,
    replaceText,
    setReplaceText,
    caseSensitive,
    setCaseSensitive,
    wholeWord,
    setWholeWord,
    showReplace,
    setShowReplace,
    showFilters,
    setShowFilters,
    includePattern,
    setIncludePattern,
    excludePattern,
    setExcludePattern,
    results,
    setResults,
    searching,
    setSearching,
    replacing,
    setReplacing,
    collapsedFiles,
    setCollapsedFiles,
    inputRef,
    replaceInputRef,
    scrollParentRef,
    debounceRef,
    searchIdRef,
    doSearch,
    scheduleSearch,
    changeQuery,
    handleQueryChange,
    handleClear,
    toggleCaseSensitive,
    toggleWholeWord,
    changeIncludePattern,
    handleIncludeChange,
    changeExcludePattern,
    handleExcludeChange,
    submitQuery,
    handleSearchKeyDown,
    buildReplaceRegex,
    handleReplaceInFile,
    handleReplaceAll,
    toggleFileCollapsed,
    flatRows,
  };
}
