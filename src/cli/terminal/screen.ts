/**
 * A screen that is redrawn: the alternate screen of the terminal, a hidden caret, keys read one at a time.
 * It takes the terminal and always gives it back as it was: after `q` or Ctrl-C, after TERM, HUP or INT,
 * after an error, and around a suspend (Ctrl-Z) and the resume. Every escape sequence of this is here.
 */
import { writeSync } from "node:fs";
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

/** Writes the whole text, also when the terminal is slow to take it. */
function put(text: string): void {
  let rest = Buffer.from(text);
  for (let tries = 0; rest.length > 0 && tries < 1000; tries++) {
    try {
      rest = rest.subarray(writeSync(1, rest));
    } catch (error) {
      if ((error as { code?: string }).code !== "EAGAIN") return;
    }
  }
}

const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const;

/** Shows the picture until a key or a signal ends it; gives the exit code. Throws what the picture throws. */
export function showLive(picture: Picture, { every, suspend }: Options): Promise<number> {
  const { stdin, stdout } = process;
  return new Promise((resolve, reject) => {
    let taken = false;
    let finished = false;
    let suspended = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let shown = "";
    let size = "";

    const take = () => {
      stdin.setRawMode(true);
      stdin.resume();
      put(SCREEN_ON);
      taken = true;
      shown = "";
    };
    const give = () => {
      if (!taken) return;
      taken = false;
      put(SCREEN_OFF);
      stdin.setRawMode(false);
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
      put(
        FRAME_ON +
          (now === size ? "" : CLEAR_ALL) +
          HOME +
          lines.map((line) => line + CLEAR_LINE).join("\r\n") +
          CLEAR_BELOW +
          FRAME_OFF,
      );
      shown = frame;
      size = now;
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
      clearTimeout(timer);
      give();
      suspend();
    };
    const resume = () => {
      if (!suspended || finished) return;
      suspended = false;
      take();
      size = "";
      void tick();
    };
    const signalled = (signal: keyof typeof SIGNALS) => () => end(SIGNALS[signal], false);

    const detach = () => {
      clearTimeout(timer);
      stdin.off("data", onKey);
      stdin.off("end", onEnd);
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
      if (keepPicture) put(`${picture.last()}\n`);
      resolve(code);
    };
    const fail = (error: unknown) => {
      if (finished) return;
      finished = true;
      detach();
      give();
      reject(error);
    };
    const onEnd = () => end(0, false);

    const tick = async () => {
      try {
        await picture.look();
        draw();
      } catch (error) {
        return fail(error);
      }
      if (!finished && !suspended) timer = setTimeout(tick, every);
    };

    const handlers = (Object.keys(SIGNALS) as (keyof typeof SIGNALS)[]).map(
      (signal) => [signal, signalled(signal)] as const,
    );
    for (const [signal, handler] of handlers) process.on(signal, handler);
    process.on("exit", give);
    process.on("SIGTSTP", pause);
    process.on("SIGCONT", resume);
    stdin.on("data", onKey);
    stdin.on("end", onEnd);
    stdout.on("resize", draw);
    take();
    void tick();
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
