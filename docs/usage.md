# Using Menisk

Menisk queues the heavy commands of your coding agents and starts each one when there is room.

## Install

One command. It needs no Bun, no Homebrew and no password.

    curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh

It downloads the program for your machine and checks its checksum. Then it adds the hook to each coding agent it finds. You see one line for the program, one for each agent, and a hint if `~/.local/bin` is not in your PATH.

Check that it works:

    $ menisk --version
    menisk <version>
    $ menisk status
    Idle. Nothing runs and nothing waits.

    Small jobs  up to 10 at once, 3.0 GB together

    Large jobs  up to 5 at once, 10.0 GB together

    Only the general rules apply: there is no rule in ~/.menisk/rules.json.

Menisk works on macOS (Apple silicon or Intel) and Linux (x64 or arm64).

> [!NOTE]
> There is no Windows version yet.

## What it does to your machine

Four things, and nothing else:

- **One program:** `~/.local/bin/menisk`, a single file.
- **One line per coding agent:** a hook that runs before each shell command. It is added to the settings the agent already has, after a copy of the file when there is one.
- **One data folder:** `~/.menisk/` holds the queue, the history, an index of your token usage, your rules, `digest.key`, the key that hides secrets (see below), and counts of the time its commands took to lock the queue and that index, over the last 7 days that counted something (numbers only). It is created when first used, and is yours alone: Menisk takes back the access of other users when the folder has any, one you made by hand included; an access list (ACL) you added on macOS stays. A `~/.menisk` that is a link leads to a folder you chose, whose mode Menisk leaves as it is.
- **Nothing in your repositories.**

There is no daemon. The only network calls are the download of the install and the two of [Updating](#updating-and-removing). Git is used only when it is there.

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

## Permission rules

Your agent's permission rules read a command from its start, and a heavy one now starts with `menisk run --`: `Bash(npm test *)` does not match `menisk run -- npm test`.

> [!WARNING]
> This holds for a rule that refuses or asks too: with `Bash(npm install *)` in `deny`, `npm install` is stopped and `menisk run -- npm install` is not.

First put `~/.local/bin` in your PATH. Without it the agent writes `"$HOME/.local/bin/menisk" run --`, which the rules below do not match and Codex rules cannot express.

Such rules compare text. A command can always be written in a way they do not see (an option before `--`, a wrapper, `sh -c '...'`, for Codex a redirection), so none is a security boundary ([an example](https://code.claude.com/docs/en/permissions#bash-rule-limits)). Of the rules below, only those of Claude Code were tried.

**Claude Code** does not strip `menisk` as it does `timeout` ([wrappers](https://code.claude.com/docs/en/permissions#process-wrappers)). Keep your rule and add one for the queued form, narrow to allow, wide to refuse or ask. Deny wins over ask, and ask over allow:

    "permissions": {
      "allow": ["Bash(menisk run -- npm test *)"],
      "deny": ["Bash(menisk run * npm install*)"]
    }

> [!WARNING]
> Never allow `Bash(menisk run *)` or `Bash(menisk run -- *)`: they allow every command.

**Codex** matches the first words exactly ([rules](https://developers.openai.com/codex/rules)):

    prefix_rule(pattern = ["menisk", "run", "--", "npm", "install"], decision = "forbidden")

`decision` is `allow`, `prompt` or `forbidden`. A pattern of only `menisk`, `run`, `--` with `allow`, which is the default, runs every command outside the sandbox.

**Gemini CLI** takes a regular expression, and of its rules the highest priority wins ([policy engine](https://geminicli.com/docs/reference/policy-engine/)):

    [[rule]]
    toolName = "run_shell_command"
    commandRegex = "menisk run .*npm install"
    decision = "deny"
    priority = 100

**GitHub Copilot CLI**: its `:*` rules match the start of a command ([command reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference)), so a rule on `npm test` most likely does not match behind the queue. Check yours.

## Everyday commands

> [!TIP]
> You rarely type these yourself. Your agent puts `menisk run --` before a heavy command, and Menisk answers it. These are for you, to look and to understand.

| Command                             | It answers                                                                              |
| ----------------------------------- | --------------------------------------------------------------------------------------- |
| `menisk run -- pnpm type-check`     | Runs the command when there is room.                                                    |
| `menisk status`                     | What runs and what waits, in the order of the queue. `--live` opens a live screen.      |
| `menisk explain -- pnpm type-check` | Its class and the memory it needs. Runs nothing.                                        |
| `menisk history --days 3`           | What the queue did: waits, run times, estimates.                                        |
| `menisk tokens --by agent`          | Where the tokens of Claude Code went.                                                   |
| `menisk install`                    | Adds the hook to each agent. Safe to run twice.                                         |
| `menisk update`                     | Brings the program to the latest release, or says it is there already.                  |
| `menisk uninstall`                  | Takes the hook back.                                                                    |
| `menisk --version`                  | The version of the program.                                                             |
| `menisk hook`                       | Nothing for you to type: the agent calls it before each shell command.                  |

Add `--json` to `status`, `history` and `tokens` when a script reads the answer.

### Run a command

    $ menisk run -- pnpm type-check

The command waits for its turn. Its input, output and exit code pass through. While it waits or runs, or has a last message that nobody has read yet, the Mac does not go to sleep for being idle.

A command starts when the memory it needs is free. What it needs is measured on the past runs of the same command in the same folder, and guessed by a rule until enough of them passed. A command no rule describes also learns from the same program on other files, and a command behind a wrapper (`timeout 60 npx tsc`) that has no measure of its own yet takes that of the command behind it. A run during which the system did not tell all of its memory, or could not be asked, even once, does not count as one that passed, and can only raise what is expected: on macOS this is the case of a command sampled while it calls `ps` or another setuid program. Menisk remembers the last 10 runs, and the last 3 that counted, however old: until 3 of them count, what the rule says is the least that is expected. What the machine can take is computed from its memory and its cores. There is nothing to set.

When you need to, `menisk run` takes these options:

| Option            | What it does                                                         |
| ----------------- | -------------------------------------------------------------------- |
| `--cost GB`       | Sets the memory this command needs, in GB.                           |
| `--timeout MIN`   | Sets its time limit, in minutes the machine is awake.                |
| `--priority`      | Serves it first inside its lane.                                     |
| `--allow-refused` | Runs a command that one of your rules refuses with `unless-allowed`. |
| `--fresh`         | Runs a check again, even when it has passed on the same files.       |

The exit code of `menisk run` is the one of its command. When Menisk ends the command or does not run it, it is the one a shell gives:

| Code | Why                                                                                                                                                                                                                                                       |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | It passed, or a pass on the same files answered it.                                                                                                                                                                                                       |
| 1    | Nobody saw it end, it was not started because the queue stayed busy (it was stopped) or because its folder is gone or cannot be entered, or Menisk crashed.                                                                                               |
| 2    | Refused by a rule of yours or a general one, an error in its arguments or in `rules.json`, or a machine or a database that did not answer.                                                                                                                |
| 124  | Its time limit passed.                                                                                                                                                                                                                                    |
| 126  | Its program, or the interpreter of its script, is there and cannot be run, or, where the system has no `nice`, the interpreter of its script is missing.                                                                                                  |
| 127  | Its program is not there, or, where the system has `nice`, the interpreter of its script is not.                                                                                                                                                          |
| 137  | It ran away: above 1.75 times the memory at which the machine kills for 1 minute, with the memory under pressure. Where the machine does not tell that memory, the run is not guarded, and says so on stderr. |
| 143  | Menisk was asked to stop (a signal to `menisk run`).                                                                                                                                                                                                      |

A command that cannot be started is said in one line, on stderr, that names the folder or the program, and its place is
given back. Where the system has `nice`, an interpreter that is missing or cannot be run is said by `nice`; without it,
by Menisk, with 126. `menisk run` typed in a folder that is already gone or cannot be entered never gets as far as
Menisk: its runtime says so, with 1. Run from the sources, Menisk starts there and says it itself, in one line, with 1.

What Menisk says on stderr waits for its reader, as the output of any program does: with `menisk run -- job 2>&1 | less`,
the command ends once its last line was read. The place of the job is given back before that, and a signal ends the
wait after 2 seconds at most, with the same exit code.

### See what runs

`menisk status --live` opens a live screen. It reads the queue again every second, by session: for each one, what it did lately (done), what runs for it (now) and what waits for it (next). `menisk status` alone prints once, the lanes, and ends.

    $ menisk status --live
    4 running, 4 waiting.  16.0 GB, 10 cores

      ██████████████████▓▓▓▓▓▓▓▓▓██████████████░░░░░▒▒░░░░░░░░░░░░

                     reserved   in use
      █ type-check     4.0 GB   4.5 GB
      ▓ tests          2.0 GB   1.8 GB
      █ build          3.0 GB   2.5 GB
      ░ free           1.0 GB
      ▒ small          0.5 GB   0.3 GB   of 3.0 GB

             done               now                next
    shop     ✓ tests x2 41s     ● type-check 26s   ○ deploy 2nd
             ✗ bun test 1s      ● lint 9s
             ✓ tests 14s        ● tests 1s

    mobile   ✗ type-check 10s   ● build 58s        ○ type-check 1st, this lane lacks 3.0 GB for this job
                                                     smaller jobs may pass it for 10m 00s
                                                   ○ tests x2 3rd, 4th

    blog     ✓ check 3m 41s                        ! waits for you 4m 00s

    Only the general rules apply: there is no rule in ~/.menisk/rules.json.

Press `q` or Ctrl-C to leave. The last picture stays in your terminal, written once, and the exit code is 0. A window too short for the sessions says how many are hidden. Under about 100 columns the three parts of a session are stacked, one under the other.

- The bar is the memory the large jobs may take, counted as the queue counts it: the share each running large job holds, what is free, a gap, then the share of the small jobs. Under it a key in columns gives, for each part, `reserved` (that share) and `in use` (what its processes hold now, a second fact that never decides what is free). The swatch of a line is the glyph of its part in the bar, so the link reads without colour. When the window is short, the key lists the first jobs and says `+N more`.
- A step is a command Menisk ran for the session, shown by the name of its class. Steps of the same class and outcome that follow each other are one line, with their count and their total time. Passed is `✓` and failed is `✗` (`ok` and `x` without Unicode), never colour alone. At most three lines in each part, the line that says for how long a job may be passed among them, `+N more` for what waits beyond.
- The jobs of `next` are listed in the order of the queue, priority included. It is not always the order they start in: behind a job that does not fit, those that fit start for up to ten minutes, then the lane waits for it. The ten minutes belong to its command line, for its session: cancelled and queued again within ten minutes, it keeps what was spent of them, and with another command line it starts ten new ones. Its session also keeps its turn among the sessions, cancelled or not. It may still never start if it is cancelled more often than its lane takes to empty, or if its command line changes each time. A priority job that does not fit is never passed. A line that groups jobs shows every place it covers (`3rd, 4th`). For the first job that does not fit, and for one its lane now waits for, the line says what it waits for: a place in the lane, memory, a job larger than the lane (it waits for the lane to be empty, or for the large job beside it to end), or the machine being short of memory. While the first one may still be passed, a line under it says for how long. The wait line an agent reads says the same for a job that does not fit, with `smaller jobs may pass it for up to 10m00s` for the first; a job behind one the lane waits for is told its place (`behind place 2, which does not fit`), and what that job waits for.
- What lives is shown, and only what holds a place is counted. A command that its `menisk run` left behind (left behind), a job whose processes nobody watches any more (abandoned) and one whose members could not be read (cannot be read, asked again and never given up) show as such, to be stopped; one whose place was freed (the last wait passed after the KILL of its stop) is still shown, with its place freed, and counts for nothing in the bar, the lanes and the reasons. The screen stops nothing: the next `menisk run` (every run sweeps on arrival) or `menisk status` does. The headline counts what holds a place and then says what still runs without one (`Nothing holds a place; 1 still runs, its place freed.`), so it never says nothing runs above a row that does.
- `waits for you` and its time are shown only when the agent says so in its own session file. When it does not say, or says something Menisk does not know, nothing is shown. Menisk sees the commands that were asked for, never what the agent plans to do next.
- A session with nothing running, nothing waiting and no step in the last hour is left out. Sessions that run or wait come first, then the others, the most recent first.

The screen only reads. It stops nothing, frees no place and writes nothing in the queue (only, outside it, the counts of its own waits), and it keeps nothing awake. It costs the queue next to nothing: a reading takes a few milliseconds of processor time, and the database is held for well under a millisecond.

`--live` needs a terminal for both input and output, `TERM` not `dumb` and no `--json`. Without one, `status --live` prints once, as `status` does, and says why on stderr. It is never started for you: an agent that runs `menisk status` always gets one answer and the command ends. If the terminal goes away (a closed window), the screen ends. A queue that a writer keeps is waited for, at least 5 seconds: the screen keeps its last picture meanwhile, and ends with a failure only when its readings get no answer for that long in a row. With no queue yet, it shows an idle one and picks the queue up when a `menisk run` makes it: no command but `menisk run` makes the queue, and `status` tidies one that exists (before the screen opens it brings an older queue to the current schema, as the printed `status` does when it stops what a run left behind and frees the places that ended). A queue is one user's: a process of another user reads as ended on macOS. `menisk --help` says that `--live` is for a person, not an agent. `NO_COLOR` is honoured. Ctrl-Z stops the screen and `fg` resumes it.

For a program, `status` through a pipe is plain text:

    $ menisk status | cat
    1 running, 1 waiting.
    Small jobs: up to 10 at once, 3.0GB together
    Large jobs: 1 of 5 running, 1 waiting, 4.0GB reserved of 10.0GB, 3.7GB used
    state	time	memory	project	session	command
    running	4m42s	3.7GB	~/DEV/api	48213	pnpm type-check
    waiting#1	30m08s	~7.0GB	~/DEV/web	70112	pnpm build
    Only the general rules apply: there is no rule in ~/.menisk/rules.json.

A command wider than 200 cells (a wide letter or an emoji takes two) is cut in its middle there, so that its start and its end still tell which it is. Only `status --json` gives it back whole: `explain` prints the command it is given, and `history` lists none.

In that text, a lane says what its running jobs have reserved, the figure that decides who starts, beside what they use now. A figure followed by `+` (`1.2GB+`) is a minimum: the system does not tell the memory of every process of the job, as of one started with `sudo`, or of `top` on macOS; with none told, or with less than what would show as more than 0.0, it shows `?`. `status --json` gives the fact apart, in `usedComplete`. A command stays in what is reserved until its place is freed, while it is being stopped too. A command that runs beside the queue is not counted as running, nor in what is reserved. Each line is a command with the project it runs in and the session that asked for it, by its pid.

One design for every command: at a terminal the output has colour, only where it means something (green running, yellow a warning, dim what is secondary), and fits the width of the window: a line is never wider than the window and a long name or command is shortened with `…`. Through a pipe, as an agent reads it, the same facts come as plain text: one header line in lowercase words, one row per line, cells separated by a tab, the folder in full (`~` for the home) and no padding. What an agent reads on stderr (a waiting job, a refusal) uses the same units, `4.0GB` and `30min`. `NO_COLOR` turns the colour off, `--json` prints the same data for a program.

### Understand a command

    $ menisk explain -- pnpm type-check
    pnpm type-check goes to the large jobs and needs about 4.0 GB.

      class   type-check
      why     a type-check loads a whole program in memory
      folder  the top of the repository
      memory  about 4.0 GB, from its rule: not measured enough yet
      lane    large jobs
      limit   30 min
      pass    not kept

    Only the general rules apply: there is no rule in ~/.menisk/rules.json.

Nothing is run. If the estimate looks wrong, write a rule (next section).

### Look back

    $ menisk history
    Last 24 hours: 18 commands ran.

      Wait    half waited 0s or less, 9 in 10 waited 0s or less
      Memory  no run was seen above the estimate

    By lane
      LANE        RUNS  PASSES  WAIT  SLOW WAIT     RAN  ESTIMATE    PEAK  UNDER  SAVED
      small          8       -    0s         0s     12s    0.4 GB  0.4 GB      -      -
      large         10       -    0s         0s  1m 30s    4.0 GB  4.0 GB      -      -

    By class
    …

`--days` goes up to 7. The Memory line tells you whether a run was seen above its estimate: a run whose memory was not all told counts by what was seen. The times are awake time: the sleep of the machine is not in them. A row written by an older version, or on a machine that cannot read its awake time, is in the times with its calendar time, and a note under the report says how many such rows there are (`older` in `menisk history --json`). Every unrounded figure, and the largest peaks, are in `menisk history --json`.

What the queue keeps of a command, and shows (`menisk status`, `menisk history`), hides what looks like a secret. The line is read argument by argument and no quote is read: a secret ends with its argument.

- A name that says a secret and gives hides everything after it, to the end of its argument, whatever that holds. A name says a secret, in any case, when it holds `token`, `secret`, `password`, `passwd`, `passphrase`, `pwd`, `credential`, `auth` (but not `author`), `api key`, `private key` or `access key` (written together or with `-`, `_` or `.`), or `pass` as its last part (`--pass`, `DB_PASS`, `dbPass`, `dbPASS`, not `pass.word` or `pass-on-no-patterns`).
- It gives by a mark, after any brackets, quotes, backslashes and blanks: a run of `= : + > ! ? |` that holds `=` (`=`, `+=`, `:=`, `==`, `=>`), a `>` with no blank before it (`<password>...`), or a colon (`Authorization: ...`, `"password": ...`). A colon that touches what stands on both sides of it, after a name not written as a header, is none (`auth:test`, `HEAD:src/Token.ts`). An option needs no mark (`--token ...`).
- When nothing but brackets, quotes and blanks is left after the name of an option, or after a mark, the next argument is hidden whole (`--token ...`, `--token= ...`, `-H "Authorization: " ...`). If that argument reads as an option that says a secret, the one after it is hidden too. An empty argument, one that starts with `--` and a letter and a word of a wrapper (`:::`, `{}`, `;`, `+`) are never the value, nor is what follows an empty variable given by `env` (`env TOKEN= npx tsc`).
- A variable whose name says nothing is hidden too when it is all capitals or given to a command by an `env` Menisk can read. The argument by which `env` gives it is hidden after its first `=`; elsewhere (`sh -c 'CI=1 npx tsc'`, `-DFOO=...`) its value ends at the first blank.
- In an address, the user and password (`https://user:password@host`, in any case, up to the last `@` before the host), inside one argument.

The price: what follows a secret in the same argument is not readable. `sh -c "API_TOKEN=... npx tsc"` is shown as `sh -c API_TOKEN=#...`, `git commit -m "fix(auth): the login"` and `git commit -m "auth: ..."` lose their message, and an option whose name says a secret and that takes no value hides the next word (`docker run -eGITHUB_TOKEN img`, `env -uGITHUB_TOKEN npx tsc`). The commands are still told apart, by the digits. To keep a line readable, write `API_TOKEN=... menisk run -- npx tsc` or `env API_TOKEN=... npx tsc`.

Each value is replaced by `#` and 12 hexadecimal digits, which tell equal values apart and give nothing back. The digits are an HMAC-SHA-256 keyed by `~/.menisk/digest.key`, a file of 32 random bytes that `menisk run` makes the first time a line holds such a value (mode 0600, in a folder of mode 0700). A file of any other length, or one that cannot be read (a link that leads nowhere or round included), is an error that says what to do, not a key to replace: `menisk run` and `menisk explain` stop on it, and the hook judges a command with a hidden value without its history, and says so. The hook and `explain` never make the key: without one, a fixed word stands for every value. Where the key cannot be made, `menisk run` runs the command [beside the queue](#when-the-queue-cannot-be-used). Copying `queue.db` alone shows which values are equal and nothing that can be guessed from it.

Runs written before this version, or by an older one that still works on the same file, stay in `queue.db` as they were written, secrets in clear included, and some stay for ever. To be rid of them, delete the file while no `menisk run` waits or runs: the history starts over.

What stays in clear:

- a bare argument (`mysql ...`) and a short option (`-p ...`);
- a name that says nothing: `build=...`, `--user u:p`, `-passin pass:...`, `AccountKey=...`, `sig=...`, `--jwt`, `--key`, `Cookie: session=...`, `X-Amz-Signature=...`;
- pass before the end of a name or written into a longer word: `db_pass_prod=...`, `user_pass2=...`, `mypass=...`, `sshpass=...`;
- a name outside ASCII (`--clé`);
- a default behind a name (`token || ...`, `token ?? ...`), and a value after an equals sign that is an argument of its own (`--token = ...`);
- a name or an address written with percent encoding (`token%3D...`, `https%3A%2F%2F...`), and an address with no scheme (`user:password@host`);
- a name that is not an option and its value as two words or two arguments (`npm config set _authToken ...`, `echo password ...`, `gh secret set TOKEN --body ...`), or as two fields (`name` and `value`);
- a name and its value with a comma or a bracket between them (`h.set('Authorization', ...)`, `setToken('...')`);
- an index that holds something (`TOKEN[0]=...`), and a tag with attributes (`<password type="a">...`);
- a name that is not all in capitals, with a colon and no space (`x-api-key:...`, `authToken:...`);
- after an option, a value that starts with two dashes and a letter (`--token --...`);
- the rest, after a blank, of a variable whose name says nothing (`-e "CONN=a b"`);
- a here-string after a name that is no option (`gh secret set API_TOKEN <<< ...`);
- a header without the quotes its shell needs, past its first word (`-H Authorization: Bearer ...`);
- what a program reads after its own list mark (`parallel t --token ::: ...`);
- a variable given by an env written inside the text of a shell, when its name says nothing and is not in capitals (`sh -c "env conn=... tsc"`);
- an address whose password holds a slash, a question mark, a hash, a quote or a blank, or whose slashes are escaped (`u:a/b@h`, `u:a?b@h`, `u:a#b@h`, `u:a'b@h`, `u:a b@h`, `https:\/\/u:p@h`).

What a command prints is its own, and is not hidden, nor is what `nice` says of a script whose interpreter it cannot run: it names the script, with its path.

To keep a secret out of the history, give it to the command in a variable or an option whose name says what it is.

### Follow your tokens

    $ menisk tokens
    $0.22 at API prices in the last 7 days.

      Calls       6, reading 55k tokens each
      Split       cache read 29%, cache write 27%, output 44%, input 0%
      Paid again  $0.00: $0.00 after an expired cache, $0.00 after a changed context

    By session
    …

`--by` splits the total by `session`, `agent`, `type` or `model`. `--top` limits the lines. `Paid again` is context the cache had held already: `after an expired cache` when the pause was longer than its life, `after a changed context` otherwise, another model or fast mode turned on or off included. The figures are API prices, not your bill: on a subscription, they measure consumption. A model that has no price yet takes the price of the newest of its family: its amounts are marked `~` and a line names it. A model with no known price is named by a line too, and left out of the amounts: an amount of its calls alone reads `-`.

On seven days or more, it also says which types of agent, and whether your main conversations, would have cost less with a cache that lives one hour instead of 5 minutes:

    Advice
      1h cache  builder would have cost $52.40 less (17%) at API prices in the last 7 days, with
                cacheTtl: 1h under experimental in the file of its definition.
      1h cache  main session would have cost $14.20 less (15%) at API prices in the last 7 days, with
                "promptCacheTtl": "1h" in the settings of Claude Code.

    A built-in type has no file: a definition of its name replaces its prompt
    (https://code.claude.com/docs/en/sub-agents). A setting, a variable or usage credits may win over
    one already there.

- **The rule.** The calls of these days are priced again: what was paid again after a pause of an hour at most is read from the cache, and every other write is paid at the price of an hour, which is higher. A type is named when it would have cost at least $1 and a tenth less, unless the last cache it wrote is one of an hour already. It tells of the days that passed: the next ones may have fewer pauses, and what the change does to the work is not counted.
- **An agent** takes `cacheTtl: 1h` inside the `experimental` map of its [definition](https://code.claude.com/docs/en/sub-agents#supported-frontmatter-fields), from Claude Code 2.1.248. It is read from the file of an agent only: `--agents` ignores it.
- **Main conversations** take `"promptCacheTtl": "1h"` in the [settings](https://code.claude.com/docs/en/settings-reference#promptcachettl), from 2.1.242. On a subscription, within its limits, they have the hour already. With it comes [idle compaction](https://code.claude.com/docs/en/settings-reference#idlecompaction): a conversation above 200,000 tokens that is left for about an hour is compacted, unless `idleCompaction` is `false`.
- **The advice stays though the setting is there** until the type writes its next cache, since it is judged on the last one. After that, something wins over the setting. For an agent these are, in this order, `FORCE_PROMPT_CACHING_5M`, `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL` and `subagentPromptCacheTtl`, and Claude Code ignores the `1h` of a definition while a subscription draws on usage credits. For main conversations, `FORCE_PROMPT_CACHING_5M`, then `CLAUDE_CODE_PROMPT_CACHE_TTL` ([order](https://code.claude.com/docs/en/prompt-caching#choose-the-ttl-yourself)).
- **It can be wrong** when one type is defined in two projects, since their calls are counted together: the project that has the setting can hide the advice from the other, or be given it. Or when a pause was not the cause: tools or an effort level changed during it, and a longer cache would have been written again too. And when a conversation began before these days, the saving is overstated by what an hour adds to the price of the whole context that was written before them and read again in them.
- **Fewer than seven days** (`--days 1`) get no advice, and a line says so, since these limits were chosen on seven. With `--json` it is the list `oneHourCache` (`type`, `kind`: `session` or `subagent`, `paid`, `saving`, `estimated`), empty when there is nothing to advise and left out when the days are too few.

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

A rule reads the command behind its wrappers (`env`, `timeout`, `nice`, `xargs`, `find -exec` and the like): `^npx tsc` applies to `timeout 60 npx tsc`. One of your rules that matches the line as written and not the command behind it, such as `^env FORCE=1 npx tsc` or `^timeout \d+ bun`, speaks of the wrapper and comes before the others, unless the rule of the command refuses more: neither lifts a refusal of the other. A rule that speaks of a wrapper is read from the start of the line: `^timeout 60 npx` does not see `env A=1 timeout 60 npx`. What the command behind needed may raise its cost, never lower it. General rules read only the command behind. In a shell line, `exec`, `command` and `time` (written so, not `/usr/bin/time`) are words of the shell: no rule reads them, and after `command cd` the folder is unknown, as bash moves there and zsh does not.

Two lines that pipe into `xargs npx eslint`, one with one file and one with a whole repository, are one command to Menisk, with one history.

Then `menisk explain -- pnpm e2e` answers `class e2e`, `estimate 6.0 GB` and `limit 45 min`.

| Field           | Meaning                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------- |
| `class`         | Its name, shown by `explain` and `status`. Not `other`: that is a command no rule describes.  |
| `why`           | The reason, shown by `explain` and when the command is refused.                               |
| `match`         | A regular expression on the command line.                                                     |
| `cost`          | GB the command needs, until it has been measured enough. A positive, finite number.           |
| `timeout`       | Minutes of run time while the machine is awake (its sleep is not counted), up to 1440 (24 hours). At the limit, the command is stopped. |
| `cached`        | Whether it is a check whose pass is kept for a day.                                           |
| `onlyFiles`     | Optional. Applies only when the targets are all files, at least one matching this expression. |
| `repositoryHas` | Optional. Applies only in a repository whose top folder holds this path.                      |
| `folder`        | Optional. Applies only inside a repository, in a folder matching this expression. The folder is relative to the top of the repository, with a trailing slash, and empty at the top: `^(apps/web/.*)?$` matches the top and everything under `apps/web`; `^(apps/web/)?$` matches the top and `apps/web` only, not its subfolders. Any repository the command runs in is meant: pair it with `repositoryHas` to name one. |
| `refused`       | Optional. `unless-allowed` (`--allow-refused` runs it) or `always`.                           |

A rule file that is wrong stops every job with a message that names the rule.

<details>
<summary>Details: skipping a check that already passed</summary>

A check that your own rule marks `cached` is not run again on the same files for a day, when the command is direct. A pass counts only in the worktree that ran the check, since what is installed may differ in another one. A worktree removed and made again at the same path counts as the same one. The key is what git holds: the files it ignores (installed packages, generated files, `.env`), the variables, the versions of the tools and what lies outside of the repository are not compared. Say `cached` only of a check whose pass you trust on these terms. `--fresh` runs it anyway. A pass is kept for the line as written, wrappers included, so `env CI=1 pnpm e2e` never takes the pass of `pnpm e2e`. A variable set outside of the line (`CI=1 menisk run -- pnpm e2e`) is not part of it. A pass is checked against the files again just before it is answered: files edited while a run waited for the same check are not answered with its pass.

No general rule does this: Menisk cannot know what else your check reads (generated files, installed packages, tool versions).

</details>

## Updating and removing

    $ menisk update
    Updating menisk from <yours> to <latest>.
    …

`menisk update` asks which release is the latest. When yours is it, it says so and downloads nothing. Otherwise it
fetches `install.sh` of that release over https and runs it with `/bin/sh`, which is what the install line does: the
download, the sha256 check, the placement in `~/.local/bin` and `menisk install` are done by that script and by
nothing else, so an update has the guarantees of the first install. A file that does not start with `#!/bin/sh` and
end with the last line of the installer is not run. When the installer fails (a download, a checksum), the installed
program is untouched; when the release cannot be reached or read, nothing runs. In both cases the exit code is 2, as for a
program the installer did not place.
`menisk update` only updates the program that the installer placed, `~/.local/bin/menisk` (a link to it counts): any
other copy, such as one a package manager put elsewhere, is refused with one line, and is updated the way it was
installed. Running the install line again does the same, also when `menisk` is not working any more. Behind a
proxy that intercepts TLS, `menisk update` may not trust its certificate (the program carries its own list of
authorities, not the one of your system): the install line, which uses `curl` and your system, is the fallback.

`menisk status` tells a person when a newer version is out, in one last line:

    menisk <latest> is out (you have <yours>): menisk update

That is for the person at a terminal, who decides to update. When `status` runs through a pipe, as an agent runs it,
it prints no such line and asks nothing, so that an agent never reads "menisk update" as something to do.
`menisk status --json` never asks either: its `newerVersion` is the version remembered from an earlier day, or `null`.
Only `status` does this: never the hook, never `menisk run`. At most once a day, at a terminal, it asks GitHub for the
latest version, and remembers the answer and the time in `~/.menisk/queue.db` (the table `update_check`; two
`status` at the same moment ask once; with no queue there is no check at all, because a check that cannot be remembered would ask at every `status`: nothing is asked or made), so the other times it tells what it remembers and asks nothing. The question
waits 1.5 seconds at most. When it fails (no network, no answer), `status` says nothing and the question is asked
again the next day, not at the next `status`. Versions are compared as [semver](https://semver.org).

What is sent: one `HEAD` request to `https://github.com/MaximeCornaton/menisk/releases/latest`, which answers with a
redirect to the page of the latest tag; the program reads that address and follows nothing. It sends the standard
headers of its runtime (`Host`, `Accept`, `Accept-Encoding`, `Connection` and a `User-Agent` of the form `Bun/<version>`)
and nothing else: no identifier, no token, no cookie, no version of Menisk, no information about your machine. GitHub
sees your IP address, as for any request to it. It uses no API and no account. What comes back is never printed: a
version it does not read is only refused.

To turn the notice off, set `MENISK_NO_UPDATE_CHECK` to anything (`export MENISK_NO_UPDATE_CHECK=1` in your shell
profile): `status` then never asks and never tells. It is an environment variable and not a line of `rules.json` because that file
holds what a command is, and a mistake in it stops every job; a notice must not be able to do that. `menisk update`
does not read it: you asked for it.

`MENISK_BASE_URL` (an `https://` or `file://` address; `http` is refused) points both `menisk update` and the notice at
another folder, for tests: the files of a release and a `VERSION` file with its number.

To remove Menisk, run:

    $ menisk uninstall

It takes back exactly that hook, after saving a copy of the settings. A settings file that `menisk install` had to
create stays, holding `{}`: Menisk keeps no note that it made it, and removes no file of yours on a guess. The hook of Copilot CLI is in a file that only Menisk writes instead, `~/.copilot/hooks/menisk.json`, which is deleted once it holds nothing else: no copy is kept of it, and an empty `hooks/` folder is removed too. It tells you how to delete the copies it kept (it lists them, with the `rm` line). It deletes no program and no data by itself, so it tells you to delete the rest:

    $ rm ~/.local/bin/menisk
    $ rm -r ~/.menisk

## What happens to a command when its wrapper dies

A command that an agent runs through `menisk run` with no controlling terminal runs in a job container: the
processes it starts stay together, whatever their process group, and end together. If its `menisk run` is killed,
even with `kill -9`, the command and what it started (its children, and their children, including one that called
`setsid`, while its parent still lives at the stop, like a browser started by a test runner) are stopped within seconds and the place
is freed. A daemon that left the session of its job (a double fork with `setsid`), once its parent ended, is not part of the job: it is left alone, and
holds no place.
The same holds for a command at a terminal. A command that ends and leaves a child behind leaves it there: the
terminal gave Ctrl-C to its group already. A stop gives the signal it received to the command, then TERM once to everything the job
holds, and forces what is left after 10 seconds, with what it started meanwhile: a process that cannot be signalled holds the stop for those 10 seconds and one more. `menisk run` then says `something
of it is still there after the stop: its place is held until that ends, or 30 s after the KILL`, and ends with the same
exit code as usual.

| How the command is run                                                                               | Container                                                                          |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Claude Code, Bash tool; Codex, shell tool without a terminal; any agent with no controlling terminal | yes                                                                                |
| Codex, unified exec (the command has a pseudo terminal)                                              | no: it keeps the way of v0.2.0, the terminal gives it its signals                  |
| A person's terminal                                                                                  | no: Ctrl-C, Ctrl-Z and the input reach the command through the terminal, as before |
| A job started inside a job                                                                           | no: it belongs to its parent's                                                     |
| No guard can be started                                                                              | no: one line says so, and the command runs as before                               |

- If the wrapper and its guard are both gone (`pkill -9 menisk`), the command keeps its place while it lives. From
  its time limit plus 30 seconds, the next `menisk run` (every run sweeps on arrival), or `menisk status`, stops what is left
  of the job (its session, and the processes below it, each checked by pid and start): TERM first, then KILL at a later sweep 10 seconds on, so no command waits for it. The place is given back once
  nothing of the job is left, a child in a session of its own included, or 30 seconds after the KILL.
- At a terminal there is no guard: a command whose `menisk run` is gone is asked to end at its time limit by one
  `menisk run` or `menisk status`, and forced by a later one, 10 seconds on at the earliest. One lone `menisk status`
  starts its end and does not finish it, and what the command starts in a session of its own in between may be missed.
- A guard that no longer runs (stopped with SIGSTOP) is taken for gone 40 seconds after the time limit of its job, or
  after a stop was asked, whichever comes first: the sweeps then end the job.
- A `menisk run` stopped with SIGSTOP still lives, so it keeps its place until it runs again or is killed.
- A setuid program (one that runs as another user) started in a session of its own, or at a terminal, is lost to
  Menisk once its parent has ended.
- On a Linux whose `/proc` hides the processes of others, a command of a job that runs as another user (`sudo`) is, with
  `hidepid=1`, a member of its job whose memory is not told. It is not seen at a terminal, nor in a session of its
  own, even while its parent lives: `/proc` does not tell its parent. One that has ended and that nobody reaps stays
  a member until it is reaped: a stop finds it still there, and holds the place until 30 seconds after the KILL.
  With `hidepid=2` or `ptraceable` it is not listed at all, so it is neither counted nor waited for. A process that
  is not seen, in any of these cases, leaves the sum of its run looking complete: passes of such a run can lower the
  price of the command.
- A `menisk run` that is killed while it stops its job (a time limit, a runaway, a signal) leaves what the stop found
  in the queue: the next sweeps go on with it at once, without waiting for the time limit, at a terminal too.
- If Menisk cannot make a container, it says so in one line and runs the command as before.

## When the queue cannot be used

When the queue, its folder or the key cannot be used (a folder that cannot be written, as in the sandbox of an agent, or a damaged database), `menisk run` runs one command at a time beside the queue, on macOS and on Linux. The others wait, say so once, and keep asking the queue, so they go back into it once it is put right. A command run beside the queue gets the same worker limits, memory watch, time limit and container as any other. A job started inside a job that runs starts at once.

The queue is told nothing about a command that started beside it: it stays beside until it ends. It takes its own waiting row out, so that it holds back no job.

Some commands start at once, beside the queue, with no place to wait for: on a system that cannot be read, or where the home folder cannot be locked (no `HOME` folder there, or one that cannot be opened). On Linux a home on NFS is expected to be one of them, as `flock(2)` asks there for a file open for writing, which a folder cannot be; this was not tried. Two `HOME`s are two queues, and two places beside them.

On a disk with no room left, a waiting command keeps waiting until the queue has something to write for it, its turn first of all, and then takes the place beside the queue.

What this does not do:

- Jobs that already run when the queue is lost keep running. Lost for all, at most they and one more run together. Lost for one session only, as in a sandbox that cannot write it, the others go on using the queue, and the command beside it runs on top of what the queue starts.
- A queue put right while a command runs beside it does not count that command until it ends, at most its time limit: jobs may start on top of it, `status` does not show it, and the same check does not wait for its result. Its pass, its memory and its history are not kept.
- A queue deleted and made anew does not count the jobs that were running either.
- Beside the queue there is no order, no priority and no small lane, so a wait has no bound but the time limits of the commands before it.
- Commands that need each other (`menisk run -- a | menisk run -- b`) stand still there, one running and the other waiting, until the limit of the first.
- A `menisk run` that is suspended keeps the place past the limit of its command, until it goes on or ends.
- A command that hides its parent (`env -i`, `env -u`, `sudo`, another process namespace, a sandbox) from a `menisk run` inside it waits, on a lost queue, for its own parent, until the limit of that parent.
- With a terminal there is no container: a command that outlives its killed `menisk run` no longer holds the place, so the next one starts. Without a terminal, the next one may start while the guard is still ending it.
- What the stop of a command beside the queue could not end holds the place only until its `menisk run` ends: no sweep knows of it.
- If a `menisk run` and its guard are both killed, nothing knows of a command beside the queue.
- An older version of Menisk knows nothing of the place, and one started inside a command of this version does not see that it is inside it.

## Limits

> [!WARNING]
> The hook only reminds an agent. It does not see a heavy command behind `bash -c`, a script, a variable or a wrapper it does not know (`sudo`, `setsid`). Memory pressure still holds the queue back then. It is there for habit, not against a wish to go around it.

- Menisk is young and tried on few machines. Every release is built and run once on macOS arm64, macOS Intel, Linux x64 and Linux arm64, but the memory figures were tuned on one Mac.
- The queue is per machine and per user. Two containers that share one `~/.menisk` take each other's jobs for ended.
- A job started inside a job uses the place of its parent, and one left in the background outlives it.
- On macOS, with the clock set back, a job left in the queue from before a restart of the machine can be read as one of since it: macOS tells when it started by the clock. Processes that have been given its session number since, and whose own leader has ended, are then taken for its own, and can be stopped when the abandoned job is swept.
- A command that now needs less keeps its old price until 10 newer runs are in, 3 of which passed and were told in full. One that since then only fails, or is not told in full, keeps it for as long as it does. `--cost` sets the price at once.
- Not supported: Windows, and Musl Linux (Alpine).
- On a Linux without cgroup v2, the limits of a container cannot be known. `menisk run` starts the command at once beside the queue, with no memory guard, says both, and the hook lets everything pass.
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

## Questions

**Does it slow my agent down?**
The hook takes about 15 ms for most commands and 40 ms for one that holds a direct command. A small command goes straight through. A heavy one is first refused and sent again behind `menisk run`: it then waits only when the machine has no room for it.

**What if Menisk guesses wrong?**
Run `menisk explain -- <command>` to see what it thinks, and `menisk history` to see whether runs were seen above their estimates. Then write a rule with the right `cost` and `timeout`.

**Does it send anything over the network?**
Only to update. `menisk update` downloads a release, and `menisk status` asks GitHub which version is the latest, at most once a day and only at a terminal: one request with no identifier (see [Updating](#updating-and-removing)). `MENISK_NO_UPDATE_CHECK` turns it off. The hook and `menisk run` never touch the network.

**Does it work in VS Code?**
Yes with Claude Code: the extension reads the same settings files as the terminal, so the hook applies there too.

**Where is my data?**
In `~/.menisk/`. Delete it to start from nothing: with it goes `digest.key`, and the hidden values of the old history are no longer comparable with the new.

**How do I report a problem or suggest an idea?**
In an issue on GitHub: your system, `menisk --version`, the command, what you expected and what happened. `menisk status` and `menisk explain` often show the cause. A security problem is reported privately, with Report a vulnerability in the Security tab of the repository (see [SECURITY.md](../SECURITY.md)), never in a public issue. Code from outside is not accepted for now (see [CONTRIBUTING.md](../CONTRIBUTING.md)). How Menisk is built is in the [architecture](architecture.md). The short version of this page is in the [README](../README.md).
