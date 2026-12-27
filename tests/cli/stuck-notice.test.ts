import { expect, test } from "bun:test";
import { stuckNotice } from "../../src/cli/stuck-notice.ts";
import { piped } from "../terminal.ts";

const held = { used: 36.66, usedComplete: true };

test.each([
  [
    { programs: 104, ...held, apps: ["Visual Studio Code"] },
    "104 programs have ended and still hold 36.7GB, and no signal can free them. Started from Visual Studio Code: quit it, or restart the computer.",
  ],
  [
    { programs: 1, used: 2, usedComplete: false, apps: [] },
    "1 program has ended and still holds 2.0GB+, and no signal can free it. A restart of the computer does.",
  ],
  [
    { programs: 2, ...held, apps: ["Cursor", "Zed"] },
    "2 programs have ended and still hold 36.7GB, and no signal can free them. Started from Cursor and Zed: quit them, or restart the computer.",
  ],
])("a person is told what is stuck and what frees it (%#)", (stuck, said) => {
  expect(piped([stuckNotice(stuck)]).trim()).toBe(said);
});
