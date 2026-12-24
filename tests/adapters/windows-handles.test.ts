import { expect, setDefaultTimeout, test } from "bun:test";
import { bun, WAIT } from "../children.ts";
import { onWindows } from "../platform.ts";

/** Handles a reader may leave open over all its calls before it is said to leak: a few of the runtime's own may come and go. */
const LEAK_TOLERANCE = 10;
const CALLS = 1000;
/** A pid that no process has. */
const UNUSED_PID = 2 ** 22 - 4;

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

// Thousands of looks at the whole system: seconds of work, more on a loaded runner.
setDefaultTimeout(60_000);

/** What this test asks of Windows itself, so that it does not rely on what it checks. */
async function windows() {
  const { dlopen, FFIType } = await import("bun:ffi");
  const { u64, u32, i32, ptr } = FFIType;
  const { symbols } = dlopen("kernel32.dll", {
    GetCurrentProcess: { args: [], returns: u64 },
    GetProcessHandleCount: { args: [u64, ptr], returns: i32 },
    OpenProcess: { args: [u32, i32, u32], returns: u64 },
    CloseHandle: { args: [u64], returns: i32 },
  });
  return {
    handlesHeld(): number {
      const count = new Uint32Array(1);
      symbols.GetProcessHandleCount(symbols.GetCurrentProcess(), count);
      return count[0] ?? 0;
    },
    open: (pid: number) => symbols.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid),
    close: (handle: bigint) => symbols.CloseHandle(handle),
  };
}

test.skipIf(!onWindows)(
  "no reader or end of the system leaves a handle open, whether the process lives, ended or is not ours",
  async () => {
    const { system } = await import("../../src/adapters/system.ts");
    const win = await windows();
    const child = Bun.spawn(bun(WAIT), { stdout: "ignore" });
    // This handle keeps the ended child in the list of Windows: the readers are asked of it all the same.
    const held = BigInt(win.open(child.pid));
    try {
      const ask = (pid: number) => {
        const look = system.look();
        look.startOf(pid);
        look.pathOf(pid);
        look.memoryOf(pid);
        look.processes();
        // An end that finds another start opens the process to read it, and closes it.
        system.end({ pid, born: "before" }, "force");
      };
      const before = win.handlesHeld();
      for (let call = 0; call < CALLS; call++)
        for (const pid of [child.pid, 4, UNUSED_PID]) ask(pid);
      child.kill();
      await child.exited;
      for (let call = 0; call < CALLS; call++) ask(child.pid);
      expect(win.handlesHeld() - before).toBeLessThan(LEAK_TOLERANCE);
    } finally {
      win.close(held);
    }
  },
);
