# Using Menisk

Menisk queues the heavy commands of your coding agents and starts each one when there is room.

## Install

One command. It needs no Bun, no Homebrew and no password.

```sh
curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh
```

1. **It downloads.** The program for your machine, and it checks its checksum.
2. **It hooks your agents.** It adds one hook to each coding agent it finds.
3. **It tells you.** One line for the program, one for each agent, and a hint if `~/.local/bin` is not in your PATH.

Check that it works, in any folder:

```console
$ menisk --version
menisk <version>
$ menisk status
Idle. Nothing runs and nothing waits.

Queue  up to 10 at once, 13.6 GB together

Hooked: Claude Code.

Only the general rules apply: there is no rule in ~/.menisk/rules.json.
```

Menisk works on macOS (Apple silicon or Intel), on Linux (x64 or arm64), and on Windows inside WSL2.

> [!NOTE]
> On Windows, type the install line in a [WSL2](https://learn.microsoft.com/windows/wsl/install) terminal, and start your coding agents there too: an agent started outside it does not go through the queue. It takes WSL 2.5 or newer (`wsl --update`). There is no native Windows version yet.

## What it does to your machine

Four things, and nothing else.

- **One program.** `~/.local/bin/menisk`, a single file.
- **One hook per coding agent.** A command it runs before each shell command. It is added to the settings the agent already has, after a copy of the file when there is one.
- **One data folder.** `~/.menisk/` holds the queue, the history, an index of your token usage, your rules, `digest.key` (the key that hides secrets), and counts of the time its commands took to lock the queue and that index, over the last 7 days that counted something (numbers only). It is created when first used.
- **Nothing in your repositories.** There is no daemon. Git is used only when it is there.

The only network calls are the download of the install and the two of [Updating](#updating-and-removing). The hook goes in one file for each agent:

| Agent              | File that gets the hook        |
| ------------------ | ------------------------------ |
| Claude Code        | `~/.claude/settings.json`      |
| Codex              | `~/.codex/hooks.json`          |
| Gemini CLI         | `~/.gemini/settings.json`      |
| GitHub Copilot CLI | `~/.copilot/hooks/menisk.json` |

Menisk has been tried in Claude Code only: the three others are written from their documentation and not yet run ([limits](#limits)).

An agent is hooked only when its folder exists. Without any agent, the hook is skipped and the queue still works.

<details>
<summary>How your settings files and your data folder are kept</summary>

- **Your settings.** Every other setting and hook keeps its value and its order. Spacing, indentation and line ends are kept too, but only the values and their order are promised.
- **A copy first.** It is saved beside the file as `<file>.menisk-<time>`. It keeps the file's mode and holds what the file held, `env` secrets included.
- **Twice is once.** Running `menisk install` again changes nothing.
- **Copilot.** GitHub Copilot CLI reads every `.json` file of its hooks folder. Menisk writes a file of its own there and touches none of yours.
- **Hooks turned off.** The hook counts as present only when its group matches `Bash`. If your settings turn all hooks off (`disableAllHooks` for Claude Code and GitHub Copilot CLI, `hooksConfig.enabled` for Gemini CLI), the message says so.
- **Left alone.** The message says what to add by hand when a file is not valid JSON or not UTF-8, when it cannot be written back with the same values, when it is a link, or when it sits in a linked folder (any folder from the one of the agent to the file).
- **Your data folder.** It is yours alone: Menisk takes back the access of other users when the folder has any, one you made by hand included. An access list (ACL) you added on macOS stays. A `~/.menisk` that is a link leads to a folder you chose, whose mode Menisk leaves as it is.

</details>

<details>
<summary>Where each agent's hook is read</summary>

- **Claude Code.** In `CLAUDE_CONFIG_DIR` when it is set, else in `~/.claude`.
- **Codex.** In `CODEX_HOME`, else in `~/.codex`. Codex runs a new hook only once you trust it: open `/hooks` in Codex (`menisk install` says so).
- **Gemini CLI.** In the `.gemini` folder of `GEMINI_CLI_HOME`, else of the home.
- **GitHub Copilot CLI.** In `COPILOT_HOME`, else in `~/.copilot`.

</details>

## Which commands it queues

The hook asks for the queue when your agent runs one of these programs directly: not through `bash -c` or a script of your own, and not from another folder (`-C`, `--cwd`, `--dir`, `--prefix`, a path outside). Beside each program are the words that make its line heavy.

| Language | Programs |
| -------- | -------- |
| JavaScript | `tsc`, `tsgo`; `vitest`; `jest`; `playwright`; `eslint`, `oxlint`, `biome`; `npm`, `npx`, `pnpm`, `yarn`, `bun`, `bunx`, `corepack`; `node` (`--test`); `webpack`; `vite` (`build`); `next` (`build`, `lint`); `turbo` (`test`, `build`, `type-check`, `typecheck`, `check-types`, `lint`) |
| Python | `pytest`; `unittest`; `manage.py` (`test`); `mypy`; `pyright` |
| Rust | `cargo` (`test`, `t`, `nextest`, `bench`, `build`, `b`, `check`, `c`, `clippy`, `doc`, `d`, `install`) |
| Go | `go` (`test`, `build`, `vet`, `install`) |
| Java | `mvn`, `mvnw` (`test`, `verify`, `integration-test`, `install`, `deploy`, `compile`, `test-compile`, `package`); `gradle`, `gradlew` (`test`, `check`, `connected`, `integrationTest`, `build`, `assemble`, `compile`, `jar`, `bootJar`, `war`, `bootWar`, `bundle`) |
| .NET | `dotnet` (`test`, `build`, `publish`, `pack`) |
| Swift | `swift` (`test`, `build`) |
| C, C++ | `make` (`test`, `check`, `build`, `all`, `type-check`, `typecheck`, `check-types`, `lint`); `cmake` (`--build`); `ctest` |

Installs of JavaScript packages are queued too. `tsc`, `vitest`, `jest`, `playwright` and the linters are read as whole lines: a `test`, `build`, `type-check` or `lint` script of `npm`, `pnpm`, `yarn` or `bun` is heavy as the tool it names would be. `biome` is light: the hook lets it pass. `pytest`, `unittest`, `mypy`, `pyright`, `ctest` and `webpack` are heavy with no word at all, and so is a bare `make`.

- **Behind a launcher.** `python -m`, `uv run`, `uv tool run`, `uvx`, `poetry run`, `pdm run`, `hatch run`, `pipenv run`, `coverage run`, `bash` or `sh` given a script (`bash gradlew test`) and the runners of JavaScript (`npx`, `pnpm exec` and the like) are looked through, when what they start is one of these programs.
- **What a runner is given is passed over.** `npm -w app test`, `yarn workspace app test` and `pnpm --filter app lint` are queued as `npm test`, `yarn test` and `pnpm lint` are, and `node node_modules/jest/bin/jest.js` as `jest` is. Not heard: `yarn workspaces foreach`, and a line where an option that Menisk does not know takes its value after a space, as `npm --loglevel silent test`.
- **The questions it knows pass.** `make -n`, `pytest --co`, `go help build` or `turbo run build --dry` run nothing of your repository.
- **What it knows would not end passes.** A watcher such as `webpack serve`, `vite build --watch`, `gradle test -t` or `npm run test:watch` would hold a place until its limit, so the hook leaves it alone. Not every server is seen: `turbo run lint dev` and `cmake --build build --target run` are queued.
- **Named test files pass.** A run of `pytest`, `unittest`, `node --test`, `vitest` or `jest` that names test files and nothing else is light. An option Menisk does not know is taken to have no value, so a file given to one counts as named.
- **A filtered run is priced like any other.** `pytest -k a` learns from its own runs only, and from no other line of these tools. Until then its first figure comes from measures of public projects on Linux, where its tool was measured, or else is often 4 GB, and yours replace it after three runs that passed. The 2 GB of `pytest`, `mypy`, `swift` and `dotnet` is not a measure: it is the least that is worth a place in the queue.

It does not know `docker`, whose memory is outside the processes Menisk measures, nor `tox`, `nox`, `deno`, `mix`, `xcodebuild`, `bazel`, `pip install` or `uv sync`. For those, [a rule of your own](#a-program-menisk-does-not-know) does it. `menisk explain -- <command>` says whether your agent is told to queue a line, and why.

## Permission rules

Your agent's permission rules read a command from its start, and a heavy one now starts with `menisk run --`: `Bash(npm test *)` does not match `menisk run -- npm test`. What that means depends on what the rule does.

### A rule that refuses or asks too

Leave it as it is. The hook reads the `deny` and `ask` rules in the files of Claude Code and the rules of Codex. When one may speak of a command, it does not tell the agent to queue it, so the command runs outside the queue, where your rule holds. When the agent writes the queued form of such a command itself, the hook refuses it and says to write it without `menisk run`, unless it is written where Menisk does not look, as inside quotes or backticks. With `Bash(npm install *)` in `deny`, `npm install` is left to that rule and `menisk run -- npm install` is refused.

Never move such a rule to the queued form: a light command, or any command when Menisk fails, would then run with no rule.

Menisk does not judge a rule as your agent does, it reads them wide on purpose: a command that shares all the words of one of your rules is left out of the queue. So some commands no rule is about stay out of it too: with `Bash(npm test)`, `npm run test:unit` does, and with a rule on `> /dev/*` every command of a line that holds `2>/dev/null` does. Such a command runs at once, however much memory it needs. `menisk explain` names the rule and the folders it read.

> [!WARNING]
> A queued command goes around the rules that Menisk does not read: those of Gemini CLI and of GitHub Copilot CLI, a profile of macOS, a file it cannot read or does not understand (`menisk status`, `explain` and `install` name the files), the `disallowed-tools` of a skill, the rules of a session, of `--settings` or of a program built on an agent's SDK. It also goes around the `Read` and `Edit` rules that Claude Code applies to `cat`, `head`, `sed` or `tee`: those are not followed behind `menisk run`. So do your own hooks that Claude Code filters by command with their `if` field (by its documentation, not tried here). For these, keep your rule and add a second one for the queued form. Like any rule of an agent, what Menisk reads is text, and no security boundary.

### A rule that allows

It needs a second form, narrow, for the queued command. First put `~/.local/bin` in your PATH: without it the agent writes `"$HOME/.local/bin/menisk" run --`, which the rules below do not match and Codex rules cannot express. A command can always be written in a way they do not see (an option before `--`, a wrapper, `sh -c '...'`, for Codex a redirection) ([an example](https://code.claude.com/docs/en/permissions#bash-rule-limits)). Of the rules below, only those of Claude Code were tried.

**Claude Code** does not strip `menisk` as it does `timeout` ([wrappers](https://code.claude.com/docs/en/permissions#process-wrappers)). Deny wins over ask, and ask over allow. In `~/.claude/settings.json`:

```json
"permissions": {
  "allow": ["Bash(menisk run -- npm test *)"]
}
```

> [!WARNING]
> Never allow `Bash(menisk run *)` or `Bash(menisk run -- *)`: they allow every command. Nor a rule for a program that runs any code, as `Bash(menisk run -- python *)`: in [auto mode](https://code.claude.com/docs/en/permission-modes) Claude Code sets `Bash(python *)` aside, and does not say that it does the same behind Menisk.

**Codex** matches the first words exactly ([rules](https://developers.openai.com/codex/rules)). In `~/.codex/rules/default.rules`:

```text
prefix_rule(pattern = ["menisk", "run", "--", "npm", "test"], decision = "allow")
```

A pattern of only `menisk`, `run`, `--` with `allow`, which is the default, runs every command outside the sandbox.

**Gemini CLI** takes a regular expression, and of its rules the highest priority wins ([policy engine](https://geminicli.com/docs/reference/policy-engine/)). Menisk does not read its rules: to refuse the queued form too, add beside your rule, in `~/.gemini/policies/menisk.toml`:

```toml
[[rule]]
toolName = "run_shell_command"
commandRegex = "menisk run .*npm install"
decision = "deny"
priority = 100
```

**GitHub Copilot CLI**: its `:*` rules match the start of a command ([command reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference)), so a rule on `npm test` most likely does not match behind the queue. Menisk does not read its rules: check yours.

## Everyday commands

You rarely type these yourself: your agent puts `menisk run --` before a heavy command, and Menisk answers it. These are for you, to look and to understand.

> [!TIP]
> Add `--json` to `status`, `history` and `tokens` when a script reads the answer.

### `menisk run`

Runs a command when there is room. Its input, output and exit code pass through. While it waits or runs, or has a last message that nobody has read yet, the Mac does not go to sleep for being idle.

```console
$ menisk run -- pnpm type-check
```

### `menisk status`

What runs and what waits, in the order of the queue, printed once. There is one queue for every job, light or heavy. `--live` opens a live screen.

```console
$ menisk status
1 running, 1 waiting.

Queue  1 of 10 running, 1 waiting, 4.0 GB reserved of 13.6 GB, 3.7 GB used
  STATE         TIME    MEMORY  PROJECT  SESSION        COMMAND
  running     4m 42s    3.7 GB  api      api migration  pnpm type-check
  waiting 1  30m 08s  ~11.0 GB  web      pid 70112      pnpm build

~ is the memory a waiting job is expected to need.

Hooked: Claude Code.

Only the general rules apply: there is no rule in ~/.menisk/rules.json.
```

`Hooked` names the coding agents that are asked to queue their heavy commands. An agent whose hooks are switched off, or whose file cannot be read, is named apart, and `status --json` gives all of them in `agents`. Beside a hooked agent, `Not hooked` names one that has run here and has no hook. `menisk install leaves the file of` names one whose file it will not write, with the reason: add the hook yourself. When the program that the hook runs `is not there or cannot be run`, the hook passes every command: run the install line again. For Codex, the hook also has to be trusted, which `status` cannot see: at a terminal it reminds you. It reads the file of each agent in the table of [the install](#what-it-does-to-your-machine) and no other: hooks switched off in the settings of a project, or by a policy, are not seen.

When the machine is short of memory, `status` also says who holds it when it is not the queue: the program outside the queue that holds more than all the running jobs together, as `Outside the queue, "node" holds 19.5GB in 3 processes (largest: pid 41230), more than all the queue's jobs together. Menisk does not stop it: only whoever started it should.` A program is every process outside the queue that runs the same file, or a file of the same outermost `.app`. A process whose file cannot be read (on Linux, that of another user) stands alone. Nothing else is told of it, no folder, age, argument or command line, and `status --json` gives the same facts in `holder`. Nobody is named without a shortage, when no program holds that much, or when the memory of a job cannot be told. Memory that processes share may be counted for each of them, and what the system does not tell is left out, so the figure may be over or under the truth. A file name that is a version number, or has no letter, is not shown: the program is then `a program with no name to show`, with its processes and their memory. On WSL2 what Windows holds is not seen.

When it is a process of macOS, `status` says so: `... Menisk does not stop it, and only an administrator can: a restart of the Mac starts it afresh.` One known case is `fseventsd`, the file event service, which can stop giving memory back. A restart of the Mac frees it. Without one, you can restart that service alone with `sudo killall fseventsd` (macOS starts it again), but first quit Docker Desktop, development servers, test watchers and coding agents: Docker Desktop may crash, and programs that watch files may stop seeing changes, with no error, until you open them again. Do not use `kill -9`.

### `menisk mode`

How much memory the jobs may book together. There are two modes, on a Mac:

- **`balanced`.** The one Menisk starts in: the jobs book 85% of the memory, 13.6 GB on a 16 GB Mac.
- **`full`.** The jobs book all of the memory, 16 GB on a 16 GB Mac.

```console
$ menisk mode full
full: jobs may book 16.0 GB
```

`menisk mode` alone tells the mode. `menisk mode full` and `menisk mode balanced` set it, at a terminal. Without one they are refused, which is how agents usually run a command; an agent that is given a terminal can set it. It holds for every agent of the machine until you change it, and `menisk status` says so while it is `full`. It applies to the next starts, of the commands already waiting too: nothing that runs is stopped.

`full` starts more commands at once, so that they may wait less for one another. When the Mac is short of memory it brings nothing, as no more than five eighths of it may then be booked, whatever the mode. It may even cost a little: more commands at once can bring the Mac there sooner. It leaves less memory for your editor, your browser and your agents. On Linux and in WSL2, which kill a process when memory runs out, there is no `full`.

### `menisk explain`

Whether your agent is told to queue a command, and its class and the memory it needs when a rule describes it or runs like it were measured. It runs nothing. If the estimate looks wrong, [write a rule](#your-own-rules).

A single argument is read as a shell line, as your agent's would be: `menisk explain -- 'cd web && npx tsc'`. Of the commands of a line, it speaks of those your agent is told of, or of each of them when it is told of none.

```console
$ menisk explain -- pnpm type-check
Your agent is told to queue pnpm type-check: it needs about 4.0 GB.

  class       type-check
  why         a type-check loads a whole program in memory
  folder      the top of the repository
  memory      about 4.0 GB, from its rule: not measured enough yet
  limit       30 min
  pass        not kept
  rules read  of this machine, of you and of ~/web

Only the general rules apply: there is no rule in ~/.menisk/rules.json.
```

### `menisk history`

What the queue did: waits, run times, estimates, memory held. `--days` goes up to 7. Older rows are not read, and leave the file two at a time as commands end, one more being written each time, so after a busy week some can stay on disk for a long time. HELD is the share of the memory held over those days: what each run booked, times the time it ran. A stopped run counts, a pass does not. The classes are listed by it, and a class high in it is the one to make lighter. With `--json`, `held` is in GB.h. Work and Wait add up the run times and the waits of the commands: agents work side by side, so neither is a stretch of your day, and nothing recorded says what would have happened without the queue. Waits count only the jobs that started: one given up while it waited is in none of them. UNDER is a share of the measured runs, not of all of them: a run that ended before its first measure, was stopped or ran away is left out, and with no run but those it reads `-`. SAVED is the time the machine would have run the commands that a pass answered, from their usual run time. It is not your time: you may have waited for the run that gave the pass. With `--json`, it is `saved`, in milliseconds, `measured` is the number of runs that `peak`, `estimate` and `under` are taken from, and `ranAway` the number that ran away. When `other`, the commands no rule describes, held far more than any class, a line says that [a rule of your own](#your-own-rules) names them. The Memory line says how many of the measured runs were seen above their estimate, the largest peak among them, how many runs are left out, and how many of those ran away. The legend under the tables explains the columns the window shows: a narrow one leaves some out, `--json` has them all.

```console
$ menisk history
Last 24 hours: 18 commands ran.

  Work    16m 36s of run time, added up over the commands
  Wait    0s added up, half waited 0s or less, 9 in 10 waited 0s or less
  Memory  0 of 18 measured runs seen above the estimate (0%), the largest at 4.0 GB

By class
…
```

### `menisk tokens`

Where the tokens of Claude Code went. `--by` splits the total by `session`, `agent`, `type` or `model`, and `--top` limits the lines.

```console
$ menisk tokens
$0.22 at API prices in the last 7 days.

  Calls       6, reading 55k tokens each
  Split       cache read 29%, cache write 27%, output 44%, input 0%
  Paid again  $0.00: $0.00 after an expired cache, $0.00 after a changed context

By session
…
```

### `menisk install`

Adds the hook to each agent. It is safe to run twice. The install line runs it for you.

### The other commands

- **`menisk update`.** Brings the program to the latest release, or says it is there already ([Updating](#updating-and-removing)).
- **`menisk uninstall`.** Takes the hook back ([Removing](#updating-and-removing)).
- **`menisk --version`.** The version of the program.
- **`menisk hook`.** Nothing for you to type: the agent calls it before each shell command.

`--help` or `-h` right after the name of any of these commands, or of those above, says what it does and runs nothing.

### Options and exit codes of `menisk run`

A command starts when the memory it needs is free. Nothing has to be set. When you need to, `menisk run` takes these options:

- **`--cost GB`.** Sets the memory this command needs, in GB. It holds until the newest runs of the same command in the same place used more: the highest of its last runs is then booked instead, and `menisk run` says so in one line, until a newer run passes that needs no more than `GB`. One that needs more than may be booked runs alone, once no other job runs.
- **`--timeout MIN`.** Sets its time limit, in minutes the machine is awake.
- **`--priority`.** Serves it first.
- **`--allow-refused`.** Runs a command that one of your rules refuses with `unless-allowed`.
- **`--fresh`.** Runs a check again, even when it has passed on the same files.

The exit code of `menisk run` is the one of its command. When Menisk ends the command or does not run it, it is the one a shell gives:

| Code | Why |
| ---- | --- |
| 0    | It passed, or a pass on the same files answered it. |
| 1    | Nobody saw it end, it was not started because the queue stayed busy (it was stopped) or because its folder is gone or cannot be entered, or Menisk crashed. |
| 2    | Refused by a rule of yours or a general one, an error in its arguments or in `rules.json`, or a machine or a database that did not answer. |
| 124  | Its time limit passed. |
| 126  | Its program, or the interpreter of its script, is there and cannot be run, or, where Menisk starts it without `nice` (the system has none, or a sandbox refuses it), the interpreter of its script is missing. |
| 127  | Its program is not there, or, where Menisk starts it with `nice`, the interpreter of its script is not. |
| 137  | It ran away: above 1.75 times the memory at which the machine kills for 1 minute, with the memory under pressure. Where the machine does not tell that memory, or its pressure, the run is not guarded, and says so on stderr. |
| 143  | Menisk was asked to stop (a signal to `menisk run`). |

A command that cannot be started is said in one line on stderr, and its place is given back. [A job and its processes](internals.md#a-job-and-its-processes) says what else happens as a run ends.

### How much memory a command needs

Menisk measures it on the past runs of the same command in the same folder, and guesses it from a rule until enough of them passed. Menisk remembers the last 10 runs, and the last 3 that counted, however old: until 3 of them count, what the rule says is the least that is expected. What the machine can take is computed from its memory and its cores.

A run whose memory the system did not fully tell does not count as one that passed, and can only raise what is expected. [How memory is expected](internals.md#how-memory-is-expected) says more.

### When a command has to wait

The queue is served in its order. The first job that does not fit is passed by those behind it that do, for ten minutes at most. From then on it is owed its room: only jobs that leave it that room pass it. A priority job that does not fit is owed its room at once.

A session has one turn, whatever the weight of what it runs: one that has just run a light command goes behind the others for its next heavy one too.

Cancelled and queued again within ten minutes, it keeps what was spent of them. It may still never start if it is cancelled more often than the queue takes to empty, or if its command line changes each time. [Who starts, and who passes](internals.md#who-starts-and-who-passes) says what the wait lines mean.

### The live screen

`menisk status --live` reads the queue again every second and shows it by session: what each one did lately (done), what runs for it (now) and what waits for it (next). A job is named by its kind (`tests`, `build`), or by its command when no rule describes it, except once it is done.

```console
$ menisk status --live
4 running, 4 waiting.  16.0 GB, 10 cores

  ██████████████████▓▓▓▓▓▓▓▓▓██████████████████████████▓▓░░░░░

                 reserved   in use
  █ type-check     4.0 GB   4.5 GB
  ▓ tests          2.0 GB   1.8 GB
  █ build          6.0 GB   2.5 GB
  ▓ lint           0.5 GB   0.3 GB
  ░ free           1.1 GB

         done               now                next
shop     ✓ tests x2 41s     ● type-check 26s   ○ deploy 2nd
         ✗ bun test 1s      ● lint 9s
         ✓ tests 14s        ● tests 1s

mobile   ✗ type-check 10s   ● build 58s        ○ type-check 1st, the queue lacks 2.9 GB for this job
                                                 any job that fits may pass it for 10m 00s
                                               ○ tests x2 3rd, 4th

blog     ✓ check 3m 41s                        ! waits for you 4m 00s

Only the general rules apply: there is no rule in ~/.menisk/rules.json.
```

Press `q` or Ctrl-C to leave. The last picture stays in your terminal, written once, and the exit code is 0. Ctrl-Z stops the screen and `fg` resumes it. The screen only reads: it stops nothing, frees no place and writes nothing in the queue.

- **The bar.** The memory the jobs may book. The key below gives, for each part, `reserved` (its share) and `in use` (what its processes hold now).
- **done.** The commands Menisk ran for the session, named by their class. Passed is `✓` and failed is `✗` (`ok` and `x` without Unicode).
- **next.** The order of the queue, priority included, which is not always the order they start in. The first job that cannot start says what it waits for.
- **Left behind.** A command whose `menisk run` is gone, or that nobody watches any more, shows as such, to be stopped.
- **waits for you.** Shown only when the agent says so in its own session file. Menisk never sees what the agent plans to do next.

A session with nothing running, nothing waiting and no step in the last hour is left out. A short window says how many sessions are hidden, and under about 100 columns the three parts of a session are stacked.

`--live` needs a terminal for both input and output, `TERM` not `dumb` and no `--json`. Without one, it prints once, as `status` does, and says why on stderr. It is never started for you: an agent that runs `menisk status` always gets one answer. `NO_COLOR` is honoured. A queue that a writer keeps is waited for at least 5 seconds. [The live screen and the plain output](internals.md#the-live-screen-and-the-plain-output) says how they are drawn.

<details>
<summary>Output for a program</summary>

Through a pipe, `status` is plain text:

```console
$ menisk status | cat
1 running, 1 waiting.
Queue: 1 of 10 running, 1 waiting, 4.0GB reserved of 13.6GB, 3.7GB used
state	time	memory	project	session	command
running	4m42s	3.7GB	~/DEV/api	48213	pnpm type-check
waiting#1	30m08s	~11.0GB	~/DEV/web	70112	pnpm build
Hooked: Claude Code.
Only the general rules apply: there is no rule in ~/.menisk/rules.json.
```

A command wider than 200 cells (a wide letter or an emoji takes two) is cut in its middle there, so that its start and its end still tell which it is. Only `status --json` gives it back whole.

The line of the queue says how much its running jobs have reserved, of what may be booked now, beside what they use. A figure followed by `+` (`1.2GB+`) is a minimum, because the system does not tell the memory of every process of the job; when it tells too little, it shows `?`. `status --json` gives this apart, in `usedComplete`.

</details>

<details>
<summary>Programs that ended and still hold memory</summary>

On a Mac, a program that crashes waits for the crash reporter of the application it was started from. When that reporter is broken, the program stays for ever with its memory, and no signal ends it, `kill -9` included. `status` then says so to a person at a terminal, from 1 GB:

```text
104 programs have ended and still hold 36.7 GB, and no signal can free them. Started from Visual
Studio Code: quit it, or restart the computer.
```

They go when the application that should answer quits. Closing its windows is not enough. A command started by `menisk run` does not wait for that reporter. `status --json` gives them to a script in `stuck` (`programs`, `used` in GB, `usedComplete`, `apps`), `null` when there are none. An agent that reads `status` without `--json` through a pipe is told nothing: to quit an application is yours to decide.

</details>

<details>
<summary>Reading your tokens: the figures and the one hour cache advice</summary>

`Paid again` is context the cache had held already: `after an expired cache` when the pause was longer than its life, `after a changed context` otherwise. The figures are API prices, not your bill: on a subscription, they measure consumption. An amount marked `~` takes the price of another model of its family, and a model with no known price is left out of the amounts: an amount of its calls alone reads `-`. A line names both.

A transcript or a folder that cannot be read is passed over: a warning names it, and the rest is counted.

On seven days or more, `menisk tokens` also says which types of agent, and whether your main conversations, would have cost less with a cache that lives one hour instead of 5 minutes. The end of its output then reads:

```console
Advice
  1h cache  builder would have cost $52.40 less (17%) at API prices in the last 7 days, with
            cacheTtl: 1h under experimental in the file of its definition.
  1h cache  main session would have cost $14.20 less (15%) at API prices in the last 7 days, with
            "promptCacheTtl": "1h" in the settings of Claude Code.

A built-in type has no file: a definition of its name replaces its prompt
(https://code.claude.com/docs/en/sub-agents). A setting, a variable or usage credits may win over
one already there.
```

- **An agent.** It takes `cacheTtl: 1h` inside the `experimental` map of its [definition](https://code.claude.com/docs/en/sub-agents#supported-frontmatter-fields), from Claude Code 2.1.248. It is read from the file of an agent only: `--agents` ignores it.
- **Main conversations.** They take `"promptCacheTtl": "1h"` in the [settings](https://code.claude.com/docs/en/settings-reference#promptcachettl), from 2.1.242. On a subscription, within its limits, they have the hour already. With it comes [idle compaction](https://code.claude.com/docs/en/settings-reference#idlecompaction): a conversation above 200,000 tokens that is left for about an hour is compacted, unless `idleCompaction` is `false`.
- **Fewer than seven days.** No advice (`--days 1`), and a line says so. With `--json` it is the list `oneHourCache`.

The advice is an estimate of the days that passed, and it can be wrong. [How the advice is worked out](internals.md#how-the-advice-is-worked-out) says when, and what may win over the setting.

</details>

<details>
<summary>Secrets in a command line</summary>

What the queue keeps of a command, and shows (`menisk status`, `menisk history`), hides what looks like a secret. The line is read argument by argument and no quote is read: a secret ends with its argument.

- A name that says a secret and gives hides everything after it, to the end of its argument, whatever that holds. A name says a secret, in any case, when it holds `token`, `secret`, `password`, `passwd`, `passphrase`, `pwd`, `credential`, `auth` (but not `author`), `api key`, `private key` or `access key` (written together or with `-`, `_` or `.`), or `pass` as its last part (`--pass`, `DB_PASS`, `dbPass`, `dbPASS`, not `pass.word` or `pass-on-no-patterns`).
- It gives by a mark, after any brackets, quotes, backslashes and blanks: a run of `= : + > ! ? |` that holds `=` (`=`, `+=`, `:=`, `==`, `=>`), a `>` with no blank before it (`<password>...`), or a colon (`Authorization: ...`, `"password": ...`). A colon that touches what stands on both sides of it, after a name not written as a header, is none (`auth:test`, `HEAD:src/Token.ts`). An option needs no mark (`--token ...`).
- When nothing but brackets, quotes and blanks is left after the name of an option, or after a mark, the next argument is hidden whole (`--token ...`, `--token= ...`, `-H "Authorization: " ...`). If that argument reads as an option that says a secret, the one after it is hidden too. An empty argument, one that starts with `--` and a letter and a word of a wrapper (`:::`, `{}`, `;`, `+`) are never the value, nor is what follows an empty variable given by `env` (`env TOKEN= npx tsc`).
- A variable whose name says nothing is hidden too when it is all capitals or given to a command by an `env` Menisk can read. The argument by which `env` gives it is hidden after its first `=`; elsewhere (`sh -c 'CI=1 npx tsc'`, `-DFOO=...`) its value ends at the first blank.
- In an address, the user and password (`https://user:password@host`, in any case, up to the last `@` before the host), inside one argument.

The price: what follows a secret in the same argument is not readable. `sh -c "API_TOKEN=... npx tsc"` is shown as `sh -c API_TOKEN=#...`, `git commit -m "fix(auth): the login"` and `git commit -m "auth: ..."` lose their message, and an option whose name says a secret and that takes no value hides the next word (`docker run -eGITHUB_TOKEN img`, `env -uGITHUB_TOKEN npx tsc`). The commands are still told apart, by the digits. To keep a line readable, write `API_TOKEN=... menisk run -- npx tsc` or `env API_TOKEN=... npx tsc`.

Each value is replaced by `#` and 12 hexadecimal digits, which tell equal values apart and give nothing back. The key is `~/.menisk/digest.key`: a file of it that cannot be read, or has another length, is an error that says what to do, and `menisk run` and `menisk explain` stop on it once they have a value to hide. A `menisk run` that the system never names starts its command all the same, since it keeps nothing. Copying `queue.db` alone shows which values are equal and nothing that can be guessed from it. [How a secret is hidden](internals.md#how-a-secret-is-hidden) says more about the key.

Runs written before this version, or by an older one that still works on the same file, stay in `queue.db` as they were written, secrets in clear included, and some stay for ever. To be rid of them, delete the file while no `menisk run` waits or runs: the history starts over.

What stays in clear:

- a bare argument (`mysql ...`) and a short option (`-p ...`);
- a name that says nothing: `build=...`, `--user u:p`, `-passin pass:...`, `AccountKey=...`, `sig=...`, `--jwt`, `--key`, `Cookie: session=...`, `X-Amz-Signature=...`;
- pass before the end of a name or written into a longer word: `db_pass_prod=...`, `user_pass2=...`, `mypass=...`, `sshpass=...`;
- a name outside ASCII (`--clé`);
- a default behind a name (`token || ...`, `token ?? ...`), and a value after an equals sign that is an argument of its own (`--token = ...`);
- a name or an address written with percent encoding (`token%3D...`, `https%3A%2F%2F...`), and an address with no scheme (`user:password@host`);
- a name that is not an option and its value as two words or two arguments (`npm config set _authToken ...`, `echo password ...`, `gh secret set TOKEN --body ...`), or as two fields (`name` and `value`);
- a name and its value with a comma or a bracket between them (`h.set('Authorization', ...)`, `setToken('...')`);
- an index that holds something (`TOKEN[0]=...`), and a tag with attributes (`<password type="a">...`);
- a name that is not all in capitals, with a colon and no space (`x-api-key:...`, `authToken:...`);
- after an option, a value that starts with two dashes and a letter (`--token --...`);
- the rest, after a blank, of a variable whose name says nothing (`-e "CONN=a b"`);
- a here-string after a name that is no option (`gh secret set API_TOKEN <<< ...`);
- a header without the quotes its shell needs, past its first word (`-H Authorization: Bearer ...`);
- what a program reads after its own list mark (`parallel t --token ::: ...`);
- a variable given by an env written inside the text of a shell, when its name says nothing and is not in capitals (`sh -c "env conn=... tsc"`);
- an address whose password holds a slash, a question mark, a hash, a quote or a blank, or whose slashes are escaped (`u:a/b@h`, `u:a?b@h`, `u:a#b@h`, `u:a'b@h`, `u:a b@h`, `https:\/\/u:p@h`).

What a command prints is its own, and is not hidden, nor is what `nice` says of a script whose interpreter it cannot run: it names the script, with its path. To keep a secret out of the history, give it to the command in a variable or an option whose name says what it is.

</details>

## Your own rules

Without rules, general ones apply, and `menisk status` says so. Write one when you know better, for example for a test suite that starts a whole app.

Your rules are tried in order, before the general ones. In `~/.menisk/rules.json`:

```json
{
  "rules": [
    {
      "class": "e2e",
      "why": "the browser tests start a whole app",
      "match": "^pnpm e2e\\b",
      "cost": 6,
      "timeout": 45,
      "cached": false
    }
  ]
}
```

Then `menisk explain -- pnpm e2e` answers `class e2e`, `memory about 6.0 GB` and `limit 45 min`.

| Field           | Meaning |
| --------------- | ------- |
| `class`         | Its name, shown by `explain` and `status`. Not `other`: that is a command no rule describes. |
| `why`           | The reason, shown by `explain` and when the command is refused. |
| `match`         | A regular expression on the command line. |
| `cost`          | GB the command needs, until it has been measured enough. A positive, finite number. |
| `timeout`       | Minutes of run time while the machine is awake (its sleep is not counted), up to 1440 (24 hours). At the limit, the command is stopped. |
| `cached`        | Whether it is a check whose pass is kept for a day. |
| `onlyFiles`     | Optional. Applies only when the targets are all files, at least one matching this expression. |
| `repositoryHas` | Optional. Applies only in a repository whose top folder holds this path. |
| `folder`        | Optional. Applies only inside a repository, in a folder matching this expression. The folder is relative to the top of the repository, with a trailing slash, and empty at the top: `^(apps/web/.*)?$` matches the top and everything under `apps/web`; `^(apps/web/)?$` matches the top and `apps/web` only, not its subfolders. Any repository the command runs in is meant: pair it with `repositoryHas` to name one. |
| `refused`       | Optional. `unless-allowed` (`--allow-refused` runs it) or `always`. |

> [!NOTE]
> While the rule file is wrong, no new job starts, and no agent is told to queue a command: its commands run as they are.
> `menisk status` says what is wrong.

Menisk does not check how long your expressions take, and the agent stops the hook after 2 seconds, then runs the command, one that a rule refuses included. An expression is tried from every place of a line: one that reads far on from many of them, such as `deploy .*--prod`, takes about four times as long on a line that repeats `deploy` twice as often. Where you can, start it with `^`, as in `^pnpm deploy .*--prod`, which is tried from the start only. An expression that goes back too much, such as `^(a+)+$` on thirty `a` and a `!`, keeps the engine busy and then makes it give up, which counts as no match: a rule that refuses then lets the command pass.

### A program Menisk does not know

A rule of yours also makes the hook ask for the queue, for any program the line starts with. For `tox`:

```json
{
  "rules": [
    { "class": "tox", "why": "tox runs every environment", "match": "^tox\\b", "cost": 4, "timeout": 30, "cached": false }
  ]
}
```

### Wrappers

A rule reads the command behind its wrappers (`env`, `timeout`, `nice`, `xargs`, `find -exec` and the like): `^npx tsc` applies to `timeout 60 npx tsc`. One of your rules that matches the line as written and not the command behind it, such as `^env FORCE=1 npx tsc` or `^timeout \d+ bun`, speaks of the wrapper and comes before the others, unless the rule of the command refuses more: neither lifts a refusal of the other.

A rule that speaks of a wrapper is read from the start of the line: `^timeout 60 npx` does not see `env A=1 timeout 60 npx`. What the command behind needed may raise its cost, never lower it. General rules read only the command behind. A launcher such as `uv run` or `python -m` is read the same way, but what it starts is another command: it takes no measure of the plain one. In a shell line, `exec`, `command` and `time` (written so, not `/usr/bin/time`) are words of the shell: no rule reads them, and after `command cd` the folder is unknown, as bash moves there and zsh does not. Two lines that pipe into `xargs npx eslint`, one with one file and one with a whole repository, are one command to Menisk, with one history.

<details>
<summary>Skipping a check that already passed</summary>

A check that your own rule marks `cached` is not run again on the same files for a day, when the command is direct. A pass counts only in the worktree that ran the check, since what is installed may differ in another one. A worktree removed and made again at the same path counts as the same one.

The key is what git holds: the files it ignores (installed packages, generated files, `.env`), the variables, the versions of the tools and what lies outside of the repository are not compared. Say `cached` only of a check whose pass you trust on these terms. `--fresh` runs it anyway.

A pass is kept for the line as written, wrappers included, so `env CI=1 pnpm e2e` never takes the pass of `pnpm e2e`. A variable set outside of the line (`CI=1 menisk run -- pnpm e2e`) is not part of it. A pass is checked against the files again just before it is answered: files edited while a run waited for the same check are not answered with its pass.

No general rule does this: Menisk cannot know what else your check reads (generated files, installed packages, tool versions).

</details>

## Updating and removing

One command to update. To remove, `menisk uninstall`, then what it tells you.

```console
$ menisk update
Updating menisk from <yours> to <latest>.
…
```

- **It asks first.** When your version is the latest, it says so and downloads nothing.
- **The installer does the work.** Otherwise it fetches `install.sh` of that release over https and runs it with `/bin/sh`, as the install line does, so an update has the guarantees of the first install. A file that does not start with `#!/bin/sh` and end with the last line of the installer is not run. Jobs that are running keep their program.
- **When it fails.** If the installer fails (a download, a checksum), the installed program is untouched. If the release cannot be reached or read, nothing runs. In both cases the exit code is 2, as for a program the installer did not place.
- **What it refuses.** It only updates the program the installer placed, `~/.local/bin/menisk` (a link to it counts). Any other copy, such as one a package manager put elsewhere, is refused with one line, and is updated the way it was installed.
- **Behind a proxy.** A proxy that intercepts TLS may not be trusted by `menisk update`, which carries its own list of authorities, not the one of your system. The install line, which uses `curl` and your system, is the fallback. Running it again also works when `menisk` is not working any more.

`menisk status` tells a person when a newer version is out, in one last line:

```text
menisk <latest> is out (you have <yours>): menisk update
```

<details>
<summary>The notice, what is sent, and how to turn it off</summary>

- **Who gets it.** A person at a terminal, who decides to update. Through a pipe, as an agent runs it, `status` prints no such line and asks nothing, so an agent never reads `menisk update` as something to do. `menisk status --json` never asks either: its `newerVersion` is the version remembered from an earlier day, or `null`.
- **Only status.** Never the hook, never `menisk run`. At most once a day, at a terminal, it asks GitHub for the latest version and remembers the answer.
- **When the check fails.** The question waits 1.5 seconds at most. With no network or no answer, `status` says nothing, and the question is asked again the next day.
- **What is sent.** One `HEAD` request to `https://github.com/MaximeCornaton/menisk/releases/latest`, which answers with a redirect to the page of the latest tag. The program reads that address and follows nothing. It sends the standard headers of its runtime (`Host`, `Accept`, `Accept-Encoding`, `Connection` and a `User-Agent` of the form `Bun/<version>`) and nothing else: no identifier, no token, no cookie, no version of Menisk, no information about your machine. GitHub sees your IP address, as for any request to it. It uses no API and no account. What comes back is never printed.
- **Turning it off.** Set `MENISK_NO_UPDATE_CHECK` to anything (`export MENISK_NO_UPDATE_CHECK=1` in your shell profile): `status` then never asks and never tells. `menisk update` does not read it: you asked for it.

</details>

To remove Menisk, run:

```console
$ menisk uninstall
```

It takes back exactly its hook, after saving a copy of the settings. A settings file that `menisk install` had to create stays, holding `{}`: Menisk keeps no note that it made it, and removes no file of yours on a guess. The hook of GitHub Copilot CLI is in a file that only Menisk writes, `~/.copilot/hooks/menisk.json`, which is deleted once it holds nothing else: no copy is kept of it, and an empty `hooks/` folder is removed too.

It tells you how to delete the copies it kept (it lists them, with the `rm` line). It deletes no program and no data by itself, so it tells you to delete the rest:

```console
$ rm ~/.local/bin/menisk
$ rm -r ~/.menisk
```

## When a run is cut short or the queue cannot be used

Menisk cleans up behind a command that lost its `menisk run`, and keeps running commands when its queue is out of reach.

### A killed `menisk run`

With no terminal, as when an agent runs it (Codex can give a command one), the command and what it started are stopped within seconds and the place is freed, even after `kill -9`. A browser started by a test runner is stopped too. A daemon that left the session of its job, once its parent ended, is left alone and holds no place.

At a terminal, the command is asked to end at its time limit by one `menisk run` or `menisk status`, and forced by a later one, 10 seconds on at the earliest. A command that ends and leaves a child behind leaves it there.

A stop ends everything the job holds, and forces what is left after 10 seconds. If something cannot be signalled, `menisk run` says `something of it is still there after the stop: its place is held until that ends, or 30 s after the KILL`, and ends with the same exit code as usual. If Menisk cannot guard a job like this, it says so in one line and runs the command as before. [A job and its processes](internals.md#a-job-and-its-processes) says how, with the rare cases.

### A queue that cannot be used

The queue, its folder or the key may be out of reach: a folder that cannot be written, as in the sandbox of an agent, or a damaged database. Then `menisk run` runs one command at a time beside the queue, on macOS and on Linux. The others wait, say so once, and keep asking the queue, so they go back into it once it is put right.

The same holds where the system refuses to tell Menisk something it needs, even when the queue could be written. The sandbox an agent may run its commands in on macOS does not let the memory pressure be read: there, every command runs beside the queue, one at a time, after the line `macOS refuses to tell its memory pressure, so the command runs beside the queue`. `menisk status` run inside such a sandbox says the first part and shows no queue. The hook still works there.

On a Linux that does not tell its boot (`/proc/sys/kernel/random/boot_id` refused, missing or empty, as a sandbox may leave it), or does not show `menisk run` its own process in `/proc`, Menisk cannot name the run, so it could not tell what runs inside it. There every command starts at once beside the queue, with no turn, after a line such as `Linux does not tell its boot (EACCES), so the command runs beside the queue`. Without a terminal it may also get no container, which a second line says: a stop reaches the command and what is still below it, not what was orphaned on the way, and a `menisk run` that is killed leaves it running. `menisk status` says the first part and shows no queue. The hook still works there.

A command run beside the queue gets the same worker limits, memory watch, time limit and container as any other, with two exceptions on Linux: without cgroup v2 no command gets limits on its workers or a memory watch ([Limits](#limits)), and where Menisk cannot name the run there may be no container. In a sandbox that refuses the memory pressure, a command that runs away is not stopped, and `menisk run` says that the run is not guarded. A job started inside a job that runs starts at once. On a disk with no room left, a waiting command keeps waiting until it can take its turn beside the queue.

What it does not do:

- The queue does not count a command that runs beside it, even once put right: jobs may start on top of it. Its pass, its memory and its history are not kept.
- Jobs already running keep running. A queue deleted and made anew does not count them either.
- Beside the queue there is no order and no priority, so a wait has no bound but the time limits of the commands before it.
- Commands that need each other (`menisk run -- a | menisk run -- b`) stand still there until the limit of the first.
- A command that hides its parent (`env -i`, `sudo`, a sandbox) from a `menisk run` inside it waits for its own parent.

[The rare cases](internals.md#a-queue-that-cannot-be-used) are listed apart.

## When it helps, and when it does not

Menisk is worth having when the commands of your agents need more memory together than the machine has. When there is room for all of them, it makes nothing faster, and the large commands take longer to come back.

The measures below were made when small jobs had room set apart for them. They have not been made again with one queue.

Measured in December 2026 on Linux machines of GitHub with 4 processor threads. Five agents worked at once, each in its own copy of a public project (excalidraw, outline or mantine), and asked for a type-check, the tests of one package, a build, the lint of one file and one test file. The same work was done with 13.6 GB for the commands, all but what the machine kept for itself, and held to 8 GB: that shortage was chosen, to see what happens then. Medians of 10 rounds, with Menisk once it had measured each command 3 times:

|                                                      | 8 GB, no queue | 8 GB, 2 at once | 8 GB, Menisk | 13.6 GB, no queue | 13.6 GB, 2 at once | 13.6 GB, Menisk |
| ---------------------------------------------------- | -------------- | --------------- | ------------ | ----------------- | ------------------ | --------------- |
| All the work done                                    | 594 s          | 474 s           | 474 s        | 415 s             | 396 s              | 404 s           |
| A small command, from asked to done                  | 4.2 s          | 27.5 s          | 3.6 s        | 3.5 s             | 19.5 s             | 4.0 s           |
| A large command, from asked to done                  | 120 s          | 83 s            | 109 s        | 76 s              | 72 s               | 96 s            |
| Most memory held, by the whole machine               | 9.1 GB         | 6.6 GB          | 5.2 GB       | 11.6 GB           | 6.2 GB             | 7.2 GB          |
| Moved to the disk and back for want of memory (swap) | 12.1 GB        | 0               | 0            | 0                 | 0                  | 0               |
| Processes killed, in all 10 rounds                   | 16             | 0               | 0            | 0                 | 0                  | 0               |

- **When memory runs short, nothing is killed.** Held to 8 GB with no queue, processes were killed in 5 of the 10 rounds, their commands were run again, and 4 type-checks failed three times and never finished. The longest round took 1,299 s, against 625 with Menisk. In the other 5, Menisk was done sooner in 2 and later in 3.
- **When there is room, the work takes as long.** With 13.6 GB, Menisk was done sooner than no queue in 5 rounds of 10 and later in 5, and held 4.4 GB less. A large command came back later: it waited for its turn.
- **Against a fixed number of commands at once.** With 2 at once, all the work was done a little sooner than with Menisk, in 17 of the 20 rounds, by about 2% (the median of the rounds), and a large command came back sooner. But a small command waited behind the large ones: 27.5 and 19.5 s, against 3.6 and 4.0. With 3 at once, the work was done about 3% sooner, in 15 rounds of 20, a large command took 80 and 76 s, and a small one 7.2 and 7.5. If your agents never wait for a small command, a fixed number that suits your machine and your commands does a little better.
- **The first runs are slower.** Until Menisk has measured a command, it goes by what such a command most often needs, and a small one can wait behind large ones. In an earlier measure of 10 rounds with 5 agents and 13.6 GB, on commands never run before, half of the small commands took more than 22.7 s, against 3.8 s with no queue, and the slowest of a round 113 s, against 16. When you know that a command is small, [a rule of your own](#your-own-rules) says so from its first run.

The same five agents were then measured on a Mac of GitHub with 3 cores and 7 GB, again with Menisk once it had measured each command 3 times. A round was given up after 20 minutes. Medians of 12 rounds:

|                                                          | No queue           | 2 at once | Menisk   |
| -------------------------------------------------------- | ------------------ | --------- | -------- |
| Rounds where all 25 commands were done in 20 minutes     | 3 of 12            | 12 of 12  | 12 of 12 |
| All the work done                                        | 1,106 s in those 3 | 644 s     | 678 s    |
| A small command, from asked to done                      | 8.0 s              | 49.5 s    | 5.2 s    |
| A large command, from asked to done                      | 389 s              | 130 s     | 143 s    |
| Share of the time when macOS said it was short of memory | 74%                | 0         | 0        |
| Moved to the disk for want of memory (swap)              | 2.8 GB             | 0         | 0        |

- **Against no queue, Menisk was done sooner in all 12 rounds.** With no queue, 189 of the 300 commands were done in time. A small command was not shown to come back sooner: it did in 5 rounds, came back later in 1, and there was no clear difference in 6.
- **Against 2 at once, Menisk was done later, by about 5% (the median of the rounds).** When a difference under 5% counts for none, it was done sooner in 3 rounds, as soon in 3 and later in 6, and a large command came back later in 8. What Menisk then added was that a small command did not wait behind the large ones, in all 12 rounds.
- **Not measured.** A computer where an editor and a browser are open, a Mac that is no virtual machine or that has more than 7 GB, and two or three agents on a Mac. Two agents were measured with an earlier version only: the work took 263 s against 259 with no queue, for the same memory.

The code is public, for [the measure on Linux](https://github.com/MaximeCornaton/menisk/tree/aa69497/bench), for [that on a Mac](https://github.com/MaximeCornaton/menisk/tree/7b6e267/bench), for that of the [first runs](https://github.com/MaximeCornaton/menisk/tree/7abc2ee/bench) and for that of [two agents](https://github.com/MaximeCornaton/menisk/tree/6afdd59/bench).

## Limits

Menisk is young. Here is what it does not do.

> [!WARNING]
> The hook only reminds an agent. It does not see a heavy command behind `bash -c`, a script, a variable or a wrapper it does not know (`sudo`, `setsid`). Memory pressure still holds the queue back then. It is there for habit, not against a wish to go around it.

- **Tried on few machines.** Every release is built and run once on macOS arm64, macOS Intel, Linux x64 and Linux arm64, but the memory figures were tuned on one Mac.
- **One machine.** The queue is per machine and per user. Where one `~/.menisk` is shared on one machine by processes that do not see each other (two containers, or a sandbox of Linux with its own process numbers and its own `/proc`, and what runs outside it), each side counts and shows its own waiting and running jobs only, and starts them without waiting for those of the other. The finished jobs are shown to all, and two agent sessions that have the same process number there are taken for one in the order of turns and in the refusals. An older Menisk on that folder still takes the jobs it cannot see for ended, and the jobs it queued are still taken for ended by a side that cannot see them.
- **A job in a job.** It uses the place of its parent, and one left in the background outlives it.
- **A command that shrank.** One that now needs less keeps its old price until 10 newer runs are in, 3 of which passed and were told in full. With a `--cost` at its new price, it keeps the old one for one run: once that run has passed and was told in full, the `--cost` holds. One that since then only fails, or is not told in full, keeps the old price for as long as it does, `--cost` or not.
- **A clock set back.** On macOS, after a restart and a clock set back, Menisk can take other processes for those of an old job, and stop them ([why](internals.md#known-limits)).
- **Windows.** Only inside WSL2. Menisk sees the memory that Windows gives to WSL2 (half of the memory of the PC, unless you changed it), and nothing of what runs outside. The tests of Menisk are run there on a Windows Server machine, with Ubuntu. No coding agent was tried in it.
- **Not supported.** WSL 1 and Musl Linux (Alpine).
- **No cgroup v2.** On such a Linux, the limits of a container cannot be known. `menisk run` starts the command at once beside the queue, with no limit on its workers and no memory guard, says that it runs beside the queue and unguarded, and the hook lets everything pass.
- **Not signed.** The program is not signed with a developer certificate. The macOS one is signed ad hoc, which is enough to run it when it comes from the install line.

<details>
<summary>What was tried on the real program</summary>

Claude Code is used every day. Nothing else is installed on the machine where Menisk is built. So Codex, Gemini CLI and GitHub Copilot CLI are written from their own documentation pages. They are run only against the stored hook line. Menisk was never run inside any of them.

The stored line ends `|| exit 0` for every agent. A failure of Menisk (a missing or older program, a crash, a payload it does not know) is then a silent pass. The agents that let the command run when a hook fails or times out make the hook a reminder only. [Hooks and agents](internals.md#hooks-and-agents) says what each was written from.

</details>

<details>
<summary>Agents that are not supported</summary>

- **Cursor.** Not for now: invalid JSON or a response that does not match the schema blocks the action, and without a real Cursor to check, a hook could block every command. It also reads Claude Code's hooks by itself, so a person who has both runs Menisk's Claude line in Cursor, unverified.
- **OpenCode and Amp.** They reach their agent only through JavaScript plug-ins, not through a command that refuses.
- **Windsurf.** It has no hooks page of its own.

</details>

## Questions

The short answers.

- **Does it slow my agent down?** The hook takes about 15 ms for most commands and 40 ms for one that holds a direct command. A small command goes straight through. A heavy one is first refused and sent again behind `menisk run`: it then waits until Menisk expects it to fit, which can cost time on a machine that would have held everything ([what was measured](#when-it-helps-and-when-it-does-not)).
- **What if Menisk guesses wrong?** Run `menisk explain -- <command>` to see what it thinks, and `menisk history` to see whether runs were seen above their estimates. Then write a rule with the right `cost` and `timeout`.
- **Does it send anything over the network?** Only to [update](#updating-and-removing). The hook and `menisk run` never touch the network.
- **Does it work in VS Code?** Yes with Claude Code: the extension reads the same settings files as the terminal, so the hook applies there too. On Windows, VS Code has to be connected to WSL.
- **Where is my data?** In `~/.menisk/`. Delete it to start from nothing: with it goes `digest.key`, and the hidden values of the old history are no longer comparable with the new.
- **How do I report a problem or suggest an idea?** In an issue on GitHub: your system (with `wsl --version` on Windows), `menisk --version`, the command, what you expected and what happened. `menisk status` and `menisk explain` often show the cause.
- **What about a security problem?** It is reported privately, with Report a vulnerability in the Security tab of the repository (see [SECURITY.md](../SECURITY.md)), never in a public issue.
- **Can I send code?** Code from outside is not accepted for now (see [CONTRIBUTING.md](../CONTRIBUTING.md)).
- **Where can I read more?** How Menisk is built is in the [architecture](architecture.md). The short version of this page is in the [README](../README.md).
