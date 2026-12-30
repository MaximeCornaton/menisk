import { join } from "node:path";
import { endOf } from "./support.ts";

const BUILD = join(import.meta.dir, "..", "scripts", "build.ts");

/** What the build script says and how it ends, asked for a program at `outfile` under the variables of a test. */
export function build(outfile: string, env: Record<string, string | undefined> = process.env) {
  return endOf(
    Bun.spawn([process.execPath, BUILD, "--outfile", outfile], {
      env,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    }),
  );
}

/** Makes the program as a release carries it, at `outfile`, by the one build of the repository. */
export async function buildProgram(outfile: string): Promise<void> {
  const { errors, code } = await build(outfile);
  if (code !== 0) throw new Error(`the program was not built: ${errors}`);
}
