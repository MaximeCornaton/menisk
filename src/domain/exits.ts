// The end of a command. A command ends with a name of the table of its protocol, or with the status of a program
// it ran (`PassedThrough`); a number is made from either by the converter of that protocol, and only there. Pure:
// the tables are the facts (exit-codes.ts), this is the rule that reads them.

import { EXIT_CODES, GUARD_EXIT_CODES, HOOK_EXIT_CODES } from "./exit-codes.ts";
import { exitCodeOf, type NamedSignal } from "./signals.ts";

/**
 * The status of a program that ran, passed through as it said it. Made only by a reader of the end of a process
 * (`exited`, from the outside world) or by the screen on a signal it was given (`signalled`).
 */
export class PassedThrough {
  declare protected readonly brand: never;
  private constructor(readonly status: number) {
    // Frozen at birth: a status that was made cannot be made another by `Object.assign` or `defineProperty`.
    Object.freeze(this);
  }

  static exited(status: number): PassedThrough {
    return new PassedThrough(status);
  }

  static signalled(signal: NamedSignal): PassedThrough {
    return new PassedThrough(exitCodeOf(signal));
  }

  // The class is frozen too: its factories cannot be rewritten by `Object.assign`.
  static {
    Object.freeze(PassedThrough);
  }
}

/** How a command ends in a protocol: a name of its table, or the status of a program it ran. */
export type Ending<Name extends string> = Name | PassedThrough;

/** How an error that escapes a command ends, in the protocol the command speaks. */
export interface Escapes {
  /** A bug: the error nobody expected. */
  readonly crashed: Exit;
  /** A message said to the person. */
  readonly told: Exit;
}

/** The converter of one protocol. Its members are properties, not methods: a method parameter is bivariant. */
export interface Exits<Name extends string> extends Escapes {
  readonly exit: (ending: Ending<Name>) => Exit;
}

/** The number the system gets, made only by one of the three converters of this class. */
export class Exit {
  declare protected readonly brand: never;
  private constructor(readonly status: number) {
    Object.freeze(this);
  }

  /** The factory of a converter: private, so that no table but the three below can make an `Exit`. */
  private static converterOf<Name extends string>(
    table: Readonly<Record<Name, number>>,
    escapes: { crashed: NoInfer<Name>; told: NoInfer<Name> },
  ): Exits<Name> {
    const exit = (ending: Ending<Name>): Exit => {
      // A name is told from a status by its type, not by its class: a second copy of this module reads it right.
      const status = typeof ending === "string" ? table[ending] : ending.status;
      if (!Number.isInteger(status)) throw new Error(`not an exit status: ${String(status)}`);
      return new Exit(status);
    };
    return Object.freeze({ exit, crashed: exit(escapes.crashed), told: exit(escapes.told) });
  }

  static readonly run = Exit.converterOf(EXIT_CODES, { crashed: "catchAll", told: "forThePerson" });
  static readonly guard = Exit.converterOf(GUARD_EXIT_CODES, {
    crashed: "noGuard",
    told: "noGuard",
  });
  static readonly hook = Exit.converterOf(HOOK_EXIT_CODES, {
    crashed: "nonBlockingError",
    told: "nonBlockingError",
  });

  // The class is frozen too: its converters cannot be swapped by `Object.assign`.
  static {
    Object.freeze(Exit);
  }
}

export type RunEnding = Ending<keyof typeof EXIT_CODES>;
export type GuardEnding = Ending<keyof typeof GUARD_EXIT_CODES>;
export type HookEnding = Ending<keyof typeof HOOK_EXIT_CODES>;
