/**
 * A screen that is redrawn: the alternate screen of the terminal, a hidden caret, keys read one at a time.
 * It takes the terminal and always gives it back as it was: after `q` or Ctrl-C, after TERM, HUP or INT,
 * after an error, and around a suspend (Ctrl-Z) and the resume. Every escape sequence of this is here.
 */
import { PassedThrough } from "../../domain/exits.ts";
import { ENDING_SIGNALS } from "../../domain/signals.ts";
import type { TerminalModes } from "../../domain/terminal-modes.ts";
import { CSI, SGR } from "./escapes.ts";
import { loopOf } from "./loop.ts";
import { type Event, moved, type Phase } from "./phase.ts";
import { cells, head } from "./width.ts";
import { terminalStalled, terminalWriter } from "./writer.ts";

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
const COLOUR = new RegExp(`(${SGR})`);

const CTRL_C = 3;
const CTRL_Z = 26;
/** The keys that leave the screen: `q`, `Q` and Ctrl-C. */
const QUIT_KEYS: ReadonlySet<number> = new Set([
  CTRL_C,
  ...[..."qQ"].map((key) => key.charCodeAt(0)),
]);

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
  /** The modes of the terminal, taken while the screen is on it. */
  modes: TerminalModes;
  /** Stops this process until the shell continues it. */
  suspend: () => void;
}

/** How long the terminal gets to take the bytes that give it back: the process waits for no more. */
export const GIVE_BACK_WAIT = 2000;

/**
 * How a screen was left: by a key, which is the person's own end, whatever the terminal does after, or by a signal,
 * which ends as a program does by it. A terminal that went away or could not be given back is a hangup.
 */
type LeftBy = "passed" | PassedThrough;

/** How a screen ends: how it was left, and whether the last picture stays, or with an error. */
type Closing = { left: LeftBy; keepPicture: boolean } | { error: unknown };

const LOST: Closing = { left: PassedThrough.signalled("SIGHUP"), keepPicture: false };

/**
 * Shows the picture until a key or a signal ends it; gives how it was left. Throws what the picture throws.
 *
 * Every cause of an end (a key, a signal, the loss of the terminal, a reading or a drawing that throws) goes through
 * `finish`: the first one wins, and the screen never exits the process. A terminal that stopped taking output is a
 * fact of the writer (`terminalStalled`) that the exit of the program acts on, for every ending alike.
 */
export function showLive(picture: Picture, { every, modes, suspend }: Options): Promise<LeftBy> {
  const stdin = process.stdin;
  const stdout = process.stdout;
  return new Promise((resolve, reject) => {
    let phase: Phase = "running";
    /** Moves to what follows `event`, and says whether it did: an event that does nothing here is ignored. */
    const go = (event: Event): boolean => {
      const next = moved(phase, event);
      if (next) phase = next;
      return next !== undefined;
    };
    // Whether the terminal is on this screen: it is until the give-back begins.
    let ours = false;
    // The give-back of the terminal, one for everyone that asks, a pause and an ending alike.
    let handedBack: Promise<void> | undefined;
    let behind = false;
    let shown = "";
    let size = "";
    const lost = () => void finish(LOST);
    const writer = terminalWriter({
      gone: lost,
      // A picture that came while the terminal was still taking the last one is drawn now.
      free: () => {
        if (!behind) return;
        behind = false;
        draw();
      },
    });

    const take = () => {
      modes.take();
      stdin.resume();
      writer.write(SCREEN_ON);
      ours = true;
      handedBack = undefined;
      shown = "";
    };
    /**
     * Gives the terminal back: waits for it to take the bytes that do it, a while, then puts its modes back, which
     * waits for nothing.
     */
    const give = (): Promise<void> => {
      handedBack ??= (async () => {
        ours = false;
        // Nothing more is asked for from here on: what is typed now is for whoever has the terminal next, the shell
        // of the person, and a byte read by a screen that is leaving would be lost to it.
        stdin.pause();
        await writer.flush(SCREEN_OFF, GIVE_BACK_WAIT);
        modes.giveBack();
      })();
      return handedBack;
    };
    /** The one entry of every drawing: what the picture throws ends the screen like any other cause. */
    const draw = () => {
      if (phase !== "running") return;
      try {
        paint();
      } catch (error) {
        void finish({ error });
      }
    };
    const paint = () => {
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
        if (QUIT_KEYS.has(byte)) return void finish({ left: "passed", keepPicture: true });
        if (byte === CTRL_Z) return void pause();
      }
    };
    /** Stops this process, with the terminal given back first; a terminal that cannot be given back ends the screen. */
    const pause = async () => {
      if (!go("pause")) return;
      refresh.stop();
      await give();
      // An ending came while the terminal was being given back: it owns the terminal, and nothing stops.
      if (phase !== "suspending") return;
      if (terminalStalled()) return void finish(LOST);
      go("handedBack");
      suspend();
    };
    const resume = () => {
      if (!go("resume")) return;
      try {
        take();
      } catch {
        // The terminal cannot be taken again: as when it cannot be given back, the screen is lost.
        return void finish(LOST);
      }
      size = "";
      refresh.start();
    };

    const detach = () => {
      stdin.off("data", onKey);
      stdin.off("end", lost);
      stdin.off("close", lost);
      stdout.off("resize", draw);
      process.off("exit", emergency);
      process.off("SIGTSTP", pause);
      process.off("SIGCONT", resume);
      for (const [signal, handler] of handlers) process.off(signal, handler);
    };
    /**
     * The one end: whatever the cause, the terminal is given back once, and what stays on it goes after. The
     * listeners stay until all of it is settled, so that a signal during the give-back is one more ending that does
     * nothing, never the default action of the process with the terminal still taken.
     */
    const finish = async (first: Closing) => {
      if (!go("finish")) return;
      refresh.stop();
      let closing = first;
      let last = "";
      if ("left" in closing && closing.keepPicture) {
        try {
          last = `${picture.last()}\n`;
        } catch (error) {
          closing = { error };
        }
      }
      await give();
      // In its own mode again, so that its lines end as the terminal expects; not to a terminal that is stalled.
      if (last && !terminalStalled()) await writer.flush(last, GIVE_BACK_WAIT);
      writer.close();
      detach();
      go("closed");
      if ("error" in closing) reject(closing.error);
      else resolve(closing.left);
    };
    /** What gives the terminal back when the process exits with the screen still taken: one try, nothing waits. */
    const emergency = () => {
      if (!ours) return;
      modes.giveBack();
      writer.lastTry(SCREEN_OFF);
    };

    const refresh = loopOf(
      () => picture.look(),
      draw,
      every,
      (error) => void finish({ error }),
    );

    const handlers = ENDING_SIGNALS.map(
      (signal) =>
        [
          signal,
          () => void finish({ left: PassedThrough.signalled(signal), keepPicture: false }),
        ] as const,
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
