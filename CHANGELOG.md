# Changelog

Each version has its section; the release of a tag takes its notes from here.

## Unreleased

Windows x64.

- Menisk runs on Windows x64. `install.ps1` installs it (`irm .../install.ps1 | iex`), `menisk update` runs the installer of the release, and a `menisk.exe` that is running is replaced by renaming it aside. The same checks as `install.sh`: https only, a checksum from `SHA256SUMS`.
- The container of a job on Windows is a Job Object. The wrapper joins it before it starts anything. When the wrapper is killed, the system ends the whole tree. At a normal end the kill-on-close flag is cleared first, so what the command left behind lives, as on macOS and Linux. A stop reaches the members of the job, each opened by handle and checked to be in the job, and never the wrapper. An unopenable job is "unknown", never empty.
- `menisk install` sets up the hook of Claude Code on Windows (its Bash tool runs Git Bash). Other agents are not set up there yet.
- If the Git Bash of an agent is ended alone (how Claude Code on Windows cancels a command), the wrapper sees that a process above it is gone and stops the command as a hangup would, exit 143.
- A normal end spares what the command left behind, daemons included; a stop, a limit or a killed wrapper ends them.
- If a file system has no hard links (ReFS, FAT, some network shares), `menisk install` and `menisk uninstall` copy the settings file into place instead, and never leave it missing.
- Test runners: jest keeps its worker limit when it is run as `node .../jest`, `time jest` or `env X=1 jest`.
- Not on Windows: a lower priority for the command, a grace period before a stop (the members are ended at once), and the forwarding of INT and TERM to the command (they do not exist there).
- The stored container has a second kind, for a job. Older versions ignore it (add-only schema).
- Proven on the Windows of GitHub Actions only: see docs/architecture.md, "Windows". Not tried on a desktop Windows with a real agent. No Windows on ARM.

- A TERM given to `menisk run` for a job in a container reaches its command once, where it reached it twice, so a program that force-quits on a second TERM is no longer forced. At a terminal it was already once. It is counted per `menisk run`: a command that runs another `menisk run` is stopped by each one.
- `menisk explain` only reads, as its help says: it no longer creates `~/.menisk/queue.db`. If another process holds the queue for more than 5 seconds it says so in one sentence. A `queue.db` with no table of runs (empty, or not made by Menisk) is no history for the hook and for `explain`, instead of an error that let heavy commands pass.
- `menisk tokens` counts no negative token: a transcript line whose 1-hour cache write is larger than its total, or whose count is negative or infinite, is read as 0 for that count.
- A rule of `rules.json` with an infinite cost (`1e999`) is refused with a message, as `--cost` already did; before, it queued its command for ever.
- Every job that fits starts as soon as it asks. Before, only the next one of each lane could, so small commands
  started about one a second however much room was left. The place of those before it is kept and the limits are
  the same.

## v0.4.0

One terminal design for every command.

- `status`, `history`, `explain`, `tokens`, `install`, `uninstall`, `update` and `help` share one look: a summary line first, sections, aligned tables that fit the window, colour only where it means something. Through a pipe the same facts come as plain text with one lowercase header line.
- `status` names the session of a job (its name when the agent has one, `pid N` otherwise) and its project, and shows `~` before the memory a waiting job is expected to need. The RAN and WAITED columns of `status` become one, TIME. `history` no longer shows the highest peak in its table; it stays in `--json`.
- The line an agent reads while it waits is one short line: `menisk: waiting, place 1 of 3 in the large jobs, needs about 4.0GB`.
- A line is never wider than the window: the project, the session and the command are shortened with `…`, widths count emoji and East Asian letters as two cells and never cut inside a character.
- Through a pipe a table is tab-separated, one row per line, and the folder is written in full. The help through a pipe says everything it says to a person (the hook, `--version`, `MENISK_NO_UPDATE_CHECK`, `NO_COLOR`).
- Control characters in a value (a session name) are removed, so a conversation cannot write an escape sequence on the screen.
- A session name is shown only for a process proven to be the one that wrote the file, and no file other than a regular small one is read. A job whose memory is not known shows `?`, and the lane says how many are unknown.
- Every line an agent reads (waiting, refusal, errors) is written in the units of the pipe: `4.0GB`, `30min`.
- `--json` on a command without data (`--version`, `help`) prints what the command prints.
- `--json` keeps every field. The `notice` of `status --json` is now written like the other messages (capitalised, `~` for the home).

Job containers, on macOS and Linux.

- A command run by an agent (no controlling terminal) now runs in a container: a session led by a small guard
  process, so that what the command starts stays with it: its children and theirs, in any group, and a child that
  called `setsid` while its parent still lives at the stop (a browser started by a test runner). When its `menisk run` is killed
  outright, alone or with its group, they are stopped at once and the place is freed, instead of being held until
  the limit. Their memory is counted in the peak and in `status`. A daemon that left by a double fork is not part of
  the job and is left alone.
- The exit status a caller sees is the same as without Menisk (tested for 11 signals and three statuses). INT, TERM
  and HUP received by the wrapper reach the command first.
- When the wrapper and the guard are both gone, the place is held until the limit plus 30 seconds, then a sweep
  asks what is left of the job to end (checked by pid and start) and a later one forces it, 10 seconds after,
  without any command waiting; the place is freed then, as v0.3.0 did for the command. `queue.db` gets a second
  table, `job_stop`, which an older Menisk does not know.
- The signal the wrapper received (INT, HUP, TERM) reaches the group of the command only, as without a wrapper.
- `stopped after 0.1min`: a limit under 10 minutes keeps one decimal.
- While an older Menisk shares the queue, its sweep frees at once the place of such a job.
- `status --json`: `used` is `null` for a job whose memory cannot be read (a container on a system that does not tell).
- A run from a terminal keeps its previous behaviour. Where no container can be made, one line says so and the
  command runs as before.
- `queue.db` gets one table, `job_container`, which an older Menisk does not know and does not need.

## v0.3.0

Updating.

- `menisk update` brings the program to the latest release, or says it is the latest. It runs the `install.sh` of
  that release, so an update has exactly the guarantees of the first install: nothing is downloaded, checked or
  placed by Menisk itself.
- `menisk status` tells a person at a terminal in one line when a newer version is out. It asks GitHub at most once
  a day, for 1.5 seconds at most, never in the hook nor in `menisk run`, never through a pipe (an agent is not told
  to update), and says nothing when it fails. `status --json` carries `newerVersion`, the remembered one, and asks
  nothing. `MENISK_NO_UPDATE_CHECK=1` turns it off. What is sent is in [docs/usage.md](docs/usage.md#updating).
- `menisk update` refuses a copy of Menisk that the installer did not place, and runs only a script that is the
  installer.
- `queue.db` gets one table, `update_check`, which an older Menisk does not know and does not need.

## v0.2.0

More coding agents.

- Gemini CLI and GitHub Copilot CLI join Claude Code and Codex: `menisk install` sets up every agent it finds and
  says which. Their hooks are written from each agent's own documentation and tried through a real shell with the
  payloads it documents, not yet inside the agents themselves: tell us in an issue how it goes.
- One hook line for every agent, which lets the command pass whatever happens to Menisk. Installing again updates
  the line of an earlier version.
- `menisk uninstall` takes back exactly what install added, in every agent, and leaves anything of yours untouched.
- Cursor is not supported yet: its hooks may block every command on an answer that means "no opinion".

## v0.1.1

Safer for everyone, after an audit of the public repository.

- A check is never answered "passed" without running, unless your own rules ask for it: a kept pass could miss a
  change in a file that git ignores (generated code, an install). Only `cached: true` in `~/.menisk/rules.json`
  turns it on.
- When `~/.menisk` cannot be written or its database is damaged, the command runs beside the queue with one line
  saying why, and the hook lets everything pass. Before, the agent could be stopped from running heavy commands.
- `menisk tokens` reads the Claude Code folder that `CLAUDE_CONFIG_DIR` names.
- `menisk uninstall` lists the copies of your settings it kept, with the line to delete them.
- Each program now carries a build provenance: `gh attestation verify <file> --repo MaximeCornaton/menisk`.

## v0.1.0

The first version.

- A queue for the heavy commands of coding agents (type-checks, test suites, builds): each one starts when the
  memory it needs is free, so the machine is full and never over it. What a command needs is measured on its past
  runs; what the machine can take is computed from its memory and its cores. Nothing to set.
- One hook in Claude Code and in Codex tells the agent to put `menisk run --` before a heavy command. Light commands
  pass untouched. In doubt, the command passes.
- `menisk status`, `menisk explain`, `menisk history`, and `menisk tokens` for where the tokens of Claude Code go.
- macOS (Apple silicon and Intel) and Linux (x64 and arm64). Not Windows yet.

Install:

    curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh

Remove: `menisk uninstall`. The install checks the sha256 of the program against `SHA256SUMS` before running it,
and each program carries a build provenance that `gh attestation verify <file> --repo MaximeCornaton/menisk`
checks from v0.1.1 on.
