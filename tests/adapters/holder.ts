/** What a process that holds the lock of a database does: begins exclusive, says so, and commits when told to. */
const HOLD = (file: string) => `
  const { Database } = await import("bun:sqlite");
  const db = new Database(${JSON.stringify(file)});
  db.run("begin exclusive");
  console.log("held");
  await Bun.stdin.text();
  db.run("commit");
`;

/** A process that holds a database: another process, as every writer of the queue is. */
export interface Holder {
  /** Lets go of the lock, and waits for the process to end. */
  release(): Promise<void>;
}

/**
 * Starts a process that holds the exclusive lock of `file` until it is released, and waits until it does. A holder is
 * a real process: the connections of a test never share the one a holder lives in.
 */
export async function holdLock(file: string): Promise<Holder> {
  const child = Bun.spawn([process.execPath, "-e", HOLD(file)], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "inherit",
  });
  const told = await child.stdout.getReader().read();
  if (!new TextDecoder().decode(told.value).includes("held"))
    throw new Error("the holder did not hold");
  return {
    async release() {
      child.stdin.end();
      await child.exited;
    },
  };
}
