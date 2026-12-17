# Menisk

Menisk queues the heavy commands of your coding agents (type-checks, test suites, builds) so that the memory of your
machine never overflows, and shows where your Claude Code tokens go. It starts a command when the memory it needs is
free, and tells the agent, through one Claude Code hook, to put `menisk run --` before a heavy command.

## Install

macOS (Apple silicon or Intel) and Linux (x64 or arm64). Nothing else is needed: no Bun, no Homebrew. Git is used only when it is there.

    curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh

It downloads the program for your machine, checks its sha256 against the one published with the release, puts it in
`~/.local/bin` and runs `menisk install`. It asks for no password. It ends with four lines at most:

    menisk 0.1.0 (darwin arm64, checksum verified) is in ~/.local/bin
    Added the Menisk hook to ~/.claude/settings.json (copy kept as ~/.claude/settings.json.menisk-20261217192947006).
    ~/.local/bin is not in your PATH: add this to your shell profile: export PATH="$HOME/.local/bin:$PATH"
    Try: ~/.local/bin/menisk status

To update, run the same line again: the program is replaced in one step, and jobs that are running keep theirs.

## What it changes on your machine

- `~/.local/bin/menisk`: the program, one file.
- `~/.claude/settings.json`: one hook, a `PreToolUse` hook on `Bash`, added to what is there. Every other setting
  and hook keeps its value and its order (spacing, indentation and line ends are kept too, but only the values and
  their order are promised). The hook is counted as present only when its group matches `Bash`; if your settings turn
  all hooks off (`disableAllHooks`), the message says so. A copy of the file is saved beside it first (`settings.json.menisk-<time>`),
  and running `menisk install` again changes nothing. A file that is not valid JSON or not UTF-8, that cannot be written back with the same values, that is a link or that
  sits in a linked folder, is left alone, and the message says what to add by hand. Without Claude Code, the hook is skipped and the queue still works.
- `~/.menisk/`: the queue, the history, an index of your token usage, and your rules if you write some. Created when
  first used.

Nothing else: no daemon, no network call after the download, no file of yours replaced.

## Remove it

    menisk uninstall

It takes back exactly that hook, after saving a copy of the settings, and tells you how to delete the rest:

    rm ~/.local/bin/menisk
    rm -r ~/.menisk

`menisk uninstall` deletes no program and no data by itself.

## The commands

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
    pass      kept, not run again on the same content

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
what the machine can take is computed from its memory and its cores: there is nothing to set. A check that passed
(a type-check, a lint) is not run again on the same files for a day; `--fresh` runs it anyway.

## Write your own rules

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
| `cached` | Whether it is a check, whose pass is kept when the command is direct. |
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
- Claude Code settings are read in `CLAUDE_CONFIG_DIR` when it is set, else in `~/.claude`.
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
- `menisk tokens` counts API prices, not your bill: on a subscription it measures consumption.

The details of every rule and the reasons for them are in [docs/architecture.md](docs/architecture.md).

## Work on Menisk

    bun install
    bun run site     # the page that presents Menisk, live on this machine
    bun run check    # lint, types, tests; GitHub runs the same on two Macs, two Linux machines and a limited container

The program is TypeScript on Bun, compiled to one file. The rules for changing it are in `CLAUDE.md`. A release is a
tag `v<version>` (the version is the one of `package.json`): GitHub builds the four programs, tries each on its own
system and prepares a draft release with the checksums, which a person then publishes.

## Several machines and a profile of your own

`setup.sh` is for people who keep their rules, agents and memory in a profile folder of their own and want one
command to put the engine and the profile on each machine; it is not needed to use Menisk. `setup.sh apply` is a dry
run, `setup.sh apply --yes` applies, `setup.sh capture` brings the machine back into the repository and the profile,
`setup.sh doctor` lists what differs. The engine installs only the program (`manifest.tsv`), from the sources, with Bun
and git; the profile lists everything else in its own `manifest.tsv`, and may put its own settings and instructions
in `~/.claude`.

## Licence

[Apache 2.0](LICENSE): use it, change it, sell what you build with it. The name and the logo stay with the project.
The fonts of the site keep their own licence (SIL Open Font License, beside them in `site/fonts`).
