# Changelog

Each version has its section; the release of a tag takes its notes from here.

## Unreleased

- On a Mac, when memory is short, `menisk status` can now name a process of macOS or of another user that holds it, such as `fseventsd`, which was left out before. Of a process of macOS it says that only an administrator can stop it, and `status --json` has `system` in `holder`. `status` then takes about two seconds more.

## v0.20.0

- There is one queue. Small and large jobs no longer have a lane each: every job takes its turn in the same order and books its memory from the same budget. A small job still starts while a large one waits, if it fits, but it no longer has room set apart: when the queue is full, or a large job is owed its room, it waits too.
- In `balanced`, the jobs may book 85% of the memory of the machine, and in `full` all of it. As many may run at once as the machine has cores, and never fewer than two.
- The first job that does not fit is passed by those behind it that do, for ten minutes at most. Then it is owed its room: from then on only jobs that leave it that room pass it. A priority job that does not fit is owed its room at once.
- While the system says memory is short, no more than five eighths of the memory of the machine may be booked at once, where large jobs ran one at a time. When it is out, a job starts only when none runs.
- A session has one turn date, not one for small jobs and one for large ones: a session that has just run a light command goes behind the others for its next heavy one too.
- `menisk status` shows one section, `Queue`, and a wait line says a place in the queue, as `waiting, place 1 of 3`. `menisk history` no longer has a table by lane, and `menisk explain` no longer names one.
- For scripts: `status --json` no longer has `lanes` or a job's `lane`. It has `running`, `waiting` and `room`, the memory in GB that may be booked now, and `capacity` is `memory`, `jobs`, `queueFrom` and `workers`. `history --json` no longer has `lanes`: `total` and `classes` stay.
- `menisk run --cost` holds until a run shows more. When the newest runs of the same command in the same place used more than the `--cost`, the highest of its last runs is booked instead, and `menisk run` says so in one line; after one newer run that passes and needs no more, the `--cost` holds again. A `--cost` above what was measured always holds. A heavy command announced as light so books what it uses, and may wait longer.
- The history now records the processor time of each command that Menisk did not stop, at least: what its processes left running, or nobody waited for, is not counted. Nothing shows it and nothing decides by it yet.

Fixed:

- A waiting job that was stopped (Ctrl-Z) or stuck while it was first held every other one for ever. A turn that nobody takes for ten seconds while nothing runs is now lost, and the next job that asks starts.

## v0.19.6

- A `git status` that never answers no longer holds the place of a job, and with it the whole lane: Menisk stops it after 30 seconds and runs the command, keeping no pass. It met one with git's own watcher of files (`core.fsmonitor`), which Menisk no longer uses, whatever the settings of the repository say: the files are read by git itself.
- A git that answers nothing when Menisk asks which repository a folder is in no longer keeps the command from starting: the folder is read as outside of a repository.

## v0.19.5

- A `menisk run` that the system fails to name for a moment can no longer start its command without the mark that a `menisk run` inside it reads: with a queue that cannot be used, that one could wait for the place of its own parent until a time limit. Where the system never names a run, its command starts even though `digest.key` cannot be used.
- Where the system does not tell of the process that would hold a command's container, the line that says there is none no longer says that this program was probably replaced. It says that the process ended at once, or that the system does not tell of it.
- `menisk uninstall` no longer ends on an error when a folder beside a hook file of its own is named like one of its copies: the folder stays.
- The guide warns against allowing any program that runs code behind `menisk run --`, as `Bash(menisk run -- python *)`. In auto mode Claude Code sets `Bash(python *)` aside, and does not say that it does the same behind Menisk.

## v0.19.4

- On a Linux that does not tell its boot (`/proc/sys/kernel/random/boot_id` refused, missing or empty, as a sandbox may leave it), or does not show `menisk run` its own process, `menisk run` no longer ends on an error without running the command: it says what is missing and starts the command at once beside the queue. Commands take no turns there, and on a Linux that does not tell its boot they get no container without a terminal.
- The site states beside the install when Menisk helps and what it does not see, in the words of the README, and no longer says that each heavy command goes through the queue: only those the hook sees do. The README now says that what is behind a script of your own is not seen.
- On the home page, the share of memory that the big commands take now says beside it what it was measured on, instead of at the foot of the page.
- Of a command it knows nothing of, such as `ls`, `menisk explain` now says only the sentence that answers, which ends "would queue it.": no class, no memory and no lane guessed for a command that is not queued. With rules of your own it also says the folder it judged the command in, and which folders it read permission rules from.
- `menisk status` says of the program that holds the memory: "Menisk does not stop it: only whoever started it should."
- A variable typed after `menisk run --` (`CI=1 npm test`) is answered by what to do, put it before `menisk` or after `env`, instead of `CI=#unkeyed is not found`.

## v0.19.3

- On Linux, a sandbox or a container with its own process numbers and its own `/proc`, sharing `~/.menisk`, no longer takes the jobs outside it for ended and removes them from the queue, after which a second large job could start on top. Each side now counts and shows its own waiting and running jobs only, so a job in the sandbox still starts without waiting for those outside. While two versions share the queue, an older one still removes what it cannot see, and what it queued is still removed by a side that cannot see it.
- Menisk is built with Bun 1.4.3: the program is about 9 MB larger, and starts as fast. A project that sets `BUN_BYTECODE_ORDER_OUT` or `BUN_BYTECODE_DIGEST_OUT`, which that Bun answers by writing over the file they name, does not change what Menisk does.

## v0.19.2

- In the macOS sandbox that a coding agent may run its commands in, `menisk run` no longer waits for ever without starting the command: it says what the system refuses to tell it, and runs the commands one at a time beside the queue. The queue does not count them.
- In such a sandbox a command that runs away is not stopped, since that is judged by the memory pressure, which is refused there. `menisk run` says that the run is not guarded.

## v0.19.1

- `menisk hook` and `menisk run` start sooner: the program is now compiled ahead, and each takes about a fifth less processor time (on a Mac with an Apple chip). The program is about 3 MB larger.

## v0.19.0

Commands of npm and yarn workspaces are queued, and the limit on the workers of jest goes to jest alone.

- `npm -w app test`, `npm --workspace app run lint` and `yarn workspace app test` are now told to queue, as `npm test` and `npm run lint` are.
- So are jest, tsc, eslint and the other heavy JavaScript programs Menisk knows, run through `node` from the `bin` folder of their package or from `node_modules/.bin`, as `node node_modules/jest/bin/jest.js`.
- A command that only names a folder `jest`, such as `eslint packages/jest` or `tsc -p packages/jest`, is no longer given `--maxWorkers`, which made some of them fail.
- jest now gets the limit on its workers when it is started by `bunx`, `npx --yes`, `pnpm dlx`, `npm exec`, `yarn dlx`, or `node` on its `jest.js`, unless node watches or waits for a debugger. Started by its path behind a program that Menisk does not read, as in `npx ts-node node_modules/.bin/jest`, it no longer gets it.
- A script named `ci`, `add` or `update` is no longer taken for an install when an option stands before `run`, as in `npm --silent run ci`.
- Nor is `pnpm --filter=app migrate up`: the `up` after the name of a script is its argument.

`menisk history` no longer shows figures that look better than what was seen, and says what was run and what it cost in waiting.

- Two totals stand one above the other: the run time of all the commands, and all their waits. `menisk history --days 7` gives those of the week. `--json` has them as `ran.total` and `waited.total`.
- The Memory line gives the largest peak among the measured runs.
- The share of runs above their estimate is now taken from the measured runs alone. Ten runs, two measured and both above, read 100%, no longer 20%.
- With none of the measured runs above their estimate, the column `UNDER` now reads 0%. It keeps `-` for no measured run.
- The Memory line says how many runs are left out of that share, and how many of those ran away. With no run to count, it reads `no run counted`, no longer `no run was measured`.
- `history --json` gains `measured`, the number of runs the share is taken from, and `ranAway`.
- What passes saved is now called machine time, on the line and in the legend of the column `SAVED`. It is not the time you saved.
- The legend under the tables explains only the columns that the window shows.
- When only passes happened, the line on waits is gone: it said "half waited 0s".
- `menisk tokens` no longer reads `0%` for every part of a total that has no price: it reads `-`.

A wrong `rules.json` is to be seen with `menisk status`.

- `menisk status` now says that no agent is told to queue while the file is wrong, not only that no new job can start.
- The hook now writes one line for every shell command, `ls` included, which most agents do not show. It no longer gives its path and its fault: `menisk status` does. Commands still run as they are.

One line of `menisk run` is worded as its other durations are.

- A command not started because the queue stayed busy is now said as `for 1min`, no longer `for a minute`.

A narrow window breaks no line before a mark.

- A line no longer begins with the comma, the full stop or the bracket that follows a number, a path or a word, unless what is written there without a space is wider than a line.

The user guide says what a Linux without cgroup v2 does not give.

- On such a Linux a command gets no limit on its workers and no memory guard. The guide promised the same worker limits to every command run beside the queue.

## v0.18.1

Several things that a project sets for itself no longer reach Menisk, and a clock that is wrong for a moment no longer empties its history.

- A project that sets `BUN_OPTIONS`, `BUN_BE_BUN`, `BUN_FEATURE_FLAG_NO_ORPHANS`, `BUN_INSPECT` or `BUN_INSPECT_CONNECT_TO` no longer changes how Menisk itself runs.
- A project that sets `NODE_TLS_REJECT_UNAUTHORIZED=0` no longer turns off the check of the certificate when `menisk update`, or `menisk status`, asks for a release.
- A project that sets `BUN_CONFIG_VERBOSE_FETCH` no longer has `menisk update`, or `menisk status`, print what it asks for a release and the headers of the answer.
- `menisk explain` given a whole shell line in one argument, such as `menisk explain -- 'cd web && npx tsc'`, now reads it as the hook does and says the same: it no longer takes the line for the name of a program.
- `menisk explain` names a command as the hook does, without the variables set before it: `npm test` for `CI=1 npm test`.
- What `menisk explain` says of a `menisk run` command that may go around a deny or ask rule of yours is reworded.
- A clock that is wrong for a moment no longer empties `menisk history`, nor leaves a pass that answers for longer than a day.

## v0.18.0

The hook finds more of the heavy commands of a line.

- A command that `$( )` runs inside `x=${y:-$(tsc)}` or inside a list of values, such as `x=($(tsc))`, is now told to queue.
- So is a command that stood behind a `${ }` with a quoted `}`, or on a line after a `<<` of `$(( ))`: neither was read.
- The home page no longer lets the cube of a heavy command cover the command typed in the window of an agent, on a phone most of all.
- The guide says [what was measured](docs/usage.md#when-it-helps-and-when-it-does-not) with five agents on a Mac with 7 GB, against no queue and against 2 commands at once.

## v0.17.0

`menisk tokens` goes on when a transcript cannot be read, and its first run is shorter. An agent opened from a program that a job left behind is told to queue again.

- `menisk tokens` writes its index in batches, no longer one transcript at a time: its first run over many transcripts is shorter.
- A transcript or a folder that cannot be read no longer stops `menisk tokens`: it is passed over, a warning names it (`unread` in `tokens --json`), and the rest is counted.
- A count of tokens that is no whole number counts as 0 in `menisk tokens`, no longer ending it.
- `npx jest@29`, with a version, is held to the workers of the machine as `npx jest` is.
- A system that is neither Linux nor macOS is refused in one sentence, no longer taken for macOS.
- An agent opened from a program that outlived a job of Menisk, such as a terminal server or an editor that the job had started, is told to queue its heavy commands again: it was never told to.
- `menisk explain` says what the hook does in two cases where it did not: a command already written behind your `caller`, and one asked from inside a job of Menisk, of which the agent is told nothing.
- The home page shows what the program says as it says it: the line a waiting agent reads, the queue of `menisk status`, and the names it gives the agents: in full at the top of the page, short under the hood.

## v0.16.0

The hook hears the tests, builds and checks of other languages, and your deny and ask rules hold behind the queue without a second form of each. `menisk status` names a program outside the queue that holds more than all the queue's jobs together.

- Under a memory shortage, `menisk status` says which program outside the queue holds more than all the queue's jobs together: its name, its processes, the pid of the largest and their memory, printed, live and in `status --json` (`holder`). It stops nothing.
- On a Mac, the notice of the programs that ended and still hold memory no longer names an iOS app run on the Mac: an application is told by a `.app` that has a `Contents` folder. When one of them has none, the notice names no application to quit.
- `menisk status` no longer waits its full two seconds for programs on their way out that are gone sooner.
- Your deny and ask rules hold behind the queue, with Claude Code and Codex, without a second form. A command that shares all the words of one of your rules is left out of the queue: the hook does not tell the agent to queue it, and it refuses the queued form of it, saying to write it without `menisk run`. So some commands no rule is about stay out of the queue too: `menisk explain` names the rule. A queued command still goes around the rules Menisk does not read: those of Gemini CLI and GitHub Copilot CLI among them, and those that Claude Code applies from `Read` and `Edit` to commands such as `cat` or `tee`. `menisk status`, `explain` and `install` name the files of rules found and not read, none of them for Copilot. See [permission rules](docs/usage.md#permission-rules).
- The hook now asks for the queue for tests, builds and checks of Python, Rust, Go, Java, .NET, Swift and C, and for `node --test`, `webpack`, `vite`, `next` and `turbo`, behind `uv run`, `python -m`, `bash gradlew` and other launchers too: see [which commands it queues](docs/usage.md#which-commands-it-queues). The questions (`make -n`, `pytest --co`) and what would not end that Menisk knows pass, those of JavaScript too: `webpack serve`, and `tsc -w`, `jest --watch` or `npm run test:watch`, which were queued.
- A run of `pytest`, `unittest`, `node --test`, `vitest` or `jest` that names test files and nothing else (`pytest -xvs tests/test_a.py`) is light. Any other line of the tools of the other languages starts from a figure until its own runs replace it: measured on public projects up to 4.5 GB (Gradle), 2 GB for `pytest`, `mypy`, `swift` and `dotnet`, the least above a small job and not a measure, or often 4 GB where nothing was measured.
- A filter of the JavaScript tools that holds a space (`npx jest -t "a b"`) is now heard too: before, the hook let the line pass.
- The hook also hears a rule of yours for any program, such as `tox`: before, it looked at JavaScript programs only.
- A line with many commands to judge started one `git` for each of them: the hook now looks once at each folder, one `git` at a time.

## v0.15.0

Update this one: a command line with a no-break space or a carriage return in it could hold the hook, and a processor, without end. Menisk also says what it could not before: which agents are hooked, and which commands hold your memory.

- The hook no longer runs without end on a line that holds, outside of quotes, a character a text editor calls a blank and a shell does not: a no-break space, as `ls |` followed by Option and Space on a French Mac, or a carriage return, as in a line that ends the Windows way. Such a character is now one of its word, as it is to the shell.
- A very long command line holds the agent far less. The agent stops the hook after 2 seconds and then runs the command, one that a rule refuses included: one word of 32,000 characters of `npm@` took longer than that. Some general rules took a time that grew with the square of the length of a line: with `menisk run` and `menisk explain` on an `sh -c` of 256,000 characters of `a=1; `, telling whether it is a type-check took more than a minute. The time of the search for secrets, after a wrapper that gives many variables, grew the same way. Commands are classed as before. An expression of your own is not checked: see [your own rules](docs/usage.md#your-own-rules).
- `menisk status` says in one line which agents are hooked and which are not, and what keeps a hook from running that it can see: hooks switched off, the approval Codex asks (at a terminal), a program that is gone or cannot be run. `status --json` gives each agent in `agents`.
- `menisk history` has a column `HELD` in its two tables: the share of the memory held over the period, what each run booked times the time it ran. The classes are listed by it, no longer by their number of runs; `--json` gives `held`, in GB.h. When the commands no rule describes, `other`, held far more than any class, a line under the tables points to the rules of one's own.
- The live screen shows the command of a job that no rule describes, where it said `other`, for what runs and what waits.
- A link that is longer than the window stays whole: it was cut, and led nowhere.
- A command line that Menisk does not take says where the help is. An unknown command says so in one line, without the whole help under it.
- `--help` and `-h` right after the name of a command answer for every command: what it does and its options, and nothing runs.
- A second `menisk uninstall` says that no agent had the hook, instead of that it was not in them.
- The README and the site give two lines that make a command wait, to see Menisk work in a minute.
- The README, the site and the guide say beside the names of the agents that Menisk was tried in Claude Code only, and the README that the measure was made on Linux.
- On a phone, the install line of the site is whole in both places: the Copy button stands under it.

## v0.14.0

On a Mac you choose how far the large commands may go: `menisk mode full` starts more of them at once.

- `menisk mode full`, on a Mac, lets the large jobs book all the memory that the small jobs leave (13 GB on 16, against 10 in `balanced`, the mode Menisk starts in): more commands start at once, so that they may wait less for one another. When the Mac is short of memory it brings nothing, as large jobs then run one at a time, and it may even cost a little: more commands at once can bring the Mac there sooner. It is set at a terminal: without one it is refused, which is how agents usually run a command, and an agent that is given a terminal can set it. `menisk mode` tells the mode, and `menisk status` says it while it is `full`.
- A command that waits says that the machine is short of memory only when nothing else would hold it. If what runs or starts before it already leaves it no room, it says that instead. One behind another says `behind place 2, which cannot start yet`, no longer `which does not fit`, and still what that other waits for. Which commands wait is unchanged.
- The history keeps when each command came near its highest memory. Nothing shows it yet.

## v0.13.2

Menisk slows the commands it runs less. With five agents at once on a machine of 4 processor threads, the work was done sooner than with 0.13.1 in 19 of 20 rounds, by 13% with 8 GB and 7% with 13.6 (medians of the rounds): see [the figures](docs/usage.md#when-it-helps-and-when-it-does-not).

- A command keeps the processor threads it asks for. A type-check or a linter was held to a few of them, one on a machine of 2 cores, which saved no memory: on such a machine a type-check of 17 s took 38. Test runners are still held to a few workers, each of which holds the whole program.
- On Linux, Menisk looks less often at the memory of a command that holds much of it, once it has run for some seconds: a look slows the command, and four a second made long ones longer.

## v0.13.1

The guide says when Menisk helps and when it does not, with figures. A light command no longer hides a heavy one on the same shell line.

- A light command (`biome`, `bun test` or a question such as `--version`) that shares a shell line with another command (`&&`, `||`, `;`, `&`) no longer makes the line light: `menisk run -- sh -c "biome check && cargo test"` is expected to need what a command that no rule knows needs, and has 30 minutes instead of 10.
- A test run on named `.js`, `.jsx`, `.mjs`, `.cjs`, `.mts` or `.cts` files goes to the small jobs, as one on `.ts` and `.tsx` files did, and an `eslint` or `oxlint` of such files is expected to need 3 GB, no longer 4. A name with a `*` or a `{` is not a named file: it may stand for many.
- `eslint -c strict.mjs` without a file is a lint of the folder: the file after `-c` or `--config` is no longer taken for the one to check.
- The guide says when Menisk helps and when it does not, with what it cost and brought on three public projects.

## v0.13.0

On a Mac, `menisk status` tells which programs ended and still hold memory, and which application to quit to free them. Menisk works on Windows inside WSL2.

- On a Mac, `menisk status` tells a person of the programs that ended and still hold memory, from 1 GB: how many, how much, and which application to quit to free them. No signal can end them. They come from an application whose crash reporter is broken. `status --json` gives them in `stuck`.
- Menisk works on Windows inside WSL2: the guide says how to install it there and what it sees of the PC. Its tests run there before each release.
- The first `menisk install` ends on the address of the repository, for whoever wants to give it a star. An update does not.
- The README opens on a moving picture of `menisk status --live`: agents whose commands start, wait and end.
- The site makes its user guide and its architecture page from `docs/usage.md` and `docs/architecture.md`, in English and in French, so the site and GitHub say the same thing. Each page leads to its file.
- `docs/architecture.md` now says how Menisk is built in a few minutes of reading. Every mechanism, with its decisions and their reasons, is in the new `docs/internals.md`.
- Going from one page of the documentation to the other keeps the top of the page in place.

## v0.12.2

A command that crashes gives its memory and its place back, even under an editor whose crash reporter is broken.

- On a Mac, a command of `menisk run` that crashes ends, whatever started the agent. Under an editor whose crash reporter is broken, it used to stay for ever, with its memory and its place in the queue, and no signal could end it. Its crash is still in the reports of macOS.

## v0.12.1

What `menisk run` says reaches its reader whole, and a pipe that nobody reads no longer keeps it from hearing a signal or its time limit.

- What Menisk says on stderr is no longer lost or cut in a pipe: with `menisk run -- job 2>&1 | reader`, "stopped after 10 minutes" could be missing whole when the job had left the pipe full, and a message that quotes a very long command could be cut.
- `menisk run` answers a signal and keeps its time limit when nobody reads its messages: a full pipe used to hold it until it was read. A signal that comes before the command is started leaves it unstarted.
- The site leads to its other language, and shows no pointer on what would not answer, when the script of a page fails or a browser runs none.
- The light and the language chosen on the site are those of the author's other sites too, and a light chosen in one tab shows in the others at once. A choice made before is asked again, once.

## v0.12.0

The hook, `menisk run` and `menisk status` answer faster, a session keeps its turn when its command is cancelled and queued again, and `menisk tokens` knows the prices of the newest models and says when a cache of one hour would have cost less.

- Menisk is built with Bun 1.4.2. On the machines of the CI, the hook, `menisk run` and `menisk status` take from a quarter to 60 % less time than the same program built with Bun 1.3.14, and a run that waits holds about a quarter less memory of its own.
- A session whose command is cancelled and queued again, as when a tool call of an agent times out, keeps its turn even before its first command has started. It used to go behind every session that had arrived meanwhile, and on a busy Mac it could wait without end.
- After the clock of the machine was set back, a session served before is no longer behind every session that arrived since, for as long as the clock was set back.
- What you type while `menisk status --live` is closing, or being put away by Ctrl-Z, is no longer lost: your shell gets it. The screen kept reading the keyboard until the terminal had taken it back, which on a slow connection lasts up to 2 seconds. What reaches Menisk together with the `q` is still lost.
- Runs that show nothing (failed, or not told in full) no longer push out the 3 passes that let a command be priced by what it was seen to need: ten of them in a row used to bring it back to its rule, or to the default.
- At a terminal, `menisk status` says what `+` and `?` mean when they are on the screen, as it did for `~`, and `--live` says it of `+`. A sign in a column the window is too narrow for is not explained.
- A job of which only part of the memory is told, less than would show as more than 0.0 GB, now counts as one with no figure: `menisk status` no longer reads `? used` with no `unknown` beside it, and `status --json` gives `null` for its `used`.
- `menisk history` shows `-` where no run had a memory measure, not `0.0GB`, and `--json` gives `null` there.
- `menisk status` on a machine short of memory no longer says `up to 5 at once` for large jobs that run one at a time, and `menisk history` no longer says that no run was seen above the estimate when none was measured.
- A program that is not there, or has no permission to run, is named by Menisk's own sentence, not by `nice`, with the same exit codes.
- `menisk` followed by a command it does not have says which one before the help, and the help of `status` is one sentence.
- `menisk tokens` no longer leaves out of its amounts a model that has no price yet: it takes the price of the newest model of its family, its amounts are marked `~` and a line names it (`pricedAs` in `--json`). A model of no known family is named too (`unpricedModels`), and where no call has a price the amount reads `-`, not `$0.00`. It knows the prices of Claude Opus 5.6, Sonnet 5.6, Mythos and the retired Opus 4.1, Opus 4 and Sonnet 4, whose calls it counted apart as unpriced.
- `menisk tokens` no longer counts as "after an expired cache" what is paid again because the conversation went on with another model, or with fast mode turned on or off, after a pause: each model and each speed has a cache of its own, so it is "after a changed context". The total paid again does not change.
- On seven days or more, `menisk tokens` says which types of agent, and whether your main conversations, would have cost less with a prompt cache that lives one hour, how much at API prices, and where to ask for it (`oneHourCache` in `--json`). `docs/usage.md` says how it is judged and when it can be wrong. The command takes 10 to 18 % longer for it.
- An answer above 64 KB is whole through a pipe, `menisk tokens --json | jq` for one: it was cut at 65,536 bytes, with exit code 0, when its reader was slower than Menisk. An answer that cannot be written, as on a full disk, now says so and ends with exit code 2.
- `menisk -h` prints the help, as `menisk --help` does: it said that `-h` was an unknown command.

## v0.11.0

A command whose memory the system does not tell in full is no longer taken for a light one, and Menisk leaves alone what is not its own after a restart. A place that is freed is taken a little sooner, and `menisk status` read by an agent is much shorter when command lines are long.

- On a Linux whose `/proc` hides the processes of others with `hidepid=1`, a process of another user no longer leaves a job in a container with no memory figure and without the guard against a runaway. A process of your own that `/proc` refuses still does.
- A command that is first to seventh in its lane asks for its turn sooner (250 ms times its place, instead of 2 seconds), so a place that is freed is taken a little sooner. The gain is small.
- A process whose memory the system does not tell is no longer counted 0 (on macOS `sudo` and `top` among them, on Linux a process of another user that `/proc` hides with `hidepid=1`). `menisk status` shows the figure of the others followed by `+` (`1.2GB+`), or none when no figure is told, `status --json` says it in `usedComplete`, and the guard against a runaway goes on with what is seen.
- A run of which the system did not tell all the memory no longer counts towards the 3 that let a command be priced below its rule: its figure can only raise what is expected of the command. When fewer than 3 of the last 10 runs passed and were told in full, what the rule says is the least that is expected again. A price learned too low before this version corrects itself after some runs, as new ones take the place of the old among the 10 that are remembered.
- `menisk history` now says how many runs were seen above their estimate, where it said how many needed more: it cannot know that of a run whose memory was not all told.
- On a Linux with `hidepid=1`, a command that a job runs with `sudo` is now a member of its job: its place is held while it lives.
- `menisk status` in a pipe cuts a command wider than 200 cells in its middle, where it printed it whole; `status --json` still gives it whole.
- `menisk status --live` no longer reads the whole history at each refresh to list what each session ran lately: it reads the rows of the last hour only.
- When the hook refuses a shell call, it now says that nothing of the call ran: an agent no longer counts on the files that the lighter commands of the same line were to create.
- A `~/.menisk` made by hand is now closed to other users by the first command that writes there: they could read the command lines and the session titles it holds. A link is left as you set it.
- Menisk no longer stops processes that are not its own after the machine or its container restarted, when a session number of a job from before had been given again.
- With git 2.38 or newer, a `cached` check run in a folder that only looks like a bare git repository no longer runs the programs that folder's `config` names.

## v0.10.0

When the queue cannot be used, commands run one at a time instead of all at once. A stop holds what it stops until it has really ended, and one that is cut short is finished by the next command. Many commands that wait no longer hold back those that end.

- When the queue, its folder or its key cannot be used, commands now run one at a time beside it, on macOS and Linux, where they used to start all at once. Killing the `menisk run` of one of them ends its command, as for any job. The limits on workers and the memory watch apply to it too. `docs/usage.md` says what this does not hold.
- A stop keeps hold of the processes it found until they end, so a browser or a worker started in a session of its own stays counted. One whose parent had already ended when the stop looked is still not found.
- A stop that is cut short (its `menisk run` killed) is finished by the next `menisk run` or `menisk status`, from what was written in the queue.
- A place is held while what was forced is still there, until 30 seconds after the KILL at most, and `menisk run` says so. A guard stopped with SIGSTOP no longer keeps its place for ever. A job whose processes live keeps its place until it has been asked to stop, however long after its time limit.
- While an older `menisk` shares the queue, its sweeps can still give such a place back early.
- A check asked while the run of the same one is being stopped, or has died or ended leaving a process behind, runs on its own instead of waiting for a result that will not come.
- A command left behind at a terminal is now asked to stop by one `menisk status` or `menisk run`, and forced by a later one, at least 10 seconds on. In 0.9.0 one `menisk status` did both and waited in between.
- A command run by `menisk run` now has `MENISK_RUN` in its environment, which names that `menisk run`, so that a job started inside it starts at once even when the queue cannot be read. Leave it as it is.
- A command that waits writes to the queue almost only when something changes, so many waiting commands no longer keep it busy when nothing moves. Measured with 80 waiting on four systems: they take its lock alone about 3 to 5 times less often, and on a Mac with Apple silicon the slowest one in a hundred of the places given back took 25 seconds, and now takes about one.
- When the first act of a command on a new queue failed, its next one ended with `no such table: job`: the queue is now made by the next act.
- The line of a lane in `menisk status` now says what its running jobs have reserved, out of its limit, then what they use, and how many run out of how many may: a job that waits for memory no longer stands under a line that shows almost none used.
- The README and the site show the current version: `bun run release <version>` writes it in every file that shows it, and a test fails when another page holds one.
- A pass that is kept (`cached` in your rules) now counts only in the worktree that ran the check. Two worktrees at the same commit can have other packages installed, and the pass of one could be a false one in the other. A check asked in a second worktree no longer waits for the one that runs in the first: both run. The line that answers with a pass now says what was not compared. Passes kept by an earlier version are run once more.
- What `menisk install` says and the usage guide now tell that the agent's permission rules do not match a command behind `menisk run`, those that refuse or ask included, and what to add. `menisk install`, which an update runs, says it again where the hook is already there, or is left for the person to add.
- The README, the docs and the site no longer promise a machine that is never over its limit, that every command is weighed, or that nothing is sent at all: they say that heavy commands are queued by the memory each is expected to need, and what stays to delete after `menisk uninstall`.

## v0.9.0

A large job that does not fit no longer stops the jobs behind it at once, the hook sees heavy commands behind their wrappers, what looks like a secret in a command line is hidden before it is stored, what goes wrong with a folder, a program or the queue's file is said in one line instead of a stack, and a frozen terminal no longer holds `menisk status --live` for ever.

- The hook sees through the wrappers `nice`, `timeout`, `gtimeout`, `nohup`, `command`, `caffeinate`, `stdbuf`, `time`, `env`, `xargs`, `find -exec` and `parallel -j 1`, from one table, and a form it cannot read with certainty (`command -v`, `env -C`, `xargs -P 4`, `find` with two `-exec`) passes. A word the shell computes (`$f`, a substitution, `~`) is now an unknown command, no longer taken for one test file: `for f in a b; do npx vitest run $f; done` is refused, and a kept pass is never answered for such a command. The refusal says the line as it was written, without the words of the shell (`exec`, `command`, `time`) that stand before the command.
- What looks like a secret in a command line is no longer kept in `queue.db`: the history, `menisk status` and the lines that say why a command was stopped or not started show the command with these values replaced by `#` and 12 digits, an HMAC-SHA-256 keyed by the new file `~/.menisk/digest.key` (32 random bytes, mode 0600 in a folder of mode 0700, made by `menisk run` the first time a line holds such a value, never replaced when it is damaged). A secret ends with its argument: a name that says a secret (`token`, `secret`, `password`, `pwd`, `credential`, `auth`, an API, private or access key, `pass` as the last part of a name, `DB_PASS`, `dbPass` or `dbPASS`) and gives by a mark, or as an option, hides everything after it in its argument, or the next argument when nothing is left. A variable in capitals or given by an `env` line Menisk can read, and the user and password of an address, are hidden too. The price: what follows a secret in the same argument is not readable, `git commit -m "fix(auth): ..."` included, and an option such as `env -uGITHUB_TOKEN` hides the next word. Equal values still give equal digits, so the runs of a command keep teaching it. Only the lines with a hidden value start their history over, `env -S 'TOKEN=... npx tsc'` included: they are booked at the cost of their rule until they are measured again. What stays in clear, among it a bare argument, a short option such as `-p`, a name that says nothing, a name not all in capitals with a colon and no space and a header written without its quotes, is listed in `docs/usage.md`. A damaged or unreadable key stops `menisk run` and `menisk explain` with a message that names the file and what to do, and the hook judges a command with a hidden value without its history and says so. Without a key, the hook and `explain` make none. Where the key cannot be made, the command runs beside the queue. Runs written by an earlier version stay in `queue.db` as they were, some for ever: delete the file while nothing runs to be rid of them.
- `env` is read by its own rule: any argument that holds a `=` which is not its first character is a variable it gives (`env my-conn=1 npx tsc` is now seen as `npx tsc`), and a lone `-` is `-i`. A line with more than 16 wrappers one before another is left as written, and passes the hook.
- A rule reads the command behind its wrappers. One of your rules that matches the line as written and not the command behind it (`^env FORCE=1 npx tsc`) speaks of the wrapper and comes first, unless the rule of the command refuses more, so neither lifts a refusal of the other; general rules read only the command behind. So `sh -c 'env A=1 npx tsc'`, whose `env` stands inside the shell line, is now of the class `other` and no longer `compile`: a shell line is not read as a line of its own.
- A command behind a wrapper with no measure of its own yet takes the memory of the plain command behind it (`timeout 60 npx tsc` that of `npx tsc`), never its pass. Under a rule that speaks of the wrapper, that memory may raise the cost of the rule, never lower it.
- Options written together are read in every wrapper and word of the shell (`timeout -vk 5`, `xargs -0rn1`, `exec -aname`), and so is `nice --10`.
- In a shell line, `exec`, `command` and `time` are words of the shell, read with their own options; after `command cd` the folder is unknown.
- `time { ...; }` and `time ! ...` are still read as the command they time. An option that goes by two names (`parallel -j 1 --jobs 4`, `xargs -P 1 --max-procs=4`) has the value of the last one given.
- A large job that does not fit no longer stops the jobs behind it at once: those that fit start for up to ten minutes, then the lane waits for it. A priority job that does not fit is never passed. The ten minutes belong to the command line, for its session: a job cancelled and queued again within ten minutes keeps what was spent of them, and a lighter run of the same command line starting first takes nothing back. A job may still never start in two cases: it is cancelled more often than its lane takes to empty, as in v0.8.0, or its command line changes each time. A job behind that does not fit either is told its own reason, the first one is told that smaller jobs may pass it, and `menisk status --live` shows the countdown. The order `menisk status` lists is no longer always the order of start.
- A job is weighed once, as it enters the queue: it no longer changes lane while it waits, and an older version on the same queue reads the same weight.
- `queue.db` keeps the memory pressure each run started under, in a table beside `history` that an older version ignores.
- Install this version when no job of an older one waits: a waiting job of v0.7.0 counts three places for large jobs where this version counts five, so a steady flow of new jobs may start before it for as long as it comes.
- A command that cannot be started is said in one line that names why: the folder is gone or cannot be entered (a worktree removed while its job waited), or the program is not there or cannot be run. It ends with 1, 127 or 126, as a shell does, and its place is given back. Before, a folder lost during the wait ended with a stack after a line about the guard, and its place stayed until the next sweep; without `nice`, a program that could not be run ended with 127, and with a stack where there was no container.
- `menisk tokens` whose index is deleted or replaced while it runs says so in one line and exits with 2, where it ended with a stack. What is said of the index names the index: "the index of token usage cannot be used", no longer "the queue".
- When `~/.menisk` cannot hold the queue (a link to a disk that is not there, a plain file, links that go round), the queue cannot be used and `menisk run` runs the command beside it, in one line, and `status` and `history` end without a stack. Before, some of these ended with a stack, and the command did not run. A rules file that is there and cannot be read (a link that leads nowhere or round included, which counted as no rules) is said in one line, with its path and its code, and the command does not run until it is put right.
- `menisk tokens` names a transcript, or a folder of them, that it cannot read, in one line.
- On a Mac, `menisk status --live` no longer hangs on a terminal that stopped reading (a frozen window, a suspended multiplexer): started there, or left there by `q` or a signal, it could wait for ever and hear no signal, not even TERM. The modes of such a terminal are now given back too.

## v0.8.0

More large jobs run at once, a command that runs away is stopped, a job that waits behind another is told what that job waits for, a kept pass is checked against the files again before it is answered, a busy queue no longer breaks the connection of the command that holds it, and the time the commands take to lock the queue's file is counted on the machine.

- A command above 1.75 times the memory at which the machine kills (the RAM, and on Linux the `memory.max` of its container, never a `memory.high`) for 1 minute of awake time, while the memory pressure of the system is not normal, is stopped like a time limit, and ends as `runaway`: `menisk status` shows it, and `menisk history` leaves it out of its peaks. `menisk run` exits with 137 and says on stderr how long it stayed above how many GB, and its peak. It saves minutes, not the harm: the pressure is often already at warning before the share is reached. Where a limit kills, the kernel usually ends such a job first. Where the memory at which the machine kills cannot be read, the run is not guarded, and `menisk run` says so in one line on stderr. A runaway does not change what the queue expects of the command, and the next run of it starts normally. An older version's `menisk history` on the same `queue.db` still counts the peak of a runaway, until it is upgraded. `docs/usage.md` lists the exit codes of `menisk run`.
- `menisk update` exits with 2, not 1, when the installer fails or when the program is not the one the installer placed, like every message for the person.
- Per run, `queue.db` keeps in a table beside `history` the longest awake span above the memory at which the machine kills, with the pressure not normal, and the pressure at the peak. An older version ignores the table.
- A job that waits behind a larger one is no longer told that it needs more than its lane holds. The wait line an agent reads now says that it waits behind the first job of its lane that does not fit, by its place (`behind place 2, which does not fit`), and what that job waits for. That job is told its own reason, as before, on the wait line and in `menisk status --live`, where standing alone on its line is new; a lane short of memory now says "for this job" instead of "for the first one". `menisk status --json` gains `place` for each waiting job: its place in its lane, from 1, the one the wait line names.
- A kept pass is checked against the files again before it is answered, on arrival and after a wait alike. A check that waited for the same check and whose files were edited meanwhile no longer gets a pass for files that never ran: it arrives again with its new files, and runs, unless those files passed too. A pass taken back meanwhile is not answered either. A check where git answers nothing now runs (before, `menisk run` ended with an error and the command did not run), and a run that passes while git answers nothing at its end still frees its place and keeps no pass (before, its place stayed until a sweep freed it, and what it showed of its memory was lost). It applies to runs started by this version: a run of v0.7.0 still waiting after `menisk update` keeps answering from the files it arrived with until it ends.
- A busy second connection no longer breaks the first. On the system SQLite of macOS (3.43.2), closing a second connection that met a busy lock broke its sibling for good (`SQLITE_IOERR_LOCK`). A command now holds one connection to each queue file for its whole life, and every wait for the queue (the poll of a waiting job, the start, the end, `status`, `history`, `explain`, the hook, `tokens`) is one act with one budget counted in the time spent taking locks. The waits keep their values, with four visible exceptions. The end of a run shares one budget for the place given back and the history. A poll or `menisk status` that must wait for the queue waits at most 10 s in all, where each of its statements waited 10 s. Two `menisk tokens` at the same time exclude each other while a transcript is saved. The hook and `menisk explain` share one wait of 50 ms or 5 s across the commands of a line, where each command waited its own. A `menisk tokens` whose index is held by another one for 10 s says so in one line and exits with 2.
- The time each act takes to take the lock of the queue's file (for `menisk tokens`, of its index) is counted in `~/.menisk/waits-1/`: for each kind of act, day and budget, how many were served and in what time, and how many gave up. It holds numbers only, never a command, a path or a name, and keeps the last 7 days that counted something. The hook and `menisk explain` keep none. A record that cannot be written changes nothing a command says or how it ends. Nothing is sent anywhere. `bun scripts/wait-record.ts` prints it from a checkout of the sources, to tune the waits.
- More large jobs run at once on a machine of 7 cores or more: 5 instead of 3 with 10 cores, 8 instead of 4 with 16. A large job keeps about two cores busy, not all of its threads. What they may weigh together does not change, nor what stops them when the memory is short.

## v0.7.0

The Mac stays awake while a job runs or waits, a time limit counts only the time the machine is awake, and the commands that read the queue no longer fail while the first `menisk run` makes it.

- While a job runs or waits, the Mac does not go to sleep for being idle. Each `menisk run` holds it with `caffeinate -i`. Sleep chosen by hand, the lid, a low battery and the heat still put it to sleep. Linux holds nothing yet.
- `menisk status` and the commands that read the queue no longer fail when they run exactly as the first `menisk run` makes the queue. A queue file that is not there yet, or has nothing in it yet, is no queue for the readers, and they read the queue the next time. `status` makes its tables in such a file. A queue deleted and made again while a command opens it is opened again, once. A folder or a queue file that cannot be written is still a queue that cannot be used, so the hook lets every command pass in a read-only sandbox. `menisk status` in a read-only folder with no queue yet now says the queue cannot be used and exits with 2. Before, it showed an idle queue, though `menisk run` cannot make the queue there.
- The time limit of a job (`--timeout`, the `timeout` of a rule) counts the time the machine is awake, on macOS and on Linux: a night of sleep no longer ends a job. So does the sweep that frees the place of a job whose `menisk run` was killed, whichever process runs it. The times of `menisk status` and `menisk history`, and of their `--json`, are awake time too. `menisk status --json` gains `queuedAt` for each job and `startedAt` for a running one, in epoch milliseconds. Where the awake clock cannot be read, each `menisk run` says so, and the sweeps and the history count calendar time there. A history row with no awake time (written by an older version, or where the clock could not be read) is in the times by its calendar time, and `menisk history` says how many such rows there are (`older` in `--json`). `queue.db` gains nullable awake columns, added when `menisk run` or `menisk status` opens it and by each write of the history. An older version reads and writes the file as before. Its rows have no awake time, and its sweeps still count the calendar.

## v0.6.0

A live screen, rules scoped to folders, and one stop for every job.

- `menisk status --live` opens a live screen. It shows one block for each session, with what it did lately, what runs and what waits (with its real place), over one bar of the memory. `q` quits and keeps the last picture on the screen. It starts only when you ask, at a terminal for both input and output. Without one it prints once and says why on stderr. `menisk status` alone prints once, as before. `menisk --help` says that `--live` is for a person, not an agent.
- The screen stops nothing and frees no place. It shows every job that still lives: a command left behind, a job abandoned by its run, or one whose processes cannot be read, even after its place was freed, without counting it in the lanes. With no queue yet it shows an idle one, and picks the queue up when a `menisk run` makes it. It ends when its terminal goes away, or stops taking output. Every cause of an end (a key, a signal, the terminal lost, a failing reading) goes through one ending. A signal during it does nothing more, and the program exits at once with its code (129 for a Ctrl-Z that finds the terminal stuck).
- A rule of `rules.json` may name the folders it is about, with `folder`: a regular expression on the folder of the command, relative to the top of the repository, with a trailing slash and empty at the top. `^(apps/a/)?$` is the top and `apps/a`. It applies only inside a repository. `menisk explain` shows the folder a rule reads, or that the command is outside a repository.
- With `folder`, a rule that names a repository with `repositoryHas` can leave out the other folders of it. They fall back to the default rule and to their own history. If your rule kept a pass (`cached`), a folder you leave out gets the default type-check rule, which keeps none.
- A rule of `rules.json` can no longer be named `other`, the class of a command no rule describes. A file with such a rule is refused, and no new job starts until the rule is renamed.
- The line an agent reads while it waits now says why it waits. The lane may already run as many jobs as it can. It may lack memory for the first one. A job larger than its lane waits for the lane to be empty, and a job waits behind one of its lane that needs more than the lane holds. The wait line and the live screen take the reason from one rule of the queue, so they never differ.
- Every stop of a running job (in a container, at a terminal, and the sweep of a command left behind) is one ladder with one pace: TERM once to everything the job holds, a look every 100 ms, KILL after the grace. One rule says what a job holds, at a terminal and in a container. The memory of a command at a terminal counts it too. A daemon that left the session of its job (a double fork with `setsid`) once its parent ended is not touched.
- No command but `menisk run` makes `~/.menisk/queue.db`: `status` (every form) and `history` no longer make it on a machine where nothing ran yet. `status` still tidies a queue that exists, as before. With no queue, `status` does not check for a new version, since it could not remember the check.
- A command no rule describes learns its memory from commands like it: the same command in the same folder on other files. Until 3 of its own runs passed, the hook queues it once 3 runs of its kind passed and measured it large. Other commands do not read their kind. It learns from the runs Menisk records from this version on. `menisk explain` says "measured on commands like it".
- `queue.db` gains a `shape` column on its runs, added when `menisk run` or `menisk status` opens the queue, and an index of the history by session, added when `menisk run` next records a job: older versions read and write the file as before.

Fixes.

- A stop at a terminal ends the command when the processes cannot be listed, and says so.
- A process whose start cannot be read is a member of its job in a container too, as at a terminal.
- A variable of the environment that points git at a repository no longer makes every folder read as the top of a repository. These are `GIT_DIR`, `GIT_WORK_TREE` and the others that `git rev-parse --local-env-vars` lists. Menisk lets git find the repository of the command's folder.
- A command that only reads the queue (`history`, `explain`, the hook and the live screen) repairs a queue whose last write stopped halfway, then reads it. Before, `explain` said the queue could not be used and the hook let every command pass, until the next `menisk run`, `menisk status` or `menisk history`.

## v0.5.0

Jobs start as soon as they fit.

- Every job that fits starts as soon as it asks. Before, only the next one of each lane could, so small commands started about one a second however much room was left. The place of those before it is kept and the limits are the same.
- On a virtual machine or a container with less than about 5.3 GB of memory, a job measured at 0.5 GB or less (a test of one file, biome) is a small job, so the hook no longer queues it behind large work; before, it was large. Two such jobs share the small lane when their weights together fit it, as any small jobs do. Under about 2.7 GB the lane cannot hold one and it stays large. Such a job can start beside a large one under warning pressure, as any small job does.

Fixes.

- A TERM given to `menisk run` for a job in a container reaches its command once, where it reached it twice, so a program that force-quits on a second TERM is no longer forced. At a terminal it was already once. It is counted per `menisk run`: a command that runs another `menisk run` is stopped by each one.
- `menisk explain` only reads, as its help says: it no longer creates `~/.menisk/queue.db`. If another process holds the queue for more than 5 seconds it says so in one sentence. A `queue.db` with no table of runs (empty, or not made by Menisk) is no history for the hook and for `explain`, instead of an error that let heavy commands pass.
- `menisk tokens` counts no negative token: a transcript line whose 1-hour cache write is larger than its total, or whose count is negative or infinite, is read as 0 for that count.
- A rule of `rules.json` with an infinite cost (`1e999`) is refused with a message, as `--cost` already did.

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
