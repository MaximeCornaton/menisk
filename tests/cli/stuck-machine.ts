import { mock } from "bun:test";
import { join } from "node:path";
import { BYTES_PER_GB } from "../../src/domain/units.ts";

/**
 * `menisk` on a machine where one program, this very one since it must have a start, is on its way out
 * for ever with 2 GB, and was started from an application named Editor.
 */
const SRC = join(import.meta.dir, "..", "..", "src");
const file = join(SRC, "adapters", "system.ts");
const { system } = await import(file);
mock.module(file, () => ({
  system: {
    ...system,
    leaving: () => [process.pid],
    memoryOf: () => ({ kind: "told", bytes: 2 * BYTES_PER_GB }),
    appOf: () => "Editor",
  },
}));
await import(join(SRC, "cli", "main.ts"));
