<p align="center"><img src="site/logo.svg" alt="" width="88" height="88"></p>

<h1 align="center">Menisk</h1>

<p align="center">Your Mac has 16 GB. Your AI agents don't know that.<br>
Menisk weighs every heavy command of your coding agents and starts it when there is room.</p>

<p align="center">
  <a href="https://github.com/MaximeCornaton/menisk/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/MaximeCornaton/menisk?color=036ec5"></a>
  <a href="LICENSE"><img alt="Apache 2.0" src="https://img.shields.io/badge/licence-Apache%202.0-14213d"></a>
  <img alt="macOS and Linux" src="https://img.shields.io/badge/macOS%20%C2%B7%20Linux-x64%20%C2%B7%20arm64-51a2f8">
  <br><a href="https://maximecornaton.github.io/menisk/"><b>See how it works</b></a>
</p>

Type-checks, test suites and builds of several agents at once fill the memory of a machine and slow everything down.
Menisk queues them so that the machine is full and never over it, and shows where your Claude Code tokens go. One
hook, in Claude Code, Codex, Gemini CLI and GitHub Copilot CLI, tells the agent to put `menisk run --` before a heavy command.

## Install

macOS (Apple silicon or Intel) and Linux (x64 or arm64). Nothing else is needed: no Bun, no Homebrew.

Windows (x64) runs on a GitHub-hosted `windows-latest` machine (build, `status`, `run`, install and uninstall, the whole test suite); **not yet tried** on a desktop with Claude Code in it. In PowerShell, `irm https://github.com/MaximeCornaton/menisk/releases/latest/download/install.ps1 | iex`. Claude Code needs Git for Windows there (its Bash tool, which the hook watches, runs in Git Bash); Codex gets no hook on Windows yet. See [docs/usage.md](docs/usage.md).

    curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh

It downloads the program for your machine, checks its sha256 against the one published with the release, puts it in
`~/.local/bin`, adds the hook to each of those agents you have (a copy is kept) and asks for no password. It prints one line for the program, one for each agent it hooks, and two
more (your PATH, a first command to try):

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

## Contributing

Bug reports and ideas are welcome in the issues. Code from outside is not accepted for now: see
[CONTRIBUTING.md](CONTRIBUTING.md). Security problems: [SECURITY.md](SECURITY.md).

## Licence

[Apache 2.0](LICENSE), copyright 2026 the Menisk authors. The licence covers the code, not the name or the logo; the fonts of the site keep their own licence.
