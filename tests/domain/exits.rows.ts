// The type-level rows of the end of a command: what tsc must refuse and what it must accept. A row that stops
// being true is TS2344 in `tsc --noEmit`, which `bun run check` runs; nothing here is run and nothing is silenced.
// Each row asserts an assignability fact, so it pins the reason of the refusal, not just "some error on this line".
//
// What tsc does not see, and who covers it: an `any` (an `Object.create(null)` is a `RunEnding` for tsc, and the
// converter throws on it at run time: tests/domain/exits.test.ts), `Reflect.construct` and
// `Object.getPrototypeOf(x).constructor` (they reach a private constructor, and the converter takes the integer
// they give), the text of the exit places and of the readers of a status (tests/architecture.test.ts), and a status
// copied into a variable of another name.

import type { Entry, entry } from "../../src/cli/commands.ts";
import type { hook } from "../../src/cli/hook.ts";
import type { EXIT_CODES, GUARD_EXIT_CODES, HOOK_EXIT_CODES } from "../../src/domain/exit-codes.ts";
import type {
  Escapes,
  Exit,
  Exits,
  GuardEnding,
  HookEnding,
  PassedThrough,
  RunEnding,
} from "../../src/domain/exits.ts";

type IsAssignable<A, B> = [A] extends [B] ? true : false;
type Refused<A, B> = IsAssignable<A, B> extends true ? false : true;
type Expect<T extends true> = T;

type RunConverter = Exits<keyof typeof EXIT_CODES>;
type HookConverter = Exits<keyof typeof HOOK_EXIT_CODES>;
type GuardConverter = Exits<keyof typeof GUARD_EXIT_CODES>;
type PassedOnly = Exits<"passed">;

// A command is registered by `entry.run`, `entry.hook` or `entry.guard`, each with the loader of its protocol: there is
// no call that takes the protocol as a value, so a union of two protocols is not writable.
type MadeUpEntry = { escapes: Escapes; load: () => Promise<() => Promise<Exit>> };
type Protocols = keyof typeof entry;
type ProtocolCaller = (protocol: Protocols, load: () => Promise<() => RunEnding>) => Entry;
type RunLoader = Parameters<typeof entry.run>[0];

export type Rows = [
  // A number, or a word that is no name of the table, is no ending.
  Expect<Refused<1, RunEnding>>,
  Expect<Refused<0 | 1, RunEnding>>,
  Expect<Refused<number, RunEnding>>,
  Expect<Refused<string, RunEnding>>,
  Expect<Refused<number, HookEnding>>,
  Expect<Refused<number, GuardEnding>>,
  // A name of another table is no ending of this one.
  Expect<Refused<"nothingToSay", RunEnding>>,
  Expect<Refused<"runaway", HookEnding>>,
  Expect<Refused<"passed", GuardEnding>>,
  // A status is made by a reader, and a shape that looks like one is not one.
  Expect<Refused<{ status: number }, RunEnding>>,
  Expect<Refused<{ status: number } & { succeeded: boolean }, RunEnding>>,
  Expect<Refused<{ status: number }, Exit>>,
  Expect<Refused<number, Exit>>,
  Expect<Refused<PassedThrough, Exit>>,
  // Nothing outside the factories constructs either.
  Expect<Refused<typeof PassedThrough, new (status: number) => PassedThrough>>,
  Expect<Refused<typeof Exit, new (status: number) => Exit>>,
  // The factory of a converter is private.
  Expect<Refused<"converterOf", keyof typeof Exit>>,
  // A converter is of its own table: another table's, or one that knows fewer names, is not it.
  Expect<Refused<PassedOnly, RunConverter>>,
  Expect<Refused<HookConverter, RunConverter>>,
  Expect<Refused<RunConverter, HookConverter>>,
  Expect<Refused<GuardConverter, RunConverter>>,
  Expect<Refused<typeof Exit.hook, typeof Exit.run>>,
  Expect<Refused<typeof Exit.run, typeof Exit.hook>>,
  Expect<Refused<typeof Exit.guard, typeof Exit.run>>,
  // A command is registered by the maker of its protocol: no call takes a protocol as a value, a made-up entry is no entry, and a loader of another protocol is refused.
  Expect<Refused<typeof entry, ProtocolCaller>>,
  Expect<Refused<typeof entry.hook, typeof entry.run>>,
  Expect<Refused<MadeUpEntry, Entry>>,
  Expect<Refused<() => Promise<typeof hook>, RunLoader>>,
  // Controls: what must be accepted.
  Expect<IsAssignable<"passed", RunEnding>>,
  Expect<IsAssignable<PassedThrough, RunEnding>>,
  Expect<IsAssignable<keyof typeof EXIT_CODES, RunEnding>>,
  Expect<IsAssignable<keyof typeof HOOK_EXIT_CODES, HookEnding>>,
  Expect<IsAssignable<keyof typeof GUARD_EXIT_CODES, GuardEnding>>,
  Expect<IsAssignable<RunConverter, PassedOnly>>,
  Expect<IsAssignable<typeof Exit.run, RunConverter>>,
  Expect<IsAssignable<typeof Exit.hook, HookConverter>>,
  Expect<IsAssignable<typeof Exit.guard, GuardConverter>>,
  Expect<IsAssignable<"run" | "guard" | "hook", keyof typeof Exit>>,
  Expect<IsAssignable<Protocols, keyof typeof Exit>>,
  Expect<IsAssignable<() => Promise<(args: string[]) => RunEnding>, RunLoader>>,
  Expect<IsAssignable<Entry, Entry>>,
];
