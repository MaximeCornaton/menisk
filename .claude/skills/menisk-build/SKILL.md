---
name: menisk-build
description: How a change to Menisk is designed, written, checked, reviewed and released. Use before you write or review any change to its engine, hook, site, tests, scripts or pages, whatever folder the conversation was started in.
---

# Change Menisk

The rules are in `CLAUDE.md`, the shape in `docs/architecture.md` and the reasons in `docs/internals.md`, at the root of
this repository: read the first two, then the part of the third on what you change. This is the way to work with them.

## The bar, for every line

Engine, site, tests, scripts and pages alike. A small change is no exception.

- **Clean architecture.** Four layers, each importing only what is below it: `cli`, `app`, `adapters`, `domain`. Each
  module has one responsibility. What decides is pure, what acts decides nothing.
- **One source of truth.** A fact is kept or computed in one place. What can be derived is not kept.
- **One point of access.** Everyone goes through the facade of a concern: `Connections` for a file of the queue,
  `lookThenAct` for a look at it, `cli/terminal/` for what is drawn. Nobody reaches behind it.
- **An interface before what is behind it.** The domain says what it needs as a type (a port), an adapter answers it,
  and the caller is given it, so a test gives another.
- **A design pattern on purpose**, named in `docs/architecture.md`: facade, port and adapter, repository, strategy for
  each agent and each system, a factory where an object is made with care (`penOf`, `enterQueue`). A plain function when
  it is enough.
- **Logic without a hole.** Every state and every order of events has an answer that was thought of, not met.
- **No repetition**, of a rule, a value, a sentence, a query or a test helper.
- **No makeshift.** No special case, no patch on a symptom, no switch, nothing set then taken back, no type assertion.
  The root is fixed, in its home, with a guard so that the class of fault cannot come back.
- **A clean repository.** No dead file, no stale page, no branch or note left behind.

## The way

1. **Start from a figure or a proven fault**, and end with the same figure measured again. No figure, no change.
2. **Find its home** before you write.

   | What you add | Its home |
   | :- | :- |
   | a rule: who runs, what a command is, when a place ends | `src/domain`, a pure function; the queue is decided by `decide` alone |
   | something asked of the system, git, a file or an agent | `src/adapters`, one file each, behind a type of the domain |
   | what a person or an agent can do | one file of `src/app`, one command of `src/cli` |
   | how something is shown | a block of `cli/terminal/blocks.ts`; a command never pads, colours or picks a unit |
   | a wait on the queue | an act of `ACT_WAITS`, never a loop of its own |
   | a new kind of mistake | a guard: `tests/architecture.test.ts`, or a rule in `biome/` |

   Nothing fits: the shape is wrong. Say so and change the shape first.
3. **Design before code** when it decides who runs, stops a process, skips a check or writes to the queue. A note of one
   page: the model, the figures, what an older version on the same queue does, what a crash at each step leaves. Have it
   attacked by a reader who did not write it. A fix that opens a new hole means that the design is wrong: stop patching.
4. **Look for two homes** in your own diff: is anything written, computed or decided twice, the site and the tests
   included? Fix it before you show it.
5. **Check.** The test is red without the change: put the fault back and see it. One file at a time:

       menisk run -- bun scripts/test.ts <file>

   Then `bun run check`, or its run in CI. Never on the real `~/.menisk`: a test makes a home of its own.
6. **Have it reviewed** by an agent with a fresh context, told to break it and to answer GO or NO GO for one commit.
   What it finds is fixed at its root, then checked again.
7. **Merge** a branch that holds all of main (main moved: merge it in and check again), green on its pull request and on
   every machine (`gh workflow run check.yml --ref <branch>`), both on the exact commit that is merged:
   `gh pr merge <n> --merge --match-head-commit <sha>`. Never force a pushed branch.
8. **Release** with `bun run release <version>`: the notes say what a person sees, with no figure that a measure does not
   carry, and nothing is public until a person publishes the draft.
