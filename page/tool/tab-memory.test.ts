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
    await memory.write({ file, draft: { text: "new", baseSha256: "00" } });
    expect([...kept.keys()]).toEqual(["tab:code:tool:tool:x"]);
    expect(await other.read()).toBeNull();
    expect(await memory.read()).toEqual({ file, draft: { text: "new", baseSha256: "00" } });
    await memory.write({ file });
    expect(await memory.read()).toEqual({ file });
  });
  it("keeps no copy of a file of secrets, and none of a very long text", () => {
    for (const name of [".env", "prod.env", ".env.local", "env.prod.json", "secrets.yaml", "wp-config.php", "api-key.txt", "/credentials/aws.ini"]) expect([name, keepsDraft(name, "K=1")]).toEqual([name, false]);
    for (const text of ["-----BEGIN RSA PRIVATE KEY-----", "const k = 'sk_live_abc'", 'password: "correct-horse"']) expect([text, keepsDraft("a.ts", text)]).toEqual([text, false]);
    for (const [name, text] of [["a.yaml", "db_password: hunter2hunter2"], ["a.ini", "api_key = 0123456789"], ["a.sh", "export GITHUB_TOKEN=abcdefghij"], ["n.txt", "pwd: longpassword"]]) {
      expect([name, keepsDraft(name, text)]).toEqual([name, false]);
    }
    expect(["environment.ts", "keyboard.ts", "main.rs"].filter((name) => !keepsDraft(name, "let token = next();"))).toEqual([]);
    expect(keepsDraft("a.ts", "x".repeat(2_000_001))).toBe(false);
  });
  it("looks at the file's path below its folder when it writes", async () => {
    let kept = "";
    const viewState = { capabilities: { tabScope: true }, get: async () => kept, set: async (_key: string, value: string) => { kept = value; } };
    const memory = tabMemory({ resourceId: "tool:x", sdk: { viewState } } as never);
    const draftOf = async (path: string) => {
      await memory.write({ file: { resourceId: "F1", folder: "/secret/w", path, name: path.split("/").pop()! }, draft: { text: "K=1", baseSha256: "00" } });
      return (await memory.read())?.draft?.text;
    };
    for (const path of ["/secret/w/env.prod.json", "/secret/w/config/env.yaml", "/secret/w/env/a.txt", "/secret/w/.env"]) expect([path, await draftOf(path)]).toEqual([path, undefined]);
    expect(await draftOf("/secret/w/src/a.ts")).toBe("K=1");
  });
  it("ignores what it cannot read", () => {
    expect([null, "", "{", "{}", JSON.stringify({ file: { path: "/w/key.pem" } })].map(rememberedOf)).toEqual([null, null, null, null, null]);
  });
});
