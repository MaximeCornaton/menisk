/**
 * A screen that is redrawn: the alternate screen of the terminal, a hidden caret, keys read one at a time.
 * It takes the terminal and always gives it back as it was: after `q` or Ctrl-C, after TERM, HUP or INT,
 * after an error, and around a suspend (Ctrl-Z) and the resume. Every escape sequence of this is here.
 */
import { loopOf } from "./loop.ts";
import { cells, head } from "./width.ts";
import { terminalWriter } from "./writer.ts";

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

/** How long the terminal gets to take the bytes that give it back: the process waits for no more. */
const GIVE_BACK_WAIT = 2000;

const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const;

/** Shows the picture until a key or a signal ends it; gives the exit code. Throws what the picture throws. */
export function showLive(picture: Picture, { every, suspend }: Options): Promise<number> {
  const { stdin, stdout } = process;
  return new Promise((resolve, reject) => {
    let taken = false;
    let finished = false;
    let suspended = false;
    let behind = false;
    // The terminal did not take what gives it back in time: a write that waits holds the process.
    let stuck = false;
    let shown = "";
    let size = "";
    const writer = terminalWriter({
      gone: () => lost(),
      // A picture that came while the terminal was still taking the last one is drawn now.
      free: () => {
        if (!behind) return;
        behind = false;
        draw();
      },
    });

    const take = () => {
      stdin.setRawMode(true);
      stdin.resume();
      writer.write(SCREEN_ON);
      taken = true;
      shown = "";
    };
    /** Gives the terminal back, then `after` (what stays on it), and waits for the terminal to take it, a while. */
    const give = async (after = "") => {
      if (!taken) return;
      taken = false;
      stuck = !(await writer.flush(SCREEN_OFF, GIVE_BACK_WAIT));
      // The terminal modes cannot be changed before its output is drained: with a terminal that stopped taking
      // output, that call would wait for ever, and nothing could be given back anyway.
      if (stuck) return;
      try {
        stdin.setRawMode(false);
      } catch {
        // The terminal is gone: there is no mode left to give back.
      }
      stdin.pause();
      // In its own mode again, so that its lines end as the terminal expects.
      if (after && !stuck) stuck = !(await writer.flush(after, GIVE_BACK_WAIT));
    };
    const draw = () => {
      if (!taken || finished) return;
      if (!writer.idle) {
        behind = true;
        return;
      }
      const columns = stdout.columns || 80;
      const rows = stdout.rows || 24;
      const lines = picture
        .lines(columns, rows)
        .slice(0, rows)
        .map((line) => clip(line, columns));
      const now = `${columns}x${rows}`;
      const frame = lines.join("\n");
      if (frame === shown && now === size) return;
      writer.write(
        FRAME_ON +
          (now === size ? "" : CLEAR_ALL) +
          HOME +
          lines.map((line) => line + CLEAR_LINE).join("\r\n") +
          CLEAR_BELOW +
          FRAME_OFF,
      );
      [shown, size] = [frame, now];
    };

    const onKey = (key: Buffer) => {
      for (const byte of key) {
        if (byte === CTRL_C || byte === 113 || byte === 81) return void end(0, true);
        if (byte === CTRL_Z) return void pause();
      }
    };
    const pause = async () => {
      if (finished || suspended) return;
      suspended = true;
      refresh.stop();
      // The terminal has its screen back before this process stops.
      await give();
      suspend();
    };
    const resume = () => {
      if (!suspended || finished) return;
      suspended = false;
      take();
      size = "";
      refresh.start();
    };
    const signalled = (signal: keyof typeof SIGNALS) => () => void end(SIGNALS[signal], false);

    const detach = () => {
      refresh.stop();
      stdin.off("data", onKey);
      stdin.off("end", lost);
      stdin.off("close", lost);
      stdout.off("resize", draw);
      process.off("exit", emergency);
      process.off("SIGTSTP", pause);
      process.off("SIGCONT", resume);
      for (const [signal, handler] of handlers) process.off(signal, handler);
    };
    const end = async (code: number, keepPicture: boolean) => {
      if (finished) return;
      finished = true;
      detach();
      await give(keepPicture ? `${picture.last()}\n` : "");
      writer.close();
      // A terminal that stopped taking output leaves a write that nothing cancels: it would hold the process.
      if (stuck) process.exit(code);
      resolve(code);
    };
    const fail = async (error: unknown) => {
      if (finished) return;
      finished = true;
      detach();
      await give();
      writer.close();
      reject(error);
    };
    /** What gives the terminal back when the process exits with the screen still taken: one try, nothing waits. */
    const emergency = () => {
      if (taken) writer.lastTry(SCREEN_OFF);
    };
    /** The terminal went away (the end of its input, an error on it, or a write that fails): there is no one to show it to. */
    const lost = () => void end(SIGNALS.SIGHUP, false);

    const refresh = loopOf(
      async () => {
        await picture.look();
        draw();
      },
      every,
      (error) => void fail(error),
    );

    const handlers = (Object.keys(SIGNALS) as (keyof typeof SIGNALS)[]).map(
      (signal) => [signal, signalled(signal)] as const,
    );
    for (const [signal, handler] of handlers) process.on(signal, handler);
    process.on("exit", emergency);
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
