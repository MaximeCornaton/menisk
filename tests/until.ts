/** Waits for something to become true, and gives it. A reading that is asked of a process is awaited, not taken for true. */
export async function until<T>(
  read: () => T | false | undefined | Promise<T | false | undefined>,
): Promise<T> {
  for (const deadline = Date.now() + 20_000; Date.now() < deadline; await Bun.sleep(50)) {
    const value = await read();
    if (value) return value;
  }
  throw new Error("it did not happen within 20 s");
}
