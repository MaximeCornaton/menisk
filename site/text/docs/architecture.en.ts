import { PASSES_TO_TRUST, REMEMBERED_RUNS } from "../../../src/domain/estimate.ts";
import { LIGHT, SMALL_AT_MOST } from "../../../src/domain/machine.ts";
import { POLL, POLL_PER_PLACE } from "../../../src/domain/queue.ts";
import { wordsIn } from "../words.ts";
import type { Doc } from "./types.ts";

const { duration, gigabytes } = wordsIn("en");

export const architecture: Doc = {
  title: "Architecture",
  lead: "Menisk queues the heavy commands of coding agents by the memory each is expected to need, and shows where your tokens go.",
  sections: [
    {
      id: "layers",
      title: "Four layers.",
      short: "Layers",
      lead: "A layer imports only what is below it.",
      blocks: [
        {
          kind: "layers",
          items: [
            {
              hue: "violet",
              name: "src/cli",
              imports: "all of them",
              text: "Arguments in, text out.",
            },
            {
              hue: "orange",
              name: "src/app",
              imports: "domain, adapters",
              text: "One file per use case.",
            },
            {
              hue: "yellow",
              name: "src/adapters",
              imports: "domain",
              text: "The outside world, one file each: transcripts, SQLite, processes, the machine, git, the rules file.",
            },
            {
              hue: "green",
              name: "src/domain",
              imports: "nothing",
              text: "The rules: prices, usage, the order of the queue, who may start. Pure functions, no file, no clock.",
            },
          ],
        },
        {
          kind: "callout",
          tone: "important",
          text: "`tests/architecture.test.ts` enforces the table, that only `adapters/system.ts` reaches into `macos/` and `linux/`.",
        },
        {
          kind: "text",
          text: "Nothing in the repository names a company, a repository or a person: those are facts of the people who use it, kept in their own rules.",
        },
      ],
    },
    {
      id: "path",
      title: "The path of a command.",
      short: "A command",
      lead: "Six steps, from your agent to the end of the command.",
      blocks: [
        {
          kind: "steps",
          items: [
            { title: "Your agent asks", text: "Before each shell command, it calls the hook." },
            {
              title: "The hook looks",
              text: "Small commands pass at once. A heavy one is refused, with `menisk run --` to put in front of it.",
            },
            {
              title: "The queue decides",
              text: "The command waits for its turn: big ones form one queue, and each agent gets its turn in it.",
            },
            {
              title: "It runs",
              text: "It starts as soon as there is room. Input, output and exit code pass through as usual.",
            },
            {
              title: "Menisk measures",
              text: "While it runs, its memory is read at once, then every 250 ms.",
            },
            {
              title: "It ends",
              text: "The agent gets the result. The heaviest moment is written down, so the next estimate is better.",
            },
          ],
        },
        {
          kind: "cards",
          items: [
            {
              hue: "violet",
              title: "No daemon",
              text: `Each \`menisk run\` decides for itself on \`~/.menisk/queue.db\`, with one pure function: \`decide\` in \`src/domain/decide.ts\`, which calls \`serve(waiting, running, machine).starting\` of \`src/domain/queue.ts\`. It names every job that may start now, and each process starts its own. A waiting process asks again: queued, after ${duration(POLL_PER_PLACE)} times its place in its lane and ${duration(POLL)} at most; with no place, after ${duration(POLL)}. Each time it looks under a shared lock and takes the exclusive one only when it has something to change, or has just stopped a command. A queue file has one connection per process (\`Connections\`, a second one is \`AlreadyOpen\`), because a second connection that meets a busy lock breaks the first on the system SQLite of macOS, and every wait for the queue is an act of one table, \`ACT_WAITS\`, with its own budget counted in the time spent taking locks. The time each act takes to lock the queue’s file, or that it gave up, is counted in \`~/.menisk/waits-1/\`, numbers only, over the last 7 days that counted something; the hook and \`menisk explain\` keep none.`,
            },
            {
              hue: "orange",
              title: "Two lanes",
              text: "Small and large jobs do not wait for each other. The lane of a job follows from the memory it needs, never from a declaration. A lane starts, in its order, the jobs that fit together. One that does not fit is passed by those that do for ten minutes, then the lane waits for it: a large job that stays in the queue is not overtaken for ever. A priority job is never passed. The ten minutes belong to its command line, so a job cancelled and queued again within ten minutes keeps what was spent. A job cancelled more often than its lane takes to empty may still never start, and so may one whose command line changes each time.",
            },
            {
              hue: "green",
              title: "Nothing to set",
              text: "What a machine can take is `capacityOf` in `src/domain/machine.ts`: a pure function of its memory and its physical cores. Large jobs use five eighths of the memory.",
            },
            {
              hue: "yellow",
              title: "Fair turns",
              text: "Inside a lane, priority jobs first, then sessions in turns, the one served longest ago first. A session is one process of a coding agent, or the parent of `menisk run` when there is none: what it starts shares its turns.",
            },
            {
              hue: "pink",
              title: "Estimates from the past",
              text: `A job is expected to need the highest peak of the last ${REMEMBERED_RUNS} runs of the same command, in the same folder of the same repository, and of its last ${PASSES_TO_TRUST} full passes, however old.`,
            },
            {
              hue: "violet",
              title: "Memory is measured",
              text: "The wrapper reads the memory of the process tree of its command. It counts what was compressed or swapped: the resident size does not, and showed 0.3 GB for a type-check that needed 4 on a full machine. On macOS, shared anonymous memory counts once for each process that maps it.",
            },
            {
              hue: "orange",
              title: "The system has the last word",
              text: "Short of memory, large jobs run one at a time. Out of memory, a job starts only when none runs. A command above 1.75 times the memory at which the machine kills (the RAM, and on Linux the `memory.max` of its container, never a `memory.high`) for 1 minute, with the memory under pressure, is stopped as a runaway. That saves minutes and does not prevent the harm, and where a limit kills, the kernel usually ends such a job first.",
            },
            {
              hue: "green",
              title: "A place always ends",
              text: "At its time limit, or when it runs away, the wrapper stops the process tree of its command, `TERM` then `KILL`. If something is still there after the `KILL`, its place is held until that ends, or 30 seconds after the `KILL`.",
            },
          ],
        },
        {
          kind: "callout",
          tone: "tip",
          text: "A 16 GB Mac with 10 cores runs up to five large jobs within 10 GB, with 3 threads each at most, beside small ones within 3 GB. `menisk status` shows the limits, `tests/domain/machine.test.ts` those of real Macs.",
        },
        {
          kind: "details",
          title: "Priority, turns and estimates",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Lanes",
                  text: "The jobs of a lane are counted and weighed together, and one that needs more than its lane may use runs alone in it.",
                },
                {
                  term: "Small jobs",
                  text: `They share half of what is left after the large ones, at most one for each core and at least two at once, if their weight allows it. One of them needs at most half of that share, never more than ${gigabytes(SMALL_AT_MOST)}, never less than the ${gigabytes(LIGHT)} of the lightest command, and never more than the share itself.`,
                },
                {
                  term: "Priority",
                  text: "Priority jobs pass as long as they come. When one place is left for both lanes, the priority job has it, then the oldest.",
                },
                {
                  term: "No starving",
                  text: "`tests/domain/queue.test.ts` simulates a machine that never catches up, at each level of pressure: every job starts after a bounded number of turns.",
                },
                {
                  term: "Until it is known",
                  text: `Until ${PASSES_TO_TRUST} runs passed with all their memory told (the last ${PASSES_TO_TRUST} such are remembered however old), they may raise what the rule says and never lower it: a run that fails early needed little. A job is weighed once, as it enters the queue: what \`--cost\` gives, else what its runs and its rule say. A job stopped on request is not counted.`,
                },
                {
                  term: "Commands like it",
                  text: `A command no rule describes learns from the same program on other files: once ${PASSES_TO_TRUST} such runs passed, it needs the highest peak of them and of its own. No other class learns from its kind: its rule already is the measured price of the kind. Whatever the class, a command behind a wrapper with no measure of its own takes that of the plain command behind it, never its pass, and never to lower a rule that speaks of the wrapper.`,
                },
                {
                  term: "Its own commands",
                  text: "A command of Menisk itself (`menisk status`, not `menisk run`) has a rule of its own, small, so that it never waits behind real work.",
                },
              ],
            },
          ],
        },
        {
          kind: "details",
          title: "Ending, crashes and jobs in jobs",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Who owns a place",
                  text: "A place belongs to the wrapper and to the command it started: each row carries the pid and the start time of both, and a row whose two processes have ended is not counted by the decision, and the first poll or `menisk status` that sees it deletes it.",
                },
                {
                  term: "After the wrapper",
                  text: "Once the wrapper is gone, the next `menisk run` (every run sweeps on arrival), or `menisk status`, asks the command to end when its limit has passed on the clock, and a later one forces it 10 seconds on at the earliest. A stop that the wrapper had begun is carried on by them at once.",
                },
                {
                  term: "A job in a job",
                  text: "It uses the place of its parent: `MENISK_RUN` in its environment names the `menisk run` it was started by, and `MENISK_JOB` the row of that run. While one of the two is still running, it starts at once, with its own rule, refusals and time limit.",
                },
                {
                  term: "Not lost",
                  text: "A job that waits is not lost for one missing answer or a busy database: it asks again at the next turn. When its row is gone, it arrives again.",
                },
                {
                  term: "Exit code",
                  text: "Once the command runs, its own exit code is what the caller gets. A queue that cannot record it says so on stderr. A command never ends with a number: it ends with a name of the table of its protocol or with the status of a program it ran (`PassedThrough`). The converter of the table (`Exit.run`, `Exit.hook`, `Exit.guard`) makes the number, and `cli/end-with.ts` is the only place that gives it to the system. An error that escapes a command ends as the `crashed` or the `told` of its own table.",
                },
                {
                  term: "Environment",
                  text: "A job gets the environment of its caller, plus `MENISK_RUN`, `MENISK_JOB` and a limit on the threads and the workers of test runners and linters.",
                },
              ],
            },
          ],
        },
        {
          kind: "details",
          title: "History and the shared database",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "What is kept",
                  text: "One row for each job that ended (passed, failed, time limit, runaway, stopped), and one for each command not run because a pass answered it. Rows older than 7 days are deleted by the next insert. `menisk history` reads them.",
                },
                {
                  term: "Never in the way",
                  text: "The history is written in a transaction of its own. What decides, frees a place, teaches an estimate or keeps a pass never depends on it. `menisk hook` never touches it.",
                },
                {
                  term: "Two programs, one file",
                  text: "`queue.db` is shared by the installed binary and a newer one for as long as old processes live, so a change of schema only adds a table, or a nullable column that the old one never names. `tests/adapters/coexistence.test.ts` runs the frozen schema and statements of the old one against the current ones, in both directions.",
                },
                {
                  term: "No ps, no sysctl",
                  text: 'Processes, memory and pressure are read from the system itself. Git is the only subprocess, asynchronous and outside of any transaction. An answer that is missing is an error (`NoAnswer`), never "nothing runs".',
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "systems",
      title: "Two systems, one port.",
      short: "Systems",
      lead: "The program runs on macOS and on Linux (x64 and arm64). Nothing else differs.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "orange",
              title: "macOS",
              text: "`adapters/macos`: calls of `libproc` and `sysctl`, unchanged. The footprint is what Activity Monitor shows. It also starts `caffeinate -i -w <pid>` for each `menisk run`, once, before it waits for its turn: the Mac does not sleep for being idle until the run ends. The holder ends with the run even when it is killed and holds idle sleep only: the lid, a low battery and the heat still put the Mac to sleep. A wrapper suspended with Ctrl-Z keeps its hold while it is stopped. A `menisk run` inside a job puts its own holder (about 2 MB) in the container of its parent, which is harmless. Linux holds nothing: its tool is not validated on a real desktop yet.",
            },
            {
              hue: "yellow",
              title: "Linux",
              text: "`adapters/linux`: files of `/proc` and `/sys/fs/cgroup`. `parse.ts` is pure and tested on text as the kernel writes it; `system.ts` reads the files.",
            },
          ],
        },
        {
          kind: "text",
          text: "Everything the program asks of the system is the port `System` of `src/domain/system.ts`: for every pid its parent, its start, its program, its working folder and its memory; for the machine its memory, its physical cores and its memory pressure; for a run, to keep the machine awake. `adapters/system.ts` is the one place that chooses.",
        },
        {
          kind: "details",
          title: "How Linux is read",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Zombies",
                  text: "A zombie has ended: the state of `/proc/<pid>/stat` (Z, X) is read as no process.",
                },
                {
                  term: "A process",
                  text: "Its pid and its start, which Linux counts in ticks after the boot. The boot id comes first (`<boot_id>:<ticks>`): the same pid and ticks after a reboot is not the same process.",
                },
                {
                  term: "Memory",
                  text: "`Pss` plus `SwapPss` of `smaps_rollup`: a shared page counts once in all, and swapped memory counts. When it cannot be read, `VmRSS` plus `VmSwap` of `status` replaces it: it never says less.",
                },
                {
                  term: "Containers",
                  text: "The smallest `memory.max` or `memory.high` and the smallest `cpu.max` of the cgroup of the process and of every one above it. The ceiling that the guard against a runaway reads (`ceiling`) counts the RAM and `memory.max` only. Without cgroup v2 they are unknown, so the machine says so (`Unsupported`) rather than take its host’s memory for its own.",
                },
                {
                  term: "Pressure",
                  text: "The worst of everything known (`pressureOf` in `parse.ts`): the PSI of the machine and of the cgroup, and what is left of the memory. The thresholds are judged, not measured.",
                },
                {
                  term: "Cost",
                  text: "One reading of `smaps_rollup` takes 0.4 to 1.6 ms for a small process, and 7 ms (arm64) to 30 ms (x64) for one that holds 2 GB, as measured by `tests/adapters/linux-live.test.ts` on the machines of GitHub.",
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "install",
      title: "Install and hooks.",
      short: "Install",
      lead: "A settings file keeps every other value and is copied before Menisk changes it. Menisk holds no preference of anyone.",
      blocks: [
        {
          kind: "steps",
          items: [
            {
              title: "It downloads",
              text: "`install.sh` names the program for the system (`uname`) and downloads it and `SHA256SUMS` from the latest release.",
            },
            {
              title: "It checks",
              text: "It checks the sha256 and runs the program once (`--version`).",
            },
            {
              title: "It moves it in",
              text: "A rename into `~/.local/bin`, so a running job keeps the file it started from.",
            },
            {
              title: "It hooks",
              text: "It runs `menisk install`, which adds one hook before the shell command in the file of each coding agent whose folder exists.",
            },
          ],
        },
        {
          kind: "cards",
          items: [
            {
              hue: "violet",
              title: "One file per agent",
              text: "`src/adapters/agents/` holds `claude.ts`, `codex.ts`, `gemini.ts` and `copilot.ts`, each with everything about its agent. A new agent is a file there and a line in `index.ts`. No file outside that folder names an agent.",
            },
            {
              hue: "green",
              title: "The line holds no path",
              text: '`"$HOME/.local/bin/menisk" hook || exit 0`, the same for every agent: a failure is a silent pass, exit 0 and nothing on stdout.',
            },
            {
              hue: "orange",
              title: "Only what is ours",
              text: "Install rewrites the forms Menisk wrote before. Anything else, such as a guard line of yours that also calls `menisk hook`, is yours and is never changed or removed.",
            },
            {
              hue: "yellow",
              title: "Nothing lost",
              text: "A write goes through a temporary file, the old file is moved aside in one rename, and its bytes are compared with those read: a late write of yours is never lost.",
            },
          ],
        },
        {
          kind: "details",
          title: "Update and the notice",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "`menisk update`",
                  text: "It has no installer of its own. `adapters/release.ts` asks which release is the latest (a `HEAD` on `releases/latest`, whose redirect names the tag: no API, no token) and reads files of that release, with every redirect kept on https. `adapters/installer.ts` hands the fetched `install.sh` to `sh` and lets its output through, but only a script that starts with `#!/bin/sh` and ends with the installer’s last line, and only from the program the installer placed (`isPlacedProgram`). The checksum and the rename stay in `install.sh`, tested once. Another system adds its installer in `adapters/installer.ts` only.",
                },
                {
                  term: "The release",
                  text: "`https://github.com/.../releases/latest`, or the folder `MENISK_BASE_URL` names (https or file), with a `VERSION` file where GitHub has the redirect: that makes both commands testable offline.",
                },
                {
                  term: "The live screen",
                  text: "`menisk status --live` is a live screen, asked for and never guessed: input and output are terminals, `TERM` is not `dumb` and `--json` is not given, otherwise it prints once and says why on stderr. It reads the queue on a read connection every second (the queue keeps a rollback journal, not WAL, so a reading holds a shared lock for a few milliseconds), stops nothing and frees no place, and `q` or Ctrl-C gives the terminal back and leaves the last picture. If its terminal goes away, it ends. What it shows is drawn by one pure function of the reading (`cli/status-threads.ts`), so the layout can change without touching how the queue is read. `menisk status` alone, a pipe, `--json` and an agent get the same text as before. Why a job waits comes from one rule of the queue, read by the screen and by the wait line of an agent.",
                },
                {
                  term: "The notice",
                  text: "`menisk status` ends with a line when a newer version is out (`app/update-notice.ts`). When to ask is one pure function (`isDue`, once in 24 hours, `src/domain/update-check.ts`), and versions are compared by semver in `src/domain/version.ts`. The time and the last answer are one row of `update_check` in `queue.db`, a table of its own created by the first write that needs it, so an older menisk is not affected. It is written into a queue that exists: with none there is no check at all (`QueueStore.hasQueue`, asked once in `newerVersion`), since a check that cannot be remembered would ask at every `status`, and no queue is made. A question that fails counts as asked and keeps the last answer. It waits 1.5 s and any failure is silent.",
                },
                {
                  term: "Who is told",
                  text: "A person at a terminal gets the line and the question. A pipe (an agent) gets neither, and `--json` only the remembered version, because an agent would read `menisk update` as an order. The day is claimed in the transaction that finds it due, before the question. `MENISK_NO_UPDATE_CHECK` turns it off, read in `cli/update-notice.ts` only.",
                },
                {
                  term: "The guard",
                  text: "`tests/architecture.test.ts` checks that no file but `adapters/release.ts` holds network code, and that `menisk hook` and `menisk run` cannot reach it.",
                },
              ],
            },
          ],
        },
        {
          kind: "details",
          title: "The release",
          blocks: [
            {
              kind: "text",
              text: "The version is `version` in `package.json`, told by `menisk --version`. The release workflow (`.github/workflows/release.yml`), on a tag `v*`, builds each program on its own system (macOS arm64 and Intel, Linux x64 and arm64), signs the macOS ones ad hoc, checks that the tag says the version, runs `--help`, `status` and `run -- true`, runs `install.sh` against the file, and only then prepares a draft release with `SHA256SUMS` and `install.sh`. A person publishes it.",
            },
          ],
        },
      ],
    },
    {
      id: "hook",
      title: "What runs beside the queue.",
      short: "The hook",
      lead: "`menisk hook` runs before each shell command, for sessions and their subagents.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "violet",
              title: "It only refuses",
              text: "It refuses a direct command that the queue would run as a large job. It never allows and never rewrites: without an answer, the agent decides as if there were no hook. Small jobs stay free.",
            },
            {
              hue: "green",
              title: "In doubt, it passes",
              text: "The line turns every failure into exit 0, with nothing on stdout. The database is opened for reading and waited for 50 ms, and the agent gives up after 2 seconds.",
            },
            {
              hue: "orange",
              title: "Fast",
              text: "It runs before every Bash call, so code is loaded only by the command that needs it: about 15 ms for most lines, 40 ms for one that holds a direct command.",
            },
            {
              hue: "yellow",
              title: "It reads shell",
              text: "A shell line is cut into its commands by one pure function (`src/domain/shell-line.ts`), which follows `cd`, quotes, substitutions and here-documents. The wrappers in front of a command (`nice`, `timeout`, `env`, `xargs`, `find -exec` and the like, one table) do not hide it; a form the table cannot read with certainty passes, and a word the shell computes is unknown. `exec`, `command` and `time` are words of the shell, read with their options before it looks for `cd`.",
            },
            {
              hue: "yellow",
              title: "It hides secrets",
              text: "What looks like a secret is hidden before the store sees it, by one facade (`hideLine` in `src/domain/redaction.ts`) and one reader that goes argument by argument, a secret ending with its argument; which names say a secret has one home, `src/domain/secret-name.ts`. Each value is replaced by a 12-digit HMAC-SHA-256 keyed by `~/.menisk/digest.key`, a 32-byte file (mode 0600) that only `menisk run` makes. The key of a job and its shown line are both made of that one result, and are branded types, the only ones the store accepts; the rule and the checks read the line as written. A damaged key stops `menisk run` with a message, and the hook judges a command with a hidden value without its history.",
            },
          ],
        },
        {
          kind: "details",
          title: "A store that cannot answer",
          blocks: [
            {
              kind: "text",
              text: "A folder that is read-only (the sandbox of an agent), or a file that is not a database or is corrupt, raises `Unusable`, an `Unsupported` (`src/adapters/database.ts`): the hook lets everything pass, and `menisk run` runs the command beside the queue with one line that says why. A busy database is not that: it is asked again.",
            },
            {
              kind: "text",
              text: "One command at a time runs there, so that a queue lost to many jobs does not start them all: it holds a lock on the home folder, which the system takes back with it. The others wait and ask the queue again (`orBeside` in `src/app/beside.ts`). A job inside a job that runs starts at once, and so does one on a system that can never be read. The queue is told nothing about a command that runs there: a job that waited with a row takes it out (`src/app/leave-queue.ts`). It is launched like any other, with the worker limits, the memory watch and a container.",
            },
          ],
        },
      ],
    },
    {
      id: "pass",
      title: "What a pass is worth.",
      short: "Passes",
      lead: "The same check on the same content of a worktree runs once: a pass is kept for one day.",
      blocks: [
        {
          kind: "text",
          text: "A second caller waits for the first while that run can still give a result. `--fresh` runs the check anyway, and a check that fails takes its pass back. Three conditions, all allow lists:",
        },
        {
          kind: "cards",
          items: [
            {
              hue: "violet",
              title: "Its rule says it is a check",
              text: "`cached` in the rule. No general rule sets it, because the key cannot prove that a check reads nothing else. Your own rules turn it on for a check you know.",
            },
            {
              hue: "orange",
              title: "The command is direct",
              text: "`isDirect` in `src/domain/command-line.ts`: a known checker or script runner, no shell anywhere, no option that moves it (`-C`, `--cwd`, `--dir`, `--prefix`), no argument that holds a whole command.",
            },
            {
              hue: "green",
              title: "The files can be told",
              text: "`contentOf` in `src/adapters/git.ts`: the worktree, the commit, then every changed or untracked file with its mode and its text. It cannot be told, for example, when more than 200 files changed: the command then runs, and nothing is kept.",
            },
          ],
        },
        {
          kind: "callout",
          tone: "note",
          text: "The key does not hold what git ignores (installed dependencies, generated files, `.env`), nor the variables of the caller, the versions of the tools, or files outside of the repository. This is why a pass lives one day only, stays in its worktree (known by its path), and is answered with a line that says what was not compared.",
        },
        {
          kind: "callout",
          tone: "note",
          text: "A pass answers for the files as they are when it answers: they are read again first, after a wait and on arrival alike. If they changed, the job arrives again with the new key. If the pass was taken back meanwhile, it arrives again. If they cannot be told, it runs. On arrival this gains little (the window there is about one read, replaced by a window of the same size) and is kept so that every pass answers by one rule. The window that remains is one read and the writing of its history row. A job that queues and runs reads its files at its arrival and at its end only: files edited and put back between the two (a stash, then a pop) give it a pass.",
        },
      ],
    },
    {
      id: "rules",
      title: "A rule of `rules.json`.",
      short: "Rules",
      lead: '`{"caller": "...", "rules": [...]}`. The rules are tried in order.',
      blocks: [
        {
          kind: "text",
          text: "`caller` is optional: what the hook tells agents to put before a heavy command, `menisk run --` by default.",
        },
        {
          kind: "facts",
          items: [
            {
              term: "`class`",
              text: "Its name, shown by `menisk explain` and `menisk status`. Not `other`, the class of a command no rule describes.",
            },
            {
              term: "`why`",
              text: "The reason, shown by `menisk explain` and when the command is refused.",
            },
            { term: "`match`", text: "A regular expression on the command line." },
            {
              term: "`onlyFiles`",
              text: "Optional. Applies only when the targets, after what `match` found, are all files, at least one matching this expression.",
            },
            {
              term: "`repositoryHas`",
              text: "Optional. Applies only in a repository whose top folder holds this path.",
            },
            {
              term: "`folder`",
              text: "Optional. Applies only inside a repository, in a folder matching this expression. The folder is relative to the top of the repository, with a trailing slash, and empty at the top: `^(apps/web/.*)?$` matches the top and everything under `apps/web`; `^(apps/web/)?$` matches the top and `apps/web` only, not its subfolders. Any repository the command runs in is meant: pair it with `repositoryHas` to name one.",
            },
            { term: "`cost`", text: "GB, until the command has been measured enough." },
            {
              term: "`timeout`",
              text: "Minutes of run time, up to 1440 (24 hours). At the limit, the command is stopped.",
            },
            {
              term: "`cached`",
              text: "Whether it is a check, whose pass is kept when the command is direct.",
            },
            {
              term: "`refused`",
              text: "Optional. `unless-allowed` (`--allow-refused` runs it) or `always`.",
            },
          ],
        },
      ],
    },
    {
      id: "tokens",
      title: "Tokens.",
      short: "Tokens",
      lead: "One unit: dollars at API prices, so that models can be compared.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "green",
              title: "A measure, not a bill",
              text: "Prices are data, in `src/domain/prices.json`, checked daily against the official page. On a subscription it measures consumption. A model without a price takes the one of the newest of its family, marked `~`; one of no known family is counted apart, never as free.",
            },
            {
              hue: "violet",
              title: "Transcripts are the truth",
              text: "`~/.menisk/usage.db` is an index of counts and titles, built by reading only what was added since the last run. Deleting it loses nothing that the transcripts still hold.",
            },
            {
              hue: "orange",
              title: "A rebuild is paid again",
              text: "Context the cache already held is paid again at the write price, many times the read price. A subagent’s cache lives 5 minutes, a main session’s one hour. Each model has a cache of its own, and one for each speed.",
            },
          ],
        },
        {
          kind: "details",
          title: "The settings that answer most of it",
          blocks: [
            {
              kind: "text",
              text: "Menisk adds no mechanism of its own: the settings of Claude Code answer. They are in the definition of each type of agent, in your own agent files, because the best values depend on the agent and on the workspace.",
            },
            {
              kind: "facts",
              items: [
                {
                  term: "`autoCompactWindow: 250000`",
                  text: "Each call reads the whole context again, and without a ceiling an agent grew to a million tokens: 62% of what subagents cost came from calls above 200k.",
                },
                {
                  term: "`experimental.cacheTtl: 1h`",
                  text: "Writing the cache then costs more than for 5 minutes, which pays only for agents that wait between 5 minutes and an hour: `menisk tokens` says which of yours. It is the only advice Menisk gives, because its saving is a new price of calls that took place, judged by `src/domain/one-hour-cache.ts` on seven days or more.",
                },
                {
                  term: "`disallowedTools`",
                  text: "With the MCP servers an agent does not use: the names of their tools leave its context. 1,300 names weighed 9,400 tokens on every call.",
                },
                {
                  term: "`omitClaudeMd: true`",
                  text: "And a prompt that says which rules to read before touching a repository. The rules and the memory index weighed 13,000 tokens on every call.",
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "known-limits",
      title: "Known limits.",
      short: "Limits",
      lead: "What the queue does not cover.",
      blocks: [
        {
          kind: "facts",
          items: [
            {
              term: "An old and a new program",
              text: "Programs that share the queue read the lane of a job from the weight on its row. A row written by an older one with no `--cost` has none, and each program weighs it by its own rule, so two versions can disagree on its lane while both run.",
            },
            {
              term: "Three places against five",
              text: "A job of 0.7.0 that still waits counts three places for large jobs where a newer one counts five, so a steady flow of newer jobs may start before it for as long as it comes.",
            },
            {
              term: "Jobs in the background",
              text: "A job inside a job that is left in the background outlives the place of its parent, and several inside the same parent are not counted. Memory pressure still holds back new jobs.",
            },
            {
              term: "A deleted database",
              text: "A job that ran while `queue.db` was deleted is not counted until it ends.",
            },
            {
              term: "Shared home",
              text: "Two containers that share one `~/.menisk` each take the other’s jobs for ended: a pid and a start mean something in one pid namespace only.",
            },
            {
              term: "Priority and checks",
              text: "A priority job that asks for a check already in the queue waits for that run, at the place it has.",
            },
            {
              term: "Behind `bash -c`",
              text: "The hook does not see a heavy command behind `bash -c`, a script, a variable or a wrapper it does not know (`sudo`, `setsid`). It is there for habit, not against a wish to go around it.",
            },
            {
              term: "Sleep",
              text: "The waits and run times of `menisk history` are awake time, which leaves out the sleep of the machine, like the time limit. A row with no awake time (an older version wrote it, or the machine could not read the clock) is in the times by its calendar time, which counts the sleep as before this version, and `menisk history` says how many such rows there are (`older` in `--json`).",
            },
          ],
        },
      ],
    },
    {
      id: "working",
      title: "How it is built.",
      short: "Building it",
      lead: "The program is TypeScript on Bun, compiled to one file.",
      blocks: [
        {
          kind: "terminal",
          name: "zsh",
          place: "the repository",
          lines: [
            "$ bun install",
            "$ bun run check",
            "$ bun run build --outfile menisk",
            "$ bun run site",
          ],
        },
        {
          kind: "facts",
          items: [
            {
              term: "`bun run check`",
              text: "Lint, types and tests. GitHub runs the same on Linux for a pull request, on four systems for a release.",
            },
            { term: "`bun run build`", text: "The compiled program, the same build as a release." },
            {
              term: "`bun run site`",
              text: "The page that presents Menisk, live on this machine.",
            },
            {
              term: "A release",
              text: "`bun run release <version>` writes the version in every file that shows it (`scripts/release-files.ts`). Then a tag `v<version>`: GitHub builds the four programs, tries each on its own system and prepares a draft release with the checksums, which a person then publishes. From then on its notes in the changelog stay as they were (`scripts/changelog-kept.ts`).",
            },
          ],
        },
      ],
    },
    {
      id: "site",
      title: "This site.",
      short: "The site",
      lead: "`site/` presents Menisk: a home page, the docs and a legal page, in English and French, with no dependency.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "violet",
              title: "It runs the rules it shows",
              text: "The agents of “How it works” and the machine of “Your memory” go through the program’s own `serve` and `capacityOf`: the code of a page imports `src/domain` and nothing else of the program.",
            },
            {
              hue: "orange",
              title: "Two files of tokens",
              text: "Every colour, size of text and duration is named in `site/kit/scale.css` or `site/theme.css`, with the distances that pages share. A colour with two values has them side by side, `light-dark(day, night)`.",
            },
            {
              hue: "green",
              title: "Cubes are memory",
              text: "The area of a cube is the memory of its command. The hundred cubes on the balance are measured, the commands elsewhere are made up, and the page says so.",
            },
            {
              hue: "yellow",
              title: "These docs",
              text: "Written as blocks in `site/text/docs/`, in English and French. `docs/*.md` stay the plain version for GitHub, and `tests/site.test.ts` checks that both say the same things.",
            },
          ],
        },
      ],
    },
  ],
};
