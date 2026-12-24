import { Database } from "bun:sqlite";

/** What a process does with the lock of a database: it takes it, says so, and commits when told to. */
const HOLD = (file: string, take: string) => `
  const { Database } = await import("bun:sqlite");
  const db = new Database(${JSON.stringify(file)});
  ${take}
  console.log("held");
  await Bun.stdin.text();
  db.run("commit");
`;

const EXCLUSIVE = `db.run("begin exclusive");`;
/** A transaction takes its shared lock at its first read. */
const SHARED = `db.run("begin"); db.query("select 1 from sqlite_master").all();`;

/** A writer that asks for the exclusive lock and waits for it, and says when it has been served. */
const ASK_WRITE = (file: string) => `
  const { Database } = await import("bun:sqlite");
  const db = new Database(${JSON.stringify(file)});
  db.run("pragma busy_timeout = 60000");
  db.run("begin exclusive");
  console.log("served");
  db.run("commit");
`;

/** A process that holds a database: another process, as every writer of the queue is. */
export interface Holder {
  /** Lets go of the lock, and waits for the process to end. */
  release(): Promise<void>;
}

async function hold(file: string, take: string): Promise<Holder> {
  const child = Bun.spawn([process.execPath, "-e", HOLD(file, take)], {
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

/**
 * Starts a process that holds the exclusive lock of `file` until it is released, and waits until it does. A holder is
 * a real process: the connections of a test never share the one a holder lives in.
 */
export const holdLock = (file: string): Promise<Holder> => hold(file, EXCLUSIVE);

/** The same with the shared lock: a process in the middle of a read. */
export const holdRead = (file: string): Promise<Holder> => hold(file, SHARED);

/** Starts a process that asks for the exclusive lock of `file` and waits for it: what it says once served. */
export function askWrite(file: string): { served: Promise<string>; stop(): void } {
  const child = Bun.spawn([process.execPath, "-e", ASK_WRITE(file)], {
    stdout: "pipe",
    stderr: "inherit",
  });
  return { served: new Response(child.stdout).text(), stop: () => child.kill() };
}

/** Whether a reader that comes now is refused: asked by a connection that lives only for the question. */
export function refusesReaders(file: string): boolean {
  const db = new Database(file);
  try {
    db.run("begin");
    db.query("select 1 from sqlite_master").all();
    return false;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "SQLITE_BUSY") return true;
    throw error;
  } finally {
    db.close();
  }
}
