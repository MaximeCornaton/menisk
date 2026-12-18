# Using Menisk

The short version is in the [README](../README.md). This page has the rest.

## What the install changes

- `~/.local/bin/menisk`: the program, one file.
- The hook file of each coding agent you have, only when its folder exists: `~/.claude/settings.json` (Claude Code),
  `~/.codex/hooks.json` (Codex), `~/.gemini/settings.json` (Gemini CLI) and
  `~/.copilot/hooks/menisk.json` (GitHub Copilot CLI, which reads every `.json` of that folder: Menisk writes a file of
  its own there and touches none of yours). One hook, before the shell command, added to what is there. Every other setting
  and hook keeps its value and its order (spacing, indentation and line ends are kept too, but only the values and
  their order are promised). The hook is counted as present only when its group matches `Bash`; if your settings turn
  all hooks off (`disableAllHooks` for Claude Code and Copilot, `hooksConfig.enabled` for Gemini CLI), the message says so. A copy of the file is saved beside it first (`<file>.menisk-<time>`; it keeps the file's mode, and holds what the file held, `env` secrets included),
  and running `menisk install` again changes nothing. A file that is not valid JSON or not UTF-8, that cannot be written back with the same values, that is a link or that
  sits in a linked folder (any folder from the one of the agent to the file), is left alone, and the message says what to add by hand. Without any agent, the hook is skipped and the queue still works.
- `~/.menisk/`: the queue, the history, an index of your token usage, and your rules if you write some. Created when
  first used.

Nothing else: no daemon, no network call after the download, no file of yours replaced. Git is used only when it is
there. Running the install line again replaces the program in one step, and jobs that are running keep theirs.

## What the removal does

`menisk uninstall` takes back exactly that hook, after saving a copy of the settings and tells you how to delete the copies it kept (it lists them, with the `rm` line; the file `~/.copilot/hooks/menisk.json`, which only Menisk writes, is deleted once it holds nothing else, with no copy kept and its leftovers and an empty `hooks/` folder removed), and tells you how to delete the
rest (`rm ~/.local/bin/menisk`, `rm -r ~/.menisk`; on Windows `Remove-Item` on `~\.local\bin\menisk.exe` and `~\.menisk`). It deletes no program and no data by itself.

## The commands, in detail

    $ menisk run -- pnpm type-check      # waits for its turn; input, output and exit code pass through
    $ menisk status                      # what runs, what waits, in the order it will be served
    small jobs, 10 at once, 3.0 GB together
      empty
    large jobs, 3 at once, 10.0 GB together
                RAN   WAITED    NEEDS     USES  SESSION  COMMAND
      RUN      0:00     0:00   4.0 GB   0.0 GB    58573  sleep 3  [~/code]

    $ menisk explain -- pnpm type-check  # its class and the memory it needs; runs nothing
    class     type-check
    why       a type-check loads a whole program in memory
    estimate  4.0 GB, from its rule, not measured enough yet
    lane      large
    limit     30 min
    pass      not kept

    $ menisk history                     # the last 24 hours (--days up to 7): waits, run times, estimates
    Last 24 hours: 3 commands ran, 0 not run because they had passed
      waited 0:00 in the median, 0:00 for 9 in 10
      no run needed more memory than expected

    $ menisk tokens                      # where the tokens of Claude Code went (--by agent, type, model)
    Last 7 days: $0.22 at API prices, 6 calls, 55k tokens read per call
      cache read 29%, cache write 27%, output 44%, input 0%
      paid again: $0.00 after an expired cache, $0.00 after a changed context

`menisk run` also takes `--timeout MIN`, `--cost GB`, `--priority`, `--allow-refused` and `--fresh`. A job starts when
the memory it needs is free. What it needs is measured on the past runs of the same command in the same folder, and
what the machine can take is computed from its memory and its cores: there is nothing to set. A check that your own rule
marks `cached` and that passed is not run again on the same files for a day; `--fresh` runs it anyway. No general
rule does: Menisk cannot know what else your check reads (generated files, installed packages, tool versions).

## Your own rules

Without rules, general ones apply (`menisk status` says so). Yours are in `~/.menisk/rules.json`, tried in order
before the general ones:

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

`menisk explain -- pnpm e2e` then answers `class e2e`, `estimate 6.0 GB`, `limit 45 min`. The fields:

| Field | Meaning |
| --- | --- |
| `class` | Its name, shown by `menisk explain` and `menisk status`. |
| `why` | The reason, shown by `menisk explain` and when the command is refused. |
| `match` | A regular expression on the command line. |
| `onlyFiles` | Optional. Applies only when the targets, after what `match` found, are all files, at least one matching this expression. |
| `repositoryHas` | Optional. Applies only in a repository whose top folder holds this path. |
| `cost` | GB the command needs, until it has been measured enough. |
| `timeout` | Minutes of run time, up to 1440 (24 hours). At the limit, the command is stopped. |
| `cached` | Whether it is a check, whose pass is kept for a day when the command is direct. Only your rules can say so: the key is what git holds, so say it only of a check that reads nothing else. |
| `refused` | Optional. `unless-allowed` (`--allow-refused` runs it) or `always`. |

A rule file that is wrong stops every job with a message that names the rule.

## Limits

- It is young and tried on few machines. Every release is built and run once on macOS arm64, macOS Intel, Linux x64 and
  Linux arm64, but the memory figures were tuned on one Mac.
- The hook only reminds an agent. It does not see a heavy command behind `bash -c`, a script or a variable; memory
  pressure still holds the queue back then. It is there for habit, not against a wish to go around it.
- The queue is per machine and per user. Two containers that share one `~/.menisk` take each other's jobs for ended.
- A job started inside a job uses the place of its parent, and one left in the background outlives it.
- The program is not signed with a developer certificate: the macOS one is signed ad hoc, which is enough to run it
  when it comes from the install line.
- The hooks are read in `CLAUDE_CONFIG_DIR` when it is set, else in `~/.claude`; for Codex in `CODEX_HOME`, else in
  `~/.codex`; for Gemini CLI in the `.gemini` folder of `GEMINI_CLI_HOME`, else of the home; for GitHub Copilot CLI in
  `COPILOT_HOME`, else in `~/.copilot`. Codex runs a new hook only once you trust it: open `/hooks` in Codex
  (`menisk install` says so).
- What is tried on the real program and what is only written from documentation: Claude Code is used every day.
  Nothing else is installed on the machine where Menisk is built, so Codex, Gemini CLI and GitHub Copilot CLI are
  written from their own documentation pages (the file, its shape, what the hook is sent, the answer that refuses,
  the timeout) and run only against the stored hook line, started through `sh` from an empty home and fed the fields
  the pages list. Menisk was never run inside any of them. Their pages are `developers.openai.com/codex/hooks`,
  `geminicli.com/docs/hooks/` and `docs.github.com/en/copilot/reference/hooks-reference`. Gemini CLI counts its
  timeout in milliseconds. The stored line ends `|| exit 0` for every agent: a failure of Menisk (a missing or
  older program, a crash, a payload it does not know) is then a silent pass, which is what an agent that lets the
  command run on a failure reads, and what GitHub Copilot CLI, which refuses the tool when a hook fails, needs. The
  agents that let the command run when a hook fails or times out make the hook a reminder only. A hook line written
  by an earlier version (`|| exit 1`) is rewritten by `menisk install`, which says it updated it. The processes
  `codex`, `gemini` and `copilot` are recognised by their names, which no page states. A program started by `node`
  shows the name `node`: it is then not recognised, and its commands queue behind the parent process instead of
  behind the agent as a whole.
- Not supported: Cursor, for now. Its hooks page (`cursor.com/docs/hooks` leads to
  `docs.grok.com/build/agents-window/hooks`, where its hooks are described under the name Grok Build) says that
  invalid JSON or a response that does not match the schema blocks the action, and Menisk answers a command that
  may pass with nothing at all: without a real Cursor to check, a hook could block every command. OpenCode and Amp
  reach their agent only through JavaScript plug-ins loaded into the agent, not through a command that refuses;
  Windsurf has no hooks page of its own (its address leads to the documentation of another product).
- Cursor reads Claude Code's hooks by itself (its third-party import), so a person who has both runs Menisk's Claude line in Cursor, unverified.
- Claude Code matches a permission rule on the text of the command, after stripping a fixed set of wrappers
  (`timeout`, `time`, `nice`, `nohup`, `stdbuf`); `menisk` is not one of them. So a rule such as `Bash(npm test *)`
  does not match `menisk run -- npm test`, the form Menisk tells the agent to write, and this holds for `allow`,
  `ask` and `deny` alike: a `deny` or `ask` rule on `Bash(npm install *)` does not stop `menisk run -- npm install x`.
  Each rule on a heavy command needs a second one that includes the runner, for example
  `Bash(menisk run -- npm test *)`. The runner is written `menisk run --` when `~/.local/bin` is in the PATH of the
  hook, and `"$HOME/.local/bin/menisk" run --` when it is not (the refusal says which).
- On a Linux without cgroup v2 the limits of a container cannot be known: `menisk run` starts the command at once
  beside the queue and says so, and the hook lets everything pass.
- Musl Linux (Alpine) is not supported.
- Windows (x64) is proven on one machine only: the GitHub-hosted `windows-latest` (2 cores, 16 GB). On it, the CI
  builds `menisk.exe`, runs `status`, `run` and `history`, installs with `install.ps1` twice and uninstalls, and passes
  the test suite (POSIX-only tests are skipped there). Its release job also compares the memory and the cores Menisk
  reads with what `Get-CimInstance` says, and the peak it records for a child that holds 500 MB. **Not tried**: a
  desktop Windows 10 or 11 with Claude Code running the hook, and what follows from it:
  - `install.ps1` (Windows PowerShell 5.1 or 7, x64) puts `menisk.exe` in `.local\bin` of the home that Git Bash gives
    `$HOME`, since the hook line is `"$HOME/.local/bin/menisk"`: `%HOME%` when it is set (git often sets it), else
    `%HOMEDRIVE%%HOMEPATH%` when that folder exists (a network home), else `%USERPROFILE%`. What it prints names the real
    folder: `~` is only the profile. The program is checked against
    `SHA256SUMS`, then runs `menisk install`. It prints how to add the folder to your PATH and does not change it.
  - The hook is the same line as everywhere. Claude Code on Windows runs its Bash tool and its shell-form hooks in Git
    Bash, so Git for Windows is needed; without it Claude Code has no Bash tool and the hook never fires. The release job runs the
    installed hook line through Git Bash on windows-latest, with `HOME` set apart from `USERPROFILE` and again with
    `HOME` unset and `HOMEDRIVE` and `HOMEPATH` naming another folder, and it denies as it should; a real desktop with Claude Code is untried. Codex, Gemini CLI and Copilot CLI get no hook on
    Windows: their documentation does not say which shell runs it.
  - Memory of a process is its private bytes (commit charge), the pressure is the worse of what is left of the physical
    memory and of the commit limit (under a tenth is a warning, under a twentieth critical: judged, not measured).
  - Killing `menisk.exe` ends only the command it started: Windows closes the first child of a process with it, and
    what that command started with another program (`cmd`, `powershell`) breaks away and lives on. The queue follows
    it, as on macOS and Linux: `menisk run` keeps the processes of its command (pid and start) while it runs, and once it
    is gone the place is held while one of them lives, and they are stopped at the limit. A process whose pid was
    given to another is not mistaken for it. A process the run had not seen yet (less than 250 ms old when it was
    killed) is not followed. A command is stopped with
    `TerminateProcess` on each process of its tree (Windows has no gentler way for a process without a console), so TERM
    and KILL are the same, and a command stopped on request leaves no row in `menisk history`. After `cd /c/x` in Git
    Bash, only the general rules apply: that path is not mapped to `C:\x`.
  - NTFS has no executable bit: the key of a file in the cache is the mode the file system reports, the same rule
    everywhere, so changing only the bit on Windows changes nothing.
  - Whether `menisk run -- pnpm test` runs `pnpm.cmd` (Claude Code's documentation says the `.cmd` shims cannot be
    started without a shell) is unknown.
  - Windows on ARM and the PowerShell tool of Claude Code are not covered.
- WSL2 is Linux, and the Linux program should already work in it: WSL2 mounts cgroup v2 by default (Microsoft's
  `wsl.conf` documentation), which is what Menisk reads for the limits of the machine, and the distribution gets half
  of the memory of Windows unless `.wslconfig` says otherwise. Claude Code and Codex then have to run inside WSL, where
  they keep their settings in the distribution's `~/.claude` and `~/.codex`, not in `%USERPROFILE%`; `install.sh` finds
  them there. Unproven until someone runs it.
- `menisk tokens` counts API prices, not your bill: on a subscription it measures consumption.

## Work on Menisk

    bun install
    bun run check    # lint, types, tests; GitHub runs the same on Linux for a pull request, on five systems for a release
    bun run build --outfile menisk   # the compiled program, the same build as a release
    bun run site     # the page that presents Menisk, live on this machine

The program is TypeScript on Bun, compiled to one file. The rules for changing it are in [CLAUDE.md](../CLAUDE.md), the
design in [architecture.md](architecture.md). A release is a tag `v<version>` (the version is the one of `package.json`):
GitHub builds the five programs, tries each on its own system and prepares a draft release with the checksums, which a
person then publishes.
