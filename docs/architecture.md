# Architecture

Menisk queues the heavy commands of coding agents by the memory each is expected to need, and shows where your tokens go. This page says how the program is built and why, for someone who may contribute or wants to trust it; every mechanism is told in full in [How Menisk works inside](internals.md).

## Layers

A layer imports only what is below it. The list goes from the top, which talks to you, to the bottom, which holds the rules.

1. **cli.** `src/cli` turns arguments into calls and results into text. It imports app, adapters and domain.
2. **app.** `src/app` holds the use cases, one file for each. It imports adapters and domain.
3. **adapters.** `src/adapters` is the outside world, one file for each part of it: the transcripts of Claude Code, the SQLite files, processes, the machine, git, the rules file. It imports domain.
4. **domain.** `src/domain` holds the rules: prices, cache rebuilds, usage, what a command is, the order of the queue, who may start. It imports nothing.

> [!IMPORTANT]
> `tests/architecture.test.ts` enforces the layers. A change that breaks them does not pass the checks, however small it looks.

The domain is pure: no file, no clock, no process. Time and the state of the machine come to it as values, so a rule about a full machine or a long wait is tested as plain data, without one.

- **One home.** A rule has one place in the code, and every caller asks it. The wait line, the live screen and the decision read the same answer, so they cannot disagree.
- **Ports.** Where the program asks something of the outside, it asks through a port, and an adapter answers. The queue, the system and the containers are such ports.
- **Nobody is named.** Nothing in the repository names a company, a repository or a person. Those are facts of the people who use Menisk, and they stay in their own files.

A few names recur in the code. `enterQueue` is the one factory of a job that arrives in the queue, `penOf` the one of what a terminal page is drawn with, and `lineJudge` the one of what judges the commands of a shell line, for the hook and `explain`. The queue file is behind a port, `StoredQueue`: a facade in `src/adapters/queue` owns the connection, and a factory builds on it one repository for each part. A stop is one ladder that every caller climbs. Time is read through one facade, `src/adapters/clock.ts`, and each agent and each system is a strategy behind one shared shape.

## The path of a command

An agent has a heavy command to run: a full test suite, a type check, a build. Here is what happens to it.

1. **The agent asks.** Before each shell command, the agent calls the hook of Menisk.
2. **The hook looks.** A light command passes. A heavy one is refused, with the same command behind `menisk run --` to type instead.
3. **The queue decides.** The job waits until the machine has room for the memory it is expected to need.
4. **It runs.** The command gets its input, its output and its exit code as usual.
5. **Menisk measures.** While it runs, its memory is read, with that of the processes it started.
6. **It ends.** The agent gets the result, and what the job needed is remembered for next time.

### Before the queue

The hook only refuses, it never rewrites a command and never allows one, so the agent keeps the last word on what it may run. When the hook is in doubt, the command passes: see [Hooks and agents](internals.md#hooks-and-agents).

What an agent is told of a command, and which answer comes before which, is one pure function (`src/domain/advice.ts`). The hook and `menisk explain` both ask it and each says it in its own words, so the two cannot disagree.

Naming a command is not reading a line of text. Menisk looks behind the wrappers in front of it and finds the rule that speaks of it: see [What a command is](internals.md#what-a-command-is). Your own rules live in `~/.menisk/rules.json`, and their fields are listed in [Your own rules](usage.md#your-own-rules). For the tools of the other languages, what is heavy is data (`src/domain/tools.ts`) with one reader (`src/domain/tool-reading.ts`), and `src/domain/heard.ts` says which lines the hook has to judge: see [The tools of the table](internals.md#the-tools-of-the-table).

### In the queue

There is no daemon. Each `menisk run` reads one shared file and decides with the same pure function as every other, so there is no server to start, to crash or to keep up to date: see [Who starts, and who passes](internals.md#who-starts-and-who-passes).

Every job waits in one queue with one memory budget. A job that does not fit is not passed for ever: its room is kept for it. Sessions take their turns, so one busy agent does not starve the others: see [Turns between sessions](internals.md#turns-between-sessions).

The estimate comes from what the same command took before, and from commands like it while it has no past of its own: see [How memory is expected](internals.md#how-memory-is-expected). The room comes from the machine itself and, on a Mac, from the [mode](usage.md#menisk-mode): see [What a machine takes](internals.md#what-a-machine-takes).

The person sees why a job waits, and an agent reads the same reason in a shorter line: see [The live screen and the plain output](internals.md#the-live-screen-and-the-plain-output).

### While it runs

An agent may kill a command without warning. Menisk keeps the processes of a job together so that they end together, and so that a killed wrapper does not leave a build running behind its back: see [A job and its processes](internals.md#a-job-and-its-processes).

A job that runs inside another job does not wait for a second place, which would never come: see [A place, and the job inside a job](internals.md#a-place-and-the-job-inside-a-job).

The system has the last word on memory. A job that grows far past what the machine can hold is stopped, and every place ends at some point: see [Memory, and the guard](internals.md#memory-and-the-guard).

### When something goes wrong

Menisk is a helper, so it must not be the reason a command cannot run. A queue that cannot be read or written sends jobs beside it, without starting them all at once: see [A queue that cannot be used](internals.md#a-queue-that-cannot-be-used).

The installed program and a newer one may use the same file at the same time, so the file only changes in ways both understand: see [Two versions on one file](internals.md#two-versions-on-one-file).

The history of what ran is written apart from what decides, so losing it changes no decision: see [History](internals.md#history). What is kept of a command line has its secrets hidden first: see [How a secret is hidden](internals.md#how-a-secret-is-hidden).

## Two systems, one port

The program runs on macOS and on Linux, and the rules are the same on both.

What Menisk asks of a system is one port, `System` in `src/domain/system.ts`: the processes and their memory, the machine and its pressure, and a few acts such as keeping the machine awake. `src/adapters/system.ts` is the one place that picks an implementation, `src/adapters/macos` or `src/adapters/linux`.

The queue reads the processes and the memory from the system itself, with no tool in between. Only `menisk status` asks a tool, for what it shows: `ps`, to name the sessions, and on a Mac `top`, for the memory of a process that belongs to another user (see [Who holds the memory](internals.md#who-holds-the-memory)). An answer that is missing is an error, never an empty one, because "I could not tell" and "nothing runs" lead to opposite decisions.

The two systems do not tell the same things, and Menisk says so rather than guess: see [Two systems](internals.md#two-systems). What can still escape the count is listed in [Known limits](internals.md#known-limits).

## Install and hooks

One hook in the settings of each agent connects it, and a settings file keeps every other value it had.

The install line downloads the program for your system, checks it, puts it in place and runs `menisk install`: see [The install line](internals.md#the-install-line).

Each agent has one file in `src/adapters/agents`, with everything that is about it. No file outside that folder names an agent, but for what reads the transcripts and the prices of Claude Code, so a new one is a file and a line in the list: see [What each agent was written from](internals.md#what-each-agent-was-written-from).

The hook line holds no path of your machine and is the same for every agent:

```sh
"$HOME/.local/bin/menisk" hook || exit 0
```

The `|| exit 0` matters. A hook that fails must be a silent pass, or a broken Menisk would block every command of the agent.

Menisk copies a settings file before it changes it, and rewrites only the lines it wrote itself: see [The hook in a settings file](internals.md#the-hook-in-a-settings-file). `menisk update` runs the same installer as the first install, and `menisk status` tells a person when a newer version exists: see [Updates](internals.md#updates).

## What runs beside the queue

The hook runs before every shell command of every agent, so it is the part that must be the most careful.

It has no list of heavy commands of its own. It asks the rules and the history of the queue, so a command that the queue would take is the one that is refused, and a refusal carries what the agent needs to type it again: see [What the hook does](internals.md#what-the-hook-does).

It is built to get out of the way. What it cannot read, or cannot decide in time, passes: see [In doubt the command passes](internals.md#in-doubt-the-command-passes).

A person's rule that refuses a command must hold although the queue puts words before it. So the hook asks one more question of a command it is about to refuse, and of a queued form typed by the agent: can a deny or ask rule of the person speak of it? One pure module answers (`src/domain/person-rules.ts`), behind one door (`src/app/refusals-on.ts`); each agent's file gives its rules through one port, and `src/adapters/session-folders.ts` says where to look: see [The rules of a person](internals.md#the-rules-of-a-person).

It also never fetches anything. The hook and `menisk run` cannot reach the network, and a test holds that.

## What a pass is worth

A check that already passed on the same files need not run again, but only when Menisk can tell what "the same" means.

A pass is kept for checks that say so in their rule, and no general rule does, because Menisk cannot prove that a command reads nothing but the files of the repository. The content of the worktree is read again when a pass answers: see [Kept passes](internals.md#kept-passes).

> [!WARNING]
> A pass does not compare what git ignores, the variables of the caller or the versions of the tools. The line that answers with a pass says so, and `--fresh` runs the check anyway.

This is why a check you trust is something you declare in `rules.json`, not something Menisk guesses.

## Tokens

`menisk tokens` reads what Claude Code already wrote and says where the tokens went.

The transcripts are the source of truth. Menisk builds an index of counts from them, which can be deleted at any time: see [Tokens and prices](internals.md#tokens-and-prices).

Amounts are dollars at API prices, so models can be compared. On a subscription it measures consumption, not a bill. A model Menisk does not know is never shown as free.

The largest cost to watch is often context that the cache already held and that is paid again. Menisk gives one advice about it, computed from calls that did take place rather than from a guess: see [How the advice is worked out](internals.md#how-the-advice-is-worked-out).

## Working on Menisk

Read this page before you change anything, then the part of [How Menisk works inside](internals.md) that covers what you touch.

```sh
bun install
bun run check    # lint, types, tests
bun scripts/test.ts ./tests/docs.test.ts
bun run build --outfile menisk
bun run site
```

The first line installs the tools, the second runs what GitHub runs, the third runs one test file, the fourth builds the program as a release does, and the last shows the home page of the site live on your machine. A pull request is checked on Linux, a release on every system it ships for.

> [!TIP]
> Run tests through `bun run check` or `scripts/test.ts`. A plain `bun test` from the root is refused, and from a subfolder it keeps a shorter time limit that ends the tests which start programs.

The door gives the whole run one folder for its temporary files (`TMPDIR`) and removes it when the run ends, even by a signal: what a test leaves there goes with it. A program that a test detached is not stopped, and the folder goes from under it; if the folder cannot go, the run says so. Such a program, when it is told to stop, can write its home again and so bring the removed folder back. A signal that the door does not hear, as SIGQUIT or `kill -9`, leaves the folder.

The program is TypeScript on Bun, compiled to one file. How a version is prepared, built and published is in [Releases](internals.md#releases).

Before a change is done, ask what else says the same thing. A rule that lives in two places will drift, and the tests are written to catch several of those cases.

## This site

The pages of this site are made from the files of the repository, so the site and GitHub say the same thing.

This page, the user guide and the legal page are Markdown: `docs/architecture.md`, `docs/usage.md` and `site/legal.md`, each with its French file. The text engine in `site/kit/build` writes their words into the HTML at build time, in one shell, `site/reading.html`. Its one script, `site/reading.ts`, draws only what stands around the text.

A switch leads from one doc to the other, and a link under the text leads to its file on GitHub. What the site shows of the queue is computed by the program's own code, so a drawing cannot promise something the program does not do: see [The site](internals.md#the-site).

- **Same shapes.** The engine draws remarks, short facts, steps, folds, code and tables from plain Markdown, and refuses what it cannot draw.
- **Two languages.** The French file has the same blocks in the same order, and the build refuses it otherwise.
- **A stamp.** The last line of a French file names the version of the English one it follows.

To change a page, change its Markdown, then look at it in `site/dist`, where `bun run site:build` writes every page. A change in English is followed by one in French, and the build tells you when they differ.
