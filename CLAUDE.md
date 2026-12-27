# Menisk

Queues the heavy commands of coding agents by the memory each is expected to need, so that one machine does as much as it
can without filling up. Read `docs/architecture.md` before changing anything: it holds the layers and
how a command goes through them. `docs/internals.md` holds each mechanism, with its decisions and their reasons: read its
part on what you change. How a change is made, from its design to its release, is the skill `menisk-build` (`.claude/skills/`).

## Before adding anything

1. **Measure first.** A change starts from a figure and ends with the same figure measured again.
2. **The cheapest thing that works wins:** a setting of Claude Code or macOS, then less code, then code. Never a
   second mechanism for something that has one.
3. Every byte an agent reads and every millisecond of a command that runs on each call is a cost. Messages to
   agents are one line.

## Code

- One rule has one home and one test. Before writing a rule, look for it in `src/domain`.
- One entry point per act, one source of truth per fact, one small facade per concern that every caller goes
  through. No value, timing, curve or check written twice, no copy kept in step by hand. This holds for every
  line: the engine, the site, its CSS and its animations, the tests, the docs.
- Name every constant; no override chain (set, then revert); no cast or ignore to quiet the type checker.
- `src/domain` is pure: no file, no clock, no process. The outside world is in `src/adapters`, one file each.
  `tests/architecture.test.ts` enforces the layers; a new kind of mistake gets a new guard there.
- No install replaces a file of the person: Menisk adds its own lines to their settings and takes back only those.
  What a person prefers is theirs to keep, never here.
- Nothing names a company or a repository: those facts are data of the people who use it.
- Nothing is tuned for one Mac: a limit is computed from what macOS says of the machine (memory, cores, pressure).
- Small files with one job, names that say what things are. A comment gives a reason the code cannot show.
- No switch, no option nobody asked for, no dead code, no runtime dependency.
- The type checker is never silenced: no type assertion but `as const`, no `!` or `p!: T` or `let v!: T`, no `any`, no
  `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`, no `biome-ignore` of the rules that guard these. Type the code
  instead. A type argument given to a library that is typed by what it reads (`db.query<Row>` for the schema of the
  database, `closest<HTMLAnchorElement>` for the page) is a typed boundary, not an assertion. JSON is read by `parseJson`
  and a list is told by `isList` (both in `src/domain/json.ts`), which say `unknown`; the code narrows it, by a guard or by a reader. Biome enforces this
  (`biome/no-type-assertion.grit`, `biome/no-untyped-json.grit`, `noNonNullAssertion`, `noExplicitAny`) and
  `tests/type-checker.test.ts` the comments.
- A fix that opens a new hole means the design is wrong: change the design.
- In doubt, Menisk lets the work pass: a bug here must never block an agent.

## Before merging

- `bun run check` is green (lint, types, tests). A fixed bug has a test that fails without the fix.
- Every change is attacked by a reviewer with a fresh context first, the site included; most of all what
  decides who runs, stops a process or skips a check. How a page looks being approved is not the code being
  approved.
- Before asking for that review, read your own diff for anything written twice.
- A connection to a queue file is opened once per process by `Connections`; a wait is an act of `ACT_WAITS`.
- `docs/architecture.md`, `docs/internals.md` and `README.md` say what is true now. A change of `docs/usage.md` or
  `docs/architecture.md` is made in its French file too, or the build of the site refuses it.
- `bun run build --outfile <path>` makes the compiled program; the release workflow uses the same script.
