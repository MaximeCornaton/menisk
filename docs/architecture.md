# Architecture

Menisk fills one machine and one Claude subscription to the limit, and never over it.

## Layers

| Folder | Holds | May import |
| --- | --- | --- |
| `src/domain` | The rules: prices, cache rebuilds, usage; what a command is, the order of the queue, who may start. Pure functions, no file, no clock. | nothing |
| `src/adapters` | The outside world, one file each: Claude Code transcripts, the SQLite databases, processes, the machine, git, the rules file. Beside them, `macos/`, `linux/` and `windows/` hold the three ways to answer what the system is asked. | domain |
| `src/app` | One file per use case. | domain, adapters |
| `src/cli` | Arguments in, text out. | all of them |

`tests/architecture.test.ts` enforces the table, that only `adapters/system.ts` reaches into `macos/`, `linux/` and `windows/`, and that no word of a private list appears in the repository.

Nothing in the repository names a company, a repository or a person: those are facts of the people who use it, kept in their
own rules. The same test looks for the words listed in `~/.menisk/private-words.txt`, when the machine has one.

## Queue

- No daemon. Each `menisk run` decides for itself inside one exclusive transaction on
  `~/.menisk/queue.db`, with one pure function: `admit(waiting, running, machine)` in
  `src/domain/queue.ts`. Nothing else starts a job. A process asks again every 2 seconds.
- Two lanes, which do not wait for each other. The lane of a job is never declared: it follows from the
  memory it needs. The jobs of a lane are counted and weighed together, and one that needs more than its lane
  may use runs alone in it. Only the head of a lane may start, so a large job is never overtaken for ever.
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
  arrived, so new sessions do not pass before an old one for ever. When one place is left for both lanes,
  the priority job has it, then the oldest. `tests/domain/queue.test.ts` simulates a machine that never
  catches up, at each level of pressure: every job starts after a bounded number of turns. Priority jobs
  are the exception, they pass as long as they come.
- A job is expected to need the highest peak of the last 10 runs of the same command, word by word, in the
  same folder of the same repository (its worktrees share their history). Until 3 of them passed, they may
  raise what its rule says and never lower it: a run that fails early needed little. Taking one pass of a
  light command as enough was replayed on 17 Dec 2026 and does not pay: 2% less total wait at 16 GB, three times more runs above their estimate. A job
  stopped on request is not counted. A command of Menisk itself (`menisk status`, not `menisk run`) has a
  rule of its own, small, so that it never waits behind real work.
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
- A place belongs to the wrapper and to the processes of the command it started, on every system: each row carries
  the pid and the start time of the wrapper and of the command, and the wrapper, which already walks the tree of its
  command every 250 ms to measure it, keeps the processes it sees there in `job_tree` (one row per pid and start; a
  table of its own, which an older menisk does not know and does not clean: `remove` does, also for the jobs it
  ended). A write happens only when a process is new, so its cost follows the processes the command creates, not the
  time it runs; the hook never walks processes. Once the wrapper is gone, the place is held while any of those
  processes lives with the very start recorded, and a row whose wrapper and processes have all ended is dropped in the
  same transaction as the decision. `end-places.ts` only reads those pids, it walks nothing, and
  never inside the transaction of anyone but the one that decides. So a wrapper killed outright does not free the
  memory its command, or what the command started, still uses. A pid alone names nobody: one given again to another
  process (also one that has a child of its own) holds nothing and is stopped by nothing. A process the wrapper had
  not yet seen (created less than 250 ms before the wrapper was killed, below a command that has ended too) is not
  followed.
- A place always ends (`src/domain/end-of-place.ts`). While the wrapper lives, its own timer rules, which
  does not count the sleep of the Mac: at the limit it stops the process tree of its command, TERM then
  KILL, waits 30 seconds at most for the end, and leaves. Once the wrapper is gone, the next `menisk run` that
  waits, or `menisk status`, does the same when the limit has passed on the clock. It is the only case where a
  process stops something that is not its own child: the processes this queue recorded for a command it started,
  each named by its pid and its start time. Its place is free 30 seconds after the limit even if something survives: macOS still counts
  that memory, and holds new jobs back.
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

### Three systems, one port

The program runs on macOS and on Linux (x64 and arm64: a real machine, a virtual one, a container), and on Windows x64, which is proven on a GitHub-hosted runner only. Everything it
asks of the system is the port `System` of `src/domain/system.ts`: every pid, and for a pid its parent, its start,
its program and its memory; for the machine its memory, its physical cores and its memory pressure; and how to create a process below the screen in priority (`lowPriority`). Nothing else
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
  - `nice -n 10`, found in the path (without one, the command runs at its own priority), is `lowPriority` for macOS
    and Linux (`adapters/nice.ts`). The signals (`TERM`, then `KILL`) are the same on both: they need no port.
- Windows (`adapters/windows`), written from Microsoft Learn and run by the CI on windows-latest: `win32.ts` holds the calls of kernel32 and
  ntdll through `bun:ffi` (no PowerShell, no subprocess), `parse.ts` is pure and tested on bytes laid out as the
  documentation says (`tests/adapters/windows-parse.test.ts`), `system.ts` puts them together.
  - Every pid is `K32EnumProcesses`. A process that ended is read with `WaitForSingleObject(handle, 0)`: its object lives
    while a handle is open. One that cannot be opened is not ours and reads as no process.
  - The parent is `InheritedFromUniqueProcessId` of `NtQueryInformationProcess`, which Microsoft says may change; the public
    snapshot copies every process on each call. Windows reuses pids and never re-parents, so a parent created after its
    child is read as no parent.
  - A process is its pid and its creation time (`GetProcessTimes`), a point in time: no boot id is needed.
  - Memory is private bytes (`PrivateUsage`), the commit charge: memory the system must back in RAM or in the
    pagefile, shared pages left out. The working set leaves out what was paged out, the failure the other two avoid.
  - The machine is one call (`K32GetPerformanceInfo`); the cores are the records of `RelationProcessorCore`. Pressure is the
    worse of the physical memory left and the commit left (`CommitLimit - CommitTotal`), with the rule of Linux
    (`domain/room.ts`: a tenth is a warning, a twentieth critical, judged). The commit limit is soft while the pagefile can
    grow. Hard page faults need performance counters and are not read.
  - A tree is stopped with `process.kill`, which ends a Windows process unconditionally (Node documents it for
    `SIGINT`, `SIGTERM`, `SIGKILL`), children first by their parent links. Menisk creates no job object: Bun cannot
    start a process suspended, and a job closed with its wrapper would kill the commands the queue lets outlive it.
  - Bun starts a child through libuv, which puts the direct child in a job object that closes with its parent
    (`KILL_ON_JOB_CLOSE`, `SILENT_BREAKAWAY_OK`). So a `menisk.exe` killed outright takes down only the command it
    started, never what that command started with another program (`cmd`, `powershell`): those break away and live on,
    outside the queue. The rule "the queue never loses a tree that still runs" is the same on every system and lives
    in the queue, not in the adapter: the wrapper recorded those processes by pid and start while it ran (above), so
    a place is held while one lives, and `stopTree` and `stopLeftBehind` stop them and what is below them, and nothing
    else. The parent links of Windows serve the walk of a live process only: a child counts when its parent lives
    with the start the queue knows and the child was created at or after it (a parent and a child may share a tick
    of the clock), each process once. There is no walk from a process that has ended: its pid may be another process
    now, with children of its own.
  - A process that Windows will not open (an elevated command: `OpenProcess` fails with access denied) lives: only
    "no such process" means it has ended, so its place is not freed.
  - The program is where `$HOME` of the hook line points in Git Bash, which takes it from `HOME` when it is set (git
    often sets it to a folder of its own), else from `%HOMEDRIVE%%HOMEPATH%` when that folder exists (a network home),
    else from the profile. `programHome` (`adapters/program-home.ts`) says it, `install.ps1` says it again, and
    `tests/install-ps1.test.ts` makes both answer for the same environments. The paths that `install.ps1`,
    `menisk install` and `menisk uninstall` print are real: `~` is the profile in PowerShell, so a folder outside it is
    printed whole. The settings of the agents stay in the profile, where the agents read them.
  - The PATH line is PowerShell that reads the Path as stored (`DoNotExpandEnvironmentNames`), adds the folder only when
    absent, writes `REG_EXPAND_SZ` back, and tells the system that the environment changed
    (`SetEnvironmentVariable` sends `WM_SETTINGCHANGE`): a terminal started from Explorer reads the registry when it
    starts, and only a window that was told reads it again.
  - Priority classes are inherited from the creator, so `lowPriority` sets its own class to below normal around the
    synchronous spawn and restores it. The name of a program is told with `/` and without `.exe`, so the one pattern of
    `domain/session.ts` finds an agent.
- The cost of one reading of `smaps_rollup`, measured by `tests/adapters/linux-live.test.ts` on the machines of GitHub:
  0.4 to 1.6 ms for a small process, 7 ms (arm64) to 30 ms (x64) for one that holds 2 GB, because the kernel walks its
  page tables. A tree of large processes can then take more than the 250 ms between two readings. Should it show,
  the next step is to read the large ones less often (the memory of a process changes slowly), not to read `status`,
  which counts shared pages twice.

### Install

Nobody's file is ever replaced, and Menisk holds no preference of anyone.

- `install.ps1` is the same on Windows (PowerShell 5.1 or 7, x64): `menisk.exe` in `.local\bin` of the `$HOME` of Git Bash (`%HOME%`, else `%HOMEDRIVE%%HOMEPATH%` if it exists, else `%USERPROFILE%`), the same
  checks and steps, `throw` where install.sh `exit`s (`iex` would close the terminal). Run twice on `windows-latest` by the release job.
- `install.sh` (POSIX sh) is what a stranger runs. It names the program for the system (`uname`), downloads it and
  `SHA256SUMS` from the latest release, checks the sha256, runs the program once (`--version`), renames it into
  `~/.local/bin` (downloaded beside its place, so the rename is on one disk and a running job keeps the file it
  started from), then runs `menisk install`. It is a set of functions started by its last line, so a download cut
  short runs nothing. `MENISK_BASE_URL` points it at another folder: for its tests only.
- `menisk install` and `menisk uninstall` add and take back one hook, before the shell command, in the file of each
  coding agent whose folder exists. `src/adapters/agents/` holds one file per agent (`claude.ts`, `codex.ts`,
  `gemini.ts`, `copilot.ts`), each with everything about it: its folder and file, the shape of its
  hook (`groupedShape` or `flatShape`, where `event`, shell tool, timeout in its unit, and whether a failing hook
  refuses decide the line), how its question is read (`ask`, which returns nothing for what it does not send),
  how a refusal is answered (`answer`), its process, and what the person must still do. On Windows only the agents that say their hook runs a `sh` line (`runsShOnWindows`: Claude Code's run in Git Bash; Codex, Gemini CLI and Copilot CLI do not say which shell, so they get none there) are set up. `index.ts` lists them, and no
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
  version, runs `--help`, `status` and `run -- true`, runs `install.sh` against the file, and only then prepares a
  draft release with `SHA256SUMS` and `install.sh`. A person publishes it.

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
- The sleep of the Mac counts in the waits and run times of `menisk history`; only the time limit leaves it out.
- A process that the wrapper never saw, and that a launcher left behind within 250 ms of its start, is no part of the
  job: the place is not held for it and nothing stops it.
- The history of a job that died with its wrapper, or was freed after its time limit by another process, is not
  written: only the process that ended a job knows how it ended.

### A rule of `rules.json`

`{"caller": "...", "rules": [...]}`. The rules are tried in order. `caller` is optional: what the hook tells agents
to put before a heavy command, `menisk run --` by default.

| Field | Meaning |
| --- | --- |
| `class` | Its name, shown by `menisk explain` and `menisk status`. |
| `why` | The reason, shown by `menisk explain` and when the command is refused. |
| `match` | A regular expression on the command line. |
| `onlyFiles` | Optional. Applies only when the targets, after what `match` found, are all files, at least one matching this expression. |
| `repositoryHas` | Optional. Applies only in a repository whose top folder holds this path. |
| `cost` | GB, until the command has been measured enough. |
| `timeout` | Minutes of run time, up to 1440 (24 hours). At the limit, the command is stopped. |
| `cached` | Whether it is a check, whose pass is kept when the command is direct. |
| `refused` | Optional. `unless-allowed` (`--allow-refused` runs it) or `always`. |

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

## Site

`site/` is the page that presents Menisk: one page, English and French, no dependency. Bun serves it
(`bun run site`) and builds it (`bun run site:build`, into `site/dist`).

- It runs the rules it shows. The agents of "How it works" and the machine of "Your memory" go through the program's
  own `admit` and `capacityOf`: the site imports `src/domain` and nothing else of the program, so a rule that changes
  there changes on the page.
- `site/theme.css` is the only file that names a colour, a size of text, a distance or a duration. A colour with two
  values has them side by side, `light-dark(day, night)`: the page follows the system, or the choice made in the footer. The colours of the
  logo are in `logo.svg`, which is also the icon of the tab and cannot read the theme.
- The area of a cube is the memory of its command. The hundred cubes on the balance are measured, the commands
  elsewhere are made up, and the page says so.
- `tests/site.test.ts` holds the three: the colours, the imports, and one link in the menu for every section.
