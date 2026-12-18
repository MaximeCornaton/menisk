import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, normalize } from "node:path";

const SRC = join(import.meta.dir, "..", "src");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".ts"))
  .map((raw) => ({
    name: raw.replaceAll("\\", "/"),
    source: readFileSync(join(SRC, raw), "utf8"),
  }));

/** What each layer may import, besides itself. The domain holds the rules and touches nothing. */
const ALLOWED: Record<string, { layers: string[]; runtime: boolean }> = {
  domain: { layers: [], runtime: false },
  adapters: { layers: ["domain"], runtime: true },
  app: { layers: ["domain", "adapters"], runtime: false },
  cli: { layers: ["domain", "adapters", "app"], runtime: true },
};

describe("architecture", () => {
  test.each(files)("$name imports only the layers below it", ({ name, source }) => {
    const layer = name.split("/")[0] ?? "";
    const allowed = ALLOWED[layer];
    if (!allowed) throw new Error(`${layer} is not a layer`);
    for (const [, target = ""] of source.matchAll(/\b(?:from |import\()"([^"]+)"/g)) {
      if (target.endsWith("/package.json")) {
        // The version has one home, read by the one file that tells it.
        expect(name).toBe("cli/version.ts");
      } else if (target.startsWith(".")) {
        const imported = normalize(join(dirname(name), target))
          .replaceAll("\\", "/")
          .split("/")[0];
        expect([layer, ...allowed.layers]).toContain(imported ?? "");
      } else {
        expect({ target, allowed: allowed.runtime }).toEqual({ target, allowed: true });
      }
    }
  });

  // An agent is a file of adapters/agents/: nothing else names one, so a new agent edits nothing else.
  // The files of tokens and transcripts say Claude because they read the files Claude Code writes.
  const READS_CLAUDE_FILES = new Set([
    "adapters/claude-transcripts.ts",
    "adapters/usage-store.ts",
    "app/index-transcripts.ts",
    "app/token-report.ts",
    "cli/format.ts",
    "cli/tokens.ts",
    "domain/prices.ts",
  ]);
  test.each(files)("$name names no coding agent", ({ name, source }) => {
    if (name.startsWith("adapters/agents/")) return;
    const words = READS_CLAUDE_FILES.has(name)
      ? /codex|cursor|gemini|copilot/i
      : /claude|codex|cursor|gemini|copilot/i;
    expect(source.match(words)?.[0]).toBeUndefined();
  });

  // Bun.spawnSync loses the output of a command now and then, and blocks the process it runs in.
  test.each(files)("$name starts no process synchronously", ({ source }) => {
    expect(source).not.toMatch(/(spawn|exec|execFile)Sync/);
  });

  // One place chooses the system: the rest asks `system` and cannot tell macOS from Linux.
  test.each(files)(
    "$name reaches into a system only through adapters/system.ts",
    ({ name, source }) => {
      const own = name.match(/^adapters\/(macos|linux|windows)\//)?.[1];
      const allowed =
        name === "adapters/system.ts" ? ["macos", "linux", "windows"] : own ? [own] : [];
      const reached = [...source.matchAll(/\b(?:from |import\()"[^"]*\/(macos|linux|windows)\//g)];
      expect(
        reached.map((one) => one[1]).filter((system) => !allowed.includes(system ?? "")),
      ).toEqual([]);
    },
  );

  // Which system this is gets read once, in adapters/system.ts, which tells the rest (platform, onWindows).
  test.each(files)("$name does not read process.platform", ({ name, source }) => {
    if (name === "adapters/system.ts") return;
    expect(source).not.toMatch(/process\.platform/);
  });

  // A list of words that must never appear here; the list is on the machine of whoever keeps it.
  test("no word of the private list appears", async () => {
    const list = join(homedir(), ".menisk", "private-words.txt");
    if (!existsSync(list)) return;
    const words = readFileSync(list, "utf8").split("\n").filter(Boolean);
    const ROOT = join(SRC, "..");
    const tracked = await new Response(
      Bun.spawn(["git", "-C", ROOT, "ls-files", "-z"], { stdout: "pipe" }).stdout,
    ).text();
    const author = await new Response(
      Bun.spawn(["git", "-C", ROOT, "config", "user.email"], { stdout: "pipe" }).stdout,
    ).text();
    const texts = tracked
      .split("\0")
      .filter((name) => name && existsSync(join(ROOT, name)))
      .map((name) => [name, `${name}\n${readFileSync(join(ROOT, name), "utf8")}`] as const);
    const named = [...texts, ["the author of the commits", author] as const].filter(([, text]) =>
      words.some((word) => text.toLowerCase().includes(word.toLowerCase())),
    );
    expect(named.map(([name]) => name)).toEqual([]);
  });
});
