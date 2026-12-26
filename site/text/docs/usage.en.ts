import type { Doc } from "./types.ts";

export const usage: Doc = {
  title: "Using Menisk",
  lead: "Menisk queues the heavy commands of your coding agents and starts each one when there is room.",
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
            "menisk <version>",
            "$ menisk status",
            "Idle. Nothing runs and nothing waits.",
            "",
            "Small jobs  up to 10 at once, 3.0 GB together",
            "",
            "Large jobs  up to 5 at once, 10.0 GB together",
            "",
            "Only the general rules apply: there is no rule in ~/.menisk/rules.json.",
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
              text: "A hook that runs before each shell command, added to the settings the agent already has, after a copy of the file when there is one.",
            },
            {
              hue: "yellow",
              title: "One data folder",
              text: "`~/.menisk/` holds the queue, the history, an index of your token usage, your rules, `digest.key`, the key that hides secrets, and counts of the time its commands took to lock the queue and that index, over the last 7 days that counted something (numbers only). It is created when first used.",
            },
            {
              hue: "green",
              title: "Nothing in your repositories",
              text: "No daemon. The only network calls are the download of the install and the two of updating. Git is used only when it is there.",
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
      id: "permissions",
      title: "Permission rules.",
      short: "Permissions",
      lead: "Your rules read a command from its start, and a heavy one now starts with `menisk run --`.",
      blocks: [
        {
          kind: "callout",
          tone: "warning",
          text: "`Bash(npm test *)` does not match `menisk run -- npm test`. This holds for a rule that refuses or asks too: with `Bash(npm install *)` in `deny`, `npm install` is stopped and `menisk run -- npm install` is not.",
        },
        {
          kind: "text",
          text: 'First put `~/.local/bin` in your PATH. Without it the agent writes `"$HOME/.local/bin/menisk" run --`, which the rules below do not match and Codex rules cannot express.',
        },
        {
          kind: "text",
          text: "Such rules compare text. A command can always be written in a way they do not see (an option before `--`, a wrapper, `sh -c '...'`, for Codex a redirection), so none is a security boundary ([an example](https://code.claude.com/docs/en/permissions#bash-rule-limits)). Of the rules below, only those of Claude Code were tried.",
        },
        {
          kind: "text",
          text: "Claude Code does not strip `menisk` as it does `timeout` ([wrappers](https://code.claude.com/docs/en/permissions#process-wrappers)). Keep your rule and add one for the queued form, narrow to allow, wide to refuse or ask. Deny wins over ask, and ask over allow:",
        },
        {
          kind: "terminal",
          name: "json",
          place: "~/.claude/settings.json",
          lines: [
            '"permissions": {',
            '  "allow": ["Bash(menisk run -- npm test *)"],',
            '  "deny": ["Bash(menisk run * npm install*)"]',
            "}",
          ],
        },
        {
          kind: "callout",
          tone: "warning",
          text: "Never allow `Bash(menisk run *)` or `Bash(menisk run -- *)`: they allow every command.",
        },
        {
          kind: "text",
          text: "Codex matches the first words exactly ([rules](https://developers.openai.com/codex/rules)):",
        },
        {
          kind: "terminal",
          name: "rules",
          place: "~/.codex/rules/default.rules",
          lines: [
            'prefix_rule(pattern = ["menisk", "run", "--", "npm", "install"], decision = "forbidden")',
          ],
        },
        {
          kind: "text",
          text: "`decision` is `allow`, `prompt` or `forbidden`. A pattern of only `menisk`, `run`, `--` with `allow`, which is the default, runs every command outside the sandbox.",
        },
        {
          kind: "text",
          text: "Gemini CLI takes a regular expression, and of its rules the highest priority wins ([policy engine](https://geminicli.com/docs/reference/policy-engine/)):",
        },
        {
          kind: "terminal",
          name: "toml",
          place: "~/.gemini/policies/menisk.toml",
          lines: [
            "[[rule]]",
            'toolName = "run_shell_command"',
            'commandRegex = "menisk run .*npm install"',
            'decision = "deny"',
            "priority = 100",
          ],
        },
        {
          kind: "text",
          text: "GitHub Copilot CLI: its `:*` rules match the start of a command ([command reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference)), so a rule on `npm test` most likely does not match behind the queue. Check yours.",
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
              text: "Runs the command when there is room. Its input, output and exit code pass through. While it waits or runs, the Mac does not go to sleep for being idle.",
            },
            {
              command: "menisk status",
              text: "What runs and what waits, in the order of the queue. Small and large jobs have their own lane. Behind a job that does not fit, those that fit start for up to ten minutes, then the lane waits for it. Cancelled and queued again within ten minutes, it keeps what was spent of them. It may still never start if it is cancelled more often than its lane takes to empty, or if its command line changes each time. A command stays in what is reserved until its place is freed, while it is being stopped too. A command that runs beside the queue is not counted as running, nor in what is reserved.",
              lines: [
                "1 running, 1 waiting.",
                "",
                "Small jobs  up to 10 at once, 3.0 GB together",
                "",
                "Large jobs  1 of 5 running, 1 waiting, 4.0 GB reserved of 10.0 GB, 3.7 GB used",
                "  STATE         TIME   MEMORY  PROJECT  SESSION        COMMAND",
                "  running     4m 42s   3.7 GB  api      api migration  pnpm type-check",
                "  waiting 1  30m 08s  ~7.0 GB  web      pid 70112      pnpm build",
                "",
                "~ is the memory a waiting job is expected to need.",
                "",
                "Only the general rules apply: there is no rule in ~/.menisk/rules.json.",
              ],
            },
            {
              command: "menisk status --live",
              text: "A live screen by session: what each did lately, what runs, what waits. It needs a terminal, `q` leaves and leaves the last picture. Without a terminal it prints once.",
            },
            {
              command: "menisk explain -- pnpm type-check",
              text: "Its class and the memory it needs. Runs nothing.",
              lines: [
                "pnpm type-check goes to the large jobs and needs about 4.0 GB.",
                "",
                "  class   type-check",
                "  why     a type-check loads a whole program in memory",
                "  folder  the top of the repository",
                "  memory  about 4.0 GB, from its rule: not measured enough yet",
                "  lane    large jobs",
                "  limit   30 min",
                "  pass    not kept",
                "",
                "Only the general rules apply: there is no rule in ~/.menisk/rules.json.",
              ],
            },
            {
              command: "menisk history --days 3",
              text: "What the queue did: waits, run times, estimates, as awake time. `--days` goes up to 7. A row written by an older version counts its calendar time, and a note says how many (`older` in `--json`).",
              lines: [
                "Last 3 days: 18 commands ran.",
                "",
                "  Wait    half waited 0s or less, 9 in 10 waited 0s or less",
                "  Memory  no run was seen above the estimate",
                "…",
              ],
            },
            {
              command: "menisk tokens --by agent",
              text: "Where the tokens of Claude Code went. `--by` splits by `session`, `agent`, `type` or `model`, and `--top` limits the lines. `Paid again` is context the cache had held already: `after an expired cache` when the pause was longer than its life, `after a changed context` otherwise, another model or fast mode turned on or off included. The figures are API prices, not your bill. An amount marked `~` is estimated from the price of another model of the family, and a line names it. A model with no known price is named by a line too, and left out of the amounts: an amount of its calls alone reads `-`.",
              lines: [
                "$0.22 at API prices in the last 7 days.",
                "",
                "  Calls       6, reading 55k tokens each",
                "  Split       cache read 29%, cache write 27%, output 44%, input 0%",
                "…",
              ],
            },
            {
              command: "menisk install",
              text: "Adds the hook to each agent. Safe to run twice. `menisk uninstall` takes it back.",
            },
            {
              command: "menisk update",
              text: "Brings the program to the latest release, or says it is there already.",
            },
          ],
        },
        {
          kind: "details",
          title: "When a cache of one hour would have cost less",
          blocks: [
            {
              kind: "text",
              text: "On seven days or more, `menisk tokens` also says which types of agent, and whether your main conversations, would have cost less with a cache that lives one hour instead of 5 minutes.",
            },
            {
              kind: "terminal",
              name: "zsh",
              place: "menisk tokens",
              lines: [
                "Advice",
                "  1h cache  builder would have cost $52.40 less (17%) at API prices in the last 7 days, with",
                "            cacheTtl: 1h under experimental in the file of its definition.",
                "  1h cache  main session would have cost $14.20 less (15%) at API prices in the last 7 days, with",
                '            "promptCacheTtl": "1h" in the settings of Claude Code.',
                "",
                "A built-in type has no file: a definition of its name replaces its prompt",
                "(https://code.claude.com/docs/en/sub-agents). A setting, a variable or usage credits may win over",
                "one already there.",
              ],
            },
            {
              kind: "facts",
              items: [
                {
                  term: "The rule",
                  text: "The calls of these days are priced again: what was paid again after a pause of an hour at most is read from the cache, and every other write is paid at the price of an hour, which is higher. A type is named when it would have cost at least $1 and a tenth less, unless the last cache it wrote is one of an hour already. It tells of the days that passed: the next ones may have fewer pauses, and what the change does to the work is not counted.",
                },
                {
                  term: "An agent",
                  text: "`cacheTtl: 1h` inside the `experimental` map of its definition, from Claude Code 2.1.248. It is read from the file of an agent only: `--agents` ignores it.",
                },
                {
                  term: "Main conversations",
                  text: '`"promptCacheTtl": "1h"` in the settings, from 2.1.242. On a subscription, within its limits, they have the hour already. With it comes idle compaction: a conversation above 200,000 tokens that is left for about an hour is compacted, unless `idleCompaction` is `false`.',
                },
                {
                  term: "The advice stays though the setting is there",
                  text: "Until the type writes its next cache, since it is judged on the last one. After that, something wins over the setting. For an agent these are, in this order, `FORCE_PROMPT_CACHING_5M`, `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL` and `subagentPromptCacheTtl`, and Claude Code ignores the `1h` of a definition while a subscription draws on usage credits. For main conversations, `FORCE_PROMPT_CACHING_5M`, then `CLAUDE_CODE_PROMPT_CACHE_TTL`.",
                },
                {
                  term: "It can be wrong",
                  text: "When one type is defined in two projects, since their calls are counted together: the project that has the setting can hide the advice from the other, or be given it. Or when a pause was not the cause: tools or an effort level changed during it, and a longer cache would have been written again too. And when a conversation began before these days, the saving is overstated by what an hour adds to the price of the whole context that was written before them and read again in them.",
                },
                {
                  term: "Fewer than seven days",
                  text: "No advice (`--days 1`), and a line says so, since these limits were chosen on seven. With `--json` it is the list `oneHourCache` (`type`, `kind`: `session` or `subagent`, `paid`, `saving`, `estimated`), empty when there is nothing to advise and left out when the days are too few.",
                },
              ],
            },
          ],
        },
        {
          kind: "details",
          title: "Secrets in a command line",
          blocks: [
            {
              kind: "text",
              text: 'What the queue keeps of a command, and shows in `menisk status` and `menisk history`, hides what looks like a secret. The line is read argument by argument, and a secret ends with its argument. A name that says a secret (`token`, `secret`, `password`, `passwd`, `passphrase`, `pwd`, `credential`, `auth` but not `author`, `api`, `private` or `access` key, and `pass` as the last part of a name, `DB_PASS`, `dbPass` or `dbPASS`) and that gives, by a mark (`=`, `: `, `:=`, `=>`) or as an option (`--token`), hides everything after it in its argument, or the next argument when nothing is left. A variable in capitals or given by an `env` line Menisk can read is hidden too, and so are the user and password of an address. The price: what follows a secret in the same argument is not readable (`git commit -m "fix(auth): ..."` loses its message), and `env -uGITHUB_TOKEN` hides the next word. Each value is replaced by `#` and 12 digits that tell equal values apart and give nothing back, an HMAC-SHA-256 keyed by `~/.menisk/digest.key`, a file that only `menisk run` makes. Runs written before, or by an older version, stay in `queue.db` as they were, some for ever: delete the file while nothing runs to be rid of them.',
            },
            {
              kind: "callout",
              tone: "warning",
              text: 'What stays in clear: a bare argument (`mysql ...`) and a short option (`-p ...`); a name that says nothing (`build=...`, `--user u:p`, `-passin pass:...`, `AccountKey=...`, `sig=...`, `--jwt`, `--key`, `Cookie: session=...`, `X-Amz-Signature=...`); pass before the end of a name or written into a longer word (`db_pass_prod=...`, `user_pass2=...`, `mypass=...`, `sshpass=...`); a name outside ASCII (`--clé`); a default behind a name (`token || ...`, `token ?? ...`), or a value after an equals sign written as an argument of its own (`--token = ...`); percent encoding (`token%3D...`, `https%3A%2F%2F...`) and an address with no scheme (`user:password@host`); a name that is not an option and its value as two words, two arguments or two fields (`npm config set _authToken ...`, `echo password ...`, `gh secret set TOKEN --body ...`, `name` and `value`); a name and its value with a comma or a bracket between them (`h.set(\'Authorization\', ...)`, `setToken(\'...\')`); an index that holds something (`TOKEN[0]=...`) and a tag with attributes (`<password type="a">...`); a name not all in capitals, with a colon and no space (`x-api-key:...`, `authToken:...`); a value that starts with two dashes and a letter (`--token --...`); the rest, after a blank, of a variable whose name says nothing (`-e "CONN=a b"`); a here-string after a name that is no option (`gh secret set API_TOKEN <<< ...`); a header without the quotes its shell needs, past its first word (`-H Authorization: Bearer ...`); what a program reads after its own list mark (`parallel t --token ::: ...`); a variable given by an env inside the text of a shell, when its name says nothing (`sh -c "env conn=... tsc"`); an address whose password holds a slash, a question mark, a hash, a quote or a blank, or whose slashes are escaped (`u:a/b@h`, `u:a?b@h`, `u:a#b@h`, `u:a\'b@h`, `u:a b@h`, `https:\\/\\/u:p@h`). Give a secret to a command in a variable or an option whose name says what it is.',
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
          text: "A command starts when the memory it needs is free. That memory is measured on the past runs of the same command in the same folder (a rule guesses it until enough of them passed), a command no rule describes also learns from the same program on other files, and a command behind a wrapper (`timeout 60 npx tsc`) starts from the measure of the command behind it, so there is nothing to set. When you need to:",
          items: [
            { term: "`--cost GB`", text: "Sets the memory this command needs, in GB." },
            {
              term: "`--timeout MIN`",
              text: "Sets its time limit, in minutes the machine is awake.",
            },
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
        {
          kind: "facts",
          title: "Exit codes of `menisk run`",
          text: "The exit code is the one of the command. When Menisk ends the command or does not run it, it is the one a shell gives:",
          items: [
            { term: "`0`", text: "It passed, or a pass on the same files answered it." },
            {
              term: "`1`",
              text: "Nobody saw it end, it was not started because the queue stayed busy (it was stopped) or because its folder is gone or cannot be entered, or Menisk crashed.",
            },
            {
              term: "`2`",
              text: "Refused by a rule of yours or a general one, an error in its arguments or in `rules.json`, or a machine or a database that did not answer.",
            },
            { term: "`124`", text: "Its time limit passed." },
            {
              term: "`126`",
              text: "Its program, or the interpreter of its script, is there and cannot be run, or, where the system has no `nice`, the interpreter of its script is missing.",
            },
            {
              term: "`127`",
              text: "Its program is not there, or, where the system has `nice`, the interpreter of its script is not.",
            },
            {
              term: "`137`",
              text: "It ran away: above 1.75 times the memory at which the machine kills for 1 minute, with the memory under pressure. Where the machine does not tell that memory, the run is not guarded, and says so on stderr.",
            },
            { term: "`143`", text: "Menisk was asked to stop (a signal to `menisk run`)." },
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
            {
              term: "`class`",
              text: "Its name, shown by `explain` and `status`. Not `other`: that is a command no rule describes.",
            },
            {
              term: "`why`",
              text: "The reason, shown by `explain` and when the command is refused.",
            },
            { term: "`match`", text: "A regular expression on the command line." },
            { term: "`cost`", text: "GB the command needs, until it has been measured enough." },
            {
              term: "`timeout`",
              text: "Minutes of run time while the machine is awake (its sleep is not counted), up to 1440 (24 hours). At the limit, the command is stopped.",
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
              term: "`folder`",
              text: "Optional. Applies only inside a repository, in a folder matching this expression. The folder is relative to the top of the repository, with a trailing slash, and empty at the top: `^(apps/web/.*)?$` matches the top and everything under `apps/web`; `^(apps/web/)?$` matches the top and `apps/web` only, not its subfolders. Any repository the command runs in is meant: pair it with `repositoryHas` to name one.",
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
          kind: "text",
          text: "A rule reads the command behind its wrappers: `^npx tsc` applies to `timeout 60 npx tsc`. One of your rules that matches the line as written and not the command behind it (`^env FORCE=1 npx tsc`) speaks of the wrapper and comes before the others, unless the rule of the command refuses more: neither lifts a refusal of the other. What the command behind needed may raise its cost, never lower it. In a shell line, `exec`, `command` and `time` are words of the shell, which no rule reads. Lines that pipe into `xargs npx eslint` are one command, whatever they feed it.",
        },
        {
          kind: "details",
          title: "Skipping a check that already passed",
          blocks: [
            {
              kind: "text",
              text: "A check that your own rule marks `cached` is not run again on the same files for a day, when the command is direct. A pass counts only in the worktree that ran the check, since what is installed may differ in another one. A worktree removed and made again at the same path counts as the same one. The key is what git holds: the files it ignores (installed packages, generated files, `.env`), the variables, the versions of the tools and what lies outside of the repository are not compared. Say `cached` only of a check whose pass you trust on these terms. `--fresh` runs it anyway. A pass is kept for the line as written, wrappers included; a variable set outside of it (`CI=1 menisk run -- pnpm e2e`) is not part of it. A pass is checked against the files again just before it is answered: files edited while a run waited for the same check are not answered with its pass.",
            },
            {
              kind: "text",
              text: "No general rule does this: Menisk cannot know what else your check reads (generated files, installed packages, tool versions).",
            },
          ],
        },
      ],
    },
    {
      id: "update",
      title: "Updating and removing.",
      short: "Update",
      lead: "One command to update. To remove: `menisk uninstall`, then what it tells you.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "green",
              title: "Update",
              text: "`menisk update` brings the program to the latest release, or says it is there already. Jobs that are running keep theirs.",
            },
            {
              hue: "yellow",
              title: "A notice",
              text: "`menisk status` tells you when a newer version is out, once a day at most, and only to a person at a terminal.",
            },
            {
              hue: "pink",
              title: "Remove",
              text: "`menisk uninstall` takes back exactly that hook, after saving a copy of the settings, and lists the copies it kept with the `rm` line. It deletes no program and no data by itself. A settings file that `menisk install` had to create stays, holding `{}`: Menisk keeps no note that it made it, and removes no file of yours on a guess.",
            },
          ],
        },
        {
          kind: "terminal",
          name: "zsh",
          place: "to update",
          lines: ["$ menisk update", "Updating menisk from <yours> to <latest>.", "…"],
        },
        {
          kind: "facts",
          title: "What `menisk update` does",
          items: [
            {
              term: "It asks first",
              text: "When your version is the latest, it says so and downloads nothing.",
            },
            {
              term: "The installer does the work",
              text: "Otherwise it fetches `install.sh` of that release over https and runs it with `/bin/sh`, as the install line does: the download, the sha256 check, the placement in `~/.local/bin` and `menisk install` are done by that script and nothing else, so an update has the guarantees of the first install. A file that does not start with `#!/bin/sh` and end with the last line of the installer is not run.",
            },
            {
              term: "When it fails",
              text: "If the installer fails (a download, a checksum), the installed program is untouched. If the release cannot be reached or read, nothing runs. In both cases the exit code is 2, as for a program the installer did not place.",
            },
            {
              term: "What it refuses",
              text: "It updates only the program the installer placed, `~/.local/bin/menisk` (a link to it counts). Any other copy, such as one a package manager put elsewhere, is refused with one line, and is updated the way it was installed.",
            },
            {
              term: "Behind a proxy",
              text: "A proxy that intercepts TLS may not be trusted by `menisk update`, which carries its own list of authorities, not the one of your system. The install line, which uses `curl` and your system, is the fallback. Running it again also works when `menisk` is not working any more.",
            },
          ],
        },
        {
          kind: "details",
          title: "The notice, what is sent, and how to turn it off",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Who gets it",
                  text: "A person at a terminal: `menisk status` ends with a line like `menisk <latest> is out (you have <yours>): menisk update`. Through a pipe, as an agent runs it, `status` prints no such line and asks nothing, so an agent never reads `menisk update` as something to do. `menisk status --json` never asks: its `newerVersion` is the version remembered from an earlier day, or `null`.",
                },
                {
                  term: "Only status",
                  text: "Never the hook, never `menisk run`. At most once a day it asks GitHub for the latest version, and remembers the answer and the time in `~/.menisk/queue.db` (the table `update_check`; two `status` at the same moment ask once; with no queue there is no check at all, because a check that cannot be remembered would ask at every `status`: nothing is asked or made).",
                },
                {
                  term: "When it fails",
                  text: "The question waits 1.5 seconds at most. With no network or no answer, `status` says nothing, and the question is asked again the next day, not at the next `status`. Versions are compared as semver.",
                },
                {
                  term: "What is sent",
                  text: "One `HEAD` request to `https://github.com/MaximeCornaton/menisk/releases/latest`, which answers with a redirect to the page of the latest tag. The program reads that address and follows nothing. It sends the standard headers of its runtime (`Host`, `Accept`, `Accept-Encoding`, `Connection` and a `User-Agent` of the form `Bun/<version>`) and nothing else: no identifier, no token, no cookie, no version of Menisk, no information about your machine. GitHub sees your IP address, as for any request to it. No API and no account. What comes back is never printed.",
                },
                {
                  term: "Turn it off",
                  text: "Set `MENISK_NO_UPDATE_CHECK` to anything, for example `export MENISK_NO_UPDATE_CHECK=1` in your shell profile: `status` then never asks and never tells. It is not a line of `rules.json`, because that file holds what a command is, and a mistake in it stops every job. `menisk update` does not read it: you asked for it.",
                },
                {
                  term: "For tests",
                  text: "`MENISK_BASE_URL` (an `https://` or `file://` address; `http` is refused) points both `menisk update` and the notice at another folder: the files of a release and a `VERSION` file with its number.",
                },
              ],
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
          text: "The hook only reminds an agent. It does not see a heavy command behind `bash -c`, a script, a variable or a wrapper it does not know (`sudo`, `setsid`). Memory pressure still holds the queue back then. It is there for habit, not against a wish to go around it.",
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
            {
              term: "Clock set back",
              text: "On macOS, with the clock set back, a job left in the queue from before a restart of the machine can be read as one of since it: macOS tells when it started by the clock. Processes that have been given its session number since, and whose own leader has ended, are then taken for its own, and can be stopped when the abandoned job is swept.",
            },
            {
              term: "A command that shrank",
              text: "One that now needs less keeps its old price until enough newer runs passed and were told in full. One that since then only fails, or is not told in full, keeps it for as long as it does. `--cost` sets the price at once.",
            },
            { term: "Not supported", text: "Windows, and Musl Linux (Alpine)." },
            {
              term: "No cgroup v2",
              text: "On such a Linux, the limits of a container cannot be known. `menisk run` starts the command at once beside the queue, with no memory guard, says both, and the hook lets everything pass.",
            },
            {
              term: "Queue lost",
              text: "When the queue, its folder or the key cannot be used, one command at a time runs beside it, with the same worker limits, memory watch, time limit and container as any other, and the others wait until it is free or the queue is put right. A job inside a job that runs starts at once. The queue is told nothing about a command that started beside it: put right while that command runs, it does not count it until it ends, at most its time limit, so jobs may start on top of it, and its pass, memory and history are not kept. A queue deleted and made anew does not count the jobs that were running either. Jobs that already run keep running; where only one session cannot write the queue, as in a sandbox, the others go on using it, and its command runs on top of theirs. Beside the queue there is no order, no priority, no small lane and no bound on a wait but the time limits before it. Commands that need each other (`menisk run -- a | menisk run -- b`) stand still there until the limit of the first, and a suspended `menisk run` keeps the place past its limit. A command that hides its parent (`env -i`, `env -u`, `sudo`, another process namespace, a sandbox) from a `menisk run` inside it waits for its own parent, until the limit of that parent. With a terminal, a command that outlives its killed `menisk run` no longer holds the place; without one, the next may start while the guard is still ending it. What the stop of a command beside the queue could not end holds the place only until its `menisk run` ends: no sweep knows of it. If a `menisk run` and its guard are both killed, nothing knows of a command beside the queue. An older version knows nothing of the place. On a disk with no room left, a waiting command keeps waiting until the queue has something to write for it, its turn first of all, and then takes the place beside it. Where the home folder cannot be locked, or where the system cannot be read, commands start at once; on Linux a home on NFS is expected to be such a case, not tried. Two `HOME`s are two queues, and two places beside them.",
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
              text: "The hook takes about 15 ms for most commands and 40 ms for one that holds a direct command. A small command goes straight through. A heavy one is first refused and sent again behind `menisk run`: it then waits only when the machine has no room for it.",
            },
            {
              term: "What if Menisk guesses wrong?",
              text: "Run `menisk explain -- <command>` to see what it thinks, and `menisk history` to see whether runs were seen above their estimates. Then write a rule with the right `cost` and `timeout`.",
            },
            {
              term: "Does it send anything over the network?",
              text: "Only to update. `menisk update` downloads a release, and `menisk status` asks GitHub which version is the latest, at most once a day and only at a terminal. That is one request with no identifier, and `MENISK_NO_UPDATE_CHECK` turns it off. The hook and `menisk run` never touch the network.",
            },
            {
              term: "Where is my data?",
              text: "In `~/.menisk/`. Delete it to start from nothing: with it goes `digest.key`, and the hidden values of the old history are no longer comparable with the new.",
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
