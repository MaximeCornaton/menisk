# Using Menisk

Menisk runs the heavy commands of your coding agents one after the other, so that your machine is full and never over it. This page takes about two minutes.

## Install

One command. It needs no Bun, no Homebrew and no password.

    curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh

It downloads the program for your machine and checks its checksum. Then it adds the hook to each coding agent it finds. You see one line for the program, one for each agent, and a hint if `~/.local/bin` is not in your PATH.

Check that it works:

    $ menisk --version
    menisk 0.2.0
    $ menisk status
    small jobs, 10 at once, 3.0 GB together
      empty
    large jobs, 3 at once, 10.0 GB together
      empty

Menisk works on macOS (Apple silicon or Intel) and Linux (x64 or arm64).

> [!NOTE]
> There is no Windows version yet.

## What it does to your machine

Four things, and nothing else:

- **One program:** `~/.local/bin/menisk`, a single file.
- **One line per coding agent:** a hook that runs before each shell command. It is added to the settings the agent already has.
- **One data folder:** `~/.menisk/` holds the queue, the history, an index of your token usage and your rules. It is created when first used.
- **Nothing in your repositories.**

There is no daemon and no network call after the download. No file of yours is replaced. Git is used only when it is there.

| Agent              | File that gets the hook        |
| ------------------ | ------------------------------ |
| Claude Code        | `~/.claude/settings.json`      |
| Codex              | `~/.codex/hooks.json`          |
| Gemini CLI         | `~/.gemini/settings.json`      |
| GitHub Copilot CLI | `~/.copilot/hooks/menisk.json` |

An agent is hooked only when its folder exists. Without any agent, the hook is skipped and the queue still works.

<details>
<summary>Details: how your settings files are kept</summary>

- Every other setting and hook keeps its value and its order. Spacing, indentation and line ends are kept too, but only the values and their order are promised.
- A copy of the file is saved beside it first, as `<file>.menisk-<time>`. The copy keeps the file's mode and holds what the file held, `env` secrets included.
- Running `menisk install` again changes nothing.
- GitHub Copilot CLI reads every `.json` file of its hooks folder. Menisk writes a file of its own there and touches none of yours.
- The hook counts as present only when its group matches `Bash`. If your settings turn all hooks off (`disableAllHooks` for Claude Code and Copilot, `hooksConfig.enabled` for Gemini CLI), the message says so.
- A file is left alone, and the message says what to add by hand, when it is not valid JSON or not UTF-8, when it cannot be written back with the same values, when it is a link, or when it sits in a linked folder (any folder from the one of the agent to the file).

</details>

## Everyday commands

> [!TIP]
> You rarely type these yourself. Your agent puts `menisk run --` before a heavy command, and Menisk answers it. These are for you, to look and to understand.

| Command                             | It answers                                                             |
| ----------------------------------- | ---------------------------------------------------------------------- |
| `menisk run -- pnpm type-check`     | Runs the command when there is room.                                   |
| `menisk status`                     | What runs and what waits, in the order it will be served.              |
| `menisk explain -- pnpm type-check` | Its class and the memory it needs. Runs nothing.                       |
| `menisk history --days 3`           | What the queue did: waits, run times, estimates.                       |
| `menisk tokens --by agent`          | Where the tokens of Claude Code went.                                  |
| `menisk install`                    | Adds the hook to each agent. Safe to run twice.                        |
| `menisk uninstall`                  | Takes the hook back.                                                   |
| `menisk --version`                  | The version of the program.                                            |
| `menisk hook`                       | Nothing for you to type: the agent calls it before each shell command. |

Add `--json` to `status`, `history` and `tokens` when a script reads the answer.

### Run a command

    $ menisk run -- pnpm type-check

The command waits for its turn. Its input, output and exit code pass through, as if Menisk was not there.

A command starts when the memory it needs is free. What it needs is measured on the past runs of the same command in the same folder. What the machine can take is computed from its memory and its cores. There is nothing to set.

When you need to, `menisk run` takes these options:

| Option            | What it does                                                         |
| ----------------- | -------------------------------------------------------------------- |
| `--cost GB`       | Sets the memory this command needs, in GB.                           |
| `--timeout MIN`   | Sets its time limit, in minutes.                                     |
| `--priority`      | Serves it first inside its lane.                                     |
| `--allow-refused` | Runs a command that one of your rules refuses with `unless-allowed`. |
| `--fresh`         | Runs a check again, even when it has passed on the same files.       |

### See what runs

    $ menisk status
    small jobs, 10 at once, 3.0 GB together
      empty
    large jobs, 3 at once, 10.0 GB together
                RAN   WAITED    NEEDS     USES  SESSION  COMMAND
      RUN      0:00     0:00   4.0 GB   0.0 GB    58573  sleep 3  [~/code]

Small jobs and large jobs have their own lane. Each line is a command, with its session and its folder.

### Understand a command

    $ menisk explain -- pnpm type-check
    class     type-check
    why       a type-check loads a whole program in memory
    estimate  4.0 GB, from its rule, not measured enough yet
    lane      large
    limit     30 min
    pass      not kept

Nothing is run. If the estimate looks wrong, write a rule (next section).

### Look back

    $ menisk history
    Last 24 hours: 3 commands ran, 0 not run because they had passed
      waited 0:00 in the median, 0:00 for 9 in 10
      no run needed more memory than expected

`--days` goes up to 7. The last line tells you whether the estimates were right.

### Follow your tokens

    $ menisk tokens
    Last 7 days: $0.22 at API prices, 6 calls, 55k tokens read per call
      cache read 29%, cache write 27%, output 44%, input 0%
      paid again: $0.00 after an expired cache, $0.00 after a changed context

`--by` splits the total by `session`, `agent`, `type` or `model`. `--top` limits the lines. The figures are API prices, not your bill: on a subscription, they measure consumption.

## Your own rules

Without rules, general ones apply, and `menisk status` says so. Write a rule when you know better, for example for a test suite that starts a whole app.

Your rules are in `~/.menisk/rules.json`. They are tried in order, before the general ones.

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

Then `menisk explain -- pnpm e2e` answers `class e2e`, `estimate 6.0 GB` and `limit 45 min`.

| Field           | Meaning                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------- |
| `class`         | Its name, shown by `explain` and `status`.                                                    |
| `why`           | The reason, shown by `explain` and when the command is refused.                               |
| `match`         | A regular expression on the command line.                                                     |
| `cost`          | GB the command needs, until it has been measured enough.                                      |
| `timeout`       | Minutes of run time, up to 1440 (24 hours). At the limit, the command is stopped.             |
| `cached`        | Whether it is a check whose pass is kept for a day.                                           |
| `onlyFiles`     | Optional. Applies only when the targets are all files, at least one matching this expression. |
| `repositoryHas` | Optional. Applies only in a repository whose top folder holds this path.                      |
| `refused`       | Optional. `unless-allowed` (`--allow-refused` runs it) or `always`.                           |

A rule file that is wrong stops every job with a message that names the rule.

<details>
<summary>Details: skipping a check that already passed</summary>

A check that your own rule marks `cached` is not run again on the same files for a day, when the command is direct. The key is what git holds, so say `cached` only of a check that reads nothing else. `--fresh` runs it anyway.

No general rule does this: Menisk cannot know what else your check reads (generated files, installed packages, tool versions).

</details>

## Updating and removing

To update, run the install line again. It replaces the program in one step, and jobs that are running keep theirs.

To remove Menisk, run:

    $ menisk uninstall

It takes back exactly that hook, after saving a copy of the settings. It tells you how to delete the copies it kept (it lists them, with the `rm` line). It deletes no program and no data by itself, so it tells you to delete the rest:

    $ rm ~/.local/bin/menisk
    $ rm -r ~/.menisk

The file `~/.copilot/hooks/menisk.json`, which only Menisk writes, is deleted once it holds nothing else. No copy is kept of it, and an empty `hooks/` folder is removed too.

## Limits

> [!WARNING]
> The hook only reminds an agent. It does not see a heavy command behind `bash -c`, a script or a variable. Memory pressure still holds the queue back then. It is there for habit, not against a wish to go around it.

- Menisk is young and tried on few machines. Every release is built and run once on macOS arm64, macOS Intel, Linux x64 and Linux arm64, but the memory figures were tuned on one Mac.
- The queue is per machine and per user. Two containers that share one `~/.menisk` take each other's jobs for ended.
- A job started inside a job uses the place of its parent, and one left in the background outlives it.
- Not supported: Windows, and Musl Linux (Alpine).
- On a Linux without cgroup v2, the limits of a container cannot be known. `menisk run` starts the command at once beside the queue and says so, and the hook lets everything pass.
- The program is not signed with a developer certificate. The macOS one is signed ad hoc, which is enough to run it when it comes from the install line.

<details>
<summary>Details: where each agent's hook is read</summary>

- Claude Code: in `CLAUDE_CONFIG_DIR` when it is set, else in `~/.claude`.
- Codex: in `CODEX_HOME`, else in `~/.codex`. Codex runs a new hook only once you trust it: open `/hooks` in Codex (`menisk install` says so).
- Gemini CLI: in the `.gemini` folder of `GEMINI_CLI_HOME`, else of the home.
- GitHub Copilot CLI: in `COPILOT_HOME`, else in `~/.copilot`.

</details>

<details>
<summary>Details: what was tried on the real program</summary>

Claude Code is used every day. Nothing else is installed on the machine where Menisk is built. So Codex, Gemini CLI and GitHub Copilot CLI are written from their own documentation pages: the file, its shape, what the hook is sent, the answer that refuses, the timeout. They are run only against the stored hook line, started through `sh` from an empty home and fed the fields the pages list. Menisk was never run inside any of them.

Their pages are `developers.openai.com/codex/hooks`, `geminicli.com/docs/hooks/` and `docs.github.com/en/copilot/reference/hooks-reference`. Gemini CLI counts its timeout in milliseconds.

The stored line ends `|| exit 0` for every agent. A failure of Menisk (a missing or older program, a crash, a payload it does not know) is then a silent pass. That is what an agent that lets the command run on a failure reads, and what GitHub Copilot CLI, which refuses the tool when a hook fails, needs. The agents that let the command run when a hook fails or times out make the hook a reminder only. A hook line written by an earlier version (`|| exit 1`) is rewritten by `menisk install`, which says it updated it.

The processes `codex`, `gemini` and `copilot` are recognised by their names, which no page states. A program started by `node` shows the name `node`: it is then not recognised, and its commands queue behind the parent process instead of behind the agent as a whole.

</details>

<details>
<summary>Details: agents that are not supported</summary>

- Cursor, for now. Its hooks page (`cursor.com/docs/hooks` leads to `docs.grok.com/build/agents-window/hooks`, where its hooks are described under the name Grok Build) says that invalid JSON or a response that does not match the schema blocks the action. Menisk answers a command that may pass with nothing at all, so without a real Cursor to check, a hook could block every command.
- Cursor reads Claude Code's hooks by itself (its third-party import). A person who has both runs Menisk's Claude line in Cursor, unverified.
- OpenCode and Amp reach their agent only through JavaScript plug-ins loaded into the agent, not through a command that refuses.
- Windsurf has no hooks page of its own (its address leads to the documentation of another product).

</details>

<details>
<summary>Details: permission rules of Claude Code</summary>

Claude Code matches a permission rule on the text of the command, after stripping a fixed set of wrappers (`timeout`, `time`, `nice`, `nohup`, `stdbuf`). `menisk` is not one of them.

> [!WARNING]
> A rule such as `Bash(npm test *)` does not match `menisk run -- npm test`, the form Menisk tells the agent to write. This holds for `allow`, `ask` and `deny` alike: a `deny` or `ask` rule on `Bash(npm install *)` does not stop `menisk run -- npm install x`.

Each rule on a heavy command needs a second one that includes the runner, for example `Bash(menisk run -- npm test *)`. The runner is written `menisk run --` when `~/.local/bin` is in the PATH of the hook, and `"$HOME/.local/bin/menisk" run --` when it is not (the refusal says which).

</details>

## Questions

**Does it slow my agent down?**
The hook takes about 15 ms for most commands and 40 ms for one that holds a direct command. A small command goes straight through. A heavy one waits only when the machine has no room for it.

**What if Menisk guesses wrong?**
Run `menisk explain -- <command>` to see what it thinks, and `menisk history` to see whether the estimates were right. Then write a rule with the right `cost` and `timeout`.

**Does it send anything over the network?**
No. There is no network call after the download.

**Does it work in VS Code?**
Yes with Claude Code: the extension reads the same settings files as the terminal, so the hook applies there too.

**Where is my data?**
In `~/.menisk/`. Delete it to start from nothing.

**How do I report a problem or suggest an idea?**
In an issue on GitHub: your system, `menisk --version`, the command, what you expected and what happened. `menisk status` and `menisk explain` often show the cause. A security problem is reported privately, with Report a vulnerability in the Security tab of the repository (see [SECURITY.md](../SECURITY.md)), never in a public issue. Code from outside is not accepted for now (see [CONTRIBUTING.md](../CONTRIBUTING.md)). How Menisk is built is in the [architecture](architecture.md). The short version of this page is in the [README](../README.md).
