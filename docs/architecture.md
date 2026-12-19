# Architecture

Menisk fills one machine to its limit, never over it, and shows where your tokens go.

> [!NOTE]
> Read this page before changing anything: it holds the layers, the decisions and their reasons.

## Layers

![The four layers of Menisk: cli, app, adapters, domain. A layer imports only what is below it.](layers.svg)

| Folder         | Holds                                                                                                                                                                                                                  | May import       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `src/domain`   | The rules: prices, cache rebuilds, usage; what a command is, the order of the queue, who may start. Pure functions, no file, no clock.                                                                                 | nothing          |
| `src/adapters` | The outside world, one file each: Claude Code transcripts, the SQLite databases, processes, the machine, git, the rules file. Beside them, `macos/`, `linux/` and `windows/` hold the three ways to answer what the system is asked. | domain           |
| `src/app`      | One file per use case.                                                                                                                                                                                                 | domain, adapters |
| `src/cli`      | Arguments in, text out.                                                                                                                                                                                                | all of them      |

> [!IMPORTANT]
> `tests/architecture.test.ts` enforces the table, that only `adapters/system.ts` reaches into `macos/`, `linux/` and `windows/`, that nothing outside `adapters/` reads which system this is (no `platform`, no `onWindows`, no `"win32"`: they ask a port or the `Dialect`), and that no word of a private list appears in the repository.

Nothing in the repository names a company, a repository or a person: those are facts of the people who use it, kept in their
own rules. The same test looks for the words listed in `~/.menisk/private-words.txt`, when the machine has one.

## Queue

A command goes through six steps. The rest of this section is the detail of each.

![The path of a command: the agent asks, the hook looks, the queue decides, it runs, Menisk measures, it ends.](command-path.svg)

- No daemon. Each `menisk run` decides for itself inside one exclusive transaction on
  `~/.menisk/queue.db`, with one pure function: `admit(waiting, running, machine)` in
  `src/domain/queue.ts`. Nothing else starts a job. A process asks again every 2 seconds. The answer is the
  list of all the jobs that may start now, and each process starts its own: the one asking does not wait for those
  before it to ask, since their place is already counted. Naming only the next one started about one job a second,
  whatever the room. Replayed on two windows of 24 hours of work (19 Dec 2026, about 5200 commands each), the mean
  wait of small jobs falls by about 40% (8.4 to 4.7 s, 10.1 to 6.1 s); large jobs wait the same and the memory
  used at once does not change.
- Two lanes, which do not wait for each other. The lane of a job is never declared: it follows from the
  memory it needs. The jobs of a lane are counted and weighed together, and one that needs more than its lane
  may use runs alone in it. A lane starts its first jobs, as many as fit together, and stops at the first that
  does not fit, so a large job is never overtaken for ever.
- What a machine can take has one home, `capacityOf` in `src/domain/machine.ts`: a pure function of its memory
  and its physical cores, with nothing to set by hand. Large jobs use five eighths of the memory. Each has as many
  threads as the square root of the cores, and there are as many at once as fill the cores about once. Small jobs
  share half of what is left, at most one for each core and at least two; one of them needs at most half of that
  share, never more than 1.5 GB. A 16 GB Mac with 10 cores runs three large jobs within 10 GB, with 3 threads
  each, beside small ones within 3 GB. Counted two at a time whatever their weight, small jobs waited 14 to 19 s
  on average, 48 s for one in ten, while two thirds of their share stayed unused; replayed on the same 50 minutes
  of work (17 Dec 2026), weighing them brings the wait under 1 s. `menisk status` shows the limits,
  `tests/domain/machine.test.ts` those of real Macs.
- Inside a lane, priority jobs first, then sessions in turns, the one served longest ago first. A session
  is one Claude Code or Codex process: its agents share its turns. One never served counts as served when its job
  arrived, so new sessions do not pass before an old one for ever. A job that starts before an older one of its
  session, because both fit, leaves it the turn (`isTurnOfSession`): else the older would lose its place. When one place is left for both lanes,
  the priority job has it, then the oldest. `tests/domain/queue.test.ts` simulates a machine that never
  catches up, at each level of pressure: every job starts after a bounded number of turns. Priority jobs
  are the exception, they pass as long as they come.
- A job is expected to need the highest peak of the last 10 runs of the same command, word by word, in the
  same folder of the same repository (its worktrees share their history). Until 3 of them passed, they may
  raise what its rule says and never lower it: a run that fails early needed little. Taking one pass of a
  light command as enough was replayed on 17 Dec 2026 and does not pay: 2% less total wait at 16 GB, three times more runs above their estimate. A job
  stopped on request is not counted. A command of Menisk itself (`menisk status`, not `menisk run`) has a
  rule of its own, small, so that it never waits behind real work.
- What only looks at the queue (the hook with its refusal, and `menisk explain`) reads the past runs through one
  function, `pastRuns` in `src/cli/past-runs.ts`: the database is opened to read only and creates nothing. The caller
  says how long it waits for a writer: 50 ms for the hook, 5 s for `explain`, and past that the queue is busy, in a sentence. A `QueueStore` is for what decides or writes, and `tests/architecture.test.ts` checks that
  neither the hook nor `explain` can reach one.
- Memory is measured. The wrapper reads the memory of the process tree of its command at once, then
  every 250 ms. It counts what was compressed or swapped; the resident size does not, and
  showed 0.3 GB for a type-check that needed 4 on a full machine.
- The system has the last word. Short of memory, large jobs run one at a time. Out of memory, a job starts
  only when none runs.
- Processes, memory and pressure are read from the system itself, never by starting `ps` or `sysctl`: a poll
  costs a few ms on a full machine, and a synchronous subprocess sometimes loses its output. Git is the only
  subprocess, asynchronous and outside of any transaction. An answer that is missing is an error
  (`NoAnswer`), never "nothing runs" or "nothing changed".
- A job that waits is not lost for one missing answer or a busy database: it asks again at the next turn.
  When its row is gone, alone or with the whole `queue.db`, it arrives again. Ids start at the time the
  database was created, so one from a deleted database never names a job of the next.
  SQLite tells a writer that the file was deleted, and a transaction that only reads on macOS only: the store
  also compares the file at its path with the one it opened.
- What a command is comes from rules, the first that applies: those of `~/.menisk/rules.json`, then the
  general ones of `src/domain/default-rules.ts`. The file is your own, and a wrong one stops
  every job with a message that names the rule. `status` and `explain` say when there is none.
- A place belongs to the wrapper and to the command it started: each row carries the pid and the start time
  of both, and a row whose two processes have ended is dropped in the same transaction as the decision. So
  a wrapper killed outright does not free the memory its command still uses.
- A place always ends (`src/domain/end-of-place.ts`). While the wrapper lives, its own timer rules, which
  does not count the sleep of the Mac: at the limit it stops the command, TERM then KILL, waits 30 seconds at
  most for the end, and leaves. A command run from a terminal has no container (see below): once its wrapper
  is gone, the next `menisk run` that waits, or `menisk status`, stops the process tree of the command when
  the limit has passed on the clock. A command in a container is never stopped by a sweep: see "A job
  container". The place of either is free 30 seconds after the limit even if something survives: macOS still
  counts that memory, and holds new jobs back.
- A job inside a job uses the place of its parent. `MENISK_JOB` in its environment names the parent; while
  that one runs, the inner job starts at once, with its own rule, refusals and time limit. It has no place of
  its own, on purpose: see the known limits.
- Once the command runs, its own exit code is what the caller gets. A queue that cannot record it says so on
  stderr.
- What a job lived is kept in `history` (`src/domain/history.ts`), apart from `run`: one row for each job that
  ended (passed, failed, time limit, stopped) with its class, lane, wait, run time, peak (none when it ended
  before its first measure) and estimate, and one for each command not run because a pass answered it, with the
  time that command usually takes (the median of its last 10 passes) and how long it waited for the run it
  followed. `menisk history` reads it: by lane and by class, how long jobs waited (median and 90th percentile),
  the largest peak, the runs that needed more than the estimate, the machine time passes saved.
  Rows older than 7 days are deleted by the insert of the next one. The session of each row (the Claude Code
  or Codex process) is in `history_session`, a table of its own, so that the waits
  and costs of sessions can be told apart; no decision reads it.
- The history is written in a transaction of its own, after the one that decides or ends a job, and its table is
  created there. What decides, frees a place, teaches an estimate or keeps a pass never depends on it: on a full
  disk the queue says it has not recorded the job, and the command, its estimate and its pass are as without a
  history. `menisk hook` never touches it.
- A job inside a job that runs has no row: its parent's place holds its time. One answered by a pass has a `kept`
  row like any other. Times are never below 0 when the clock is set back.
- `queue.db` is shared by the installed binary and a newer one for as long as old processes live. So a change
  of schema only adds: a table the old one does not know, and never a column, a constraint or a statement
  that the old one runs on a table it knows. `tests/adapters/coexistence.test.ts` runs the frozen schema and
  statements of the old one (`queue-store-v1.ts`) against the current ones, in both directions.
- A job gets the environment of its caller, plus `MENISK_JOB` and a limit on the threads and the workers of
  test runners and linters, which start one per core by default. The installed command is a binary compiled without the `.env` of the folder, by the `build` script of
  `package.json` (the release workflow runs the same one); see Install.

### Two systems, one port

The program runs on macOS, on Linux (x64 and arm64: a real machine, a virtual one, a container) and on Windows (x64). Everything it
asks of the system is the port `System` of `src/domain/system.ts`: every pid, and for a pid its parent, its start,
its program and its memory; for the machine its memory, its physical cores and its memory pressure. Nothing else
differs: the rules of `src/domain` are the same, and `adapters/system.ts` is the one place that chooses.

- macOS (`adapters/macos`): calls of `libproc` and `sysctl`, unchanged. The footprint is what Activity Monitor shows.
- Linux (`adapters/linux`): files of `/proc` and `/sys/fs/cgroup`. `parse.ts` is pure and tested on text as the
  kernel writes it (`tests/adapters/linux-parse.test.ts`); `system.ts` reads the files.
  - A zombie has ended: the state of `/proc/<pid>/stat` (Z, X) is read as no process. The name of the program is
    between parentheses and may hold both, so the fields are counted after the last `)` (proc(5)).
  - A process is its pid and its start, which Linux counts in ticks after the boot. The boot id comes first
    (`<boot_id>:<ticks>`): the same pid and ticks after a reboot is not the same process.
  - Memory is `Pss` plus `SwapPss` of `smaps_rollup`: a shared page counts once in all, and swapped memory counts.
    When it cannot be read (another user, a sandbox, an old kernel), `VmRSS` plus `VmSwap` of `status` replaces it:
    it counts a shared page for each process that maps it, so it never says less.
  - A container's limits count more than its hardware: the smallest `memory.max` or `memory.high` and the
    smallest `cpu.max` of the cgroup of the process and of every one above it. Without cgroup v2 they are
    unknown, so the machine says so (`NoAnswer`) rather than take its host's memory for its own. The cores are
    physical: the cpus the process may run on, with the threads of one core counted once
    (`thread_siblings_list`; a machine that does not describe its topology counts each cpu as a core).
  - Pressure is the worst of everything known (`pressureOf` in `parse.ts`). PSI tells that tasks wait, not that
    the memory is full, and with no swap the kernel often kills before anything waited. So: the PSI of the
    machine and of the cgroup of the process (warning from 10% of the last 10 seconds in which some task
    waited, critical from 10% in which every task waited at once; the average over 10 seconds moves within
    the 2 seconds a waiting job asks again); and what is left, of the machine (`MemAvailable`) and of every
    cgroup with a limit (limit - `memory.current` + `inactive_file`, which the kernel drops first): warning under
    a tenth of it, critical under a twentieth. These thresholds are judged, not measured.
  - `nice -n 10`, found in the path (without one, the command runs at its own priority), and the signals
    (`TERM`, then `KILL`) are the same on both: they need no port.
- The cost of one reading of `smaps_rollup`, measured by `tests/adapters/linux-live.test.ts` on the machines of GitHub:
  0.4 to 1.6 ms for a small process, 7 ms (arm64) to 30 ms (x64) for one that holds 2 GB, because the kernel walks its
  page tables. A tree of large processes can then take more than the 250 ms between two readings. Should it show,
  the next step is to read the large ones less often (the memory of a process changes slowly), not to read `status`,
  which counts shared pages twice.

- Windows (`adapters/windows`): `kernel32` and `ntdll` through `bun:ffi` (a HANDLE is a `u64`). `parse.ts` is pure and
  tested on the bytes the system writes; `win32.ts` holds the calls; `job.ts` the Job Object; `containers.ts` the port.
  Memory is what the job's processes hold; the machine's figures are the ones Windows gives (checked against CIM in
  the release workflow). Only `adapters/system.ts` reads `process.platform`: a test guards it.

### Install

Nobody's file is ever replaced, and Menisk holds no preference of anyone.

- `install.sh` (POSIX sh) is what a stranger runs. It names the program for the system (`uname`), downloads it and
  `SHA256SUMS` from the latest release, checks the sha256, runs the program once (`--version`), renames it into
  `~/.local/bin` (downloaded beside its place, so the rename is on one disk and a running job keeps the file it
  started from), then runs `menisk install`. It is a set of functions started by its last line, so a download cut
  short runs nothing. `MENISK_BASE_URL` points it at another folder: for its tests only.
- `install.ps1` (PowerShell 7 or Windows PowerShell 5.1, one block that ends by starting it) is the same on Windows:
  it checks the checksum of `menisk-windows-x64.exe`, runs it once, and puts it in `.local\bin` of the home that Git
  Bash reads as `$HOME` (`programHome`, a rule of the `Dialect`, also kept by the script: `HOME`, else
  `HOMEDRIVE` and `HOMEPATH` when that folder exists, else the profile). Windows refuses to overwrite a program that
  runs but lets it be renamed, so the old one is moved aside (`.menisk-old-*.exe`), the new one renamed into its
  place, and the old one put back if that fails. A copy that is still running stays until the next install, which
  begins by putting the program back when it is missing (an install that was cut), then deletes the asides and
  the work folders (`.menisk.*`) of an install that was cut. `menisk uninstall` lists the asides with the program.
- `menisk update` has no installer of its own. `adapters/release.ts` asks which release is the latest (a `HEAD` on
  `releases/latest`, whose redirect names the tag: no API, no token, nothing sent but the request) and reads files of
  that release, with every redirect kept on https; `adapters/installer.ts` hands the fetched `install.sh` to `sh` and
  lets its output through, but only a script that starts with `#!/bin/sh` and ends with the installer's last line, and only
  from the program the installer placed (`isPlacedProgram`). Nothing else downloads, checks or places: the checksum and the rename stay in `install.sh`,
  tested once. Another system adds its installer (a script and the way to run it) in `adapters/installer.ts` only.
  The release is `https://github.com/.../releases/latest`, or the folder `MENISK_BASE_URL` names (https or file),
  with a `VERSION` file where GitHub has the redirect: it is what makes both commands testable offline.
- `menisk status` ends with a line when a newer version is out (`app/update-notice.ts`). When to ask is one pure
  function (`isDue`, once in 24 hours, `src/domain/update-check.ts`), versions are compared by semver in
  `src/domain/version.ts`. The time and the last answer are one row of `update_check` in `queue.db`: a table of its own,
  created by the first read or write, as `history` is, so an older menisk is not affected
  (`tests/adapters/coexistence.test.ts`). A question that fails counts as asked and keeps the last answer. The
  question waits 1.5 s and any failure is silent. A person at a terminal gets the line and the question;
  a pipe (an agent) gets neither, and `--json` only the remembered version, because an agent would read "menisk update" as an
  order. The day is claimed in the transaction that finds it due, before the question. `MENISK_NO_UPDATE_CHECK` turns it off, read in `cli/update-notice.ts`
  only. `tests/architecture.test.ts` checks that no file but `adapters/release.ts` holds network code, and that
  `menisk hook` and `menisk run` cannot reach it.
- `menisk install` and `menisk uninstall` add and take back one hook, before the shell command, in the file of each
  coding agent whose folder exists. `src/adapters/agents/` holds one file per agent (`claude.ts`, `codex.ts`,
  `gemini.ts`, `copilot.ts`), each with everything about it: its folder and file, the shape of its
  hook (`groupedShape` or `flatShape`, where `event`, shell tool, timeout in its unit, and whether a failing hook
  refuses decide the line), how its question is read (`ask`, which returns nothing for what it does not send),
  how a refusal is answered (`answer`), its process, and what the person must still do. `index.ts` lists them, and no
  file outside that folder names an agent (a test reads every source file for it, but the files that read Claude Code
  transcripts). A file that only Menisk writes (`own`, Copilot's) is deleted by uninstall once nothing else is in it, with no copy kept, and its leftovers and the `hooks/` folder, if empty, go too. A new agent is a file there and a line in that list. The rules for the file are shared and pure, in
  `src/domain/hook-file.ts`, and take the shape as an argument.
  The stored line holds no path, so no home can break it: `"$HOME/.local/bin/menisk" hook || exit 0` (the same for every agent: a failure is a
  silent pass, exit 0 and nothing on stdout). "Ours" is an exact set of forms Menisk wrote (that line, the line of
  the versions before it that ended on `|| exit 1`, and older ones: one program path, ` hook`, optional
  ` || exit 1`), and install rewrites each of them to the line and says it updated it;
  anything else, such as a guard line of the person that also calls `menisk hook`, is theirs and is never changed or
  removed. Our hook counts as present only under a matcher that covers the shell tool (a flat entry with a matcher does not count). Uninstall removes only what install may
  have added: an empty `hooks` or `PreToolUse` that holds nothing of ours stays. Settings come back unchanged as the
  same object, so nothing is written. `adapters/hook-file.ts` reads and writes: no folder means no agent;
  a link (the folder, a folder on the way to the file, or the file), a file that is not strict UTF-8 JSON, or one that does not give back the same
  values in the same order is left alone, as is any file-system error, and the message says what to add by hand.
  A write goes through a unique temporary file created exclusively with the mode of the old file, always removed;
  the old file is moved aside in ONE rename (it becomes the copy `settings.json.menisk-<time>`), its bytes are compared with those read, and if they differ it goes back whole (a few re-reads, then the file is left): a late write of the person is never lost; indentation, CRLF and the last newline stay.
- `menisk hook` loads only what reading the question needs (the `PreToolUse` reader first, the other agents lazily); folders and shapes load with install and uninstall.
- The hook refuses with a command that works from where it is said: `menisk run --` when the hook's PATH finds
  `menisk`, else the installed path, quoted. A command written with that path counts as already queued. A `caller`
  in your own rules wins.
- An absent `queue.db` is "no history", not a failure; an absent git is "not a repository". A system that can never
  answer (Linux without cgroup v2, `Unsupported` in `adapters/no-answer.ts`, not the retryable `NoAnswer`) makes
  `menisk run` start the command at once beside the queue with one line saying so, and the hook let everything pass.
- The version is `version` in `package.json`, told by `menisk --version` (`cli/version.ts` is the one file that
  reads it). The release workflow (`.github/workflows/release.yml`), on a tag `v*`, builds each program on its own
  system (macOS arm64 and Intel, Linux x64 and arm64, Windows x64), signs the macOS ones ad hoc, checks that the tag says the
  version, runs `--help`, `status` and `run -- true`, runs `install.sh` (`install.ps1` on Windows, with the proofs of
  the job container) against the file, and only then prepares a draft release with `SHA256SUMS`, `install.sh` and
  `install.ps1`. A pull request that touches `src/`, the install or the proofs builds and tries the same way. A person publishes it.

### What runs beside the queue

`menisk hook` is the hook of each agent before a shell command, for sessions and their subagents. It never takes a flag: the agent that recognises what was sent (each reads its own fields, and no two read the same) is the one answered in its words, and a call that is not a shell command passes. What it receives from none of them is an error, which the line turns into a pass. It has no list of
its own: `heavyCommands` asks the queue's rules and history.

- It refuses a command that is direct (`isDirect`) and that the queue would run as a large job, or refuse. It
  never allows and never rewrites: without an answer, Claude Code decides as if there were no hook. Small jobs
  stay free. A command no rule describes is refused only once its own runs have measured it large.
- `nice` and `timeout` in front of a command do not hide it, and the reason leaves them out: the queue gives a job
  its priority and its limit. What only the shell can compute (`$f`) is taken for one test file, the cheapest.
- The reason is all an agent needs to go on: what the command needs, and what to put before it (`caller`).
- A shell line is cut into its commands by one pure function (`src/domain/shell-line.ts`), which follows `cd`,
  quotes, substitutions and here-documents. A line it cannot read holds no command. After a `cd` to a folder
  only the shell can tell, general rules apply, without those of a repository nor any history.
- In doubt the command passes. Claude Code ignores every exit code but 2, so
  the setting once turned any failure into 1. GitHub Copilot CLI refuses the tool when a hook fails with any code, and
  other agents read the hooks of Claude Code too, so the line now turns every failure into 0, with nothing on stdout. The
  database is opened for reading and waited for 50 ms, and Claude Code gives up after 2 seconds.
- A store that cannot be written or read is a system that cannot answer. A folder that is read-only
  (the sandbox of an agent), a file that is not a database or is corrupt, raise `Unsupported`
  (`src/adapters/database.ts`): the hook lets everything pass, and `menisk run` runs the command beside
  the queue with one line that says why. A busy database is not that: it is asked again.
- It runs before every Bash call, so code is loaded only by the command that needs it (`src/cli/main.ts`, and
  `--splitting` in the `build` script): about 15 ms for most lines, 40 ms for one that holds a direct command.

### What a pass is worth

The same check on the same content runs once: a second caller waits for the first, and a pass is kept for one
day. `--fresh` runs it anyway, and a check that fails takes its pass back. Three conditions, all allow lists:

- Its rule says it is a check (`cached`). No general rule does, because the key below cannot prove that a check
  reads nothing else: a stranger's repository never gets a pass it cannot trust. The person's own rules
  (`~/.menisk/rules.json`) turn it on for a check they know. A rule looks at the command, never at any other
  word of the line.
- The command is direct (`isDirect` in `src/domain/command-line.ts`): a known checker or script runner, with or
  without `env`, no shell anywhere, no option that moves it (`-C`, `--cwd`, `--dir`, `--prefix`), no path
  outside of where it runs, no argument that holds a whole command. Anything else runs each time.
- The files can be told (`contentOf` in `src/adapters/git.ts`): the commit, then every changed or untracked
  file with its mode and its text. They cannot when a submodule differs from its commit, when another
  repository lies untracked inside this one, when a changed file cannot be read, or when more than 200 files
  changed. The command then runs, and nothing is kept.

The files must still be the same at the end. The key does not hold what git ignores (installed dependencies,
`.env`), nor the variables of the caller: this is why a pass lives one day only.

### A job container

What an agent runs through `menisk run` ends with its wrapper: Claude Code's Bash tool and Codex's shell tool run
`menisk run` with no controlling terminal, and both kill a wrapper outright (SIGKILL, alone or with its group) on
a time limit or a cancel. Until containers, such a command went on with the place held for it, up to its limit.
Now the operating system keeps the processes of a job together (`src/domain/container.ts`, the port `containers`
of `System`).

- On macOS and Linux a container is a session (`adapters/posix/`, one adapter for both systems, loaded only by
  `macos/` and `linux/`). The wrapper starts `menisk __guard <protocol> -- <command>` with `setsid`: the guard
  leads a new session, and the command is started by it, in the same session. One rule says what belongs to
  the job (`insideOf`, in `adapters/posix/sessions.ts`): a process is a member when its session is the guard's, or
  when its parent is a member and it started after that parent (pid and start are both checked). So a child that
  calls `setsid` while its parent lives (a browser started by a test runner, Node's `detached: true`) is still
  the job's, and its memory is counted and stopped. A daemon that left by a double fork, whose parent ended, is
  not part of the job: it is reparented to init, spared, and holds no place. The same list serves the memory
  of the job (the peak, `status` USES) and every stop. A signal the wrapper received goes to the group of the
  command only, as without a wrapper; the end that follows reaches every member.
- Members are read from the system: `getsid`, `getpgid` and the parent through `bun:ffi` on macOS, the fields of
  `/proc/<pid>/stat` on Linux (a process of another user that `hidepid` hides is not one of ours and is skipped;
  one of ours that cannot be read is `NoAnswer`).
  A number is told again by the system to another process once a session ended, so a container is its leader's
  number and its start, stored as `kind` and `value` (`id:born`) in `job_container`, a table of its own that
  older versions do not know (rows added with the job, deleted with it; a row of a job that an older version
  freed is forgotten by the next sweep). A system that cannot tell throws `NoAnswer`, never "none".
- The guard has no access to the queue. It reads one socket (its fd 3, a socket pair made by `Bun.spawn`): the
  wrapper says `go` once the job is recorded, the guard says `ready` first and `status <n>` at the end, then
  exits with the same status: it never gives itself a signal, so what the caller sees of a command is what it
  would see without a guard (tested for 11 signals and three exit statuses, on both systems). INT, TERM and HUP
  sent to the group of the session reach the command, not the guard, which lives to report.
- When the wrapper dies, the end of the socket tells the guard: it gives its command TERM, then KILL after
  `GUARD_GRACE` (2 s), group by group, its own group last. Only a report from the guard proves that a command
  ended. A guard that exits with no report (killed alone) is "unwatched": the wrapper, alive, stops the
  session by its members and says so, and nothing is counted as passed or failed.
- When the wrapper asks to stop (time limit, signal), it first gives the signal it received to the group of the
  command, except a TERM, which the ladder gives (`forwardedBefore`: in a container the command hears a TERM
  once, and a program that force-quits on a second one is not forced; at a terminal the wrapper never forwarded, so it
  was once already), then runs the TERM, grace, KILL ladder on every group
  of every member. "Once" is per `menisk run`: a job that holds another `menisk run` has its inner command
  stopped by both. The members seen are kept from
  one look to the next (`Roster`, by pid and start) because the first TERM may end the shell that started
  them; their group is read again before each signal. If the processes cannot be listed (`NoAnswer`) the
  wrapper says so in one line and stops the group of the command only.
- When both watchers are gone (`pkill -9 menisk` kills them together) the place is held while members live. Past
  the limit plus the last 30 seconds (`isAbandoned`) a sweep stops the session and its descendants in two
  steps that never wait: TERM, recorded in `job_stop` (a table of its own, add-only), then KILL at a later sweep
  once 10 seconds have passed. The sweep that inserts the row, in its transaction, is the one that signals, so
  one sweeper acts on each step; the place is held until the KILL (`Alive.ending`), then freed (`isFree`). It
  names the session by its leader and its start, and reads the groups just before signalling. A session number
  is given again by the system only after a pid wrap, and the window is between the last member ending and the
  next sweep: a reused number led by a new session with the same start is what could be taken for the job, and
  the start recorded with it makes that practically impossible, not impossible. A stranger is not named. Members are read outside the transaction, only for jobs whose two watchers are dead.
- One start sequence, with no branch on the system: the guard is ready; the job is recorded (`hold`: the
  place of the guard and its container in one transaction, retried on `SQLITE_BUSY` only, up to a minute); `go`.
  The critical writes (the hold and the end of the job) retry on a busy database (`app/while-busy.ts`); the
  other errors of the store take the path beside the queue as before. A guard that does not start, does not
  answer in 10 s or speaks another protocol gives no container, said once on one line, and the command runs
  as it did before containers.
- The terminal path is unchanged: a wrapper with a controlling terminal (opening `/dev/tty` works) keeps
  the way of v0.2.0, where the terminal itself gives Ctrl-C, Ctrl-Z and the input to the command. A nested job
  (decided on the turn outcome "inside") never makes a container.
- The seams for Windows: the port gives facts (a terminal, a container created, the members, their memory, the
  identity of the command) and the application decides. `Containers.enter` is the first step of `menisk run`,
  before anything is started (`knownCommand` runs `git`): nothing on macOS and Linux, the join of the job on
  Windows. `tests/architecture.test.ts` checks the order in `app/run-job.ts`.
- The guard does not hold the job's output and errors before it has proved the protocol: it is started through
  `sh -c 'exec ... 4>&1 5>&2 >/dev/null 2>&1'`, so an older menisk that does not know `__guard` prints its help
  into /dev/null, and the guard gives fds 4 and 5 to the command.

### A job container on Windows

The container is a Job Object J (`adapters/windows/job.ts`), with `KILL_ON_JOB_CLOSE` and no breakaway.

- `Containers.enter` is the first act of `menisk run`: it creates J and puts the wrapper in it, before anything
  is started. A process started before the join makes Bun create a job of its own, and the command is no longer
  only in J. `tests/adapters/windows-join-order.test.ts` names that mutation and shows it fails.
- A killed wrapper: the last handle of J closes and the system ends the whole tree. A normal end of the command:
  the wrapper clears `KILL_ON_JOB_CLOSE` (`leave`), so what the command left behind lives, as on the other
  systems. `leave` is called only when the command ended by itself. A stop, a limit, a signal or an abandoned
  wrapper never clears it: the job closes with the wrapper and ends what is left.
- Members are the pid list of J (`QueryInformationJobObject`), the wrapper left out. J has a name only so that
  `status`, another process, can read the members while the wrapper lives. A job that cannot be opened is
  `NoAnswer`, never empty. The memory of a member is read through a handle that `IsProcessInJob` has checked.
- A stop by a live wrapper takes the members from that list, opens each by handle, checks `IsProcessInJob`, then
  `TerminateProcess`. Never the wrapper, never a process by its pid alone: `System.end` ends a process by its
  identity (pid and start), on every system, and the handle that is opened is the one whose start is compared.
- No guard process. The stored `Container` has a second kind for a job; a dead wrapper's job is gone (the
  system ended it), which the sweep reads with `outlivesItsWrapper` of the domain.
- Bun cannot start a process suspended, so `start` only prepares the command and `release` starts it, after the
  queue gave the place. Nothing runs before `release`, and a command that was aborted never runs.
- A child of the command started by Bun without `detached` is also in a job that Bun makes in the command, and
  that one closes with the command. A survivor, as the proofs use it, is a grandchild that is `detached`.
- An agent that cancels a command on Windows can only end the Git Bash that runs `menisk run`, and Git Bash keeps
  a process of its own between that shell and the wrapper. The wrapper reads the processes above it once, while they
  live (`windows/ancestors.ts`, each with its start), and watches them (`Containers.abandoned`): when one is gone it
  stops the command as a hangup would, exit 143. The cost is one rule that holds for every start: a wrapper
  started by a launcher that then exits is stopped with it, so a job meant to outlive its shell is not started
  from one. POSIX has no such watch: the session hangs up by itself.
- No `nice` on Windows (the command is lowered by `System.lowered`, which keeps it as it is), and INT or TERM are
  not forwarded (they do not exist). `menisk install` sets up Claude Code only (`runsShOnWindows`): its Bash
  tool runs Git Bash. `hasTerminal` is false there: the container leaves the console to the command.

Known differences from POSIX, kept on purpose:

- No grace. A stop ends the members with `TerminateProcess` at once: the command is `detached` for the survivors,
  which has no console, so a CTRL_BREAK cannot reach it. `.github/windows/grace-probe.ts` prints what a
  CTRL_BREAK does to a detached process, as the evidence.
- Daemons stay in the job. A command that starts a daemon (`docker`, a build server) and ends normally leaves it
  alive, as on POSIX. A stop, a limit or a killed wrapper ends it, which POSIX does not (its daemon has left the
  session).
- A wrapper that runs elevated is read as gone by a sweeper that does not (the start of an elevated process cannot
  be opened). Not tested: the runners of GitHub cannot make a process that is not elevated there.

What is proven, on the Windows of GitHub Actions (`windows-latest`): see the run ids in the pull request of this
change. A killed wrapper ends a command, its child and its grandchild. A normal end leaves a survivor. The limit
reaches a grandchild and spares a bystander. Exit codes 7 and 127. `status` shows memory while a job runs. Ending only the Git Bash of an agent ends the wrapper and its tree. A tree of five (a detached grandchild and a Git Bash `sleep` among them) is proven against a control that shows the job container is what ends it. Install,
update, the hook line through Git Bash and uninstall, under PowerShell 7 and 5.1 and with a network home.

What is not: a desktop Windows with a real agent (Claude Code on Windows), Windows on ARM, a terminal in the
Windows sense, and a machine with many users or a domain policy.

### Known limits

- A job inside a job that is left in the background outlives the place of its parent, and several inside the
  same parent are not counted. Memory pressure still holds back new jobs.
- A job that ran while `queue.db` was deleted is not counted until it ends. Memory pressure covers it too.
- Two containers that share one `~/.menisk` each take the other's jobs for ended: a pid and a start mean something in one pid namespace only.
- A priority job that asks for a check already in the queue waits for that run, at the place it has.
- The hook does not see a heavy command behind `bash -c`, a script or a variable. It is there
  for habit, not against a wish to go around it: memory pressure still holds the queue back.
- The `run` table keeps 10 runs of every command ever run, and never forgets a command: it grows slowly (2,916
  rows for 1,600 commands on 17 Dec 2026). It has no date, and the binary installed before `history` still writes
  to it, so only the next change of schema, once that one is gone, can give it an age and let it forget.
- A job container adds one process (the guard) to each command of an agent, and a `sh` that becomes it. The cost is a second start of the program. Medians of `menisk run -- true`, v0.3.0 against this branch, on a Mac under load (load average 11 to 21, which is all that was available): +50 to +110 ms from the sources, and between 0 and +140 ms compiled over three rounds of 30 runs, too noisy to give one figure. It was never measured on an idle machine. The memory of the guard is not counted in what the job uses.
  `menisk status` reads the members of every running container job (one listing of the processes each).
- While a v0.2.0 or v0.3.0 `menisk` shares the queue, its sweep frees at once the place of a container job whose two
  watchers died while members live (it only knows the command it recorded). The place is lost to the count until
  the processes end; memory pressure still holds new jobs back.
- A child that calls `setsid` and whose parent has ended before the stop is not found (as in v0.3.0): it leaves
  the job as a double-forked daemon does. One that is found while its parent lives is kept to the end of a stop.
- The two-step stop of an abandoned job finds members through their parents: a child whose parent was ended by
  the TERM and that ignores TERM is not found by the KILL step of a later sweep.
- `pkill -9 menisk` kills the wrapper and the guard together: the command lives on, its place is held until its limit
  plus 30 seconds, then the next sweep stops what is left of the job and frees the place.
- The sleep of the Mac counts in the waits and run times of `menisk history`; only the time limit leaves it out.
- The history of a job that died with its wrapper, or was freed after its time limit by another process, is not
  written: only the process that ended a job knows how it ended.

### A rule of `rules.json`

`{"caller": "...", "rules": [...]}`. The rules are tried in order. `caller` is optional: what the hook tells agents
to put before a heavy command, `menisk run --` by default.

| Field           | Meaning                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `class`         | Its name, shown by `menisk explain` and `menisk status`.                                                                 |
| `why`           | The reason, shown by `menisk explain` and when the command is refused.                                                   |
| `match`         | A regular expression on the command line.                                                                                |
| `onlyFiles`     | Optional. Applies only when the targets, after what `match` found, are all files, at least one matching this expression. |
| `repositoryHas` | Optional. Applies only in a repository whose top folder holds this path.                                                 |
| `cost`          | GB, until the command has been measured enough. A positive, finite number, as `--cost` takes.                            |
| `timeout`       | Minutes of run time, up to 1440 (24 hours). At the limit, the command is stopped.                                        |
| `cached`        | Whether it is a check, whose pass is kept when the command is direct.                                                    |
| `refused`       | Optional. `unless-allowed` (`--allow-refused` runs it) or `always`.                                                      |

## Tokens

- One unit: dollars at API prices (`src/domain/prices.ts`), so models can be compared. On a subscription
  it measures consumption, not a bill. A model without a known price is counted apart, never as free.
  The 1.1x price of US-only inference is not applied.
- Transcripts stay the source of truth. `~/.menisk/usage.db` is an index of counts and titles, built by
  reading only what was added since the last run. Deleting it loses nothing that the transcripts still hold.
- A rebuild is context the cache already held and that is paid again at the write price, 25 to 40 times
  the read price on the current Opus and Sonnet. A subagent's cache lives 5 minutes, a main session's
  one hour, so an agent that waits longer than its cache pays its whole context again.
- Settings of Claude Code answer most of it, so Menisk adds no mechanism of its own. They are in the definition
  of each type of agent, in your own agent files, because the best values depend on the agent and on the workspace:
  - `autoCompactWindow: 250000`. Each call reads the whole context again, and without a ceiling an agent
    grew to a million tokens: 62% of what subagents cost came from calls above 200k.
  - `experimental.cacheTtl: 1h`. Writing the cache then costs 2x the input price instead of 1.25x, which pays
    only for agents that wait between 5 minutes and an hour. Agents that build do, reviewers do not.
  - `disallowedTools` with the MCP servers an agent does not use: the names of their tools leave its context.
    1,300 names weighed 9,400 tokens on every call.
  - `omitClaudeMd: true`, and a prompt that says which rules to read before touching a repository. The rules and
    the memory index weighed 13,000 tokens on every call, useful or not.
    An agent started at 49,000 tokens on average in the week to 17 Dec 2026. The first two settings, replayed on
    that week, take general-purpose agents from $3,658 to $2,285. A replay assumes that a compacted agent needs no
    extra work: compare with `menisk tokens --by type`.

## Terminal

Every command answers with a `Report`: a `Doc` (a list of blocks of typed values) and, for `--json`, the data it came from. A command never pads, colours, shortens or chooses a unit. `src/cli/terminal/` does, and is the only place that may (`tests/architecture.test.ts` forbids `padStart`, `padEnd`, ANSI escapes, `toFixed` and `toLocale*` anywhere else in `src`).

- `blocks.ts` is the vocabulary: summary, section, facts, table with typed columns, note, warning, legend. A value has a kind (duration, size, money, count, percent, command, folder, path, session, state, name, none), never a string already formatted.
- `values.ts` is the one home of every unit and number format, in two modes: for a person (`4m 12s`, `4.0 GB`) and for a pipe (`4m12s`, `4.0GB`).
- `person.ts` draws for a terminal: colour only as meaning, the width of the window, columns dropped in a declared order, a command shortened in its middle, `~` for the home, the name of a project with its parent folder only when two share a name.
- `pipe.ts` draws for a program: plain text, no padding, no legend, one header line of lowercase words, a table row per line with its cells separated by a tab (the values hold spaces), the folder in full, as few tokens as possible. A legend only explains the look and never carries a fact, because a pipe drops it.
- `width.ts` measures in cells (graphemes, East Asian wide letters and emoji take two) and cuts without ever splitting a grapheme. `cleaned` (in `values.ts`) takes every control character out of every value before either renderer sees it, so a session name taken from a conversation cannot write an escape sequence.
- `forAgent` (in `terminal.ts`) draws one line the way the pipe does: every line an agent reads on stderr, the wait line and the refusal of the hook go through it, so their units are the ones of the pipe (`4.0GB`, `30min`).
- `terminal.ts` reads the surroundings once (a terminal or not, its width, `NO_COLOR`, `--json`) and picks the renderer; `main.ts` calls it, nothing else does.

The sessions shown by `menisk status` are named by the agent when it can say (`Agent.sessionName`, which for Claude Code reads `sessions/<pid>.json` in its folder, a file that is observed and not documented); when it cannot, the pid is shown. A name is shown only for a process proven to be the one that wrote the file (its program is the agent's and its start time, from `ps`, is the one the file records), and only to a person: `--json` and the pipe never read the files. The file is read only when it is a regular file of at most 64 KB. The line an agent reads while its command waits is built in `cli/wait-line.ts` and handed to the queue, which knows places and not units. Tests: `tests/cli/golden.test.ts` pins every command's blocks in the pipe, at 76 and 100 columns, with colour and with `NO_COLOR`.

## Working on Menisk

    bun install
    bun run check    # lint, types, tests; GitHub runs the same on Linux for a pull request, on four systems for a release
    bun run build --outfile menisk   # the compiled program, the same build as a release
    bun run site     # the page that presents Menisk, live on this machine

The program is TypeScript on Bun, compiled to one file. A
release is a tag `v<version>` (the version is the one of `package.json`): GitHub builds the four programs, tries each on
its own system and prepares a draft release with the checksums, which a person then publishes.

## Site

`site/` is the page that presents Menisk: one page, English and French, no dependency. Bun serves it
(`bun run site`) and builds it (`bun run site:build`, into `site/dist`). The docs pages (`/docs/` and `/docs/architecture/`) and `/legal/` are one shell: their text is written as blocks (sections,
steps, cards, terminals, details) in `site/text/docs/`, in English and French, and drawn by `site/sections/blocks.ts`.
The files of `docs/` stay the plain version read on GitHub; `tests/docs.test.ts` keeps both in step with what
`menisk help` shows, the fields of a rule and the files of the repository they name.

- It runs the rules it shows. The agents of "How it works" and the machine of "Your memory" go through the program's
  own `admit` and `capacityOf`: the site imports `src/domain` and nothing else of the program, so a rule that changes
  there changes on the page.
- `site/theme.css` is the only file that names a colour, a size of text, a distance or a duration. A colour with two
  values has them side by side, `light-dark(day, night)`: the page follows the system, or the choice made in the footer. The colours of the
  logo are in `logo.svg`, which is also the icon of the tab and cannot read the theme.
- The area of a cube is the memory of its command. The hundred cubes on the balance are measured, the commands
  elsewhere are made up, and the page says so.
- Every page carries its own head, written by the build (`site/build/head.ts`) in the language of its folder: title,
  description, canonical address, hreflang alternates, Open Graph, Twitter card and structured data, plus
  `robots.txt` and `sitemap.xml`. Crawlers and link previews run no JavaScript, so none of it is drawn by the page.
  The words are in `site/text`, the address of the site in `site/repository.ts`, the card in `site/social.png`.
- `site/pages.ts` holds the address of every page but the home page: the build, the menus, the switch between the docs
  and the language of an address read it there.
- `/legal/` is not one of the docs, and only the footer leads to it. It is the legal notice and the privacy note, written at the legal minimum for a non-professional
  publisher; it has no plain version on GitHub. It says the site sets no cookie and loads nothing from a third party:
  a change that breaks one of the two changes that page.
- `tests/site.test.ts` holds the rules: the colours, the imports, one link in the menu for every section. `tests/docs.test.ts`
  holds the docs: the same blocks in both languages, the paths they name, and what they must say.
