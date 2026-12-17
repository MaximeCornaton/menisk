# Menisk

Run many coding agents on one machine, loaded to the limit and never overflowing. Installable on any Mac, and on Linux (x64 and arm64, a container included).

How each part works, and why: [docs/architecture.md](docs/architecture.md).

## The repository

| Path | Holds |
| --- | --- |
| `src/` | The program, in four layers: `domain` (the rules), `adapters` (the outside world, with `macos/` and `linux/`), `app` (use cases), `cli` |
| `tests/` | The same folders as `src/`, plus the guard of the architecture |
| `claude/` | What the installer puts in Claude Code |
| `setup.sh`, `manifest.tsv` | The installer, and the list of what goes where |
| `docs/` | How it works |
| `CLAUDE.md` | The rules for whoever changes it |

## Engine and profile

This repository is the engine. It knows no company, no project and no person.

A profile is a folder of your own, with its own `manifest.tsv`: the rules of your commands, your agents, their
instructions, your memory, your secrets. It stays on your machine. `setup.sh` installs the engine, then the
profile on top of it.

## A new machine

    git clone <this repository> ~/menisk && cd ~/menisk
    brew bundle                          # macOS; on Linux, install bun, git and python3
    cp config.env.example config.env     # where your repositories are, and your profile if you have one
    ./setup.sh apply                     # dry run: what would change
    ./setup.sh apply --yes
    ./setup.sh doctor                    # what is missing

Without a profile, general rules apply.

## The queue

    menisk run -- pnpm type-check        # waits for its turn; input, output and exit code pass through
    menisk run --timeout 60 -- ...       # also: --cost GB, --priority, --allow-refused, --fresh
    menisk status                        # what runs, what waits, in order (--json for a script)
    menisk history                       # the last 24 hours: waits, run times, estimates (--days up to 7, --json)
    menisk explain -- pnpm type-check    # its class, the memory it needs; runs nothing

`menisk history` answers three questions: does the queue cost time (how long jobs waited, in the median and for 9
in 10), where (by lane and by class), and are the estimates right (the estimate against the peak, and the runs
that needed more). Commands not run because a pass answered are counted with the run time they saved. It keeps
7 days.

A job starts when the memory it needs is free. What it needs is measured on the past runs of the same
command in the same place. A check that passed is not run again on the same files for a day (`--fresh` runs
it). What a command is (its class, its time limit, whether it is refused) comes from
`~/.menisk/rules.json`, which the profile installs; without it, general rules apply, and `menisk status` says
so. 

In Claude Code, `menisk hook` refuses a heavy command that is about to run beside the queue and says what to put
before it. `claude/settings.json` installs it.

## Where the tokens go

    menisk tokens                        # last 7 days, by session
    menisk tokens --by agent --days 1    # also: type, model
    menisk tokens --json                 # for a script

It reads the local Claude Code transcripts and uses no model. "Paid again" is context that had left the
cache, because an agent waited longer than its cache lives. The design is in docs/architecture.md.

## Work on the engine

    bun install
    bun run check    # lint, types, tests; GitHub runs the same on two Macs, two Linux machines and a limited container

## Day to day

- `setup.sh capture` brings what changed on this machine (settings, rules, tools) back into the repo;
  review `git diff`, commit, push.
- `setup.sh apply --yes` on the other machines after a pull.
- `setup.sh doctor` lists drift, missing tools, a missing secrets file, an unloaded job, and an installed
  `menisk` older than its sources (it is a compiled binary: an edit reaches it on the next apply).
