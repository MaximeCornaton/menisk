/**
 * A screen that is redrawn: the alternate screen of the terminal, a hidden caret, keys read one at a time.
 * It takes the terminal and always gives it back as it was: after `q` or Ctrl-C, after TERM, HUP or INT,
 * after an error, and around a suspend (Ctrl-Z) and the resume. Every escape sequence of this is here.
 */
import { writeSync } from "node:fs";
import { loopOf } from "./loop.ts";
import { cells, head } from "./width.ts";

const ESC = String.fromCharCode(27);
const CSI = `${ESC}[`;
const SCREEN_ON = `${CSI}?1049h${CSI}?25l`;
const SCREEN_OFF = `${CSI}?25h${CSI}?1049l`;
const CLEAR_ALL = `${CSI}2J`;
const HOME = `${CSI}H`;
const CLEAR_LINE = `${CSI}K`;
const CLEAR_BELOW = `${CSI}J`;
/** Terminals that know it show the whole frame at once; the others ignore it. */
const FRAME_ON = `${CSI}?2026h`;
const FRAME_OFF = `${CSI}?2026l`;
const RESET = `${CSI}0m`;
const COLOUR = new RegExp(`(${ESC}\\[[0-9;]*m)`);

const CTRL_C = 3;
const CTRL_Z = 26;

/** A line of colour and text cut to `columns` cells: the colours it opened are closed. */
export function clip(line: string, columns: number): string {
  let room = Math.max(0, columns);
  let out = "";
  let cut = false;
  for (const piece of line.split(COLOUR)) {
    if (COLOUR.test(piece)) {
      out += piece;
      continue;
    }
    const kept = head(piece, room);
    out += kept;
    room -= cells(kept);
    if (kept !== piece) {
      cut = true;
      break;
    }
  }
  return cut ? out + RESET : out;
}

/**
 * What is shown, what is read again, and what stays when the screen is left. `lines` returns what fits the
 * window: it is the picture that cuts the height, since it must say how much it hid.
 */
export interface Picture {
  /** Reads the facts again; what it throws ends the screen, after the terminal is given back. */
  look: () => Promise<void> | void;
  /** At most `rows` lines. */
  lines: (columns: number, rows: number) => string[];
  /** What stays in the terminal once it is given back. */
  last: () => string;
}

export interface Options {
  /** Milliseconds between two readings. */
  every: number;
  /** Stops this process until the shell continues it. */
  suspend: () => void;
}

/** How long the terminal gets to take the bytes that give it back: nothing is written after them. */
const GIVE_BACK_WAIT = 2000;

/** Sleeps without spinning, since a screen has no other thread and no timer while it writes. */
const nap = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Writes the whole text, waiting up to `patience` milliseconds when the terminal is full (`full` says it did
 * not take it all). Any other failure (EIO, EPIPE, EBADF, ...) means the terminal is gone: nothing more can be
 * written to it, and `gone` is said so that the screen ends instead of drawing for no one.
 */
function put(text: string, patience = 0): "sent" | "full" | "gone" {
  let rest = Buffer.from(text);
  const until = Date.now() + patience;
  while (rest.length > 0) {
    try {
      rest = rest.subarray(writeSync(1, rest));
    } catch (error) {
      if ((error as { code?: string }).code !== "EAGAIN") return "gone";
      if (Date.now() >= until) return "full";
      nap(1);
    }
  }
  return "sent";
}

const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const;

/** Shows the picture until a key or a signal ends it; gives the exit code. Throws what the picture throws. */
export function showLive(picture: Picture, { every, suspend }: Options): Promise<number> {
  const { stdin, stdout } = process;
  return new Promise((resolve, reject) => {
    let taken = false;
    let finished = false;
    let suspended = false;
    let shown = "";
    let size = "";

    const take = () => {
      stdin.setRawMode(true);
      stdin.resume();
      put(SCREEN_ON, GIVE_BACK_WAIT);
      taken = true;
      shown = "";
    };
    const give = () => {
      if (!taken) return;
      taken = false;
      put(SCREEN_OFF, GIVE_BACK_WAIT);
      try {
        stdin.setRawMode(false);
      } catch {
        // The terminal is gone: there is no mode left to give back.
      }
      stdin.pause();
    };
    const draw = () => {
      if (!taken || finished) return;
      const columns = stdout.columns || 80;
      const rows = stdout.rows || 24;
      const lines = picture
        .lines(columns, rows)
        .slice(0, rows)
        .map((line) => clip(line, columns));
      const now = `${columns}x${rows}`;
      const frame = lines.join("\n");
      if (frame === shown && now === size) return;
      const sent = put(
        FRAME_ON +
          (now === size ? "" : CLEAR_ALL) +
          HOME +
          lines.map((line) => line + CLEAR_LINE).join("\r\n") +
          CLEAR_BELOW +
          FRAME_OFF,
      );
      if (sent === "gone") return lost();
      // A terminal that was full may hold half of it: the next reading draws all of it again.
      [shown, size] = sent === "sent" ? [frame, now] : ["", ""];
    };

    const onKey = (key: Buffer) => {
      for (const byte of key) {
        if (byte === CTRL_C || byte === 113 || byte === 81) return end(0, true);
        if (byte === CTRL_Z) return pause();
      }
    };
    const pause = () => {
      if (finished || suspended) return;
      suspended = true;
      refresh.stop();
      give();
      suspend();
    };
    const resume = () => {
      if (!suspended || finished) return;
      suspended = false;
      take();
      size = "";
      refresh.start();
    };
    const signalled = (signal: keyof typeof SIGNALS) => () => end(SIGNALS[signal], false);

    const detach = () => {
      refresh.stop();
      stdin.off("data", onKey);
      stdin.off("end", lost);
      stdin.off("close", lost);
      stdout.off("resize", draw);
      process.off("exit", give);
      process.off("SIGTSTP", pause);
      process.off("SIGCONT", resume);
      for (const [signal, handler] of handlers) process.off(signal, handler);
    };
    const end = (code: number, keepPicture: boolean) => {
      if (finished) return;
      finished = true;
      detach();
      give();
      if (keepPicture) put(`${picture.last()}\n`, GIVE_BACK_WAIT);
      resolve(code);
    };
    const fail = (error: unknown) => {
      if (finished) return;
      finished = true;
      detach();
      give();
      reject(error);
    };
    /** The terminal went away (the end of its input, an error on it, or a write that fails): there is no one to show it to. */
    const lost = () => end(SIGNALS.SIGHUP, false);

    const refresh = loopOf(
      async () => {
        await picture.look();
        draw();
      },
      every,
      (error) => fail(error),
    );

    const handlers = (Object.keys(SIGNALS) as (keyof typeof SIGNALS)[]).map(
      (signal) => [signal, signalled(signal)] as const,
    );
    for (const [signal, handler] of handlers) process.on(signal, handler);
    process.on("exit", give);
    process.on("SIGTSTP", pause);
    process.on("SIGCONT", resume);
    stdin.on("data", onKey);
    stdin.on("end", lost);
    stdin.on("close", lost);
    // Kept after the end: an error that comes late must not be an uncaught one.
    stdin.on("error", lost);
    stdout.on("resize", draw);
    take();
    refresh.start();
  });
}

/**
 * The lines of a picture in a window `rows` high: its footer always shows, and what does not fit is cut at the
 * end with a line that says how many lines it hid.
 */
export function fitted(
  body: readonly string[],
  footer: string,
  rows: number,
  hidden: (lines: number) => string,
): string[] {
  if (rows <= 0) return [];
  if (rows === 1) return [footer];
  const bottom = rows >= 3 ? ["", footer] : [footer];
  const room = rows - bottom.length;
  if (body.length <= room) return [...body, ...bottom];
  const kept = Math.max(0, room - 1);
  return [...body.slice(0, kept), hidden(body.length - kept), ...bottom];
}
