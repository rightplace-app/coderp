import { describe, expect, it } from "vitest";
import { keepsDraft, rememberedOf, tabMemory } from "./tab-memory.js";

const file = { resourceId: "F1", folder: "/w", path: "/w/a.ts", name: "a.ts" };

describe("what a tool tab remembers", () => {
  it("gives back the file and the text not saved yet, with the tab", async () => {
    const kept = new Map<string, unknown>();
    const viewState = {
      capabilities: { tabScope: true },
      get: async (key: string, options?: { scope?: string }) => kept.get(`${options?.scope}:${key}`) ?? null,
      set: async (key: string, value: unknown, options?: { scope?: string }) => { kept.set(`${options?.scope}:${key}`, value); },
    };
    const memory = tabMemory({ resourceId: "tool:x", sdk: { viewState } } as never);
    const other = tabMemory({ resourceId: "tool:y", sdk: { viewState } } as never);
    expect(await memory.read()).toBeNull();
    await memory.write({ file, draft: { text: "new", base: "old" } });
    expect([...kept.keys()]).toEqual(["tab:code:tool:tool:x"]);
    expect(await other.read()).toBeNull();
    expect(await memory.read()).toEqual({ file, draft: { text: "new", base: "old" } });
    await memory.write({ file });
    expect(await memory.read()).toEqual({ file });
  });
  it("keeps no copy of a file of secrets, and none of a very long text", () => {
    for (const name of [".env", "prod.env", ".env.local"]) expect([name, keepsDraft(name, { text: "K=1", base: "" })]).toEqual([name, false]);
    expect(keepsDraft("environment.ts", { text: "x", base: "" })).toBe(true);
    expect(keepsDraft("a.ts", { text: "x".repeat(2_000_001), base: "" })).toBe(false);
  });
  it("ignores what it cannot read", () => {
    expect([null, "", "{", "{}", JSON.stringify({ file: { path: "/w/key.pem" } })].map(rememberedOf)).toEqual([null, null, null, null, null]);
  });
});
