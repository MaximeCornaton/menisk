import { expect, test } from "bun:test";
import { RefusedFact } from "../../src/adapters/no-answer.ts";

// What a sandbox refuses is told in `tests/cli/sandbox.test.ts`: here, the other answer that does not change.
test.skipIf(process.platform !== "darwin")(
  "a name that macOS does not have is refused",
  async () => {
    const { sysctlNumber } = await import("../../src/adapters/macos/sysctl.ts");
    expect(() => sysctlNumber("menisk.no.such.name", "this")).toThrow(RefusedFact);
  },
);
