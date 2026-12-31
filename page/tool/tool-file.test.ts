import { beforeEach, describe, expect, it } from "vitest";
import { setCodeCtx } from "../host.js";
import { isGone, saveToolFile, shownText, textToSave, toolFileOf } from "./tool-file.js";

const seed = (path: string, more = {}) => ({ file: { appletId: "@rightplace/local-folder", resourceId: "F1", folder: "/w", path, name: "x", ...more } });
const file = toolFileOf(seed("/w/a.ts"))!;

describe("the file handed over", () => {
  it("takes a text file of a Local Folder, named by its path", () => {
    expect(file).toEqual({ resourceId: "F1", folder: "/w", path: "/w/a.ts", name: "a.ts" });
    expect(toolFileOf(seed("/w/Makefile"))?.name).toBe("Makefile");
    expect(toolFileOf(seed("/w/.gitignore"))?.name).toBe(".gitignore");
  });
  it("takes nothing else", () => {
    expect([null, {}, seed("/w/key.pem"), seed("/w/a.ts", { appletId: "@acme/x" }), seed("/w/a.ts", { folder: "" })].map(toolFileOf))
      .toEqual([null, null, null, null, null]);
  });
});

describe("the text to save", () => {
  it("is the file's own while nothing was typed, whatever its line endings", () => {
    expect(textToSave("a\nb\n", "a\r\nb\n")).toBe("a\r\nb\n");
    expect(textToSave("a\r\nb!\r\n", "a\r\nb\r\n")).toBe("a\r\nb!\r\n");
  });
  it("keeps the byte order mark the editor does not show", () => {
    expect(shownText("\uFEFFa")).toBe("a");
    expect(textToSave("a", "\uFEFFa")).toBe("\uFEFFa");
    expect(textToSave("ab", "\uFEFFa")).toBe("\uFEFFab");
  });
});

describe("saving", () => {
  let disk: string | null;
  let refuse: unknown;
  beforeEach(() => {
    disk = "old";
    refuse = null;
    const read = async () => {
      if (disk === null) throw { error: { code: "resource_file_unavailable", message: "resource root entry is unavailable" } };
      return { content: disk };
    };
    const write = async (params: unknown) => {
      const { content, expectedSha256 } = params as { content: string; expectedSha256: string };
      if (refuse) throw refuse;
      const digest = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(disk ?? ""))).toString("hex");
      if (disk === null || digest !== expectedSha256) throw { error: { code: "conflict", message: "File changed on disk" } };
      disk = content;
      return null;
    };
    setCodeCtx({ methods: { "@rightplace/code.readToolFile": read, "@rightplace/code.writeToolFile": write } } as never);
  });

  it("writes over the text that was read", async () => {
    expect(await saveToolFile(file, "new", "old")).toBe("saved");
    expect(disk).toBe("new");
  });
  it("never writes over another text, and says a missing file", async () => {
    disk = "theirs";
    expect(await saveToolFile(file, "new", "old")).toBe("changed");
    expect(disk).toBe("theirs");
    disk = null;
    expect(await saveToolFile(file, "new", "old")).toBe("gone");
  });
  it("knows a missing file by what the Local Folder says", () => {
    expect(isGone({ error: { code: "stale_context", message: "root file is unavailable" } })).toBe(true);
    expect(isGone({ error: { code: "stale_context", message: "resource root is not activated" } })).toBe(false);
  });
  it("is content when the file already holds the text, and passes on every other failure", async () => {
    disk = "new";
    expect(await saveToolFile(file, "new", "old")).toBe("saved");
    disk = "old";
    refuse = { error: { code: "permission_denied", message: "no" } };
    await expect(saveToolFile(file, "new", "old")).rejects.toBe(refuse);
  });
});
