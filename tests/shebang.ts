import { present } from "../src/domain/present.ts";

/**
 * The flags of a shebang `#!/usr/bin/env -S bun <flags>`. That of `cli/main.ts` is the source of the flags the sources
 * of Menisk are started with: a shebang imports nothing, so whatever else starts them is held to it.
 */
export const flagsOfShebang = (source: string): string[] =>
  present(/^#!\S+ -S bun (.+)/.exec(source)?.[1]?.split(" "), "flags of the shebang of Menisk");
