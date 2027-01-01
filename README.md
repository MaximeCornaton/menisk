<p align="center"><img src="site/logo.svg" alt="" width="88" height="88"></p>

<h1 align="center">Menisk</h1>

<p align="center">Your Mac has 16 GB? Your AI agents have no idea.<br>
Menisk weighs your coding agents' heavy commands and starts each one when there is room.</p>

<p align="center">
  <a href="https://github.com/MaximeCornaton/menisk/releases/latest">Latest release</a> · <a href="LICENSE">Apache 2.0</a> · macOS and Linux, x64 and arm64
  <br><a href="https://maximecornaton.github.io/menisk/"><b>See how it works</b></a>
</p>

<p align="center"><img src="docs/demo.svg" width="830" alt="menisk status --live on a 16 GB machine: the commands of four coding agents start while there is memory, one waits and says what it lacks, and starts when another ends (made-up commands, the real screen, sped up)."></p>

Type-checks, test suites and builds of several agents at once can fill the memory of a machine, and everything slows down.
Menisk queues them by the memory each is expected to need, and shows where your Claude Code tokens go. One
hook (a command the agent runs before each of its own), in Claude Code, Codex, Gemini CLI and GitHub Copilot CLI,
tells the agent to put `menisk run --` before a heavy command. It has been tried in Claude Code only: the three others
are written from their documentation and not yet run. It does not see what is behind a script of your own
(`npm run ci`, a shell script): type `menisk run --` before it, or write a rule, though none reaches a script given to `sh` or `bash`.

It is for machines whose memory runs short. When there is enough, it makes nothing faster: see
[what was measured on three public projects](docs/usage.md#when-it-helps-and-when-it-does-not), on Linux machines and on
a Mac with 7 GB.

## Install

macOS (Apple silicon or Intel), Linux (x64 or arm64), and Windows inside WSL2. Nothing else is needed: no Bun, no
Homebrew.

The hook it adds puts `menisk run --` before a heavy command, so your agent's permission rules that allow need a
second form for it. A command that shares all the words of one of your deny or ask rules is left out of the queue, for the
agents whose rules Menisk reads: read [permission rules](docs/usage.md#permission-rules) first.

    curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh

It downloads the program for your machine, checks its sha256 against the one published with the release, puts it in
`~/.local/bin`, adds the hook to each of those agents you have (a copy is kept) and asks for no password.

To update, run `menisk update`: it brings the program to the latest release with the same checks as the line above,
or says that it is there already. Running the line again works too. `menisk status` tells you, once a day at most,
when a newer version is out ([what is sent, and how to turn it off](docs/usage.md#updating-and-removing)).

## See it in a minute

While no agent is at work, in one terminal:

    menisk run --cost 1000 -- sleep 20

In a second one, while the first runs:

    menisk run --cost 1000 -- echo done

The second says that it is waiting, and prints `done` when the first ends. `menisk status`, in a third, shows both.
`--cost 1000` says that a command needs 1,000 GB, more than a laptop or a desktop computer holds: each such command
runs alone, with little memory or much. If your shell does not find `menisk`, the installer printed the line that puts
it in your PATH.

How a command goes through Menisk, step by step: [under the hood](https://maximecornaton.github.io/menisk/#hood).

## The commands

    menisk run -- pnpm type-check   # waits for its turn; input, output and exit code pass through
    menisk status                   # what runs, what waits, in the order of the queue
    menisk explain -- pnpm test     # its class and the memory it needs; runs nothing
    menisk history                  # what the queue did: waits, run times, estimates
    menisk tokens                   # where the tokens of Claude Code went
    menisk mode                     # how much memory the jobs may book; on a Mac, "menisk mode full" raises it

Nothing has to be set: what a command needs is measured on its past runs (a rule guesses it until enough of them passed), and
what the machine can take is computed from its memory and cores. Options and your own rules are in [docs/usage.md](docs/usage.md).

## Remove it

    menisk uninstall

It takes back exactly that hook, after saving a copy of the settings, and tells you what to delete yourself: the copies
of your settings it kept, `~/.local/bin/menisk` and `~/.menisk`.

## Read more

- [The docs on the site](https://maximecornaton.github.io/menisk/docs/): the guide and the architecture below, as pages.
- [docs/usage.md](docs/usage.md): the guide: install, everyday commands, your own rules, updating, limits, questions.
- [docs/architecture.md](docs/architecture.md): how it is built and why, in ten minutes. [docs/internals.md](docs/internals.md)
  holds each mechanism in full.
- [CLAUDE.md](CLAUDE.md): the rules for changing the code (`bun install`, then `bun run check`, which needs `jq`).

## Contributing

Bug reports and ideas are welcome in the issues. Code from outside is not accepted for now: see
[CONTRIBUTING.md](CONTRIBUTING.md). Security problems: [SECURITY.md](SECURITY.md).

## Licence

[Apache 2.0](LICENSE), copyright 2026 the Menisk authors. The licence covers the code, not the name or the logo; the fonts of the site keep their own licence.
