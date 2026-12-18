import { writeSync } from "node:fs";

/** What a write to an end that has gone says: nobody is there to read it, which is not a failure to report. */
const GONE = new Set(["EPIPE", "ECONNRESET", "EBADF", "ENOTCONN"]);

/**
 * One socket between a wrapper and its guard, read by lines and written both ways. The end of the
 * other side is the end of the file: that is how each tells that the other has died.
 * `Bun.file(fd).stream()` is the only reader that delivers incrementally on the parent's end of what
 * `Bun.spawn` gives (`fs.read` fails with EAGAIN there, `net.Socket({ fd })` gives nothing).
 */
export class Channel {
  readonly #fd: number;
  readonly #reader: ReadableStreamDefaultReader<Uint8Array>;
  readonly #decoder = new TextDecoder();
  #text = "";
  #ended = false;
  #closed = false;

  constructor(fd: number) {
    this.#fd = fd;
    this.#reader = Bun.file(fd).stream().getReader();
  }

  /** The next whole line, or undefined once the other side has closed its end. */
  async next(): Promise<string | undefined> {
    for (;;) {
      const end = this.#text.indexOf("\n");
      if (end >= 0) {
        const line = this.#text.slice(0, end);
        this.#text = this.#text.slice(end + 1);
        return line;
      }
      if (this.#ended) return undefined;
      const { value, done } = await this.#reader.read();
      if (done) this.#ended = true;
      else this.#text += this.#decoder.decode(value, { stream: true });
    }
  }

  /** Never fails because the other side has gone: what it was to read is not needed any more. */
  tell(text: string): void {
    if (this.#closed) return;
    try {
      writeSync(this.#fd, text);
    } catch (error) {
      const code = error instanceof Error && "code" in error ? String(error.code) : "";
      if (!GONE.has(code)) throw error;
    }
  }

  /**
   * Stops reading: a read still waiting for the other side would keep this process alive. The descriptor is
   * not closed here: `Bun.spawn` owns it and closes it itself, and a number closed twice is the number of
   * whatever opened since. Whoever must make the other side read an end kills it.
   */
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    void this.#reader.cancel().catch(() => {});
  }
}
