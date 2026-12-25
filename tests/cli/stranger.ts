import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { NO_CACHE_IN_HOME } from "../../scripts/test-env.ts";
import { MAIN } from "./machine.ts";

/** The `PATH` of a machine where nothing was added. */
export const SYSTEM_PATH = "/usr/bin:/bin";

/** The arguments that start the sources of Menisk under the Bun of the tests. */
const SOURCES = [process.execPath, "--no-env-file", MAIN];

interface RunOptions {
  input?: string;
  env?: Record<string, string>;
  home?: string;
}

/** What a stranger has: a home where nothing has ever run, and the program in ~/.local/bin. */
export class Stranger {
  readonly root: string;
  readonly home: string;

  constructor(name: string) {
    this.root = mkdtempSync(join(tmpdir(), `menisk-${name}-`));
    this.home = join(this.root, "home");
    this.put(this.home);
  }

  /** The program of the install, by default the sources, started as the installed one is. */
  put(home: string, program = `exec ${SOURCES.map((word) => `"${word}"`).join(" ")} "$@"`) {
    const file = join(home, ".local", "bin", "menisk");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `#!/bin/sh\n${program}\n`, { mode: 0o755 });
  }

  /** `program` to its end, in `root`, with nothing of the environment of the tests. */
  async run(program: string[], { input = "", env = {}, home = this.home }: RunOptions = {}) {
    const child = Bun.spawn(program, {
      cwd: this.root,
      env: { HOME: home, PATH: SYSTEM_PATH, ...NO_CACHE_IN_HOME, ...env },
      stdin: new Blob([input]),
      stdout: "pipe",
      stderr: "pipe",
    });
    const [output, errors, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { output, errors, code };
  }

  menisk(args: string[], options: RunOptions = {}) {
    return this.run([...SOURCES, ...args], options);
  }

  /** A line as an agent gives it to the shell. */
  shell(line: string, options: RunOptions = {}) {
    return this.run(["/bin/sh", "-c", line], options);
  }

  remove() {
    rmSync(this.root, { recursive: true });
  }
}
