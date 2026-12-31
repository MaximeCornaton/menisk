// The one build of the program, for the releases and the tests: `bun run build --outfile <path>`. Compiled without the
// .env and the bunfig.toml of the folder it will run in, made not to read the variables of its runtime that
// `runtime-names.ts` lists, then signed where the system asks for it. It is made beside its place and moved there last: a
// step that fails leaves no program. Not part of the program.
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { isFileSystemError } from "../src/adapters/file-system-error.ts";
import { Refusal, refusing } from "./refusal.ts";
import { withoutRuntimeNames } from "./runtime-names.ts";

const ROOT = join(import.meta.dir, "..");
const ENTRY = join(ROOT, "src", "cli", "main.ts");
/**
 * `--bytecode` puts beside the sources what the runtime would make of them at each start, which was most of what the hook
 * and `menisk run` cost. Alone it makes CommonJS, with neither an `await` at the top of a module nor `--splitting`, hence
 * `--format=esm`. `tests/build.test.ts` holds that it is read.
 */
const FLAGS = [
  "--compile",
  "--bytecode",
  "--format=esm",
  "--splitting",
  "--no-compile-autoload-dotenv",
  "--no-compile-autoload-bunfig",
] as const;
/** macOS kills a program whose signature does not match its content. Ad hoc: there is no developer account. */
const SIGN = ["codesign", "--force", "--sign", "-"] as const;

/** A step done by another program, which says itself why it failed. */
function step(command: readonly string[]): void {
  const { success } = Bun.spawnSync([...command], {
    cwd: ROOT,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (!success) throw new Refusal(`${command[0]} failed: no program was made`);
}

function make(outfile: string): void {
  const beside = mkdtempSync(join(dirname(outfile), ".menisk-build-"));
  try {
    const made = join(beside, "menisk");
    step([process.execPath, "build", ...FLAGS, ENTRY, "--outfile", made]);
    writeFileSync(made, withoutRuntimeNames(readFileSync(made)));
    if (process.platform === "darwin") step([...SIGN, made]);
    renameSync(made, outfile);
  } finally {
    rmSync(beside, { recursive: true });
  }
}

await refusing(() => {
  const [option, outfile, ...others] = process.argv.slice(2);
  if (option !== "--outfile" || outfile === undefined || others.length > 0)
    throw new Refusal("bun run build --outfile <path>");
  try {
    make(resolve(outfile));
  } catch (error) {
    if (!isFileSystemError(error)) throw error;
    throw new Refusal(`no program was made: ${error.message}`);
  }
});
