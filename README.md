# Menisk

Menisk queues the heavy commands of your coding agents (type-checks, test suites, builds) so that the memory of your
machine never overflows, and shows where your Claude Code tokens go. It starts a command when the memory it needs is
free; one hook, in Claude Code and in Codex, tells the agent to put `menisk run --` before a heavy command.

## Install

macOS (Apple silicon or Intel) and Linux (x64 or arm64). Nothing else is needed: no Bun, no Homebrew.

Windows (x64) is written and **not yet tried**: no one has run it on a Windows machine. In PowerShell, `irm https://github.com/MaximeCornaton/menisk/releases/latest/download/install.ps1 | iex`. Claude Code needs Git for Windows there (its Bash tool, which the hook watches, runs in Git Bash); Codex gets no hook on Windows yet. See [docs/usage.md](docs/usage.md).

    curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh

It downloads the program for your machine, checks its sha256 against the one published with the release, puts it in
`~/.local/bin`, adds the hook to Claude Code and to Codex when you have them (a copy is kept) and asks for no password. It prints four
lines at most:

    menisk 0.1.0 (darwin arm64, checksum verified) is in ~/.local/bin
    Added the Menisk hook to ~/.claude/settings.json (copy kept as ~/.claude/settings.json.menisk-20261217192947006).
    ~/.local/bin is not in your PATH: add this to your shell profile: export PATH="$HOME/.local/bin:$PATH"
    Try: ~/.local/bin/menisk status

Run the same line again to update.

![How a command goes through Menisk](docs/how-it-works.svg)

## The commands

    menisk run -- pnpm type-check   # waits for its turn; input, output and exit code pass through
    menisk status                   # what runs, what waits, in the order it will be served
    menisk explain -- pnpm test     # its class and the memory it needs; runs nothing
    menisk tokens                   # where the tokens of Claude Code went (also: menisk history)

Nothing to set: what a command needs is measured on its past runs, and what the machine can take is computed from its
memory and cores. Options and your own rules are in [docs/usage.md](docs/usage.md).

## Remove it

    menisk uninstall

It takes back exactly that hook, after saving a copy of the settings, and tells you which two things to delete
yourself: `rm ~/.local/bin/menisk` and `rm -r ~/.menisk`.

## Read more

- [docs/usage.md](docs/usage.md): what the install changes, the commands in detail, your own rules, the limits.
- [docs/architecture.md](docs/architecture.md): how it is built and why.
- [CLAUDE.md](CLAUDE.md): the rules for changing the code (`bun install`, then `bun run check`).

## Licence

[Apache 2.0](LICENSE), copyright 2026 the Menisk authors. The name and the logo stay with the project; the fonts of the site keep their own licence.
