import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

setDefaultTimeout(60_000);

const REPOSITORY = join(import.meta.dir, "..");

const BINARY = "binary\tsrc/cli/main.ts\t@HOME@/.local/bin/menisk\n";

/**
 * A copy of the engine whose manifest installs the binary only. The real one also loads a launch
 * agent, which belongs to the user and not to the home: it would replace the live one.
 */
let root: string;
let home: string;
let binary: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-setup-"));
  home = join(root, "home");
  binary = join(home, ".local", "bin", "menisk");
  mkdirSync(home);
  for (const name of ["setup.sh", "src"]) {
    cpSync(join(REPOSITORY, name), join(root, "engine", name), { recursive: true });
  }
  writeFileSync(join(root, "engine", "manifest.tsv"), BINARY);
});
afterEach(() => rmSync(root, { recursive: true }));

async function call(program: string, args: string[], env: Record<string, string>) {
  const child = Bun.spawn([program, ...args], { cwd: root, env, stdout: "pipe", stderr: "pipe" });
  const [output, errors] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { output, errors, code: await child.exited };
}
const setup = (...args: string[]) =>
  call(join(root, "engine", "setup.sh"), args, { HOME: home, PATH: process.env.PATH ?? "" });

test("the command is a binary that needs no bun and reads no .env", async () => {
  // What the binary replaces: a link to the sources.
  mkdirSync(join(home, ".local", "bin"), { recursive: true });
  symlinkSync(join(root, "engine", "src", "cli", "main.ts"), binary);
  expect((await setup("doctor")).output).toContain(`OUTDATED ${binary}`);
  await setup("apply");
  expect((await setup("doctor")).output).toContain(`OUTDATED ${binary}`);
  expect((await setup("apply", "--yes")).code).toBe(0);
  expect((await setup("doctor")).output).not.toContain(binary);

  writeFileSync(join(root, ".env"), "SECRET=leaked");
  writeFileSync(join(root, "bunfig.toml"), 'preload = ["./missing.ts"]');
  const env = { HOME: home, PATH: "/usr/bin:/bin" };
  const ran = await call(binary, ["run", "--", "/bin/sh", "-c", "echo [$SECRET]; exit 3"], env);
  expect(ran).toEqual({ output: "[]\n", errors: "", code: 3 });
});

test("doctor says when the binary is missing, or older than a source", async () => {
  expect((await setup("doctor")).output).toContain(`MISSING  ${binary}`);
  await setup("apply", "--yes");
  expect((await setup("apply")).output).not.toContain(binary);

  const source = join(root, "engine", "src", "domain", "queue.ts");
  const later = Date.now() / 1000 + 60;
  utimesSync(source, later, later);
  expect((await setup("doctor")).output).toContain(`OUTDATED ${binary}`);
  utimesSync(source, 0, 0);
  expect((await setup("doctor")).output).not.toContain(binary);
  unlinkSync(source);
  utimesSync(join(source, ".."), later, later);
  expect((await setup("doctor")).output).toContain(`OUTDATED ${binary}`);
  expect(existsSync(binary)).toBe(true);
});

test("the manifest installs the binary before what calls it", () => {
  const manifest = readFileSync(join(REPOSITORY, "manifest.tsv"), "utf8");
  expect(manifest.split("\n").find((line) => !line.startsWith("#"))).toBe(BINARY.trim());
});

test("a binary that does not build, or that macOS refuses, changes nothing", async () => {
  const engine = join(root, "engine");
  const tool = join(home, "tool.sh");
  writeFileSync(join(engine, "tool.sh"), "calls the binary");
  writeFileSync(join(engine, "manifest.tsv"), `${BINARY}copy\ttool.sh\t@HOME@/tool.sh\n`);
  mkdirSync(join(home, ".local", "bin"), { recursive: true });
  writeFileSync(binary, "the one before");
  const unchanged = () => {
    expect(readdirSync(join(binary, ".."))).toEqual(["menisk"]);
    expect(readFileSync(binary, "utf8")).toBe("the one before");
    expect(existsSync(tool)).toBe(false);
  };
  // Older than the sources, whatever the order in which the test wrote them.
  utimesSync(binary, 0, 0);

  const refuses = join(root, "refuses");
  mkdirSync(refuses);
  writeFileSync(join(refuses, "codesign"), '#!/bin/sh\n[ "$1" != -v ]\n', { mode: 0o755 });
  const env = { HOME: home, PATH: `${refuses}:${process.env.PATH}` };
  expect((await call(join(engine, "setup.sh"), ["apply", "--yes"], env)).code).toBe(1);
  unchanged();

  const main = join(engine, "src", "cli", "main.ts");
  const source = readFileSync(main, "utf8");
  writeFileSync(main, "process.exit(1);");
  expect((await setup("apply", "--yes")).code).toBe(1);
  unchanged();
  writeFileSync(main, "not a program");
  expect((await setup("apply", "--yes")).code).toBe(1);
  unchanged();

  writeFileSync(main, source);
  expect((await setup("apply", "--yes")).code).toBe(0);
  expect(existsSync(tool)).toBe(true);
  expect((await call("/usr/bin/codesign", ["-v", binary], {})).code).toBe(0);
});
