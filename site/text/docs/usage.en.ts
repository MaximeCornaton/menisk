import type { Doc } from "./types.ts";

export const usage: Doc = {
  title: "Using Menisk",
  lead: "Menisk runs the heavy commands of your coding agents one after the other, so that your machine is full and never over it. This page takes about two minutes.",
  sections: [
    {
      id: "install",
      title: "Install it.",
      short: "Install",
      lead: "One command. No Bun, no Homebrew, no password.",
      blocks: [
        {
          kind: "terminal",
          name: "sh",
          place: "macOS or Linux",
          lines: [
            "$ curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh",
          ],
        },
        {
          kind: "steps",
          items: [
            {
              title: "It downloads",
              text: "The program for your machine, and it checks its checksum.",
            },
            { title: "It hooks your agents", text: "One line in each coding agent it finds." },
            {
              title: "It tells you",
              text: "One line for the program, one for each agent, and a hint if `~/.local/bin` is not in your PATH.",
            },
          ],
        },
        {
          kind: "terminal",
          name: "zsh",
          place: "any folder",
          title: "Check that it works",
          text: "Two commands, and an empty queue.",
          lines: [
            "$ menisk --version",
            "menisk 0.2.0",
            "$ menisk status",
            "small jobs, 10 at once, 3.0 GB together",
            "  empty",
            "large jobs, 3 at once, 10.0 GB together",
            "  empty",
          ],
        },
        {
          kind: "chips",
          items: ["macOS, Apple silicon or Intel", "Linux, x64 or arm64"],
          quiet: ["No Windows version yet"],
        },
      ],
    },
    {
      id: "machine",
      title: "What it does to your machine.",
      short: "On your machine",
      lead: "Four things, and nothing else.",
      blocks: [
        {
          kind: "cards",
          items: [
            { hue: "orange", title: "One program", text: "`~/.local/bin/menisk`, a single file." },
            {
              hue: "violet",
              title: "One line per coding agent",
              text: "A hook that runs before each shell command, added to the settings the agent already has.",
            },
            {
              hue: "yellow",
              title: "One data folder",
              text: "`~/.menisk/` holds the queue, the history, an index of your token usage and your rules. It is created when first used.",
            },
            {
              hue: "green",
              title: "Nothing in your repositories",
              text: "No daemon, no network call after the download, no file of yours replaced. Git is used only when it is there.",
            },
          ],
        },
        {
          kind: "facts",
          title: "Where the hook goes",
          text: "An agent is hooked only when its folder exists. Without any agent, the hook is skipped and the queue still works.",
          items: [
            { term: "Claude Code", text: "`~/.claude/settings.json`" },
            { term: "Codex", text: "`~/.codex/hooks.json`" },
            { term: "Gemini CLI", text: "`~/.gemini/settings.json`" },
            { term: "GitHub Copilot CLI", text: "`~/.copilot/hooks/menisk.json`" },
          ],
        },
        {
          kind: "details",
          title: "How your settings files are kept",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Your settings",
                  text: "Every other setting and hook keeps its value and its order.",
                },
                {
                  term: "A copy first",
                  text: "Saved beside the file as `<file>.menisk-<time>`, with the file’s mode. It holds what the file held, `env` secrets included.",
                },
                { term: "Twice is once", text: "Running `menisk install` again changes nothing." },
                {
                  term: "Copilot",
                  text: "GitHub Copilot CLI reads every `.json` file of its hooks folder. Menisk writes a file of its own there and touches none of yours.",
                },
                {
                  term: "Hooks turned off",
                  text: "The hook counts as present only when its group matches `Bash`. If your settings turn all hooks off (`disableAllHooks` for Claude Code and Copilot, `hooksConfig.enabled` for Gemini CLI), the message says so.",
                },
                {
                  term: "Left alone",
                  text: "A file is left alone, and the message says what to add by hand, when it is not valid JSON or not UTF-8, when it cannot be written back with the same values, when it is a link, or when it sits in a linked folder.",
                },
              ],
            },
          ],
        },
        {
          kind: "details",
          title: "Where each agent’s hook is read",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Claude Code",
                  text: "In `CLAUDE_CONFIG_DIR` when it is set, else in `~/.claude`.",
                },
                {
                  term: "Codex",
                  text: "In `CODEX_HOME`, else in `~/.codex`. Codex runs a new hook only once you trust it: open `/hooks` in Codex (`menisk install` says so).",
                },
                {
                  term: "Gemini CLI",
                  text: "In the `.gemini` folder of `GEMINI_CLI_HOME`, else of the home.",
                },
                { term: "GitHub Copilot CLI", text: "In `COPILOT_HOME`, else in `~/.copilot`." },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "commands",
      title: "Everyday commands.",
      short: "Commands",
      lead: "You rarely type these. Your agent puts `menisk run --` before a heavy command, and Menisk answers it.",
      blocks: [
        {
          kind: "commands",
          items: [
            {
              command: "menisk run -- pnpm type-check",
              text: "Runs the command when there is room. Its input, output and exit code pass through, as if Menisk was not there.",
            },
            {
              command: "menisk status",
              text: "What runs and what waits, in the order it will be served. Small and large jobs have their own lane.",
              lines: [
                "large jobs, 3 at once, 10.0 GB together",
                "  RAN   NEEDS   COMMAND",
                "  0:00  4.0 GB  sleep 3  [~/code]",
              ],
            },
            {
              command: "menisk explain -- pnpm type-check",
              text: "Its class and the memory it needs. Runs nothing.",
              lines: [
                "class     type-check",
                "estimate  4.0 GB",
                "lane      large",
                "limit     30 min",
                "pass      not kept",
              ],
            },
            {
              command: "menisk history --days 3",
              text: "What the queue did: waits, run times, estimates. `--days` goes up to 7.",
              lines: [
                "Last 24 hours: 3 commands ran",
                "waited 0:00 in the median",
                "no run needed more memory than expected",
              ],
            },
            {
              command: "menisk tokens --by agent",
              text: "Where the tokens of Claude Code went. `--by` splits by `session`, `agent`, `type` or `model`, and `--top` limits the lines. The figures are API prices, not your bill.",
              lines: [
                "Last 7 days: $0.22 at API prices",
                "6 calls, 55k tokens read per call",
                "cache read 29%, output 44%",
              ],
            },
            {
              command: "menisk install",
              text: "Adds the hook to each agent. Safe to run twice. `menisk uninstall` takes it back.",
            },
          ],
        },
        {
          kind: "chips",
          items: [
            "`--json` on `status`, `history` and `tokens` for a script",
            "`menisk --version`",
            "`menisk hook`: the agent calls it, not you",
          ],
        },
        {
          kind: "facts",
          title: "Options of `menisk run`",
          text: "A command starts when the memory it needs is free. That memory is measured on the past runs of the same command in the same folder, so there is nothing to set. When you need to:",
          items: [
            { term: "`--cost GB`", text: "Sets the memory this command needs, in GB." },
            { term: "`--timeout MIN`", text: "Sets its time limit, in minutes." },
            { term: "`--priority`", text: "Serves it first inside its lane." },
            {
              term: "`--allow-refused`",
              text: "Runs a command that one of your rules refuses with `unless-allowed`.",
            },
            {
              term: "`--fresh`",
              text: "Runs a check again, even when it has passed on the same files.",
            },
          ],
        },
      ],
    },
    {
      id: "rules",
      title: "Your own rules.",
      short: "Rules",
      lead: "Without rules, general ones apply, and `menisk status` says so. Write one when you know better, for example for a test suite that starts a whole app.",
      blocks: [
        {
          kind: "terminal",
          name: "rules.json",
          place: "~/.menisk/rules.json",
          title: "One rule",
          text: "Your rules are tried in order, before the general ones. Then `menisk explain -- pnpm e2e` answers `class e2e`, `estimate 6.0 GB` and `limit 45 min`.",
          lines: [
            "{",
            '  "rules": [',
            "    {",
            '      "class": "e2e",',
            '      "why": "the browser tests start a whole app",',
            '      "match": "^pnpm e2e\\\\b",',
            '      "cost": 6,',
            '      "timeout": 45,',
            '      "cached": false',
            "    }",
            "  ]",
            "}",
          ],
        },
        {
          kind: "facts",
          title: "The fields",
          items: [
            { term: "`class`", text: "Its name, shown by `explain` and `status`." },
            {
              term: "`why`",
              text: "The reason, shown by `explain` and when the command is refused.",
            },
            { term: "`match`", text: "A regular expression on the command line." },
            { term: "`cost`", text: "GB the command needs, until it has been measured enough." },
            {
              term: "`timeout`",
              text: "Minutes of run time, up to 1440 (24 hours). At the limit, the command is stopped.",
            },
            { term: "`cached`", text: "Whether it is a check whose pass is kept for a day." },
            {
              term: "`onlyFiles`",
              text: "Optional. Applies only when the targets are all files, at least one matching this expression.",
            },
            {
              term: "`repositoryHas`",
              text: "Optional. Applies only in a repository whose top folder holds this path.",
            },
            {
              term: "`refused`",
              text: "Optional. `unless-allowed` (`--allow-refused` runs it) or `always`.",
            },
          ],
        },
        {
          kind: "callout",
          tone: "note",
          text: "A rule file that is wrong stops every job with a message that names the rule.",
        },
        {
          kind: "details",
          title: "Skipping a check that already passed",
          blocks: [
            {
              kind: "text",
              text: "A check that your own rule marks `cached` is not run again on the same files for a day, when the command is direct. The key is what git holds, so say `cached` only of a check that reads nothing else. `--fresh` runs it anyway.",
            },
            {
              kind: "text",
              text: "No general rule does this: Menisk cannot know what else your check reads (generated files, installed packages, tool versions).",
            },
          ],
        },
        {
          kind: "details",
          title: "Permission rules of Claude Code",
          blocks: [
            {
              kind: "text",
              text: "Claude Code matches a permission rule on the text of the command, after stripping a fixed set of wrappers (`timeout`, `time`, `nice`, `nohup`, `stdbuf`). `menisk` is not one of them.",
            },
            {
              kind: "callout",
              tone: "warning",
              text: "A rule such as `Bash(npm test *)` does not match `menisk run -- npm test`, the form Menisk tells the agent to write. This holds for `allow`, `ask` and `deny` alike.",
            },
            {
              kind: "text",
              text: 'Each rule on a heavy command needs a second one that includes the runner, for example `Bash(menisk run -- npm test *)`. The runner is written `menisk run --` when `~/.local/bin` is in the PATH of the hook, and `"$HOME/.local/bin/menisk" run --` when it is not (the refusal says which).',
            },
          ],
        },
      ],
    },
    {
      id: "update",
      title: "Updating and removing.",
      short: "Update",
      lead: "One line to update. Three to remove.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "green",
              title: "Update",
              text: "Run the install line again. It replaces the program in one step, and jobs that are running keep theirs.",
            },
            {
              hue: "pink",
              title: "Remove",
              text: "`menisk uninstall` takes back exactly that hook, after saving a copy of the settings, and lists the copies it kept with the `rm` line. It deletes no program and no data by itself.",
            },
          ],
        },
        {
          kind: "terminal",
          name: "zsh",
          place: "to remove it all",
          lines: ["$ menisk uninstall", "$ rm ~/.local/bin/menisk", "$ rm -r ~/.menisk"],
        },
        {
          kind: "text",
          text: "The file `~/.copilot/hooks/menisk.json`, which only Menisk writes, is deleted once it holds nothing else. No copy is kept of it, and an empty `hooks/` folder is removed too.",
        },
      ],
    },
    {
      id: "limits",
      title: "Limits.",
      short: "Limits",
      lead: "Menisk is young. Here is what it does not do.",
      blocks: [
        {
          kind: "callout",
          tone: "warning",
          text: "The hook only reminds an agent. It does not see a heavy command behind `bash -c`, a script or a variable. Memory pressure still holds the queue back then. It is there for habit, not against a wish to go around it.",
        },
        {
          kind: "facts",
          items: [
            {
              term: "Young",
              text: "Every release is built and run once on macOS arm64, macOS Intel, Linux x64 and Linux arm64, but the memory figures were tuned on one Mac.",
            },
            {
              term: "One machine",
              text: "The queue is per machine and per user. Two containers that share one `~/.menisk` take each other’s jobs for ended.",
            },
            {
              term: "A job in a job",
              text: "It uses the place of its parent, and one left in the background outlives it.",
            },
            { term: "Not supported", text: "Windows, and Musl Linux (Alpine)." },
            {
              term: "No cgroup v2",
              text: "On such a Linux, the limits of a container cannot be known. `menisk run` starts the command at once beside the queue and says so, and the hook lets everything pass.",
            },
            {
              term: "Not signed",
              text: "The program is not signed with a developer certificate. The macOS one is signed ad hoc, which is enough to run it when it comes from the install line.",
            },
          ],
        },
        {
          kind: "details",
          title: "What was tried on the real program",
          blocks: [
            {
              kind: "text",
              text: "Claude Code is used every day. Nothing else is installed on the machine where Menisk is built. So Codex, Gemini CLI and GitHub Copilot CLI are written from their own documentation pages: the file, its shape, what the hook is sent, the answer that refuses, the timeout. They are run only against the stored hook line, started through `sh` from an empty home and fed the fields the pages list. Menisk was never run inside any of them.",
            },
            {
              kind: "text",
              text: "The stored line ends `|| exit 0` for every agent. A failure of Menisk (a missing or older program, a crash, a payload it does not know) is then a silent pass. The agents that let the command run when a hook fails or times out make the hook a reminder only.",
            },
          ],
        },
        {
          kind: "details",
          title: "Agents that are not supported",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Cursor",
                  text: "For now: invalid JSON or a response that does not match the schema blocks the action, and without a real Cursor to check, a hook could block every command. It also reads Claude Code’s hooks by itself, so a person who has both runs Menisk’s Claude line in Cursor, unverified.",
                },
                {
                  term: "OpenCode and Amp",
                  text: "They reach their agent only through JavaScript plug-ins, not through a command that refuses.",
                },
                { term: "Windsurf", text: "It has no hooks page of its own." },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "questions",
      title: "Questions.",
      short: "Questions",
      lead: "The short answers.",
      blocks: [
        {
          kind: "facts",
          items: [
            {
              term: "Does it slow my agent down?",
              text: "The hook takes about 15 ms for most commands and 40 ms for one that holds a direct command. A small command goes straight through. A heavy one waits only when the machine has no room for it.",
            },
            {
              term: "What if Menisk guesses wrong?",
              text: "Run `menisk explain -- <command>` to see what it thinks, and `menisk history` to see whether the estimates were right. Then write a rule with the right `cost` and `timeout`.",
            },
            {
              term: "Does it send anything over the network?",
              text: "No. There is no network call after the download.",
            },
            {
              term: "Where is my data?",
              text: "In `~/.menisk/`. Delete it to start from nothing.",
            },
            {
              term: "How do I report a problem or suggest an idea?",
              text: "In an issue on GitHub: your system, `menisk --version`, the command, what you expected and what happened. `menisk status` and `menisk explain` often show the cause. A security problem is reported privately, with Report a vulnerability in the Security tab of the repository, never in a public issue. Code from outside is not accepted for now. How Menisk is built is on the architecture page.",
            },
          ],
        },
      ],
    },
  ],
};
