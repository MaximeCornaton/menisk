import { afterEach, expect, test } from "bun:test";
import { identityOf } from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { present } from "../../src/domain/present.ts";
import { bun, WAIT } from "../children.ts";
import { onWindows } from "../platform.ts";
import { until } from "../until.ts";

const started: Bun.Subprocess[] = [];
const wait = () => {
  const child = Bun.spawn(bun(WAIT), { stdout: "ignore", stderr: "ignore" });
  started.push(child);
  return child;
};
afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
});

const lives = (child: Bun.Subprocess) => child.exitCode === null && child.signalCode === null;

// The end of a process names it by its pid and the start that was read: the same pid with another start is
// another process, which must live.
test("a process that was given the pid of the one found is not ended", async () => {
  const other = wait();
  const found = present(identityOf(other.pid), "identity of the other");
  system.end({ pid: found.pid, born: `${found.born}0` }, "force");
  await Bun.sleep(300);
  expect(lives(other)).toBe(true);
});

test("the process that was found is ended, by an ask as by a force", async () => {
  for (const how of ["ask", "force"] as const) {
    const child = wait();
    system.end(present(identityOf(child.pid), "identity of the child"), how);
    await until(() => !lives(child));
  }
});

test("a process that has ended is not an error", async () => {
  const child = wait();
  const found = present(identityOf(child.pid), "identity of the child");
  child.kill("SIGKILL");
  await child.exited;
  expect(() => system.end(found, "force")).not.toThrow();
});

// A command ended by the system and one ended by its parent must end alike (`GetExitCodeProcess`, which the
// runtime does not report as it is: it says 143 or 137 for a signal that Windows has not).
test.skipIf(!onWindows)(
  "an end leaves the exit code that the runtime's own kill leaves",
  async () => {
    const { dlopen, FFIType } = await import("bun:ffi");
    const { TERMINATED_EXIT_CODE } = await import("../../src/adapters/windows/win32.ts");
    const { u64, u32, i32, ptr } = FFIType;
    const { symbols } = dlopen("kernel32.dll", {
      OpenProcess: { args: [u32, i32, u32], returns: u64 },
      GetExitCodeProcess: { args: [u64, ptr], returns: i32 },
      CloseHandle: { args: [u64], returns: i32 },
    });
    const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    /** The code of the process as Windows keeps it, read through a handle taken while it lived. */
    const codeOf = (handle: bigint) => {
      const code = new Uint32Array(1);
      expect(symbols.GetExitCodeProcess(handle, code)).toBe(1);
      return code[0];
    };
    const killed = wait();
    const ended = wait();
    const found = present(identityOf(ended.pid), "identity of the child");
    const handles = [killed, ended].map((child) =>
      BigInt(symbols.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, child.pid)),
    );
    try {
      killed.kill();
      system.end(found, "force");
      await Promise.all([killed.exited, ended.exited]);
      expect(handles.map(codeOf)).toEqual([TERMINATED_EXIT_CODE, TERMINATED_EXIT_CODE]);
    } finally {
      for (const handle of handles) symbols.CloseHandle(handle);
    }
  },
);
