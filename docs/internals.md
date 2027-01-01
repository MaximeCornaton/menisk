# How Menisk works inside

What a person does with Menisk is in [Using Menisk](usage.md). The layers and the main decisions are in the [architecture](architecture.md). This page is for whoever changes a mechanism: how each one works, why, and which files hold it.

![The path of a command: the agent asks, the hook looks, the queue decides, it runs, Menisk measures, it ends.](command-path.svg)

![The four layers of Menisk: cli, app, adapters, domain. A layer imports only what is below it.](layers.svg)

## How memory is expected

### Runs of the same command

A job is expected to need the highest peak of the remembered runs of the same command, word by word, in the
same folder of the same repository (its worktrees share their history): the last 10, and the last 3 that showed the
need, however old. A run that shows nothing (failed, or not told in full) so never pushes out what trust rests on,
while its own high peak still raises the price. A command that shrank comes down once 10 newer runs are in, 3 of
which passed and were told in full. One that since then only fails, or is not told in full, keeps its old price:
accepted, it errs on the side of memory, and `--cost` does not bring it down then (below).
An older menisk that writes the command keeps its last 10 only. Until 3 of them showed the need, they
may raise what its rule says and never lower it. A run shows it when it passed with every sum of its memory
complete (`Run.showsNeed`): one that fails early needed little, and one not told in full needed more than was seen.

A cost its caller gives (`--cost`) holds until a run shows more: the newest run that showed the need, and those after
it, are what it is held to (all of them while none did). One of them above it books the highest of the remembered
runs, never what the rule says, and `menisk run` says it once. Above is by the figures both are written with
(`readsHigher`). A run that failed early proves nothing, so it does not give the cost back; a high one takes it away.
Before, the cost won over every measure: on 31 Dec 2026 a type-check of 4.5 GB, always asked at 0.5, ran as a light
command and the Mac swapped. Replayed on two days of that history with the one queue, the rule about halves the time in
which the jobs use more than one and a half times the memory of the machine (2.4% to 1.3%), for a tenth more waiting.

A job is weighed once, as
it enters: that cost, else what its runs and its rule say. The weight is written on
its row (`given_cost`, which an older menisk takes over its own estimate): every process books the same figure,
and no past is read again while it waits. Taking one pass of a
light command as enough was replayed on 17 Dec 2026 and does not pay: 2% less total wait at 16 GB, three times more runs above their estimate. A job
stopped on request is not counted.

A command of Menisk itself (`menisk status`, not `menisk run`) has a
rule of its own, light, and never waits behind real work because the hook does not know `menisk` as a heavy
program (`hears` in `src/domain/heard.ts`), whatever the size of the machine.

On macOS a run is not told in full when a command is sampled while it calls `ps` or another setuid program.

### Commands like it

A command no rule describes (class `other`, `describesNothing`) has no rule to lean on, and its arguments change
at every run (a file list, a test file), so its exact line is rarely run 3 times. It learns from its kind:
`shapeOf(task)` in `src/domain/task.ts`, the one home of the kind, is the place, the variables and the command behind the
wrappers, with each word that names a path (no space, not an option, a `/` in it or a file extension) replaced by one
placeholder. A line whose wrapper decides what the command is given (`xargs`, `find -exec`, `parallel`) is its own
kind. The place and the
program stay, so `eslint a.ts` is not the kind of `eslint a.ts b.ts`, and an inline script with a space in it (`sh -c "..."`) is
never the kind of another. Once 3 runs of its kind showed the need (remembered the same way, read with a limit, never pruned), the
estimate is the highest of the kind's peaks and of its own, so the kind never prices it below what it needed
itself; the runs of its own still decide once they are trusted.

No other class reads its kind: the cost of its
rule is already the measured price of the kind, and a kind mixes light and heavy commands, so its highest peak
would book the light ones as if they were the heaviest. `menisk explain` says "measured on commands like it", and only
when no run of the line itself has the figure. The hook uses the same
estimate (`estimate` is the one function, with `Past`, what `RunsReading.past` and `readRuns` give).

### Behind a wrapper

A line with a wrapper keeps its own task, so its own pass. For memory only, while its own runs are not trusted, it reads
those of the plain command behind it (`plainOf` in `src/domain/task.ts`: no variable, nothing fed by the wrapper, no
launcher), for
any class and before its kind: `timeout 60 npx tsc` keeps the measure of `npx tsc`. Under a rule that speaks of the wrapper
they only raise its cost, never lower it (`estimate`). The one that enters a job holds that fact, from the reading that
chose the rule, and weighs it then (`weigh`); only a row of an older menisk, weighed later, cannot know it.

## What a machine takes

What a machine can take has one home, `capacityOf` in `src/domain/machine.ts`: a pure function of its memory
and its physical cores, and of one choice, the mode. It gives one memory budget and one number of places, for every
job alike. In `balanced` the jobs may book 85% of the memory, 13.6 GB on a 16 GB Mac, and the rest is for the
system, the editors and the agents; in `full`, all of it. As many jobs run at once as the machine has cores, and two
at least, however little they weigh. Nothing else changes with the mode, so who reads no queue asks `limitsOf`,
whose type holds no memory.

Not every command is worth a place. `worthQueuing` says which: one that needs more than `queueFrom`, three
thirty-seconds of the memory, never under the lightest command (`LIGHT`) and never over 1.5 GB
(`QUEUE_FROM_AT_MOST`). The hook and `explain` ask it; admission never reads it, so a lighter job that is queued is
booked, ordered and refused like any other. `menisk status` shows the limits, `tests/domain/machine.test.ts` those
of real Macs.

The mode is one row of `queue.db` (`mode`), set at a terminal (`menisk mode`): without one it is refused,
which is how agents usually run a command, though an agent that is given a terminal can set it. It is read in the
act of each look, under the shared lock and again under the exclusive one, so that the choice that is judged is the
one the file holds then: `machineOf` (`src/adapters/machine.ts`) is the one maker of a machine, from what the
system tells and that choice. `full` counts only where the system lends memory rather than kill a process
(`System.lendsMemory`: macOS); elsewhere, and for a word this menisk does not know, the mode is `balanced`. A
change applies to the next starts: what runs is neither stopped nor booked anew, even above the new figure.

The system has the last word, after the mode, through one figure, `roomOf` in `src/domain/queue.ts`: the memory that
may be booked now. Short of memory, no more than five eighths of the memory of the machine may be
booked at once. Out of memory, a job starts only when none runs. A job always starts when nothing runs, nothing that runs is stopped, and the number
of places stays.

## Who starts, and who passes

### One function, and no daemon

No daemon. Each `menisk run` decides for itself on `~/.menisk/queue.db`, with one pure function:
`decide(snapshot, machine, now)` in `src/domain/decide.ts`, which calls `serve(waiting, running, machine).starting`
in `src/domain/queue.ts`. Nothing else starts a job. A queued process asks again after 250 milliseconds times its
place in the queue, 2 seconds at most (`pauseBeforeAsk`); one that has no place (the queue did not answer, it waits
for the result of the same check, the files changed, it waits beside the queue) asks again after 2 seconds. So a
place that is given back is taken sooner, from place 8 on nothing is gained, and the queue looks at most
412 times a minute more. It is a small gain.

A poll (`src/app/poll.ts`) and the `status` that answers once (`src/app/queue-status.ts`) go through one function,
`lookThenAct` (`src/app/look-then-act.ts`). It first looks under the shared lock (it reads the queue in one
transaction and lets it go), takes each job that nobody watches one step further in its stop (`sweep`), then reads
the machine. It takes the exclusive lock only when the judgement would change something, or when a step of a stop was
due or a row lacked what the sweep found, which makes the look out of date. There it looks again, decides again and writes: the
look is never a decision, only a reason to ask. The dead row of a job is such a change: the first poll or `status`
that sees it deletes it. A `status` also takes the exclusive lock once per run, whatever it finds: the first act of a
connection makes the schema.

The answer is the
list of all the jobs that may start now, and each process starts its own: the one asking does not wait for those
before it to ask, since their place is already counted. Naming only the next one started about one job a second,
whatever the room. Replayed on two windows of 24 hours of work (19 Dec 2026, before v0.5.0, about 5200 commands
each), when small and large jobs still waited apart, the mean wait of the small ones fell by about 40% (8.4 to
4.7 s, 10.1 to 6.1 s); the large ones waited the same and the memory used at once did not change.

### One queue, and patience

One queue, one budget and one number of places. Nothing declares what kind of job one is: its weight is all that
tells it apart. `serve` takes the waiting jobs in their order and starts each one that fits beside what runs and
what it starts before it. The first that does not fit is passed by those behind it that do, for `HEAD_PATIENCE` (ten
minutes the machine is awake). Then it is owed its room, so that a large job is not overtaken for ever. A priority
job that does not fit is owed its room at once.

One rule says who may still start: a job starts if it fits now, and if each owed job ahead of it would still fit
beside all that started since that one is owed, plus this job. Both tests are `refusal`, and nothing more is stored:
each running job carries `ran`, the time since it started, and what started since a job is owed is what has run for
no longer than that. All the owed jobs ahead count, not only the first: with the first alone, a second large one
would be overtaken by what leaves room to the first.

That patience belongs to what is refused, not to the job. `refusal` keeps one `Refusal`
(`domain/refusal.ts`) for each session and command line (named by a hash of its task, since the row may outlive
the job and an older menisk writes its lines with their secrets): since when, when a job of it was last seen
waiting, and the heaviest weight that waited under it. The first job of the queue that does not start begins one,
and so does every priority job that does not start. Any waiting job of that command line keeps it, written at most
once a minute, and at once when a heavier one waits.

It ends in two ways only: a job of the command line that weighs at least as much starts, or none was seen waiting
for `FORGOTTEN_AFTER`, the ten minutes and the minute between two writes, the machine awake. A
lighter job of the command line and a job of another command line, a priority one too, end nothing. The poll that finds
a refusal writes it before it starts its own job, so no job passes one that is not written.

The bound: an owed job starts at the latest when all that ran as it became owed has ended, the pressure being the
same. Until then it also waits, as any job does, for those before it in the order of turns and for an older owed
job: they owe it nothing. If the machine runs short of memory while jobs that passed it still run, it waits for
them too. The ten minutes are not given back while the same command line comes back within ten minutes. The row is
not kept, and nothing is held back for the job while it is away: a job cancelled more often than the queue
takes to empty may never start, as in v0.8.0, and neither may one whose command line changes each time. The turn of its
session is kept: see [Turns between sessions](#turns-between-sessions).

A new command line starts ten new minutes. A command stays in what is reserved until its place is freed, while it is being stopped too. A command that runs beside the queue is not counted as running, nor in what is reserved.

### Turns between sessions

Priority jobs first, then sessions in turns, the one served longest ago first. A session is one
process of a coding agent, or the parent of `menisk run` when there is none: what it starts shares its turns. One
never served counts as served when its first job there arrived, so new sessions do not pass before an old one for
ever. That date, the last service or else the first arrival, has one home, `dateSessions`: `queueState` gives it to
every waiting job as it reads the queue, so a decision and a screen order by the same dates, and carries those not
written yet for the poll to write. A session has one date, whatever the weight of what it runs: one that just ran a
light job goes behind others for its next heavy one.

So it is written as soon as a job of the session waits: a job that is cancelled
loses its row, and without it a session not yet served would arrive anew each time, behind every other. It then
stays as the date of a served session does: a session back after a long time goes once before those served since.
Every date is before now. One that is not is of this very millisecond, or was written before the calendar was set
back, and all that came since would pass before it for as long: such dates come back just before now, in their own
order, every waiting session in the same act, and a turn taken in that act is after them. That order is what keeps a
session just served from going again before one that waited already (`tests/app/turns.test.ts` looks for such a turn
on a calendar that steps). An older menisk reads the jobs, and of these dates those of its large jobs: see
[Two versions on one file](#two-versions-on-one-file).

A job that starts before an older one of
its session, named with it or passing it, leaves it the turn (`isTurnOfSession`): else the older would lose its
place. `tests/domain/fairness.test.ts` simulates a machine that never catches up, at each level of pressure: every job
starts after a bounded number of turns. Priority jobs are the exception, they pass as long as they come.

A turn that nobody takes is lost. Beside nothing the first of the order always starts, so a job told to wait while
nothing runs is waiting for another that was given its turn and has not come: one that is stopped (Ctrl-Z) or stuck,
or of an older menisk that orders otherwise. Once the asker has seen that for `TURN_KEPT` (10 seconds the machine is
awake), it starts itself. What it has seen is kept by its own wait (`vacantSince`) and written nowhere, and the act
judges again under the write lock, so only one starts. A wrong loss costs an order, never a place nor memory.

### Why a job waits

Why a job waits has one source: `refusal` in `domain/queue.ts`, the rule `serve` applies. `serve` returns the jobs that start, the standing of every other waiting job, by id, and the jobs that begin a refusal if none stands (`dated`): the first that does not start, and every one that is owed its room. A job that does not fit is `refused`, with its own `WaitReason` and, for the first one, the time during which it may still be passed (`passable`, computed by `serve` alone). A job that fits and would take the room of an owed one is `behind`, with the id of that job and its reason as `ahead`. The screen shows the reasons of the jobs that are refused; the wait line an agent reads takes the standing of its own job (`Place.station`, where `decide` turns the id of the owed job into its place).

A place has one home too, `placesIn` in `domain/queue.ts`, which numbers the waiting jobs in the order they are served and is read by `decide` and by `viewOf`, so the place the line names is the place the screen shows. Its words have one home too, in `cli/wait-reason-text.ts`: `stationWords` (the live screen), `waitWords` (the wait line) and `shortageBlocks` (the banner of a shortage, with who holds the memory under it): a refused job says its own reason, a job behind says `behind place N, which cannot start yet` and what that job waits for, so a job is never told what is only true of another. The wait line is said once for each outcome, so `waitWords` adds to the station what stays true for the whole wait (how long a job that fits may pass it); `menisk status --live` gives the time left on its own line (`passingStep`). The words of a job behind are decided case by case, with no default (`toldBehind`), so a new reason is a type error until its words for a job behind are chosen; the exported surface is `stationWords`, `waitWords`, `passingStep` and `shortageBlocks` only.

A job larger than the budget, and a queue with no place left, are said first. Of a job that lacks memory, the reason is the pressure of the machine when there is one, with the room it leaves, and the GB that the queue lacks only when there is none: so no figure is counted against a room that is not the one in force. Which jobs are refused does not depend on which reason is said: each refuses alone. The banner of the machine says the pressure whatever any job says.

The reasons are: out of memory, short of memory (with the room in force), alone (a job larger than the budget, which starts only when none runs: `itself` when it is this one, `another` when it is one beside it that it waits to end), as many at once as the machine takes, and a queue short of some memory. `tests/domain/serve.test.ts` checks the reasons and their figures against the rules written again in the test, where "alone" refines the last two. A step is a command that was asked for, from `history`: nothing of the plan or the intention of an agent is read.

A line that groups jobs shows every place it covers (`3rd, 4th`). For a job that cannot start, the line says what it waits for: a place, memory, a job larger than the budget (it waits for the queue to be empty, or for the job that needs it to end), or the machine being short of memory. While the first one may still be passed, a line under it says for how long. The wait line an agent reads says the same for a job that cannot start; a job behind an owed one is told its place (`behind place 2, which cannot start yet`), and what that job waits for.

## The live screen and the plain output

### Reports and their two renderers

Every command answers with a `Report`: a `Doc` (a list of blocks of typed values) and, for `--json`, the data it came from. A command never pads, colours, shortens or chooses a unit. `src/cli/terminal/` does, and is the only place that may (`tests/architecture.test.ts` forbids `padStart`, `padEnd`, ANSI escapes, `toFixed` and `toLocale*` anywhere else in `src`). From outside the folder only `blocks.ts`, `terminal.ts`, `screen.ts` and `writer.ts` are imported (same test).

- `blocks.ts` is the vocabulary: summary, section, facts, table with typed columns, note, warning, legend, signs. A value has a kind (duration, size, money, count, percent, command, folder, path, session, state, name, none), never a string already formatted.
- `values.ts` is the one home of every unit and number format, in two modes: for a person (`4m 12s`, `4.0 GB`) and for a pipe (`4m12s`, `4.0GB`).
- `person.ts` draws for a terminal: colour only as meaning, the width of the window, columns dropped in a declared order, a command shortened in its middle, `~` for the home, the name of a project with its parent folder only when two share a name. It only puts the blocks of a page together. What it draws with is one object made from the context, the pen (`pen.ts`: colours, signs, a value in its own look, margins); `wrap.ts` cuts and wraps text to a width; a block with a layout of its own has its module (`table.ts`, `facts.ts`, `bar.ts`, `thread.ts`): a table and facts are drawn from their block, the page and the pen, a bar from its block and the pen, and the threads of a page are laid out together once, then drawn one by one.
- A `signs` block says what `~`, `+` and `?` mean, each only when the window draws a value written with it (a table
  and a bar give back with their lines what they drew, the columns that left not among it): the sentences have one home
  (`SIGNS` in `values.ts`) and no command works out which to say.
- A `legend` block works the same way for columns: each column may carry the sentence that explains it (`means`), and only those
  of the columns drawn are told.
- `pipe.ts` draws for a program: plain text, no padding, no legend, one header line of lowercase words, a table row per line with its cells separated by a tab (the values hold spaces), the folder in full, as few tokens as possible: a command in a table longer than `COMMAND_MAX` is cut in its middle by the `cut` of a terminal, prose keeps it whole. A legend only explains the look and never carries a fact, because a pipe drops it.
- `width.ts` measures in cells (graphemes, East Asian wide letters and emoji take two) and cuts without ever splitting a grapheme. `cleaned` (in `values.ts`) takes every control character out of every value before either renderer sees it, so a session name taken from a conversation cannot write an escape sequence.
- `forAgent` (in `agent-line.ts`) writes one line with the values of the pipe: every line an agent reads on stderr, the wait line and the refusal of the hook go through it, so their units are the ones of the pipe (`4.0GB`, `30min`).
- `terminal.ts` reads the surroundings once (a terminal or not, its width, `NO_COLOR`, `--json`) and picks the renderer; `main.ts` calls it, nothing else does.

One design holds for every command. At a terminal the output has colour, only where it means something (green running, yellow a warning, dim what is secondary), and fits the width of the window: a line is never wider than the window and a long name or command is shortened with `…`. Through a pipe the same facts come as plain text: one header line in lowercase words, one row per line, cells separated by a tab, the folder in full (`~` for the home) and no padding. What an agent reads on stderr (a waiting job, a refusal) uses the same units, `4.0GB` and `30min`. `NO_COLOR` turns the colour off, `--json` prints the same data for a program. `explain` prints the command it is given, and `history` lists none.

A figure marked `+` is one of a job with a process whose memory the system does not tell, as one started with `sudo`, or `top` on macOS. With none told, or with less than what would show as more than 0.0, it shows `?`.

### Writing answers and messages

`cli/answer.ts`, beside that folder, writes what a command answers on the standard output, for every command and the hook: whole, however slowly it is read, and a reader that closes early is no failure.

An answer that cannot be written, on a full disk for one, is said on stderr and is not a success.

`cli/messages.ts` says everything else, on stderr: one queue, so messages keep their order. `say` returns at once and nothing that holds a place waits for a reader; the messages still waiting keep the process from ending by itself, as the last write of any program does. By then the place is given back.

A signal, whether it stopped the job or came after it, ends that wait: `run.ts` gives them 2 seconds with `endWithin`, which counts from the signal or from the moment `main.ts` gave the status, the later of the two, and ends with that status, whatever the run ended with, an error included. The timer does not keep the process, so an end without a reader to wait for is not delayed. A message that cannot be written (nobody reads, a full disk) is let go: stderr is where that would be said, and the exit code stays the one of the command.

Both write through `writeWhole` (`adapters/whole-write.ts`, a plain function), the one home of "all of it, and wait". It writes on the descriptor, off the event loop, and tries a pipe with no room again after a pause. A job shares these pipes, which rules the other ways out: to read `process.stdout` or `process.stderr` makes a pipe one that never waits, for the job too; `console` and synchronous writes then lose what it has no room for; a synchronous write to a pipe that does wait holds the timers and the signals of `menisk run`. Nothing else in `src` writes on either output but the live screen (`biome/no-own-answer.grit` and the architecture test).

### Three steps

`menisk status` is read in three steps that know nothing of each other, so that any one can change alone.

### Reading

`app/queue-status.ts` gives one view of the queue. `settledView` is the one-shot answer: it first takes each job that nobody watches one step further in its stop, and frees the places that ended, as the queue does. `seenView` is the live one and decides nothing: it opens `openReading` (a `read` connection: a deferred transaction), stops nothing and frees nothing.

The queue uses the default rollback journal, not WAL, so that reading holds a shared lock for its few milliseconds and a writer waits for it (a reader waits at most 500 ms for a writer, the act `live`, and the screen keeps its last picture while it does).

No queue file is an empty queue for every store, writer or reader, decided in one place (`Connection` in `adapters/connections.ts`); only a store that opened a file can lose it, and a stand-in for no queue reads the queue a run makes meanwhile: a reader of a missing file gets an empty in-memory queue with the same schema, makes nothing, and reads the real one once one is made; a reader whose file is deleted or replaced while it reads gets no answer (`NoAnswer`, for a transaction and for `readRuns` alike) and asks again at its next reading, so no reading retries itself and the screen keeps its last picture (it waits out five readings in a row that got no answer); a file with nothing in it yet (the schema is made a moment after the file) is no queue yet, and a file that was not there when the open failed and is now is read again.

One reading is one transaction and one clock: the jobs, the steps (`HistoryReading.finishedSteps`) and `now` come together. What lives is shown (`isAlive`, from what the view already reads) and what admission counts is counted (`!isFree`: the queue, the wait reasons, `expected`, the bar): a job whose place is free and whose command or container lives is in `SeenView.running` with `counted: false` and its measured memory, and out of the queue.

Three labels, which cannot overlap, say why nobody watches it (`Stranded` in `domain/end-of-place.ts`, keyed by job id): left behind (a command at its limit, no stop asked), abandoned (processes held that nobody watches, which the steps of the sweep end) and cannot be read (holdings unread: no clock, never due). `judged` in `app/end-places.ts` is the one place that applies the sweep predicates; the sweep (`sweep`) and the screen (`placesSeen`, which reads who is held in the same transaction) both call it, so they cannot differ. The printed `status` sweeps first and shows the sweep's result.

`app/session-view.ts` groups the jobs by session (`groupBySession`, pure) with the steps of the same reading and the facts the agents give. The steps come from an index on the session of each history row (`history_session_session`): one query lists the sessions that have a recent row, then each session reads its last rows through the index. The first id of the window, read once, bounds both, so neither walks what is older; `tests/adapters/queue-store.test.ts` holds this on the query plans.

Measured on a temporary home, on a Mac under load (load average 18 to 21): one live reading of 200 waiting jobs, 50 sessions and 10,000 steps, all of the last hour, holds the database a median 3.3 to 5.0 ms over three rounds of 200 readings. The screen reads once a second.

The screen keeps nothing awake. It writes nothing in the queue, but, outside it, the counts of its own waits. It costs the queue next to nothing: a reading takes a few milliseconds of processor time, and the database is held for well under a millisecond.

A queue that a writer keeps is waited for, at least 5 seconds: the screen keeps its last picture meanwhile, and ends with a failure only when its readings get no answer for that long in a row. With no queue yet, it picks the queue up once one is made (see [Who makes the queue](#who-makes-the-queue)), and `status` tidies one that exists. Before the screen opens it brings an older queue to the current schema, as the printed `status` does when it stops what a run left behind and frees the places that ended. A queue is one user's: a process of another user reads as ended on macOS.

The screen stops nothing: the next `menisk run` (every run sweeps on arrival) or `menisk status` does. A place is freed when the last wait passed after the KILL of its stop.

### Who holds the memory

`status` asks it, printed or live, only when the pressure is not normal: no other process is measured otherwise. A waiting agent, `explain` and the hook are told nothing of it. `app/memory-holder.ts` is the one door; `holderOf` (`domain/holder.ts`) is the pure rule.

- **What this user may not read.** macOS refuses the footprint of another user's process, so one such as `fseventsd`, however much it holds, was left out without a word. `/usr/bin/top` is setuid root and tells it: `System.othersMemory` is the one reader of it (`adapters/macos/top.ts`), bounded by 6 seconds, and empty when `top` does not answer, starts no more (a sandbox) or changes its format. `status` then says what it said without it. A figure of `top` is a whole number with its unit, so 22 GB is known to about 1 GB. On Linux the status of any process is a file that any user reads, so the port answers nothing there.
- **When it is asked.** A reading takes about 2 seconds and 0.84 seconds of processor on a loaded Mac, and asking for one process saves nothing. The printed `status` waits for it once, before it opens the queue. The screen never waits for it (`watchOthers`): under pressure one reading is in flight at most, a new one no sooner than 60 seconds after the end of the last, a look uses the last one that answered for 3 minutes at most, and leaving the screen ends the reading. Many that ask at once slow one another down: on a loaded Mac 10 `status` at once took 4.4 seconds each, and of 20 about half had no answer of `top` within its 6 seconds. The queue decides nothing from it.

- **The order.** The processes are listed first, then the queue is read: a job that starts meanwhile is known as ours, and a process that ended meanwhile reads as needing nothing at the second reading below, so it counts in nothing.
- **The family** of the queue is, for every row of that reading, those whose place has ended included, its `menisk run`, its guard or command and what it holds, what its stop found included, with every program on its way out, which the notice of stuck programs tells of. The `caffeinate` of a `menisk run` on macOS is not in it: it holds 2 MB. A daemon that left its job by a double fork counts as outside. A process that outlives its KILL past the last wait loses its row once a sweep frees its place, and may then be told as outside; macOS still keeps it in the family while it is on its way out, Linux has no such mark.
- **A program** is every other process that runs the same program file, or a file of the same outermost `.app` (`domain/bundle.ts`: a `.app` with its `Contents`), whatever its name and its parent: an orphan has none. Only a process whose file cannot be read stands alone.
- **The holder** is the program that holds most, if it holds more than all the running jobs together, as the same `status` read them. There is no threshold: it answers "is it the queue?". That sum is what each job holds in its container, or below its command: what only the record of a stop found is of the family, and counts in no sum. If the memory of a job cannot be told in full, or the processes cannot be listed, nobody is named.
- **Always the largest** of those that are told. Every process is listed with a cheap figure, or with that of `top` where this user may not read it, and a process counts for the smaller of that one and of the measure of the jobs, and for the listed one where that measure may not read it: the listed sum of a program so bounds what is kept of it. Programs are read with the measure of the jobs by falling bound, until none left can pass the best one read, or the jobs, and a program is left as soon as what is read of it, with the bound of the rest, cannot pass them.
- **Its name** is worked out last, for showing: that of the bundle, else of the file. It keeps only letters that show, digits, spaces and `._+-`, the rest is `?`, and is cut at 32 characters: it is a text from outside that a person and an agent read. A version, as an installer names a file (`versions/2.1.290`), or a name with no letter is not shown. No path, argument or folder is told.
- **A program of macOS** is one whose every process this user may not read and runs a file under `/System/Library/`, `/usr/libexec/`, `/usr/sbin/` or `/sbin/`, where nearly all that macOS runs for itself is: most of its apps, which a person opens, are elsewhere. `status` says that only an administrator can stop it, and that a restart of the Mac starts it afresh. No output gives a command for it: restarting such a service alone is not proved safe, and an agent that reads a command takes it for an order. The [user guide](usage.md#menisk-status) gives it beside its cost.

The cheap figure is `System.ownMemoryOf`: the physical footprint on macOS, as Menisk reads it elsewhere, and on Linux `RssAnon` plus `VmSwap` of `status`, one small file that any user reads, with no walk of the page tables, which leaves out shared memory and tmpfs. The second reading is `System.memoryOf`, and the sum of a program is `gbOf`, that of the jobs `together` (`domain/memory.ts`). A figure is not exact either way: memory that processes share since a fork is counted for each of them by the footprint of macOS (200 MB and 4 children that only read it show 1.07 GB), and what neither tells is left out. The cost of the cheap figure on Linux is printed by `tests/adapters/linux-live.test.ts` on the machines of GitHub.

### Layout and what is shown

`cli/status-threads.ts` is one pure function from a reading (`ScreenData`) to a `Doc`: the answer, the bar of the memory, one `thread` block for each session. Its `Step` values say what to draw, never how. Neighbours share a step when they are told alike: by their class, or by their line when no rule describes them, which is cut to the window before it is measured. A new layout is a new function of the same data: neither the reading, nor the refresh, nor the terminal handling changes. For a person, `thread.ts` draws a `thread` side by side from 100 columns and stacked below, and `bar.ts` draws a `bar`, its arithmetic in cells apart and pure. `pipe.ts` writes a `thread` as one line, but the one-shot `status` is `statusDoc`, the queue in one table, for everybody: the threads are only for `--live`.

The headline counts what holds a place and then says what still runs without one (`Nothing holds a place; 1 still runs, its place freed.`), so it never says nothing runs above a row that does.

The bar is counted as the queue counts it: the share each running job holds, then what is free. `in use` is a second fact that never decides what is free. When the window is short, the key lists the first jobs and says `+N more`.

Steps of the same class and outcome that follow each other are one line, with their count and their total time, and passed or failed is never said by colour alone. At most three lines stand in each part, the line that says for how long a job may be passed among them, `+N more` for what waits beyond. A command that its `menisk run` left behind (left behind), a job whose processes nobody watches any more (abandoned) and one whose members could not be read (cannot be read, asked again and never given up) show as such. One whose place was freed is still shown, with its place freed, and counts for nothing in the bar, the queue and the reasons. Sessions that run or wait come first, then the others, the most recent first. If the terminal goes away (a closed window), the screen ends. `menisk --help` says that `--live` is for a person, not an agent.

The swatch of a line of the key is the glyph of its part in the bar, so the link reads without colour.

### The terminal

`cli/terminal/screen.ts` is the only file that knows the alternate screen and the caret, and `cli/terminal/writer.ts` is its one writer: an asynchronous stream on the output, so that a terminal that stops taking output (a frozen window) leaves text waiting while timers and signals go on (`process.stdout.write` and synchronous writes freeze Bun's whole event loop there). A screen draws a new picture only when the writer is idle.

Every cause of an end goes through one function, `finish` (`q`, Ctrl-C, TERM, INT, HUP, the loss of the terminal, a reading that throws, a drawing that throws): the first call wins, the rest do nothing, and the screen never exits the process. Its phases are running, suspending (Ctrl-Z, the terminal is being given back), suspended, ending and over, and `phase.ts` is the one table of what may follow what (a SIGCONT while the terminal is still being given back resumes nothing, and a reading that was in flight across a pause and a resume is dropped by `loop.ts`, whose every `stop` ends a run). The listeners (signals, input, resize, exit) stay until the give-back and the last picture have settled, so a signal during them is one more ending that does nothing. A reading is used only while the loop runs: one that ends after a pause or an ending neither draws nor fails.

The modes of the terminal are a port, `TerminalModes` in `domain/terminal-modes.ts` (`take`, `giveBack`), given to the screen by `status.ts`: `adapters/terminal-modes.ts` chooses the C library of the system, and `adapters/posix/terminal-modes.ts` changes the modes at once (`TCSANOW`), and asks again when the call may only have been interrupted (a change made from the background stops the process, and answers as a refusal once it is continued). `setRawMode` first waits until the terminal has read all that was written: on macOS a frozen terminal then held the process for ever, deaf to every signal, for a few bytes.

Giving the terminal back waits at most 2 seconds for it to take the bytes that do it, and its modes are always put back. Nothing more is asked for from the moment it begins: what is typed meanwhile stays in the terminal for whoever has it next, the shell of the person. A terminal that did not take it in time is stalled, a fact of the writer (`terminalStalled`, which the writer alone learns): the screen then writes nothing more, and `main.ts` ends the program at once with the code of the command (`forThePerson` for a message meant for the person, `catchAll` for a crash, neither printed: nothing can be written to that terminal; both are decided once in `main.ts`, from the entry of the command that ran, and a status that ends by a signal has the code of a shell, 128 and the signal's number, from `exitCodeOf` in `domain/signals.ts`, which `PassedThrough.signalled` reads for the screen and `domain/exit-codes.ts` for its table), since a write that waits holds the process. `q` and Ctrl-C keep their pass on a stalled terminal, the signals keep their status, and a Ctrl-Z that finds the terminal stalled ends the screen as lost (129), since the write that waits cannot be cancelled and would hold the process after it is continued.

The program ends in one module, `cli/end-with.ts`, which `main.ts`, `menisk run` and its guard call and which a test keeps. It gives the terminal back after `q`, Ctrl-C, TERM, HUP, an error, and around a suspend and its resume; a frame is written in one piece and only when it changed; a line is cut to the window (`clip`), the sessions that do not fit are counted (`status.ts` keeps the largest number of sessions that fit), and the footer is always shown. When the screen is left by `q` or Ctrl-C, the last picture is printed once.

A window that goes away (a write error `EIO`, `EPIPE` or `EBADF`, or the end of input) ends the screen too: the terminal is restored and the process exits, it never spins. `cli/terminal/loop.ts` is the one refresh loop: one reading in flight and one timer, so a suspend and a resume cannot start a second.

The screen is asked for, never guessed: `menisk status --live`, with a terminal for both input and output, `TERM` not `dumb` and no `--json` (`interactive` in `terminal.ts`, decided once). Otherwise it prints once and says why on stderr. `menisk status` alone never opens it, so an agent always gets one answer.

### Sessions

The sessions are named, and their state told, by the agent when it can say. For Claude Code that is `sessions/<pid>.json` in its folder (`Agent.sessions`), a file that is observed and not documented. Only what was seen is understood: `status` `busy` is `working`; any other value, or none, shows nothing. Nothing makes it say that a session waits for the person until that value has been seen in a file. A file is believed only for a process proven to be the one that wrote it (its program is the agent's and its start time, from `ps`, is the one the file records, the answer of `ps` kept for the life of the process), only when it is a regular file of at most 64 KB, and at most 200 files are looked at. `--json` and the pipe never read the files.

The line an agent reads while its command waits is built in `cli/wait-line.ts` and handed to the queue, which knows places and not units.

Tests: `tests/cli/golden.test.ts` pins every command's blocks in the pipe, at 76 and 100 columns, with colour and with `NO_COLOR`, the live screen included; `tests/cli/status-live.test.ts` runs the real program on a pseudo terminal.

## A job and its processes

A command that an agent runs through `menisk run` with no controlling terminal runs in a job container: the processes it starts stay together, whatever their process group, and end together.

| How the command is run                                                                               | Container                                                                          |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Claude Code, Bash tool; Codex, shell tool without a terminal; any agent with no controlling terminal | yes                                                                                |
| Codex, unified exec (the command has a pseudo terminal)                                              | no: it keeps the way of v0.2.0, the terminal gives it its signals                  |
| A person's terminal                                                                                  | no: Ctrl-C, Ctrl-Z and the input reach the command through the terminal, as before |
| A job started inside a job                                                                           | no: it belongs to its parent's                                                     |
| No guard can be started                                                                              | no: one line says so, and the command runs as before                               |

### The container

What an agent runs through `menisk run` ends with its wrapper: Claude Code's Bash tool and Codex's shell tool run
`menisk run` with no controlling terminal, and both kill a wrapper outright (SIGKILL, alone or with its group) on
a time limit or a cancel. Until containers, such a command went on with the place held for it, up to its limit.
Now the operating system keeps the processes of a job together (`src/domain/container.ts`, the port `containers`
of `System`).

On macOS and Linux a container is a session (`adapters/posix/`, one adapter for both systems, loaded only by
`macos/` and `linux/`). The wrapper starts `menisk __guard <protocol> -- <command>` with `setsid`: the guard
leads a new session, and the command is started by it, in the same session.

One rule says what belongs to
the job (`heldBy`, in `domain/processes.ts`, pure): a process is a member while a chain of parents joins it to
the roots (the processes of the guard's session in a container, `insideOf` in `adapters/posix/sessions.ts`; the
command at a terminal), each not older than its parent. A start that cannot be read does not say it is older,
so that process is a member. So a child that calls `setsid` while its parent lives (a browser started by a test
runner, Node's `detached: true`) is still the job's, and its memory is counted and stopped. A daemon that left
the session by a double fork with `setsid`, whose parent ended, is not part of the job: it is reparented to init, spared, and holds no
place. The same rule serves the memory of a container (the peak, `status` USES) and every stop, in a container, at
a terminal and in the sweep (a command's memory at a terminal too).

A stop owns what it found until its end: its `Roster` (same file) makes
each look, and holds from the roots of now and from every process found by an earlier look that still lives (same
pid, same start), because the first TERM may end a shell and orphan its children, which may start others meanwhile.
It keeps nothing from before the stop, so a child that left before it is never touched.

At a terminal the command is a root only while it has not ended (it is
reaped, so its pid may be another process's: practically never between its end and Bun noticing it), and the stop needs no list of the processes to end it. A signal the wrapper received goes to the group of the
command only, as without a wrapper; the end that follows reaches every member.

Members are read from the system: `getsid`, `getpgid` and the parent through `bun:ffi` on macOS, the fields of
`/proc/<pid>/stat` on Linux. Where `hidepid=1` refuses the files of a process of another user, its session and group
are asked of `getsid` and `getpgid`, which need no right over it: it may be ours (`sudo`, a setuid program), and in
the session of a job it is a member that lives and whose memory is not told. Its parent is not told, and where those
two calls are refused as well it is left out. One of ours that cannot be read is `NoAnswer`.

A number is told again by the system to another process once a session ended, so a container is its leader's
number and its start, stored as `kind` and `value` (`id:born`) in `job_container`, a table of its own that
older versions do not know (rows added with the job, deleted with it; a row of a job that an older version
freed is forgotten by the next act that changes something, which is harmless: it holds no place). A system that cannot tell throws `NoAnswer`, never "none".

When no process has the leader's number, the start says whether the session can still be there: a row of another
boot of the machine holds nothing (`ofThisBoot`, one in each system's adapter: on Linux the boot id and, since a
container that restarts keeps that of its host, a start not before that of pid 1; on macOS the boot time). Where
`hidepid` hides pid 1, the boot id alone tells. Within one boot, a number given again to a session whose own leader has ended
too needs a whole turn of the pids between two looks, and is not told apart.

A clock moved on macOS can mislead this test of the boot: see [Known limits](#known-limits).

### Hidden processes on Linux

On a Linux whose `/proc` hides the processes of others, a command of a job that runs as another user (`sudo`) is, with `hidepid=1`, a member of its job whose memory is not told. It is not seen at a terminal, nor in a session of its own, even while its parent lives: `/proc` does not tell its parent. One that has ended and that nobody reaps stays a member until it is reaped: a stop finds it still there, and holds the place until 30 seconds after the KILL. With `hidepid=2` or `ptraceable` it is not listed at all, so it is neither counted nor waited for. A process that is not seen, in any of these cases, leaves the sum of its run looking complete: passes of such a run can lower the price of the command.

### Views of the processes

A pid means something in one pid namespace only. A sandbox with its own process numbers and its own `/proc`, or a
container, that shares `~/.menisk` finds no process under the pid of a job outside: it took the job for ended and removed
its row, and a second large job could start on top (seen on Linux with `bwrap --unshare-pid --proc /proc`, v0.19.0). So
each row of a job says in which view it was written (`job.view`), and a program reads, judges, frees, shows and writes by
run only the rows it can judge (`judges`, `src/domain/processes.ts`): those of its view, and those with none. No lock and
no claim. This holds for the rows of `job` and what follows them by id, not for [the rest of the queue](#known-limits).

- A view (`System.view`) is the pid namespace on Linux (the text of `/proc/self/ns/pid`), one constant on macOS. The boot
  is not in it: the start of each process names it already. The first namespace of a machine has the same number at every
  boot, so a plain machine reads its rows of before a restart as its own, and ends them.
- A program that cannot tell its view judges every row and writes none, as a version without views does: its `/proc` is
  that of another namespace (`/proc/self` is not its pid, or is not there), or the link of the namespace is absent or
  refused. In the first case it reads the processes outside, so it still waits behind their jobs, and its own rows hold
  the start of whatever process has its number there. In the second, with a `/proc` of its own, it sees nobody outside and
  still takes their jobs for ended. A reading that fails this time is a missing answer, never no view.
- One function reads the rows of `job` (`rowsOf`, `src/adapters/queue/jobs.ts`), and it gives the judged ones alone.
  `tests/architecture.test.ts` lists every string of the queue that names the table. A write by run looks for its row among the
  judged ones too: two namespaces can give two runs the same pid and the same start.
- A row is removed only by a program that judges it. A boot id does not tell that a view has ended: a container can be
  given a `boot_id` of its own on the kernel of its host (`systemd-nspawn`, LXC with `autodev`).
- The row of a namespace that ended stays, and counts for nothing. The kernel gives the number of a namespace again, so a
  later one of that number reads the row as its own: its start matches no process, and it is ended. A container that is
  started again with another number does not end the rows it left.
- Each such row is still read: one read of the running and waiting jobs takes about 0.1 ms more of processor with 100 of
  them, and about 1 ms more with 1,000 (a Mac with an Apple chip).
- `status` says nothing of the rows of other views: some are of sandboxes that were killed.

The price: a sandbox starts its jobs without waiting for those outside, and the other way round.

### The guard

The guard has no access to the queue. It reads one socket (its fd 3, a socket pair made by `Bun.spawn`): the
wrapper says `go` once the job is recorded, the guard says `ready` first and, at the end, `processor <ms>` (the
processor time of the command, when the runtime tells it) then `status <n>`, and exits with the same status: it never gives itself a signal, so what the caller sees of a command is what it
would see without a guard (tested for 11 signals and three exit statuses, on both systems). INT, TERM and HUP
sent to the group of the session reach the command, not the guard, which lives to report.

When the wrapper dies, the end of the socket tells the guard: it gives its command TERM, then KILL after
`GUARD_GRACE` (2 s), group by group, its own group last. Only a report from the guard proves that a command
ended. A guard that exits with no report (killed alone) is "unwatched": the wrapper, alive, stops the
session by its members and says so, and nothing is counted as passed or failed.

One start sequence, with no branch on the system: the guard is ready; the job is recorded (`hold`: the
place of the guard and its container in one transaction, retried on a busy queue only, up to the minute of the act `start`); `go`.
The critical writes (the hold and the end of the job) retry on a busy database (`whileBusy` in `app/while-busy.ts`); the
other errors of the store take the path beside the queue as before. A guard that does not start, does not
answer in 10 s or speaks another protocol gives no container, said once on one line, and the command runs
as it did before containers.

The guard does not hold the job's output and errors before it has proved the protocol: it is started through
`sh -c 'exec ... 4>&1 5>&2 >/dev/null 2>&1'`, so an older menisk that does not know `__guard` prints its help
into /dev/null, and the guard gives fds 4 and 5 to the command.

The guard forces its own group at a look with nothing outside it, and once its stop is over: the command shares
that group, and the group ends the guard, which has to see the rest gone first.

### Starting a command

A command has one start, `startProgram` (`adapters/start-program.ts`), called by the guard and by `launch`, always in
the folder of the job. A start the system refuses is never thrown: `domain/start-failure.ts` is the one home of why, of
the line that says it and of its code (the folder first, 1; no such program, 127; anything else, 126). The wrapper
sees a command that ended at once, so its place is given back and its history written as for any other. A guard that
cannot be spawned in a folder that cannot be entered is not said: the start that follows says the folder.

The folder Menisk stands in is read by `currentFolder` (`adapters/folder.ts`) only. Run from the sources, Bun starts a
script in a folder that is gone or shut: that folder has no name left, `domain/start-failure.ts` says it as for any
lost folder, and `cli/main.ts` ends with its code.

An interpreter that is missing or cannot be run is said by `nice` where the command is started with it ([when it is not](#two-systems)); without it, by Menisk, with 126. `menisk run` typed in a folder that is already gone or cannot be entered never gets as far as Menisk: its runtime says so, with 1. Run from the sources, the line and the exit code, 1, are Menisk's.

A job gets the environment of its caller, plus `MENISK_RUN`, `MENISK_JOB` and a limit on the workers of
test runners, which start one per core by default, each with the whole program in memory. vitest reads it from its environment, jest only from its arguments, so `--maxWorkers` is added to a line whose program is jest (`runOf`, the reader the rules ask too), and to no other: not to a path that ends in `jest`, nor to `yarn jest` or `npm run jest`, which may be scripts of the project, nor to `npx -c jest` or `bun exec jest`, which hand a line to a shell. A path into a package, as `bun node_modules/.bin/jest`, is that file and no script. It stands before a `--` that jest is given, and past the one that `npm exec` keeps for itself, added when the line has none. yarn 1 keeps for itself the options that follow `yarn exec jest` (1.22.22, 30 Dec 2026): the option is added and jest never reads it, so it starts its own number of workers. The threads of one program share its memory
and are not limited: held to one thread on a machine of 2 cores, a type-check needed the same 3.3 GB for 2.3 times as long (38.0 s against 16.6, 28 Dec 2026). With no limit on the workers either, the same work of five agents was done sooner in 15 rounds of 20, by about 1%, for the same memory, but on 4 processor threads: the limit stays until it is measured where a runner would start nine. The installed command is a binary compiled without the `.env` of the folder; see [The program](#the-program).

The terminal path is unchanged: a wrapper with a controlling terminal (opening `/dev/tty` works) keeps
the way of v0.2.0, where the terminal itself gives Ctrl-C, Ctrl-Z and the input to the command. A nested job
(decided on the turn outcome "inside") never makes a container.

The seams for Windows: the port gives facts (a terminal, a container created, the members, their memory, the
identity of the command) and the application decides. `Containers.enter` is the first step of `menisk run`,
before anything is started (`judgedCommand` runs `git`): nothing on macOS and Linux, the join of the job on
Windows. `tests/architecture.test.ts` checks the order in `app/run-job.ts`.

### Stopping a job

A job is stopped by one ladder (`adapters/stop.ts`): TERM to what the job holds, a look every
`LOOK_EVERY` (100 ms) until a listed look finds nothing left, which ends the stop with no KILL stamped, or `grace` is over, then KILL to what each look finds, until one finds
nothing or `FORCE_LANDS_WITHIN` (1 s) is over: a killed process lives on for about 14 ms for each GB it holds.
macOS stops listing it before that memory is back, so a place can be given back that much early.
One act is all of it, private to that file: a look, what it found
written down, then the signal made from that very look. `climb` makes it over and over and is the only code that
waits for a job to end; `stepOnce` makes it once, for a sweep, and gives back the signal to send. Nothing else asks
or forces (a test keeps it).

What is looked at and signalled is a port, `Steps` (`adapters/stop.ts`), with one adapter
for a container (`sessionSteps`, in groups) and one for a command at a terminal (`commandSteps` in
`adapters/processes.ts`, in processes, children before their parent).

When the wrapper asks to stop (time limit, runaway, signal), it first gives the signal it received to the group of the
command, except a TERM, which the ladder gives (`forwardedBefore`: in a container the command hears a TERM
once, and a program that force-quits on a second one is not forced; at a terminal the wrapper never forwarded,
so it was once already). Then the ladder gives TERM once to every member, whatever it did with the forwarded
signal (a job in the background of a shell ignores INT, a program under nohup ignores HUP: both still get
their TERM), and KILL to what is left after the grace of 10 seconds.

"Once" is per `menisk run`: a job that holds another
`menisk run` has its inner command stopped by both. The members seen are kept from one look to the next
(`Roster`, by pid and start) because the first signal may end the shell that started them; their group is read
again before each signal. A member that cannot be signalled (its start cannot be read and another user owns it)
holds the stop for the grace and `FORCE_LANDS_WITHIN` more.

A stop that ends with something still there gives itself back (`climb`), and the run does not end its place:
`settleRun`, in the one transaction that ends a run, keeps the row and writes the stop, so a job whose record was
refused all along is still one that was asked to stop. `menisk run` says `something of it is still there after the
stop: its place is held until that ends, or 30 s after the KILL`. The sweeps end such a place by the rule they
have for every other. The history and the exit code of the run are told by the run alone.

A look says whether it listed the processes. One that could not (`NoAnswer`) holds what the `Roster` found and still
lives (`Roster.unlisted`), and the command or the leader of the container, and never says that nothing is left: it
cuts no grace and ends no stop. The wrapper says it in one line (`say`); it and the guard take the group of the
leader while it answers, since it is their child and their own group, and a sweep only while the pid and the start of
the leader are still the ones of the container. A process whose group the system does not tell is signalled alone.

One stop has one record, its row in `job_stop` (a table of its own that older versions know only in part): when it
was asked, when its KILL step was first due, and every process that its looks found, a pid and its start on each line.

A
`menisk run` writes it as it stops its own job, a sweep as it stops another's (`StopRecord`, `domain/stop-record.ts`;
one adapter, `app/stop-record.ts`; one writer, `Jobs.keepStop`). The ladder hands it over after each look and
before the signal made from it, and only news is written (`StopLog`, which keeps what the record last took, so
what it refused is told again): a stop that a TERM ends costs one write. The
act waits for no lock (`stopRecord` in `ACT_WAITS`): a busy queue is asked again at the next look, and no signal
waits for it. The end of a run deletes the row with the job, unless its stop left something. The guard has no
record, nor has a job beside the queue or inside another, and a sweep writes its own step (`NO_RECORD`).

A `menisk run` that is killed while it stops its job (a time limit, a runaway, a signal) leaves what the stop found in the queue: the next sweeps go on with it at once, without waiting for the time limit, at a terminal too.

### A place, and the job inside a job

A place belongs to the wrapper and to the command it started: each row carries the pid and the start time
of both, and a row whose two processes have ended is not counted by the decision, and the first poll or `status` that
sees it deletes it. So
a wrapper killed outright does not free the memory its command still uses.

A place always ends (`src/domain/end-of-place.ts`). While the wrapper lives, its own timer rules, which
counts the time the machine is awake and not the sleep of the Mac: at the limit it stops the command, TERM then KILL, waits
`FORCE_LANDS_WITHIN` at most after the KILL for the end, and leaves. A command run from a terminal has no container (the table above): once its wrapper
is gone, the sweeps (every `menisk run` on arrival, and `menisk status`) ask the process tree of the command to end once
the limit has passed on the clock, and force it 10 seconds later. A command in a container has its guard: see [The guard](#the-guard). While something of a job lives, only its stop gives
its place back, 30 seconds after the KILL even if something survives: macOS still counts that memory, and holds
new jobs back. With no stop written, however long after the limit, the place is held until a sweep has asked.

A job inside a job uses the place of its parent. `MENISK_RUN` in its environment names the `menisk run` it
was started by, and `MENISK_JOB` the row of that run. While that run lives, or while that row is still among the
running jobs once the sweep has freed what is gone, the inner job starts at once, with its own rule, refusals
and time limit. It has no place of its own, on purpose: see [Known limits](#known-limits). A row whose stop left something is
such a row until that stop is over: what a survivor starts is part of what the stop ends, so it starts at once, in
the place its parent still holds, and the stop finds it with the rest.

### Jobs that nobody watches

A job is watched (`isWatched`) while its `menisk run` lives, or in a container while its guard lives and is not
overdue: 10 and 30 seconds after the limit, or after a stop was asked, whichever comes first, so that no later ask,
a sweep's own included, makes it watch again. A guard that was stopped
(SIGSTOP) is overdue in time, so it keeps neither the place nor the command; until then, and until a stop of its job
is over, a guard that lives holds the place.

A job that nobody watches and that holds something is ended by the sweeps (`isAbandoned`): a stop already asked goes
on at once, a command left behind at a terminal is asked at its limit, and what a container holds with no stop asked
waits for the limit plus the last 30 seconds (a container whose two watchers died together, `pkill -9 menisk`). What
a stop found that still lives holds the place, as the members of a container do.

Such a stop goes in steps that never wait: TERM, then KILL at each later sweep once 10 seconds have passed
(`stepDue`). `sweep` (`app/end-places.ts`) first looks and judges with nothing held. Then, for a job with a step due
or with news for its row, one transaction does it all: it reads the row again, looks, writes the step and what was
found, and commits; the signal made from that look is sent after the commit. So a sweep signals nothing that is not
written first: its only memory is the row, and the written row is the claim of the step, so two sweeps give one
TERM.

The listing of the processes is made under the write lock, for such a job only: on a Mac with 660 processes
at a load of 27 to 40 the whole transaction took 2 ms at the median and 17 ms at the 99th percentile (300 runs,
24 Dec 2026). It reads the system with calls that do not wait, so it can be slow and not hang: the other writers
then wait within their own limits, and a sweep that is killed lets the lock go. A process whose start cannot be
read (a setuid program on macOS) is in the look, so it is signalled, and never written: the next look finds it again
through its session or its parent.

A session number is given again by the system only after a pid wrap; the leader
and its start name the session, and each process its start, so a stranger is not signalled. Members are read only
for jobs that nobody watches.

The place of such a job is given back when a sweep finds nothing, or 30 seconds after its KILL step was due
(`isEnding`, `isFree`), whatever could be read since and whatever is left of the time limit. The step is written
when it is due, a look that could list nothing included, so a job whose processes cannot be read ends by the same
rule. Until then every sweep that finds something left gives it KILL again, under the write lock: a waiting `menisk
run` sweeps at each ask. So a process that no KILL ends costs that lock for 30 seconds at most. Measured with 10
waiters: one TERM as before and the 10 seconds of grace never shortened, but KILL sent about 350 times in those 30
seconds instead of 150 when every waiter asked after 2 seconds, and the lock held 1.9% of the time instead of 0.7%.

### Memory, and the guard

Memory is measured. The wrapper reads the memory of the process tree of its command at once, then
again after a pause (`pauseAfterLook` in `src/domain/memory-watch.ts`) of 250 ms at least and 2 seconds at most: in between, 50 times what the look
took, since a look slows a large program (see [the cost of one reading](#two-systems)), but no more than an eighth of the time the command has
run, since one that has just started may be over soon, and what is not seen of it is booked too low the next time. It counts what was compressed or swapped; the resident size does not, and
showed 0.3 GB for a type-check that needed 4 on a full machine. On macOS the sum counts shared anonymous memory
once for each process that maps it (a page shared by copy-on-write counts once): a job whose processes share
such memory reads larger than it is.

A runaway is stopped. A command that stays above 1.75 times the memory at which the machine kills
(`System.ceiling`) for 1 minute of awake time, while the pressure of the system is not normal, is stopped by the stop of a time limit
and ends `runaway`: exit code 137, and a line on stderr with the figures. The rule is `memoryWatch`
(`src/domain/memory-watch.ts`), one pure judgement for each sample, counted on the awake clock
(`src/domain/streak.ts`) and never in samples. A measure or a pressure that is not read this time ends the count. A ceiling that cannot be read, or a pressure that is
never told (`unlessNeverTold`), turns the guard off for the run, with one line on stderr: in doubt the work passes.

The guard saves minutes, it does not prevent the harm: the pressure is often already
at warning before the share is reached. The memory that kills is the RAM and, on Linux, the smallest `memory.max`
of the container: never `memory.high`, which only throttles, so a job in a slice with a `memory.high` is not
judged against it. Where a limit kills, the kernel usually ends such a job first. The port is the contract
for a system Menisk does not run on yet; no other system is claimed here.
- A runaway teaches nothing to the estimate: its peak is the threshold of the guard, not what the command needs
  (`teaches` in `src/domain/history.ts`). The next run of the same command starts normally; nothing books it
  alone.
- A job abandoned by its dead wrapper is not watched: the sweep stops it at its time limit. A `menisk run`
  inside a job is a member of its parent's container, so the parent counts it in its sum: both watches may
  fire, and the parent records the runaway. Every command is launched with a watch, beside the queue
  too.
- For each run, `history_strain` keeps the longest awake span above the memory at which the machine kills with the pressure
  not normal, and the pressure at the peak, for the next decision on where the line is. It is one of the
  `ANNEX_TABLES` of `src/adapters/queue/queue-schema.ts`, the tables beside `history`, all pruned by the one rule of `annex`: rows whose id is below that of every row of `history`.

### Exit codes, and what is said at the end

Once the command runs, its own exit code is what the caller gets. A queue that cannot record it says so on
stderr. A command never ends with a number: it ends with a name of the table of its protocol (`EXIT_CODES` for
`menisk run`, `HOOK_EXIT_CODES`, `GUARD_EXIT_CODES`) or with the status of a program it ran (`PassedThrough`).
The converter of each table (`Exit.run`, `Exit.hook`, `Exit.guard`, in `domain/exits.ts`) makes the number, and
`cli/end-with.ts` is the only place that gives it to the system. An error that escapes a command ends as the
`crashed` or the `told` of its own table, read from its entry in `cli/commands.ts`. The architecture test counts the
places that end the program and the readers that make a status.

What Menisk says on stderr waits for its reader, as the output of any program does: with `menisk run -- job 2>&1 | less`, the command ends once its last line was read. The place of the job is given back before that, and a signal ends the wait after 2 seconds at most, with the same exit code.

## A queue that cannot be used

A queue lost to many jobs at once must not start them all. `orBeside` (`src/app/beside.ts`) is the one door to what
needs the queue and the one home of the wait, with two callers: the naming of a command (the key, the
name of the run) and each poll of `waitForTurn`, which keeps its row. On `Unusable` (`src/adapters/no-answer.ts`, made by `unusable` of `database.ts` alone),
or on `RefusedFact` ([a fact the system refuses](#a-fact-the-system-refuses)), a job takes the one place beside the queue, the port `PlaceBeside`, or waits `POLL` and asks the queue again, so that a queue
put right takes its jobs back. A bare `Unsupported` is a machine that can never be read: the command starts at once.

A run that the system never names starts at once, beside the queue (`named`, `src/app/beside.ts`): the name is what its command carries, and a `menisk run` inside it that could not be told that
it is inside would wait for a place that is held until it ends itself. One that only fails to be named this time says so
and ends, its command not started: asked again, it may have its name. A run asks its name before the key and the queue,
in one place (`src/app/take-turn.ts`), and keeps what it was told: asked again at the start, a name that fails then would leave the
command with no mark.

Some commands start at once, beside the queue, with no place to wait for: on a system that cannot be read, where the
run is never named, or where the home folder cannot be locked (no `HOME` folder there, or one that cannot be opened). On Linux a home on NFS is expected to be one of them, as `flock(2)` asks there for a file open for writing, which a folder cannot be; this was not tried.

- The place is an exclusive lock on the home folder, opened read only: it is there before anything of Menisk is made,
  so a home that cannot be written carries it and nothing is left behind. Two `HOME`s are two queues and two places.
  The system takes the lock back with its holder, killed or not, so it is never given back and never swept. The
  descriptor is not inherited by the command.
- `src/adapters/posix/place-beside.ts` owns the descriptor and the reading of the answer: `held` is `EWOULDBLOCK`,
  read right after the call, and anything else is `impossible`, which starts the command. `macos/` and `linux/` only
  bind `flock` and the address of `errno`.
- Two variables mark what a command runs in (`src/domain/job-mark.ts`): `MENISK_RUN`, the pid and start of its
  `menisk run`, and `MENISK_JOB`, the id of its row. A run with no row keeps the `MENISK_JOB` it inherited, so
  that an older version below it still finds its parent. A job is inside another when the named run lives
  (`runLives`, `src/app/job-mark.ts`), or when the named row is still among the running ones after the sweep of the
  poll (`decide`): whether a row lives has one judge, the sweep, members of its container included. With no queue,
  only the run can be asked about. The hook and `explain` ask about the run alone (`insideJob`), the hook only of a
  line it looks at, before anything is judged. A variable says nothing by itself: a program that outlives its job (a terminal
  server, an editor, a daemon it started) keeps it for good, and every agent opened from it. A job whose mark names no
  run, or a run that the system does not describe, is told to queue: the run it types finds the row of its parent and
  starts at once.
- A command beside the queue has no row, and the queue is told nothing about it. A job that waited with a row
  takes it out (`src/app/leave-queue.ts`, the act `leave`), at each poll until the queue answers or its command
  ends: left there, a waiting row holds back the jobs behind it. A `menisk run` has at most one row in a queue, told
  by its pid and start and never by an id (`rowOf`, in `src/domain/processes.ts`, which the `take` of a poll and
  every write of a run on its row read): a queue file moved aside and put back holds the row the run entered with,
  while the run had another id in the meantime, and a file restored from a copy gives ids again. A job that is
  stopped needs no such act, since its process ends and the sweep frees the row. A file put back while its run
  already runs may hold the row it waited with: the end of the run takes it by the same rule (`settleRun`), or keeps
  it with its stop when something is left, and the sweeps free it if the run dies first. While the run lives nothing
  sweeps it, so it holds back the queue at most until the command ends.
- Every run is launched by one code (`follow` and `begin` in `src/app/start-command.ts`), beside the queue as
  in it.
- A disk with no room left still lets the queue be read. A waiting job writes only when something changes, so it
  waits as for a healthy queue until its turn, an end to record or a refusal to write: that write fails, and it takes
  the place beside. The row of a command beside stays, since it cannot be removed, and those behind it wait until
  its `menisk run` ends, then go beside one at a time. Once there is room again the queue takes them back.

### A fact the system refuses

A `NoAnswer` is asked again at the next poll. A refusal gives the same answer each time, so asking it again is a wait
with no end: under the macOS sandbox of a coding agent, which lets neither `kern.memorystatus_vm_pressure_level` nor
`kern.boottime` be read, `menisk run` never started its command. The adapter that reads a fact tells the two apart and
throws `RefusedFact`, a `NoAnswer`: whoever only needs to know that something is unknown does the same for both, and
whoever would ask again (`orUnanswered`) lets it go to `orBeside`, as an `Unusable` queue does (`isForGood`). The
name of the run is one of what `orBeside` asks, with the name of its command.

- macOS: `sysctl` fails with `EPERM`, or with `ENOENT` for a name this system does not have (`src/adapters/macos/sysctl.ts`),
  and the size of the memory reads as 0 (`src/adapters/macos/system.ts`). Any other failure is asked again.
- Linux: a file that answers `EACCES` or `EPERM`, and a file of the machine itself that is not there (`/proc/meminfo`,
  `/proc/self/status`). The boot id is one too (refused, not there, or empty, as a sandbox that masks it leaves it):
  it names each process. So is the `stat` of the run itself (refused, or not there, as in the `/proc` of others), though that of
  another process that is not there has only ended. Without either [the run is never named](#a-queue-that-cannot-be-used).
  With no boot id there is no container either, which is its leader's number and start: a second line says so, and the
  command runs as [without one](#a-job-and-its-processes). No process is named by less than the boot and its start: a
  program refused the boot id on a queue that others write would take their jobs for ended. What a system can do
  without (the stalls, a limit of a cgroup) is left out. Tried on a real Linux under `bwrap`: a boot id that is refused
  and one that is empty. With no `/proc` at all the program itself does not start: Bun finds its code there.

The command goes beside the queue rather than waiting in it without the fact: a process that is refused a part of what
it judges by would decide, and sweep, for those that are not. A refused boot time leaves unknown only what needs it: it
is asked when a process still has the number of a session whose leader is gone.

Where the pressure is refused, no command is stopped as a runaway ([the guard](#memory-and-the-guard)).

### A store that cannot answer

A store that cannot be written or read is a system that cannot answer. A folder that is read-only
(the sandbox of an agent), a file that is not a database or is corrupt, raise `Unusable`, an `Unsupported`
(`src/adapters/database.ts`): the hook lets everything pass, and `menisk run` runs the command
[beside the queue](#a-queue-that-cannot-be-used) with one line that says why. A busy database is not that: it is
asked again.

### What it does not cover

- Lost for all, the queue lets at most the jobs that already run and one more run together. Lost for one session only, as in a sandbox that cannot write it, the others go on using the queue, and the command beside it runs on top of what the queue starts.
- A queue put right while a command runs beside it does not count that command until it ends, at most its time limit: `status` does not show it, and the same check does not wait for its result.
- A `menisk run` that is suspended keeps the place past the limit of its command, until it goes on or ends.
- A command that hides its parent by `env -i`, `env -u`, `sudo`, another process namespace or a sandbox waits, on a lost queue, until the limit of that parent.
- With a terminal there is no container: a command that outlives its killed `menisk run` no longer holds the place, so the next one starts. Without a terminal, the next one may start while the guard is still ending it.
- What the stop of a command beside the queue could not end holds the place only until its `menisk run` ends: no sweep knows of it.
- If a `menisk run` and its guard are both killed, nothing knows of a command beside the queue.
- An older version of Menisk knows nothing of the place, and one started inside a command of this version does not see that it is inside it.

## The queue file

### One connection, one act

A connection to a queue file is opened once per process, by `Connections` (`src/adapters/connections.ts`, a registry
made once, in `src/cli/process-acts.ts`), and kept by one `Connection` for as long as the command holds the store (`readRuns` holds one for the task it reads): a second one to
the same file, a symlink to it included, is `AlreadyOpen`. A second connection that meets a busy lock breaks the
first on the system SQLite of macOS (3.43.2, `SQLITE_IOERR_LOCK` at its close), so no code makes one.

The act
says its lock, `read` or `write`, and `Connection` alone turns it into a transaction: a `write` act begins
exclusively, a `read` act begins deferred and takes its shared lock at once (so that its wait is the wait for the
lock). A `write` on a `read` connection is refused, and in a `read` act SQLite itself refuses every write, of any
store (`pragma query_only`, `OpenDatabase.allowWrites`): the plain `SQLITE_READONLY` its work then meets is
`NotWriting`, a fault of the program, and never a queue that cannot be used.

The first act of a connection that writes is exclusive whatever was asked, since it makes the schema there
and nowhere else, also on a `queue.db` that was deleted and made again; a `read` connection makes nothing.

The `Handle` it gives an act, and the only way to a statement, is `OpenDatabase` (`src/adapters/open-database.ts`),
the one file that loads `bun:sqlite`. It prepares each distinct text once and keeps it: Bun keeps 20 unless asked,
and prepares again one it let go; its close finalizes every one. It refuses a text that holds a semicolon or a NUL
(of a script, `query` runs the first statement and `run` goes on after one that fails), so a schema is a list of
statements, run one by one by `runEach`, and a value that holds one of the two is bound.

Whatever SQLite says is read once, by `failureOf`: a lock held too long is `LockBusy`, a file that is gone `FileGone`, a
database that cannot be used `Unusable`, an `Unsupported`. On the last two the connection lets the file go, and the next act opens
what lies there (SQLite opens read only a file it cannot write, and would keep it so). Only a busy met while taking
the lock is `LockBusy`, which `whileBusy`
tries again and charges to the act; a busy met in any other step (the open, the schema, the work, the commit) is
`StrayBusy`, a failure that is never tried again and never charged. What the system refuses is told where the
connection asks it (the folder, the access), as `Unusable` too: a system code met by the work of an act says
nothing of the database.

A store words for the person what it got no answer for through `Connection.said`: a `LockBusy` as `Busy`, with the
advice to try again when `Place.busy` says so, a `FileGone` as `NoAnswer`. Every sentence about a database is made
from the noun of its place, so the index of `tokens` is never called the queue.

A wait is an act of `ACT_WAITS` (`src/domain/acts.ts`), the one table of the program: its executor and its budget in
milliseconds. `Acts` makes an `Act` for a flow, and the act owns the budget of the whole flow, counted in the time
spent taking locks and nothing else (what a transaction does, or the flow between two of them, is not a wait). A busy
attempt is charged at least the wait it was granted, so a busy that costs nothing cannot be repeated for ever, and at
a budget of 0 an attempt still tries once without waiting.

`blocking` makes one attempt that waits for all that is
left, `whileBusy` tries again in tries of at most `TRY_WAIT` with a short pause (the start of a command, its end),
`performed` runs the executor the table gives (`src/app/while-busy.ts`). The end of a run is one act, `endRun`: the
place given back and the history share one budget. `tests/architecture.test.ts` checks that no number of
milliseconds is passed to a store, and that `busy_timeout` is set in one place, the door to a statement, on the word of the connection alone.

### The record of waits

The time it takes to lock a file (the queue, or the index of `tokens`) is recorded, to tune the budgets, as counts
and never as a log (`src/domain/wait-record.ts`, the one home of its shape, rules and limits). An `Act` owns its
outcome, from what its attempts saw of the lock: a refusal (`LockBusy`) that leaves nothing of its budget is a
give-up, else a lock taken is served, else it is not counted (the empty queue in memory has no lock). The executors
report nothing. `Acts` alone counts each closed act by kind, UTC day and budget: the served times in buckets, the
give-ups apart. A row of `ACT_WAITS` says `recorded: true`, or why not.

The counts go through the `WaitRecord` port
when the process ends, and when an act ends `FLUSH_EVERY` after the last write; a process that keeps none is given
`NO_RECORD` and never loads the adapter. The adapter (`src/adapters/wait-record.ts`) appends one line for each count
to `~/.menisk/waits-<version>/<day>.<act>.jsonl` (folder 0700, files 0600), rewrites nothing and takes no lock. A
file at 16 MiB takes no more. After an append it keeps the files of the 7 newest days that are there, removes the
others and the folders of older versions. No clock enters that: a write removes at most one day for each day it
writes. Seven days dated ahead of the calendar therefore stop the record, every new day being removed as it is
written, until a person removes them; the script names them. Nothing about it is ever printed, each of its steps
fails alone, and no failure of it reaches the work. `bun scripts/wait-record.ts [--days 7]` reads the calendar days up
to today, prints for each act and budget the counts and quantiles, names the files dated after today, and says what
the record does not count. `WAIT_BOUNDS` and `RECORD_VERSION` change together, never one alone.

### A missing answer

A job that waits is not lost for one missing answer or a busy database: it asks again at the next turn.
When its row is gone, alone or with the whole `queue.db`, it arrives again. Ids start at the time the
database was created, so one from a deleted database never names a job of the next.
SQLite tells a writer that the file was deleted, and a transaction that only reads on macOS only: the store
also compares the file at its path with the one it opened.

### Who makes the queue

No command but `menisk run` makes `queue.db`, and `menisk mode` when one is set, so that no choice is lost. `COMMANDS` (`src/cli/commands.ts`, lazy loaders and nothing else) lists every command, and `tests/cli/commands.test.ts` classes each as one that never makes the queue or one that may (`run`, `__guard`, `install`, `update`, `uninstall`; `mode` only tells there, and `tests/cli/mode.test.ts` holds what setting makes), and runs every one of the first class on a fresh home with the update check on. One `Connections.open(path, { mode, schema, create })` opens a queue, and a store keeps its `create` flag for its life: `status` opens an existing queue once as a writer with `create: false` (which brings an older schema up to date, so the live reader never meets a missing table) and sweeps it as before; `history`, `explain`, `tokens` and the hook only read. The open of a file that may not be there (the writer's and the readers') has one home, `opening` in `src/adapters/database.ts`, called by the connection.

A folder that cannot be written is a queue that cannot be used (`Unusable`; no folder is no queue), checked first, and so is any other refusal of that check (links that go round, a file on the way). So is a folder that cannot be made, whatever refuses it: no list of codes.

Then the file is looked for, and none is no queue: it is not opened, because SQLite opens a file read and write and, when that fails, tries again read only, so a file made between its two tries gives a connection that can never write (this was the `no such table: sqlite_sequence` of `status` racing the first `menisk run`). A file that cannot be written is `Unusable` before each attempt.

After any failed attempt the file is looked for again and its id (device, inode and birth time, `idOf`) decides: gone is no queue, the same file is the failure said as it is, another file in its place is opened again, once. Of that second open: gone is no queue, the same file is the failure said as it is, and a file that changed again is `NoAnswer` ("the queue keeps changing"), which the live screen asks again.

A write that died halfway leaves a journal that only a lock can roll back: a reader that meets it rolls it back at its first lock, then reads (SQLite does it, and it changes no data), and makes no queue. A reader that cannot even take that lock is told as any busy queue is. `tests/cli/queue-made.test.ts` keeps this, and a queue of v0.1.1, read byte for byte unchanged.

An absent `queue.db` is "no history", not a failure; an absent git is "not a repository". A system that can never
answer (Linux without cgroup v2, `Unsupported` in `adapters/no-answer.ts`, not the retryable `NoAnswer`) makes
`menisk run` start the command at once beside the queue, with no worker limits and no memory guard, and say both,
and the hook let everything pass.
A file of Menisk that cannot be used is the narrower `Unusable`, which [waits](#a-queue-that-cannot-be-used).

### History

What a job lived is kept in `history` (`src/domain/history.ts`), apart from `run`: one row for each job that ended
(passed, failed, time limit, runaway, stopped) with its class, wait, run time, peak (none when it ended before its
first measure) and estimate, and one for each command not run because a pass answered it, with the time that command
usually takes (the median of its last 10 passes of the week) and how long it waited for the run it followed. `menisk
history` reads it: for all commands and by class, how long jobs ran and waited (the median, the 90th percentile
of the waits, and the time added up, which the tables leave to `--json`), the largest peak, the runs seen above the
estimate among the measured ones (`measured`: a run that teaches its peak and had it read; `ranAway` counts those left
out for running away), and the machine time passes saved, which is not the time of the person: a pass may have waited
for the run it follows. A figure taken from nothing is not shown as a zero: a share of nothing reads `-` (`percent`),
and with no run there is no line on work nor on waits.
It also tells the memory each held (`memoryHeld`): what was booked for a run times the time it ran, awake where known.
A stopped or runaway run counts, as it held its room, though its peak teaches nothing; a pass does not, its time being
that of another run. The booking is read, never the peak: it is what keeps another command waiting. The tables show it
as a share, `--json` in GB.h, and the classes are listed by it: a replay of one machine's days ranked the commands
worth lightening by it as well as by anything finer, which the number of runs did not. `other` is often first and names no command: when it held twice what the next class
did (`unnamedLeads`), one line points to the rules of one's own.

`history` reads the last 7 days. What time keeps of the queue, a row of history (7 days), a pass (one day) or the
last update check (one day), is recent when its stamp is within that life and not after now (`isRecent`,
`src/domain/retention.ts`). What is not recent, too old or dated ahead, is not read and may be removed: each row or
pass written removes two such at most (`removeStale`), the expired first, the oldest first, then those dated ahead.
Two is the smallest number that lets a backlog shrink. So a write destroys two rows at most for the one it writes,
whatever its clock says: a clock that is wrong for a moment costs a few rows, and no single write empties the week
(where there are fewer rows than twice the writes made under it, they can still all go). In return the old rows leave
as new ones arrive, and after a long stop, or a very busy week then quiet use, they stay on disk for long, unread. An
older version on the same file keeps its own rule, which deletes every older row at once.

The session of each row (the process of
the agent) is in `history_session`, a table of its own, so that the waits
and costs of sessions can be told apart; no decision reads it. The memory pressure under which each run started is
in `history_start`, another of these tables: under warning pressure less is booked at once, so without it
nobody can tell what that costs. `peaked_awake` says
when its memory came near its peak: awake milliseconds from the start of the command to a look that saw it within a
tenth of the peak, empty when no look saw any memory, when the awake clock could not be read, and on a row an older version wrote. The highest look itself
would say little: on a level stretch one page more moves it from one end to the other. Nothing shows it or decides by it yet: it is
kept because a rule that uses the room measured cannot be judged without knowing when each job held its most.

The processor time of each run is in `history_processor`, another of these tables, in milliseconds; nothing shows it
or decides by it yet: it is kept because nothing that would act on the processor, such as the number of threads a job
is given, can be judged without knowing what each run used of it. Whoever started the command asks its own child once
it has ended (`processorTimeOf`, the `wait4` of the runtime): the guard of its container, which says it on its socket
before the status, or `menisk run` itself. It counts the command and every descendant that was waited for, and is a
floor, "at least this much": what nobody waited for is not in it, such as a process left in the background, an orphan,
the work handed to a daemon or a build server, and the children of a parent that ignores SIGCHLD. It is kept for a
command that Menisk did not stop, passed or failed: one killed from outside has it too. A stop signals all of a
command at once, so a parent may end before it waits: such a run has no row there, nor has one a pass answered, one
that could not start, or one whose guard is of a version that does not say it. No row is unknown, never 0.

The history is written in a transaction of its own, after the one that decides or ends a job, and its table is
created there. What decides, frees a place, teaches an estimate or keeps a pass never depends on it: on a full
disk the queue says it has not recorded the job, and the command, its estimate and its pass are as without a
history. `menisk hook` never touches it.

A job inside a job that runs has no row: its parent's place holds its time, and its command is in the processor time of
its parent, as far as it is waited for. A `menisk run` whose environment was cleaned does not know that it is inside
one: it has its own row, and its processor time also counts in the outer one. One answered by a pass has a `kept`
row like any other. Times are never below 0 when the clock is set back.

In the history, a run whose memory was not all told counts by what was seen. The times are awake time: the waits and run times of `menisk history` leave out the sleep of the machine, like the time limit. A row with no awake time (an older version wrote it, or the machine could not read the clock) is in the times by its calendar time, which counts the sleep, and `menisk history` says how many such rows there are (`older` in `menisk history --json`). A row can have one time of each kind. Every unrounded figure, and the largest peaks, are in `menisk history --json`. The history of a job that died with its wrapper, or was freed after its time limit by another process, is not written: only the process that ended a job knows how it ended.

### Two versions on one file

`queue.db` is shared by the installed binary and a newer one for as long as old processes live. So a change
of schema only adds: a table the old one does not know, or a nullable column that no statement of the old one
names (`run.shape`). It never adds a constraint, and never changes a statement that the old one runs on a table
it knows. Any writer's open adds such a column when it is missing, in the exclusive transaction of the open,
with no backfill; a column added after the first schema lives in its upgrade step only, and every writer open (on a new file and on an old one) and the empty queue that stands in for none run the steps; `QUEUE_SCHEMA` holds the statements and the steps as one constant. A reader or an old binary that meets a file without it reads nothing of it. `tests/adapters/coexistence.test.ts` runs the frozen schema and
statements of the old one (`queue-store-v1.ts`) against the current ones, in both directions. The row of the mode is a table of its own, made by the first choice: a queue that has none, or a word this menisk does not know, is `balanced`, and an older menisk books what `balanced` gives.

The dates and the refusals are in the tables of before the queue was one, `served` and `refusal`, whose `lane`
column named the side of the queue a job waited in. This menisk reads and writes the rows of one value,
`LANE_IN_STORE` (`large`): what an older menisk reads there are the turns of its large jobs, the only ones that can
wait for each other, so both versions order by the same dates. Apart, each could put the other first and both would
wait for ever. The rows `small` are an older menisk's and are left as they are. Both tables stay: without `served` the
command of an older menisk that still waits dies with exit 1 and never runs. The column `lane` of `history` takes the
same value, `not null` because an older `menisk history` fails without it and an older program then records no run.

## Time

Time has one facade, `adapters/clock.ts`: a reading is `{wall, awake, local}`. `wall` is the calendar and places an
event or orders events; `awake` is the milliseconds the machine has run since it started, which stop while it
sleeps; `local` is the time this process has run (`performance.now()`), never stored. The awake clock is
`clock_gettime_nsec_np(CLOCK_UPTIME_RAW)` on macOS and `clock_gettime(CLOCK_MONOTONIC)` on Linux, through
`bun:ffi`, chosen by `adapters/awake.ts` (a second chooser of the system next to `adapters/system.ts`, since the
code that starts a job waits on this clock and `system.ts` is loaded by that code; both ask
`adapters/platform.ts` which system this is). Its one chooser, `chooseSystem`, takes what each system has and refuses
any other with `Unsupported`, in a sentence, so no system is taken for macOS; the awake clock refuses at its first
reading. It reads nothing when it is loaded: a hook reads it only once it opens the queue or asks git. A clock that cannot be read (a Linux without its C library) fails once, is read as failed for the rest
of the process, and every reading after has `awake: null`: nothing is invented, and nothing fails. `menisk run`
says so once.

Two rules in `domain/awake.ts` turn readings into durations, and nothing else does. A stamp that
another process may have written (a row of `queue.db`) is aged by `lasted(stamp, now)`: the awake time between
the two when both are known and the reader's is not below the stamp's (a reboot), the calendar otherwise, so a row
an older menisk wrote, or a machine that cannot read the clock, behaves as before this version.

A wait inside one
process (`within`, the stop ladder `climb`, `whileBusy`) is `elapsedHere(start, now)`: the awake time, and when
there is none the time this process has run, never the calendar, which can be set. `within` arms its timer again
for what is left, so it holds whatever clock the runtime timer counts.

`queue.db` gains the nullable columns
`job.queued_awake`, `job.started_awake`, `job_stop.term_awake`, `job_stop.kill_awake`, `history.waited_awake`, `history.ran_awake` and `history.peaked_awake`,
added by `QUEUE_SCHEMA` and, for the history (an older menisk can create its table after the upgrade), by every
write of a history. A reader reads a missing awake column as null. A null is an unknown, never the calendar under
another name. `tests/architecture.test.ts` keeps every read of time in `clock.ts`, every read of the system in
`platform.ts` and every raw timer in the files that pause or sample.

## What a command is

What a command is comes from rules, the first that applies: those of `~/.menisk/rules.json`, then the
general ones of `src/domain/default-rules.ts`. The file is your own. On a wrong one `menisk run` starts no job and
`explain` answers nothing, each with a message that names the file and its fault, `status` warns with the same message,
and the hook lets every command pass ([in doubt the command passes](#in-doubt-the-command-passes)). `status` and `explain`
say when there is none.

A general rule that expects little (`LIGHT`) asks for a line that holds one command (`ALONE`), or, for tests of named files, for no shell at all (`onlyFiles`): beside a command that no rule
knows, the line needs what that one needs. `tests/domain/classify.test.ts` tries every light rule beside such a command.

A rule is tried from every place of a line, so no try of a general rule reads on past a place where another starts: what stands there is read from that place, and the line costs its length. `tests/domain/line-cost.test.ts` holds each general rule and the reading of the hook to that, on lines made of one short piece over and over, each rule on the words it names too; `tests/domain/redaction.test.ts` holds the cost of the search for secrets. A rule of `rules.json` is not held to it ([your own rules](usage.md#your-own-rules)).

oxlint keeps the price of eslint, though it reads the text of 6,000 files in 0.2 GB: when it reads their types too it needs 1.7 GB
and more, and neither its words nor the files around it say it for sure (a flag, a configuration, a script, a workspace, a package
manager that installs nothing in the folder). A command that the hook lets through is never measured, so a price too low for the queue is
never corrected; one too high is, by its first measures.

### The tools of the table

The general rules of JavaScript are expressions that read a whole line. The other tools are data, `src/domain/tools.ts`:
for each, the words that are heavy and their class, the options that take a value (`valued`), the words that make a line a question or a thing that stays, how a task is named (`:app:test`, `web#build`, `assembleDebug`) and, where it was
measured, the first figure of a heavy line (`cost`; a tool without one starts at the figure of its class). One reader,
`src/domain/tool-reading.ts`, is the facade to the table and names no tool: `readTool` answers everything that is asked
of a line (its class, whether it ends, the targets it names), so no other code reads the
words of a tool. It passes the runners of JavaScript (`npx`, `pnpm exec`), and `node` given the script of a package in a `bin` or `.bin` folder. Which words of a runner take a value is data of the table (`JS`), each runner its own: `-w` takes one after `npm`, none after `pnpm`. `runOf` says which program a line runs and how it was reached, for the worker limit and the table; the expressions read the line as `asRulesRead` writes it, a runner's value written inside its option (`-w+app`), each word in its place. The `+` is in no option's name, so the `bun test` rule tells that value from one written with `=`: `bun --cwd=app test` runs the test runner of bun, `bun --cwd app test` the script `test` (bun 1.4.2, 30 Dec 2026). Rules of `rules.json` read the line as written. Its rules reach `ruleFor` through the
`Pattern` port of `src/domain/rule.ts` (`default-rules.ts`), before the expressions, so `go help build` is no build. From
the table come the programs the hook knows and the rows of the guides (`tests/docs.test.ts`); the lines of
`tests/domain/tools.test.ts` are written by hand. The entries marked `general` are programs of the expressions: the
table says what of them stays and which of their options take a value, and the expressions say their classes and
questions. A missing word is a line of data. In doubt a question or a watcher is read from any word of the line that is no
option's value, so it passes.

The words of a tool of the table are its own, so a space in one is none for a shell (`make CFLAGS="-O2 -g"`). The words
of a runner of JavaScript may be such a line (`npx -c`, `shellLines`), as those of any program outside the table: the
hook does not hear it.

A heavy line of these tools learns from its own runs only. No name of an option proves that two lines need the same, so
a filtered line starts at the figure of its tool until it has run. A run that names test files and nothing else is light: at
least one word is a test file, and no other word is a target. An option the table does not know takes no value, so a file
given to one counts as named.

A tool is in the table when it is the usual test, build or check of its language and loads a whole program; no figure of
use was measured for any. What is not there is a rule of the person, which speaks of it from its first word only
(`hears`).

### Wrappers, and the two readings of a line

The wrappers in front of a command do not hide it (`src/domain/wrappers.ts`, one table, its options read by `src/domain/options.ts`, the one reader, which the words of the shell use too: `nice`, `timeout`, `gtimeout`,
`nohup`, `command`, `caffeinate`, `stdbuf`, `time`, `env`, `xargs`, `find -exec`, `parallel`: programs that are files). `NormalLine.of`
(`src/domain/command-line.ts`) peels them to the command, with the words as written (`raw`), the leading assignments and
the place of the command in the raw words. A form the table cannot read with certainty (`command -v`, `env -C`,
`xargs -P 4`, `find` with two `-exec`, `-execdir`, a quoted `env -S`) is not unwrapped, so it is no known program and passes.

The launchers that pick an environment (`python -m`, `uv run`, `uvx`, `poetry run` and the others), and `bash` and `sh`
given a script, are in the same table. One is placed only when what it starts is a program of the tools, since any other word may be a script of
the project. It says that the command behind is another one (`NormalLine.otherCommand`): `uv run --package web pytest`
is not given the measures of `pytest`.

The refusal says the line as it was written, the words of the shell left out, and the queue gives the job its priority and its limit. A word the shell
computes (`$f`, a substitution, `~`) is unknown, never guessed as one test file: a kept pass is never given for it either.

A line has two readings, as written and the command behind its wrappers, and `ruleFor` (`src/domain/classify.ts`) is the one
place that chooses: a personal rule that applies to the line as written and not to the command speaks of the wrapper and
comes before the first rule, personal then built in, that applies to the command, unless that one refuses more (`refusesMore`): neither lifts a refusal of the other. A rule applies as a whole (`match`,
`onlyFiles`, `folder`, `repositoryHas`) to one reading. Its answer says whether the line as written chose it.

A shell line is cut into its commands by one pure function (`src/domain/shell-line.ts`), which follows `cd`,
quotes, substitutions and here-documents, and takes the words of the shell `exec`, `command` and `time` with their own options before
it looks for `cd` (`command -v` stays whole; after `command cd` the folder is unknown). What a `$( )` computes is run
wherever it stands, in a `${ }` or a list of values included, whose own words are no commands; backticks are not read.
A `(( ))` or `$(( ))` is arithmetic when its two parentheses close together, else commands. A line is read as zsh does,
and one that cannot be read so is read once more as bash does, where `'` quotes inside `"${ }"`. A line it cannot read
holds no command, one nested deeper than `DEEPEST` allows included. A lone
quoted parenthesis inside `((` can make a line unread, as in `x=$( ((echo "("; tsc) | cat))`. A line that both shells
can read is taken zsh's way. After a `cd` to a folder
only the shell can tell, general rules apply, without those of a repository nor any history.

### A rule of `rules.json`

`{"caller": "...", "rules": [...]}`. The rules are tried in order. `caller` is optional: what the hook tells agents
to put before a heavy command, `menisk run --` by default.

The fields of a rule are listed in [Your own rules](usage.md#your-own-rules). Two of them have more to them in the
code: `onlyFiles` judges the targets that come after what `match` found, and the pass of a `cached` check is kept only
when the command is direct.

## Hooks and agents

### What the hook does

`menisk hook` is the hook of each agent before a shell command, for sessions and their subagents. It never takes a flag: the agent that recognises what was sent (each reads its own fields, and no two read the same) is the one answered in its words, and a call that is not a shell command passes. What it receives from none of them is an error, which the line turns into a pass.

It has no list of heavy commands of
its own: `adviceOnDirect` (`app/line-advice.ts`) asks the queue's rules and history. What it spares is the price of asking: `hears`
(`src/domain/heard.ts`) tells from the words alone which lines may be heavy, so `node server.js` or `cargo fmt` loads
nothing more. It reads `rules.json` once for a line, and no other file, to hear what a rule of
the person speaks of. To judge what it heard, and the queued forms a rule of the person speaks
of, it looks once (`app/line-judge.ts`) with git at each folder of the line, one at a time, so that no line makes it start many at once; a `cd`
is followed by its words, so that one folder has one name.

The hook and `explain` read a shell line by `commandsOf` (`app/line-of.ts`); `explain` takes a single argument as that
line, and several as the words of one command. What the agent is told of a command is decided by `domain/advice.ts` alone, pure functions that both
ask through `app/line-advice.ts`, so that each only says the answer in its words (`tests/cli/advice.test.ts` runs every answer through both). A
queued form that may go around a rule of the person is answered first, inside a job too: refused when a rule of
`rules.json` refuses what it runs, else to be written plain. Any other command is told of nothing when it is behind the
`caller` already, is not heard, or runs inside a job, in that order, and no process is started for it nor the queue
read: it is judged only past these. Then it is told of nothing when nothing refuses it and it has not the size to be queued, or a rule of
the person speaks of it. What is left is refused, or told to be queued. `explain` gives a rule of the person that speaks
of a silent command as the reason, except for a command it hears inside a job: nothing is told there, whatever the rest
says.

- It refuses a command it hears (`hears`), which stays where it is started, is not behind the `caller` already, and that is worth queuing (`worthQueuing`) or
  would be refused. It never allows and never rewrites: without an answer, the agent decides as if there were no hook. Lighter
  commands stay free. A command no rule describes is refused only once its own runs, or those of commands like it, have
  measured it large. It says nothing of a command that a deny or ask rule of the person may speak of
  ([the rules of a person](#the-rules-of-a-person)).
- The reason is all an agent needs to go on: what each command needs and what to put before it (`caller`), or why it
  is refused; that a command with a hidden value was judged without history, when the key is damaged; and that nothing
  of the call ran, since every agent refuses a shell call whole.
- It runs before every Bash call, so code is loaded only by the command that needs it (`src/cli/commands.ts`, and
  `--splitting` in the `build` script): about 15 ms for most lines, 40 ms for one that holds a direct command. Those
  times are from before the program was [compiled ahead](#the-program).

The hook refuses with a command that works from where it is said: `menisk run --` when the hook's PATH finds
`menisk`, else the installed path, quoted. A command written with that path counts as already queued. A `caller`
in your own rules wins; one that a deny rule of yours refuses leaves an agent no way to queue.

### The rules of a person

A queued command starts with `menisk run`, so a deny or ask rule that reads a command from its start does not stop it. Menisk therefore keeps such a command out of the queue. It never asks what the agent would decide, only whether one of the person's deny or ask rules may speak of the command (`domain/person-rules.ts`). Being wrong one way costs the queue for one command, the other way goes around a refusal.

It is asked of words, not of texts. An agent rewrites a line before it compares a rule, by its own logic, which changes with its versions: redirections, pipes, wrappers, parentheses, here strings. A copy of that logic always has one case less than the agent. What holds of all of it: an agent only takes away from a line or changes its spaces, it adds no word and breaks none.

- A word is a run of letters, digits and `_`. Quotes, backslashes and a backslash before a line break are taken out first; a line is also read with its quotes as spaces, and the words of both count.
- A rule may speak of a command when every word of the rule is a word of the whole line, and one of them is a word of the command as written, its variables, wrappers and redirections included. A word next to a `*` is only the start, or the end, of a word (`bui*`, `*test`).
- A rule in which a command starts with neither a word nor a `*`, at its start or after what parts two commands (`./*`, `(npm*`, `echo *| ./*`), may speak of any command of a line that holds its words, and so does a rule without any word (`* && *`), whose signs must be in the line: so the fork bomb of published lists (`:(){ :|:& };:`) says nothing of an ordinary line. A pattern of stars and spaces (`Bash(*)`) is not kept: it holds for the queued form too. Nor is one of stars, spaces and quotes (`"*`), though it does not hold for the queued form: a queued command goes around it.
- Why nothing goes around it: a rule that matches what an agent compares has all its words in the line. `menisk run --` before a command can then only undo a match that holds a piece of that command, or that is anchored where it starts; elsewhere the rule still matches, a `*` covering what was added. Two shapes are left, which nobody was seen to write: a rule whose `*` stands for what parts two commands, where the second starts with a sign, and that names no word of it (`cd sub*./*`), and one with a quote or a backslash right before a `*` that follows a sign (`a && "*`).
- The price: a rule speaks of its words wherever they stand, in any order. With `Bash(npm run deploy*)`, `npm run build && ./deploy.sh` runs outside the queue, as without Menisk. `npm test && git push` with a rule on `git push` stays told: `npm test` holds none of its words.
- A queued form is asked about on the line without `menisk run`, its options, its `--` and the blanks behind it, each one of the line (`domain/queued-form.ts`). A command as written holds no fewer words than that, so the hook never says to queue a command whose queued form it then refuses. A rule on `menisk` itself needs that word, which such a line no longer holds: it is the agent that answers it. A queued form that a rule may speak of is refused alone, before the file of the queue is read, which may be busy or damaged: the rest of the line is judged when it is written again. It is refused inside a job too, where no command is told to be queued.
- Each agent gives its rules through one port, `Agent.refusals`: the rules, and the files not read. They are the union over every agent, whichever asks. The folders are the one the call starts in, not the one a `cd` leads to, and the one the session was started in (`CLAUDE_PROJECT_DIR`), each up to the top of its repository, with its main checkout (`adapters/session-folders.ts`, without git).
- Of the `.rules` files of Codex only literals are read. A `prefix_rule` named without a call, as for an alias, or given arguments spread from a value, makes its file told as not read; a rule that a loop or a function of the file builds is read as its words are written, any word for a computed one. Of the settings of Gemini CLI, only those whose `tools.exclude` or policy paths hold something are told: `tools.core`, a list of what is allowed, refuses `menisk run` too.
- `refusalsOn` (`app/refusals-on.ts`) is the one door for the hook, `explain`, `status` and `install`. The hook reads the files only for a command it is about to tell of, or a queued form that was typed.

A refusal of `rules.json` is answered first, plain or queued. The queued form is recognised at any word of a command by its program, `menisk`, its verb and the `--` that ends its options: a `caller` of your own in `rules.json` is not, so a rule then only keeps the plain form from being told. Nor is a queued form that the reader of a line does not see, for example one inside one word, as in `env -S 'menisk run -- x'` or a string given to another shell, inside backticks, in a here-document given to a shell, in a `case` whose patterns have no opening parenthesis, or in a function whose body is between parentheses.

### In doubt the command passes

In doubt the command passes. Claude Code ignores every exit code but 2, so
the setting once turned any failure into 1. GitHub Copilot CLI refuses the tool when a hook fails with any code, and
other agents read the hooks of Claude Code too, so the line now turns every failure into 0, with nothing on stdout. The
database is opened for reading and waited for 50 ms, and the agent gives up after 2 seconds.

A wrong `rules.json` is such a doubt. `menisk run` starts no job on rules it cannot read, so a command refused to be
queued could then not be run at all: the hook refuses nothing, not even what a general rule would, since the rules that
the file holds are unknown. It writes one line on stderr for each shell command, which says that `menisk status` tells
where. It exits 1, which the stored line turns into 0, so an agent may show nothing of that line: `status` is where the
fault is sure to be seen.

A hook line written by an earlier version (`|| exit 1`) is rewritten by `menisk install`, which says it updated it.

### What each agent was written from

Codex, Gemini CLI and GitHub Copilot CLI are written from their own documentation pages: the file, its shape, what the hook is sent, the answer that refuses, the timeout. They are run only against the stored hook line, started through `sh` from an empty home and fed the fields the pages list. Their pages are `developers.openai.com/codex/hooks`, `geminicli.com/docs/hooks/` and `docs.github.com/en/copilot/reference/hooks-reference`. Gemini CLI counts its timeout in milliseconds.

The processes `codex`, `gemini` and `copilot` are recognised by their names, which no page states. A program started by `node` shows the name `node`: it is then not recognised, and its commands queue behind the parent process instead of behind the agent as a whole.

The hooks page of Cursor (`cursor.com/docs/hooks` leads to `docs.grok.com/build/agents-window/hooks`, where its hooks are described under the name Grok Build) says that invalid JSON or a response that does not match the schema blocks the action. Menisk answers a command that may pass with nothing at all. Cursor reads Claude Code's hooks by its third-party import. The address of the hooks page of Windsurf leads to the documentation of another product.

## Install, updates and releases

A settings file keeps every other value and is copied before Menisk changes it. Menisk holds no preference of anyone.

### The install line

`install.sh` (POSIX sh) is what a stranger runs. It names the program for the system (`uname`), downloads it and
`SHA256SUMS` from the latest release, checks the sha256, runs the program once (`--version`), renames it into
`~/.local/bin` (downloaded beside its place, so the rename is on one disk and a running job keeps the file it
started from), then runs `menisk install`. It is a set of functions started by its last line, so a download cut
short runs nothing. `MENISK_BASE_URL` points it at another folder: for its tests only.

### The hook in a settings file

`menisk install` and `menisk uninstall` add and take back one hook, before the shell command, in the file of each
coding agent whose folder exists. `src/adapters/agents/` holds one file per agent (`claude.ts`, `codex.ts`,
`gemini.ts`, `copilot.ts`), each with everything about it: its folder and file, the shape of its
hook (`groupedShape` or `flatShape`, where `event`, shell tool, timeout in its unit, and whether a failing hook
refuses decide the line), how its question is read (`ask`, which returns nothing for what it does not send),
how a refusal is answered (`answer`), its process, and what the person must still do. `index.ts` lists them, and no
file outside that folder names an agent (a test reads every source file for it, but the files that read the transcripts and the prices of Claude
Code). A file that only Menisk writes (`own`, Copilot's) is deleted by uninstall once nothing else is in it, with no copy kept, and its leftovers and the `hooks/` folder, if empty, go too.

A new agent is a file there and a line in that list. The rules for the file are shared and pure, in
`src/domain/hook-file.ts`, and take the shape as an argument.

The stored line holds no path, so no home can break it: `"$HOME/.local/bin/menisk" hook || exit 0` (the same for every agent: a failure is a
silent pass, exit 0 and nothing on stdout). "Ours" is an exact set of forms Menisk wrote (that line, the line of
the versions before it that ended on `|| exit 1`, and older ones: one program path, ` hook`, optional
` || exit 1`), and install rewrites each of them to the line and says it updated it;
anything else, such as a guard line of the person that also calls `menisk hook`, is theirs and is never changed or
removed. Our hook counts as present only under a matcher that covers the shell tool (a flat entry with a matcher does not count). Uninstall removes only what install may
have added: an empty `hooks` or `PreToolUse` that holds nothing of ours stays.

Settings come back unchanged as the
same object, so nothing is written. `adapters/hook-file.ts` reads and writes: no folder means no agent;
a link (the folder, a folder on the way to the file, or the file), a file that is not strict UTF-8 JSON, or one that does not give back the same
values in the same order is left alone, as is any file-system error, and the message says what to add by hand.

A write goes through a unique temporary file created exclusively with the mode of the old file, always removed;
the old file is moved aside in ONE rename (it becomes the copy `settings.json.menisk-<time>`), its bytes are compared with those read, and if they differ it goes back whole (a few re-reads, then the file is left): a late write of the person is never lost; indentation, CRLF and the last newline stay.

`menisk hook` loads only what reading the question needs (the `PreToolUse` reader first, the other agents lazily); folders and shapes load with install, uninstall and status.

`menisk status` says which agents are hooked (`app/hook-state.ts`), and judges each as `install` does, by one function
(`app/hook-in.ts`): ours is there when install would have nothing to add. It reads with `viewHookFile`, which follows
links, as the agent does, and opens only a plain file; `install` reads with `readHookFile`, which leaves what Menisk may
not write. An agent that is not hooked and whose file install would leave is said with the reason. An agent that asks
something more of the person (`onceWritten`) has it said beside its name, at a terminal only: an agent that reads through
a pipe would take it for an order. The line also says when the program that the hook runs is not there, or cannot be
run. Only the file of the hooks is read: a project or a policy that switches
hooks off elsewhere is not seen.

### Updates

`menisk update` has no installer of its own. `adapters/release.ts` asks which release is the latest (a `HEAD` on
`releases/latest`, whose redirect names the tag: no API, no token, nothing sent but the request) and reads files of
that release, with every redirect kept on https; `adapters/installer.ts` hands the fetched `install.sh` to `sh` and
lets its output through, but only a script that starts with `#!/bin/sh` and ends with the installer's last line, and only
from the program the installer placed (`isPlacedProgram`). Nothing else downloads, checks or places: the checksum and the rename stay in `install.sh`,
tested once. Another system adds its installer (a script and the way to run it) in `adapters/installer.ts` only.

`menisk status` ends with a line when a newer version is out (`app/update-notice.ts`). When to ask is one pure
function (`isDue`, once in 24 hours, `src/domain/update-check.ts`), versions are compared as [semver](https://semver.org) in
`src/domain/version.ts`. The time and the last answer are one row of `update_check` in `queue.db`: a table of its own,
created by the first write that needs it, as `history` is, so an older menisk is not affected
(`tests/adapters/coexistence.test.ts`).

It is written into the queue `status` opened and never makes one: with no queue there is no check at all (`StoredQueue.hasQueue`, asked once in `readUpdateCheck`), since a check that cannot be remembered would ask at every `status`. The store of `status` is then an empty queue in memory, which it leaves for the real queue if one is made during the `status`.

A question that fails counts as asked and keeps the last answer. The
question waits 1.5 s and any failure is silent. A person at a terminal gets the line and the question;
a pipe (an agent) gets neither, and `--json` only the remembered version, because an agent would read "menisk update" as an
order. The act that upgrades the queue only reads whether the question is due. The claim of the day is an act of its own,
before the question, which decides again: a claim that cannot be written (a full disk) loses the line, never the
queue.

`MENISK_NO_UPDATE_CHECK` turns it off, read in `cli/update-notice.ts`
only. `tests/architecture.test.ts` checks that no file but `adapters/release.ts` holds network code, and that
`menisk hook` and `menisk run` cannot reach it.

Two `status` at the same moment ask once. The switch of the notice is an environment variable and not a line of `rules.json`, because that file holds what a command is, and a mistake in it stops every new job; a notice must not be able to do that. For tests, `MENISK_BASE_URL` (an `https://` or `file://` address; `http` is refused) points both `menisk update` and the notice at another folder: the files of a release and a `VERSION` file with its number, where GitHub has the redirect.

### The program

`scripts/build.ts` is the one build of the program: `bun run build --outfile <path>`, which the releases and the tests
use. A program that Bun compiled still obeys variables of its runtime: `BUN_OPTIONS` can preload a file of the project
into Menisk, `BUN_BE_BUN` makes it `bun` itself (so `menisk hook` runs the script `hook` of the folder),
`BUN_INSPECT` can hold it until a debugger answers, `BUN_FEATURE_FLAG_NO_ORPHANS` ends it with the shell that
started it, and `BUN_BYTECODE_ORDER_OUT` and `BUN_BYTECODE_DIGEST_OUT` have it write over the file they name. No flag of the build turns them off. So, once compiled, the names
of `scripts/runtime-names.ts` are written over in the program by names as long that nobody sets: the person's variables
still reach the command that `menisk run` starts, and no second process is started for it. Then macOS has the program
signed again. It is made beside its place and moved there last, so a step that fails leaves no program.

This changes what another project built, so it is held twice. The build refuses a program that does not hold each name
exactly once by itself. And `tests/build.test.ts` sets each variable on the built program, and holds the list of the
`BUN_*` names that the program carries: at a change of `.bun-version`, a new name turns it red until somebody has looked
at what it does. That test sees only a name standing by itself, between two NUL bytes: one held inside a longer string
is not seen.

The program is compiled ahead (`--bytecode`): it carries, beside its sources, what the runtime would otherwise make of
them at each start. That flag alone makes CommonJS, which has neither an `await` at the top of a module nor
`--splitting`, hence `--format=esm`. Against the same program without it (macOS arm64, 31 Dec 2026), the hook took 85
then 58 million instructions for a light line and 197 then 109 for a heavy one, and `menisk run -- true` 316 then 208.
The file is 3 MB larger, and no process of Menisk was seen to hold more memory for it: a hook, `menisk run -- true`,
a `menisk run` that waits for its command and its guard each had a physical footprint no larger than without it (macOS
arm64, the same day). `tests/build.test.ts` holds that the runtime
compiles no source that `menisk --help` loads, those of the words of every command.

### Releases

The version is `version` in `package.json`, told by `menisk --version` (`cli/version.ts` is the one file that
reads it). The release workflow (`.github/workflows/release.yml`), on a tag `v*`, builds each program on its own
system (macOS arm64 and Intel, Linux x64 and arm64), checks the signature of the macOS ones and that the tag says the
version, runs `--help`, `status` and `run -- true`, runs `install.sh` against the file, and only then prepares a
draft release with `SHA256SUMS` and `install.sh`. A person publishes it.

## How a secret is hidden

What looks like a secret is hidden before a store sees it, by one facade and one reader; what does not look like one
is kept as it is. `hideLine` in `src/domain/redaction.ts` takes the `NormalLine` and returns a `HiddenLine`: the
arguments of the line as written, with each value replaced. The reader, `replaceSecrets` in `src/domain/secret-reader.ts`, reads argument by argument and no
grammar of a shell: a secret ends with its argument, which the process was given as a fact.

Which names say a secret is
in `src/domain/secret-name.ts` and nowhere else; which arguments give a variable is said by `NormalLine` (`assigned`),
from the wrapper that gives them, by the rule of `env` (`wrappers.ts`). `NormalLine.of` reads at most `DEEPEST_WRAPPERS` wrappers, then leaves the line as one it cannot
place.

The hidden line decides nothing: the rule, `isDirect`, the span of the job and the kept pass read the line as
written, and only the key of the job (`taskOf`) and the line the history and the status show (`displayOf`) are made of
the hidden one, never of the raw words. They are the branded types `Task` and `ShownLine` (`src/domain/task.ts`), the
only ones `Jobs.add`, `Runs.saveRun` and `HistoryBook.remember` accept. In the kind of a command, a word that holds a hidden
value (`holdsHidden`, on the mark that `src/domain/digest.ts` defines) never stands for any path.

What stays in clear is named once, in `docs/usage.md`; `tests/secret-forms.ts` is the
one list of hidden and clear forms, read by the unit test and by the end to end test through the real program, and
`tests/domain/redaction-property.test.ts` draws lines, seeded, and searches what they leave.

The reader reads forward, so a line costs its length, and `tests/domain/redaction.test.ts` bounds the processor time
from the words to the hidden line: a line four times as long, nested wrappers among them, may not take sixteen times
as long. A line of bare `://` is read too fast for its time to say anything: the same file times a heavier line of
addresses, which a slow search written around the patterns makes fail, and holds how the two patterns of an address
are built: the user part is tried once after each address, with one run of one class that stops at a `/`.

What replaces a value is a `Digest` (a port in `src/domain/digest.ts`): 12 hex digits of an HMAC-SHA-256
keyed by `~/.menisk/digest.key`, asked for only when there is a value to hide and once for each value, so a line with
nothing to hide reads no key. `app/` and `domain/` never import the adapter: `src/cli/machine-digest.ts` builds the two
factories of `src/adapters/hash.ts`.

`digestAt`, for `run`, makes the key when there is none (32 bytes, mode 0600 in a
folder of mode 0700, through `writePrivateOnce`, which `hook-file.ts` also writes through: a file linked into place or
not at all, so processes that start together read one key). A key that cannot be made is `Unusable`, as a queue that
cannot be used: the command runs [beside the queue](#a-queue-that-cannot-be-used).

`readingDigestAt`, for the hook and `explain`, never makes it:
without a key a fixed word that is not hexadecimal stands in for every value. Only a path where nothing lies (`readIfThere`, as for the rules file) is
no key: a key of another length, or one that cannot be read, a link that leads nowhere or round included, is a
`KeyError` whose message names the file and what to do: `menisk run` and `menisk explain` stop
with it once they have a value to hide; the hook puts the stand-in, so only a command with a hidden value is judged without its history, and says so
in its reason.

`menisk run` judges a line in two steps (`src/app/known-command.ts`): `judgedCommand` finds the rule, the place and
the checks and needs no key, so a refusal comes before any key is read; `namedCommand` then makes the task and the
shown line. `tests/cli/redaction-agreement.test.ts` runs the real `run`, `hook` and `explain` on one home and checks
that all three name one task, that the pass row keys it, and what a damaged key does.

What only looks at the queue (the hook with its refusal, and `menisk explain`) reads the past runs through one
function, `pastRuns` in `src/cli/past-runs.ts`: it is read on a read connection, which makes nothing. How long it
waits for a writer is the act's, in `ACT_WAITS` (50 ms for the hook, 5 s for `explain`), and past that the queue is busy, in a sentence. Every command of the program takes the queue from one factory, `src/cli/queue-file.ts`: `queueReader`, or `queueStore` for what decides or writes, and `tests/architecture.test.ts` checks that
neither the hook nor `explain` can reach one.

## Kept passes

The same check on the same content of a worktree runs once: a second caller waits for the first while that run can still
give a result (`canStillAnswer`: its `menisk run` lives and no stop of it is written), else it runs the check itself. A
pass is kept for one day. `--fresh` runs it anyway, and a check that fails takes its pass back. Three conditions, all allow lists:

- Its rule says it is a check (`cached`). No general rule does, because the key below cannot prove that a check
  reads nothing else: a stranger's repository never gets a pass it cannot trust. The person's own rules
  (`~/.menisk/rules.json`) turn it on for a check they know. A rule looks at the command, never at any other
  word of the line.
- The command is direct (`isDirect` in `src/domain/command-line.ts`): a program of the tools, with or
  without `env`, no option that moves it (`-C`, `--cwd`, `--dir`, `--prefix`), no path outside of where it runs, and,
  for a runner of JavaScript, no shell anywhere and no argument that holds a whole command. Nor is a pass kept of a line
  with a word the shell computes, or with a variable whose value holds a space, as `PYTEST_ADDOPTS` may. Anything else
  runs each time.
- The files can be told (`contentOf` in `src/adapters/git.ts`): the worktree, the commit, then every changed or untracked
  file with its mode and its text. They cannot when a submodule differs from its commit, when another
  repository lies untracked inside this one, when a changed file cannot be read, or when more than 200 files
  changed. Nor when git has not given its whole answer in 30 seconds: it is stopped, since a job holds its place while it asks. The
  command then runs, and nothing is kept.

The files must still be the same at the end, and when a pass answers. A pass answers for the files as they are
then, not as they were when it was found: the content is read again (`contentReader` in
`src/app/content-reader.ts`, the one home of that read, given to `waitForTurn` as a port) on every pass that
answers, after a wait of minutes (a caller that waited for the same check) and on arrival alike. If the files
changed, the job arrives again with the new key. If the pass was taken back meanwhile, it arrives again. If the
files cannot be told, it runs. On arrival the reread gains little (the window there is about one read, replaced by
a window of the same size) and is kept so that every pass answers by one rule. The window that remains is one read
and the writing of its history row.

The turn carries the files it is about: the ones the job arrived with, or the ones it read again before a pass
answered. The end of the run proves and keeps its pass for those. A job that queues and runs reads its files at its
arrival and at its end only: files edited and put back between the two (a stash, then a pop) give it a pass.
The arrival is made by one factory, `enterQueue` in `src/app/wait-for-turn.ts`: it reads the files, then takes the
instant of entry, so what a job waited is its time in the queue and never its first read.

The key does not hold what git ignores (installed dependencies, generated files, `.env`) or is told not to look at
(`assume-unchanged`, `skip-worktree`, a clean filter), nor the other branches and tags (a check that compares with its
base branch), the variables of the caller, the versions of the tools, the time, or anything outside of the repository.
This is why a pass lives one day only, why it stays in its worktree (two of them at one commit may have other packages
installed; a worktree is known by its path, so one removed and made again at the same path keeps the passes of the old
one), and why the line that answers with a pass says what was not compared (`NOT_COMPARED` in `src/domain/pass.ts`).

## Tokens and prices

One unit: dollars at API prices, so models can be compared. On a subscription it measures consumption,
not a bill. The 1.1x price of US-only inference is not applied.

The prices are data, `src/domain/prices.json`, built into the program, which asks the network for none.
One pure rule, `pricing` in `src/domain/prices.ts`, says what a call costs, in one typed answer: `known`;
`estimated`, a model the table does not hold taking the price of the newest one of its family, every amount
that holds it marked `~`; or `unknown`, a model of no known family, counted apart and named, never as free.

The shares of the split are not marked: they are no amounts, and the total they are shares of is marked above.

The data keeps itself right. `scripts/prices.ts` compares it with the official pricing page, whose address it
holds, and `--write` rewrites it. It ends with 0 when equal, 1 when different and 2 when the page cannot be read
or has changed shape: never a silent "equal". A model the page no longer lists keeps its price, for the
transcripts that hold its calls.

Once a day `.github/workflows/prices.yml` runs it, and
`scripts/prices-pull-request.sh` proposes what changed on one branch: each commit holds the files of `main` and
the prices of the page, so the branch is never forced and never in conflict, and a commit added to it by hand is
written over by the next one. A page that goes back empties an open proposal, which keeps its title: the commit
that takes it back says so. A proposal closed without merging is not made again as long as its branch is kept,
unless the page or the table of `main` changes. GitHub refuses a workflow's push that changes a workflow file: if
it refuses this one because `main` changed a workflow, deleting `prices-page` is the way out, and the next run
makes the branch anew.

Nothing merges it. Its checks wait for a person to approve them
(**Approve workflows to run**), and to read their result before merging. GitHub lets a workflow open a pull
request only where the repository settings allow it, and pauses a schedule after 60 days without activity in the
repository.

Transcripts stay the source of truth. `~/.menisk/usage.db` is an index of counts and titles, built by
reading only what was added since the last run. Deleting it loses nothing that the transcripts still hold.

A commit costs far more than the rows of one transcript, so they are written in batches (`indexTranscripts`): one act
writes at most `BATCH_ROWS` rows. A transcript is read a chunk at a time (`transcriptSlices`), so a large one is never
held whole, and a chunk is never split: one that holds more rows is written alone. Transcripts are read while the index
is free, so the lock is held for the write alone. Each write first checks that the transcript is still left where it was
read from. When another run moved it, nothing is written and the run goes over the transcripts again, for what was
appended since the other run read it, at most `MOST_PASSES` times in all: past that, the next run reads it. A run that is
stopped keeps the batches it committed.

What cannot be read (a transcript, the file that describes its subagent, a folder) is passed over (`unlessUnread`), so
that the others are indexed, and `menisk tokens` names it in a warning, with the exit code of an answer. What left since
it was listed is passed over in silence. A later run reads it once it can.

A rebuild is context the cache already held and that is paid again at the write price, many times
the read price. A subagent's cache lives 5 minutes, a main session's one hour, so an agent that waits longer
than its cache pays its whole context again. Each model has a cache of its own, and one for each speed: what is
paid again after another model or fast mode is told as a changed context, however long the pause before it.

### The settings that answer it

Settings of Claude Code answer most of it, so Menisk adds no mechanism of its own. They are in the definition
of each type of agent, in your own agent files, because the best values depend on the agent and on the workspace:
- `autoCompactWindow: 250000`. Each call reads the whole context again, and without a ceiling an agent
  grew to a million tokens: 62% of what subagents cost came from calls above 200k.
- `experimental.cacheTtl: 1h`. Writing the cache then costs more than for 5 minutes, which pays
  only for agents that wait between 5 minutes and an hour. Agents that build do, reviewers do not: `menisk tokens`
  says which of yours.
- `disallowedTools` with the MCP servers an agent does not use: the names of their tools leave its context.
  1,300 names weighed 9,400 tokens on every call.
- `omitClaudeMd: true`, and a prompt that says which rules to read before touching a repository. The rules and
  the memory index weighed 13,000 tokens on every call, useful or not.
  An agent started at 49,000 tokens on average in the week to 17 Dec 2026. The first two settings, replayed on
  that week, take general-purpose agents from $3,658 to $2,285. A replay assumes that a compacted agent needs no
  extra work: compare with `menisk tokens --by type`.

## How the advice is worked out

One advice is given, a cache of one hour, because its saving is a new price of calls that took place, not a guess of
what other calls would have been. One pure function holds it whole, `src/domain/one-hour-cache.ts`: what was paid again
after a pause no longer than `ONE_HOUR_CACHE_LIFE` becomes a read, every other write for 5 minutes one for an hour.
The sum is signed: a conversation that would have cost more is taken off. What is paid again after another model or
fast mode counts as no saving, since `rebuild.ts` calls it a changed context.

The calls of these days are priced again: what was paid again after a pause of an hour at most is read from the cache, and every other write is paid at the price of an hour, which is higher. A type is named when it would have cost at least $1 and a tenth less, unless the last cache it wrote is one of an hour already. The next days may have fewer pauses, and what the change does to the work is not counted. With `--json`, each entry of `oneHourCache` has `type`, `kind` (`session` or `subagent`), `paid`, `saving` and `estimated`; the list is empty when there is nothing to advise and left out when the days are too few. A model that has no price yet takes the price of the newest of its family.

- The two limits were chosen on ten weeks of one machine, each day judged on its seven days against the seven that
  followed. From 10% of the cost of a type and $1, 57 of 61 advices held and 3 lost $18 in all; from 5%, 12 of 71 lost
  $450. A window shorter than seven days is not judged (`LEAST_WINDOW`).
- It is judged by type of agent whatever `--by` says, for its definition is what a person can change. A fork and an
  agent whose type is not told have none (`canBeDefined`). Main conversations are sent to their setting.
- `kind` tells a main conversation from an agent, so that no reader compares the words shown for a type.
- Nothing to advise and days too few to judge are two lines: who looks at one day after a change would take a silence
  for its effect.
- `--json` names the advice by its key, `oneHourCache`: a later one is another key beside it, of its own shape.
  There is no list of rules while there is one.
- No ceiling on the context is advised: what a compaction saves can be replayed, not the work redone after it.

### When it is wrong

The advice stays though the setting is there until the type writes its next cache, since it is judged on the last one. After that, something wins over the setting. For an agent these are, in this order, `FORCE_PROMPT_CACHING_5M`, `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL` and `subagentPromptCacheTtl`, and Claude Code ignores the `1h` of a definition while a subscription draws on usage credits. For main conversations, `FORCE_PROMPT_CACHING_5M`, then `CLAUDE_CODE_PROMPT_CACHE_TTL` ([order](https://code.claude.com/docs/en/prompt-caching#choose-the-ttl-yourself)).

It can be wrong when one type is defined in two projects, since their calls are counted together: the project that has the setting can hide the advice from the other, or be given it. Or when a pause was not the cause: tools or an effort level changed during it (another model or fast mode turned on or off counts as a changed context too), and a longer cache would have been written again. And when a conversation began before these days, the saving is overstated by what an hour adds to the price of the whole context that was written before them and read again in them.

## Two systems

The program runs on macOS and on Linux (x64 and arm64: a real machine, a virtual one, a container). Everything it
asks of the system is the port `System` of `src/domain/system.ts`: every pid, and for a pid its parent, its start,
its program, its working folder, its memory and the application it was started from; [which view of the processes](#views-of-the-processes) a program has (`view`); which programs are on their way out (`leaving`);
for the machine its memory, its physical cores and its memory pressure, and whether it lends memory rather than kill a process (`lendsMemory`); for a run, to
keep the machine awake (`keepAwake`), to leave the crash reporter of the program above (`leaveCrashHandler`) and the
[place beside the queue](#a-queue-that-cannot-be-used) (`placeBeside`). Nothing else differs: the rules of `src/domain` are the same, and `adapters/system.ts` is the one place that chooses.

- What a system says of the memory of a process is one of three facts (`domain/memory.ts`): a figure, "ended", or
  "lives and is not told". One function makes the sum of a job, `{ gb, complete }`: the runaway guard and the peak of the
  history take `gb`, since what is seen is there whatever is hidden. A sum that is not complete says "at least this
  much": it counts as a run that failed does (`Run.showsNeed`), so the watch keeps whether every measure of a run was read and complete,
  and `status` marks a sum that is not complete with `+`, or shows none when nothing of it is told.
- macOS (`adapters/macos`): calls of `libproc` and `sysctl`, unchanged. The footprint is what Activity Monitor shows. It
  is refused of another user's process and of a setuid program (`top`, `sudo`), told apart from an end by the parent,
  which is told of any process that lives. The adapter also starts `caffeinate -i -w <pid>`
  for each `menisk run`, once, before it waits for its turn: the Mac does not sleep for being idle until the run ends.
  The holder is not kept alive by the run and ends with it even when it is killed. It holds idle sleep only: the
  lid, a low battery and the heat still put the Mac to sleep. A wrapper suspended with Ctrl-Z keeps its hold while it
  is stopped. A `menisk run` inside a job puts its own holder (about 2 MB) in the container of its parent, which is
  harmless. Linux holds nothing: its tool is not validated on a real desktop yet.
- A process of macOS inherits the crash reporter of the program it was started under, and a crash waits for its answer. An
  editor whose reporter is broken so keeps every program of its agents that crashes: seen on 26 December 2026, 53 of
  them with 25 GB, that no signal ends, until the process that should answer ends. `menisk run` leaves that reporter before it
  starts anything (`adapters/macos/crash-handler.ts`), so its guard, its command and all below them do too; the reporter
  of macOS still makes its report. A program that sets a reporter of its own keeps it. Nothing is read of who
  the reporter was: the one of a healthy editor is left as well, since what an agent runs is not a crash of the editor.
  What was started without Menisk still stays, so `status` tells of it (`app/stuck-programs.ts`): the programs that macOS
  marks as leaving (`PROC_FLAG_INEXIT`) for `LONGEST_REPORT` or more (`domain/stuck.ts`), from 1 GB together. A crash that
  is reported is over long before. Printed once, `status` waits only when what leaves then holds that much: it looks again
  every `LOOK_AGAIN`, ends as soon as those it saw first hold less, and waits `LONGEST_REPORT` at most. The live screen
  counts that time from its own looks. The application is the one macOS holds responsible for them, and none is
  named unless each has one, since to quit it would leave the others. That they go when the process that should answer
  ends was seen on a real crash, which every Mac of the project makes again in its full check
  (`tests/adapters/system-live.test.ts`). They are told and never signalled: no signal ends them.
- Linux (`adapters/linux`): files of `/proc` and `/sys/fs/cgroup`. `parse.ts` is pure and tested on text as the
  kernel writes it (`tests/adapters/linux-parse.test.ts`); `system.ts` reads the files.
  - A zombie has ended: the state of `/proc/<pid>/stat` (Z, X) is read as no process. The name of the program is
    between parentheses and may hold both, so the fields are counted after the last `)` (proc(5)).
  - A process is its pid and its start, which Linux counts in ticks after the boot. The boot id comes first
    (`<boot_id>:<ticks>`): the same pid and ticks after a reboot is not the same process.
  - Memory is `Pss` plus `SwapPss` of `smaps_rollup`: a shared page counts once in all, and swapped memory counts.
    When it cannot be read (another user, a sandbox, an old kernel), `VmRSS` plus `VmSwap` of `status` replaces it:
    it counts a shared page for each process that maps it, so it never says less.
    A `status` that is there and cannot be read is a process that is not told, never 0.
  - A container's limits count more than its hardware: the smallest `memory.max` or `memory.high` and the
    smallest `cpu.max` of the cgroup of the process and of every one above it. The ceiling that the guard against
    a runaway reads (`ceiling`) counts the RAM and `memory.max` only. Without cgroup v2 they are
    unknown, so the machine says so (`Unsupported`) rather than take its host's memory for its own. The cores are
    physical: the cpus the process may run on, with the threads of one core counted once
    (`thread_siblings_list`; a machine that does not describe its topology counts each cpu as a core).
  - Pressure is the worst of everything known (`pressureOf` in `parse.ts`). PSI tells that tasks wait, not that
    the memory is full, and with no swap the kernel often kills before anything waited. So: the PSI of the
    machine and of the cgroup of the process (warning from 10% of the last 10 seconds in which some task
    waited, critical from 10% in which every task waited at once; the average over 10 seconds moves within
    the pause of a waiting job, 2 seconds at most); and what is left, of the machine (`MemAvailable`) and of every
    cgroup with a limit (limit - `memory.current` + `inactive_file`, which the kernel drops first): warning under
    a tenth of it, critical under a twentieth. These thresholds are judged, not measured.
  - `nice -n 10`, found in the path (without one, or in a sandbox that lets no process set a priority, the command runs
    at its own priority; one whose program is seen not to run is started without it too, so that Menisk says why and
    `nice` does not; an interpreter that is missing or cannot be run is only found by starting the script, and `nice`
    says that one), and the signals (`TERM`, then `KILL`) are the same on both: they need no port.
- The cost of one reading of `smaps_rollup`, measured by `tests/adapters/linux-live.test.ts` on the machines of GitHub:
  0.4 to 1.6 ms for a small process, 7 ms (arm64) to 30 ms (x64) for one that holds 2 GB, because the kernel walks its
  page tables. Read every 250 ms, that made long commands 3 to 5% longer when alone, so the pause between two looks follows
  their cost and the age of the command (`pauseAfterLook`). With 2 seconds between looks whatever they cost, a command of 1.7 s was often not
  measured at all; with a pause that followed their cost alone, its measured peak was a tenth lower. What is kept reads short commands as before (3% lower at most), and large ones up to 4% lower. `status` is no way out: it counts shared pages twice.

The queue reads processes, memory and pressure from the system itself, never by starting `ps` or `sysctl`: a poll
costs a few ms on a full machine, and a synchronous subprocess sometimes loses its output. Git is the only
subprocess of a job, asynchronous and outside of any transaction; `status` starts `top` under a shortage (see
[Who holds the memory](#who-holds-the-memory)) and `ps` to name the sessions (see [Sessions](#sessions)). Git is asked with `safe.bareRepository=explicit`: a folder
that holds `HEAD`, `config`, `objects` and `refs` can be committed, git would take it for a repository, and `status`
would run the programs its `config` names (a git older than 2.38 does not know the setting). And with `core.fsmonitor=false`: a watcher of files that hangs held
git, and with it the place of the job, and one that misses a change would let a pass answer for files nobody checked.
An answer of the system that is missing is an error (`NoAnswer`), never "nothing runs". Git has one way to give none,
whether it is absent, refuses, says nothing or is stopped after 30 seconds: "not a repository" for a folder, and files
that cannot be told, never "nothing changed". So the command always runs.

## Known limits

### Versions that share the queue

- While an older menisk, one from before the queue was one, shares it, that one still counts a side for small jobs
  and one for large. A newer one books every row against its one budget. So the two can book more than that budget
  together, and an older one may start a job past one that a newer one protects. It lasts as long as the processes
  that were waiting at the update.
- A row written by an older menisk with no `--cost` has no weight, and each program weighs it by its own rule, so
  two versions can disagree on it while both run.
- While a v0.2.0 or v0.3.0 `menisk` shares the queue, its sweep frees at once the place of a container job whose two
  watchers died while members live (it only knows the command it recorded). The place is lost to the count until
  the processes end; memory pressure still holds new jobs back.
- While a v0.9.0 or older `menisk` shares the queue, its sweep frees the place of an abandoned job once its session is
  empty, and a child in a session of its own that outlives the TERM lives on uncounted, as before. It signals a session
  only past the limit plus 30 seconds, and until then holds its place while the session has members. It then reads the
  record of a stop that a newer one left as a TERM already given, and forces the session 10 seconds after that TERM.

### Jobs and processes that escape the count

- A job inside a job that is left in the background outlives the place of its parent, and several inside the
  same parent are not counted. Memory pressure still holds back new jobs.
- A job that ran while `queue.db` was deleted is not counted until it ends. Memory pressure covers it too.
- What shares one `~/.menisk` across [views of the processes](#views-of-the-processes) does not count each other's jobs.
  While a version without views shares the file, it still takes those it cannot see for ended, and the rows it wrote name
  no view, so a side that cannot see them takes them for ended too. A view does not tell machines apart: two Macs, or two
  plain Linux machines, that share the folder still take each other's jobs for ended.
- Under memory pressure, a job of a sandbox can be named as a program outside the queue: the processes of the sandbox are
  seen from the host, and its rows are not read there.
- Only the rows of jobs have a view. The turns and refusals (`served`, `refusal`) and the finished runs of a session
  (`history_session`) are keyed by the session, which is a pid: two sessions of two views that have the same pid share
  their turn and their refusals, and the screen of each view lists the finished runs of all.
- A child that calls `setsid` and whose parent has ended before the stop is not found (as in v0.3.0): it leaves
  the job as a double-forked daemon does. One that is found while its parent lives is kept to the end of a stop.
- What a process starts just before it ends, in a session of its own and between two looks of the stop, is not found:
  nothing joins it to the job any more. A stop that is watched looks every 100 ms, the sweep of an abandoned job when a
  `menisk run` waits or `menisk status` is asked.
- What a stop found is lost with its maker in two cases: the queue was busy at every look until then, or the stop was
  the guard's, which has no access to the queue (its `menisk run` died first) and the guard is killed during its 2
  seconds. A process that left the session and whose parent the TERM ended then lives on uncounted.
- A command left behind at a terminal is asked by one sweep and forced by a later one: a lone `menisk status` starts
  its end and does not finish it, and what it starts in a session of its own between two sweeps may be missed. It is one
  way for every job that nobody watches.
- A sweep killed between its commit and its signal gives no TERM: the KILL comes after the grace. A TERM is never given
  again for an empty record, since a row written by v0.9.0 or older has none either.
- A process is found by its session or its parent, never by its process group. A setuid program started in a session of
  its own, or at a terminal, is lost once its parent ended: no record can name it.
- A `menisk run` that is stopped (SIGSTOP) keeps its place: it still lives, and nothing else ends it.
- `pkill -9 menisk` kills the wrapper and the guard together: the command lives on and keeps its place. From its limit
  plus 30 seconds the sweeps stop what is left of the job, and the place is given back once nothing is left, or 30 seconds
  after the KILL.

### A clock set back

On macOS, with the clock set back, a job left in the queue from before a restart of the machine can be read as one of since it: macOS tells when it started by the clock. Processes that have been given its session number since, and whose own leader has ended, are then taken for its own, and can be stopped when the abandoned job is swept. The other way round also happens: macOS moves its boot time with the clock, so set forward, it can make a job whose leader has ended hold nothing, which is then left alone.

### What a variable can still do to the program

- The variables `BUN_JSC_*` set the JavaScript engine, which compares their names letter by letter: they cannot be
  written over. An unknown name there makes `menisk` end with 1. So does `BUN_JSC_useJIT=0`, a valid one: every command
  ends with 1, `menisk run -- X` included, and `X` is not started. `BUN_JSC_functionOverrides` can replace a function of
  the program by its exact text, which takes somebody who means to.
- `BUN_INTERNAL_WEBVIEW_HOST`, on macOS, turns the program into another process: the hook answers nothing and a
  `menisk run` hangs. The Linux programs do not hold the name, and the build asks each name of every system, so it
  cannot be written over.
- `ICU_DATA=<path>` makes `menisk --version` and `menisk status` fail.
- `NODE_EXTRA_CA_CERTS` and `SSL_CERT_FILE` add a certificate authority to those the program trusts, as a company does
  (the `curl` of the installer has settings of its own). `NODE_TLS_REJECT_UNAUTHORIZED` and `BUN_CONFIG_VERBOSE_FETCH`
  are no longer obeyed by `menisk update` and `menisk status`: what answers may be run on the machine, and is never
  printed.
- A project that points `CURL_HOME` or `XDG_CONFIG_HOME` at a folder whose `.curlrc` says `insecure` turns off the
  check of the certificate by the `curl` of the installer: these are a person's own settings too, so Menisk leaves them.
- `LD_PRELOAD` on Linux and `DYLD_*` on macOS act on any program before it starts: Menisk does nothing about them.

### Other limits

- A priority job that asks for a check already in the queue waits for that run, at the place it has. If the one that
  waits there is stopped (Ctrl-Z), all that wait for its result wait with it.
- A job that is stopped (Ctrl-Z) as it waits first keeps its room counted while anything runs: what does not fit beside
  it waits until nothing runs, then `TURN_KEPT` more.
- The hook does not see a heavy command behind `bash -c`, a script, a variable or a wrapper it does not know (`sudo`, `setsid`). It is there
  for habit, not against a wish to go around it: memory pressure still holds the queue back.
- The `run` table keeps 10 to 13 runs of every command ever run, and never forgets a command: it grows slowly (2,916
  rows for 1,600 commands on 17 Dec 2026). It has no date, and the binary installed before `history` still writes
  to it, so only the next change of schema, once that one is gone, can give it an age and let it forget.
- A job container adds one process (the guard) to each command of an agent, and a `sh` that becomes it. The cost is a second start of the program. Medians of `menisk run -- true`, v0.3.0 against this branch, on a Mac under load (load average 11 to 21, which is all that was available): +50 to +110 ms from the sources, and between 0 and +140 ms compiled over three rounds of 30 runs, too noisy to give one figure. It was never measured on an idle machine. The memory of the guard is not counted in what the job uses.
  `menisk status` reads the members of every running container job (one listing of the processes each).

## The site

`site/` presents Menisk: a home page, the docs and a legal page, in English and French, with no dependency. Bun serves its home page live (`bun run site`) and builds every page (`bun run site:build`, into `site/dist`).

### The two docs and the legal page

The docs (`/docs/` and `/docs/architecture/`) and the legal page are made from Markdown of the repository: `docs/usage.md`, `docs/architecture.md`, `site/legal.md` and their `.fr.md` files. GitHub shows the same files. The build writes their words in the HTML of each page from one shell, `site/reading.html`. Its one script, `site/reading.ts`, draws only what stands around the text. A switch leads from one doc to the other, and a link under the text leads to its file on GitHub.

A page of text is made from Markdown of the repository by one engine, `site/kit/build/`, which knows nothing of
the site: what it asks of a language is one table (`spoken.ts`), and a site goes through one facade
(`text-folders.ts`), which it gives its languages, its addresses and a manifest, which says for each page the file it is made of, the parts it
takes from others, and the passes that draw it (`site/build/texts.ts` for Menisk). Its title and opening are what
stands before the first `## `, and each `## ` begins a part named as GitHub names it, so that an `#anchor` holds in both places.
A link to what a page holds leads to that page, any other relative link to the file on GitHub.

A translation is the
same file beside the first (`legal.fr.md`): it ends with the state of the first it was made from, and the build
refuses it once that changes, or when its kinds of blocks, code, links, numbers or count of bold words differ.

A pass draws one shape of plain
Markdown, and refuses what it should have drawn and left: an alert of GitHub as a remark
(`passes/callout.ts`), a tight list whose every item begins with its name in bold as short facts (`passes/facts.ts`), and a numbered one as steps (`passes/steps.ts`): these two are one reader of a list of named items (`passes/named.ts`). All of its HTML is written by the parser of Markdown: a text holds no HTML of its own but a part that folds, a `details` with its `summary` (`markdown.ts`), and
no picture.

A part, or one that folds, stands in no quote and no list. A file that gives no page its title and opening
is read from its first `## ` only, so that a README may keep at its head what GitHub alone shows. A text leads by
`https:` and `mailto:` only (`links.ts`), and a link to a heading that is not among those read is refused.

`/legal/` is not one of the docs, and only the footer leads to it. It is the legal notice and the privacy note, written at the legal minimum for a non-professional
publisher, in `site/legal.md` and `site/legal.fr.md`, which GitHub shows too. It says the site sets no cookie and loads nothing from a third party:
a change that breaks one of the two changes that page.

A page to another is a plain change of page: the glass and the band stay, and the rest slides (`site/kit/transition.ts`, `site/page.css`). A change of language of a page of text loads the other page.

### What the pages share with the program

It runs the rules it shows. The agents of "How it works" and the machine of "Your memory" go through the program's
own `serve` and `capacityOf`, so a rule that changes there changes on the page.

It shows what the program prints. What is fixed, the beginning of an install and the names of the agents, is made from
the program's own code by `site/build/shown.ts`, a plugin of Bun that gives the pages the module `program:shown`; the
build and the server of the site load it (`bunfig.toml`), as they load the frame. What moves, the queue window and the
wait line of "How it
works", the page draws with the program's own pure modules (`cli/queue-blocks.ts`, `cli/wait-line.ts`, the values and the
agent's line of `cli/terminal/`): besides them it imports `src/domain` only, and `tests/architecture.test.ts` refuses a module of
`cli/` that would bring the outside world to a browser.

### The film of the README

`docs/demo.svg`, at the top of the README, is made and committed: `bun run site:demo` writes it, and
`tests/demo.test.ts` refuses a file that is not, byte for byte, what would be made now. It is Menisk's scenario
(`site/build/demo.ts`): four made-up agents of the simulation of "How it works" (`site/simulation.ts`), read one second
at a time by an adapter (`site/build/demo-screen.ts`) into what `status --live` reads from the queue. Every picture is
the program's own: `threadsDoc` through the renderer of a terminal, then `liveLines`, which adds the way out as the live
screen does. Only the commands, their memory and their durations are made up, and time is sped up, which the window
says. A change of that screen, of the rules of the queue or of the site's colours makes the file stale.

The film itself is made by the kit, which knows nothing of Menisk: `filmOf` (`site/kit/build/film.ts`) takes frames of
terminal text with their colours and how long each lasts, and gives one SVG that loops by CSS alone, so that it plays
inside an `<img>`: no script, nothing loaded. `site/kit/build/ansi.ts` reads the colours, and refuses an order that it
does not draw or any other control character. Each word is placed by its cell and stretched to it, so the columns hold
whatever the font. A reader who asks for less movement sees the last frame, still.

### The kit and the frame

`site/kit/` is what a page of this family is built with, and names nothing of Menisk: another site imports it from
the package (`menisk/site/kit/...`, pinned to a version) and links its stylesheets, so nothing of it is copied. It
holds the rendering, arrivals, reel, header and its reading menu, footer switches, lines to copy, the window that
types them, cube blocks, labels and the arrival of a hero; the frame of a page, the addresses of its pages, their heads and
the contents of a long one; the build of the site itself (`buildSite`, `site/kit/build/site.ts`), to which a site gives
its pages, its plugins, its card and its sitemap; the reader of what the elements of a built page say (`textsOf`, `attributesOf`, `site/kit/build/elements.ts`), for the build and the tests of a site; the maker of a film of a terminal (`site/kit/build/film.ts`, with its
sheet `film.css`, which no page links); `scale.css` (fonts, sizes of text, distances, widths, corners,
breakpoints, durations, curves, hues of the blocks), `base.css` (the shared parts of a page), `home.css` (the layouts
of a home page) and `docs.css` (those of a page of reading), with its fonts. What it takes from a site comes in as an
argument (the words, the lines to copy) or through what `site/kit/names.ts`
lists: the names the site's theme defines and what its HTML holds, both checked by the build of every site. A test
refuses an import or an address of the kit that leaves its folder, a mention of Menisk, and a name that the list and
the kit do not agree on (`tests/site-kit.test.ts`). Menisk's shells link one stylesheet, `site/styles.css`, the one
list of all the others, so that the build makes one sheet.

The frame around every page, the header with its brand and menu and the foot with its switches and links, is in no
shell: a shell marks where it goes and `framing` (`site/kit/frame.ts`), a plugin of Bun, writes it as the shell is
bundled, so a page holds it before any script runs. A shell that marks a place twice is refused. `site/build/frame.ts`
gives it Menisk's brand; the build and the server of the site load it from there (`bunfig.toml`).

### Words in the HTML, and the script of a page

The words of a page are in its HTML, for whoever reads it without running it: a crawler, a link preview, a reader
with no script. No word is written twice for that: the build runs the very script of each page, the one its shell
names, in a browser in memory that the site hands to the kit (`site/kit/build/written.ts`; `site/build/written.ts`
gives happy-dom, a tool of the build that the program never imports), one process for each page, since the modules of
a page keep what they made of the browser they were loaded in, and copies into the file the boxes that the shell or
the frame marks `data-written`. A box is copied whole, its drawings with it, so that the page without script is laid
out as the page with it. The reader it is drawn for asks for calm and says nothing of itself, so everything stands as
it ends and the page speaks of "a computer"; the script then draws it for the real one. The build stops when the
script has drawn, by its end, a word that the file does not hold, when its end must be waited for, when it
finds another language than the head was written in, and when it reads a size or a place: that browser lays nothing
out, so a drawing measures only once the page is on a screen. For the same reason it plays no frame, and a word drawn
after the script has ended (a promise, a timer, a frame) is not seen by the build. The tests hold that each page says
its headings once, and that writing a written page again changes nothing.

What has become of the script of a page is one state, said on `<html>` (`data-script`, `site/kit/script.ts`), and two
rules of `base.css` read it to show the page and its controls. No state: no script runs, and the words written are the
page. `coming`, said by a line in the head: the page is not shown, so nobody sees it move, change its language or its
light, and nothing on the screen is taken away to come in again. `ran`, the last act of every script, said once: the
page is shown, with its controls. `leaving`: the script sends the reader to another page, and this one is not shown on
the way. `settled`: the words are shown as written, without the controls. It is said when the script loads or fails to
and has not said that it ran, and in any case `LONGEST_HIDDEN` (3 s) after the first line if the page is still hidden,
since a script that the reader stopped, or that a browser does not run, says nothing at all; the page is then shown at
the section of its address. That is as long as browsers hide a text whose font is not there. A late script still ends
`ran`: it draws the page where the reader is, in the language and the light they chose, with its controls and its
drawings, but nothing that is drawn with the page comes in again (`arrive`), and the script does not move the reader.
The controls it shows still push what stands under them; a browser that anchors the scroll keeps the text at the top
of the screen in its place by itself (Safari does from version 27). Chrome moves the reader once: when a script that waits for
the end of the page (a module, as ours are, or a `defer` one) comes after the page is shown, it goes to the section of
the address once that script has run, even if the reader has scrolled since. It does so of any page, and not for a
slow image nor for an `async` script. Every script also holds back the first paint (`blocking="render"`), for as long,
so the page before stays on the screen; a browser that ignores it shows an empty page until then. A control is a
button or a field (`CONTROL`, `site/kit/build/controls.ts`). A box that holds only controls has the class `scripted`,
and the build refuses one that has not: with no script it would stand empty. The build reads each
page with the sheets that its shell links and refuses one that shows a control before its script ran. What is no control and answers only by a
script, the box of a line to copy or a step of a drawing, says so to the pointer only under `html[data-script="ran"]`,
and the build refuses it otherwise (`deadIn`).

A click on a link is answered by the page only once its script ran, with the first button and no key held
(`pageAnswers`, `site/kit/dom.ts`); any other is the browser's. The switch of language is therefore made of links to
the page in each language, written in its HTML as its words are: they lead there on a page whose script did not run,
and on the others the script keeps the choice. The home page is then drawn again in place; a page of text, whose words are in its HTML, loads the other page.

### Pages and addresses

Each page of a site, the home page with them, has its folder and the languages it is written in, said once
(`pagesOf`, `site/kit/pages.ts`; Menisk's in `site/pages.ts`). The build, the sitemap, the switch of language and
every link read them there. A page written in one language has no language folder and no switch, and asking for a
page in a language it is not written in throws. An HTML file knows where it stands, so what `pageIn` writes of a way
to another page is relative; a link the program draws (`linkTo`, `site/kit/language.ts`), in the HTML it writes too,
is whole from the folder of the site, which it reads in the base of the document, so that it still holds once the address has taken another language. A site is
therefore not published in a folder named as one of its pages or languages: the build refuses it.

`site/pages.ts` holds the folder of every page but the home page, and `pagesOf` (`site/kit/pages.ts`) reads the
addresses from them: the build, the menus, the switch from one doc to the other and the language of an address ask there.

A change of address inside a page is `moveTo` (`site/kit/dom.ts`) alone, which keeps the query, takes the hash its
caller gives and makes the way to the icon whole before the address moves. A page opens in the language of its
address, else the one kept, else the browser's (`first`); going back or forward in it, a link to one of its sections
included, takes the language the address asks for, else keeps the one on the screen (`spokenAt`, `site/kit/language.ts`;
`onReturn` for a page of one view). A page of text is in one language: there the other one is another page, loaded, and a reader whose language is not that of the page goes to theirs at the same part
(`openReading`, `site/kit/reading.ts`). The brand of a home page has the empty address, so it leads to
the page as it is now. Showing a light and choosing one are two acts. A press on a light or a language is a choice and
is kept, the one already shown too; a first visit stores nothing.

The language of an address has one home, `languagesOf` (`site/kit/language.ts`): the folder that names it, the change
of address on a choice and the language a page opens in. `site/language.ts` gives it Menisk's.

Every page carries its own head, written by the build in the language of its folder: title, description, canonical
address, hreflang alternates, Open Graph, Twitter card and structured data, plus `sitemap.xml`. No `robots.txt`: a crawler reads it at the root of a host
only, and the site is served in a folder.
Crawlers and link previews run no JavaScript, so none of it is drawn by the page. `heads` (`site/kit/head.ts`) writes
them, and each page in each language folder (`pageIn`), from the facts a site gives it; `site/build/head.ts` gives
Menisk's, its author (`site/repository.ts`, said by the footer and the legal page too) and what only its software says of itself (`software`: systems, licence, source, install script), from which the kit writes the structured data of each home page. A kind of page says the languages it is written in: with one, it has no folder of a
language and names no alternate. The words are in `site/text`, the address of the site in `site/repository.ts`, the
card in `site/social.png`. The theme colours are read from `--paper`, a `light-dark()` pair in the `:root` of the
theme (`paperOf`), where a `var()` is followed; what is not such a pair is refused.

### Looks and motion

A page of reading is a rail beside a column (`site/kit/docs.css`), and `site/kit/contents.ts` marks in the rail the
part being read, each link found by the part it names. What a site puts above the
body of such a page lines up with it on `--reading-width` (`scale.css`). The text of each part, Markdown made into HTML, sits in a `section.part` with the class `prose`, which gives its titles, lists, links, tables, pictures, code and quotes their
room and their look.

What answers the pointer stands in `@media (hover: hover)`, so that nothing stays lit after a touch (`stuckHovers`,
`site/kit/css.ts`). A link that the pointer and the keyboard light alike says each look once, through `var(--aimed)`
(`site/kit/base.css`).

Every colour, size of text and duration is named in `site/kit/scale.css` or `site/theme.css`, with the distances
that pages share: the kit the sizes and the hues of the blocks, the theme Menisk's colours and the measures of its
own drawings. A colour with two
values has them side by side, `light-dark(day, night)`: the page follows the system, or the choice made in the footer. The colours of the
logo are in `logo.svg`, which is also the icon of the tab and cannot read the theme.

Motion has one home per act. A drawing of the page is a rendering (`site/kit/lifetime.ts`): a language change starts a
new one and ends the previous one, and every frame loop, observer, listener and arrival it started ends with it,
through `onEnd`, which also acts when the life has already ended. Every part that comes in goes through `arrive`
(`site/kit/arrival.ts`): it moves on the first rendering of the visit only, when its own condition holds, the reader
accepts movement and does not read the page already (its script was late); otherwise, and whenever its motion stops,
it is shown as it ends, once. What is new in a page already drawn, a command that starts in a picture or in the bar of
the memory, comes in through `appear` of the same file (`land` and `widen`), whichever the rendering: the parts of a
picture land one after the other, those of the bar widen all at once, with the `--settle` they close with, since a
width that says a quantity never goes past it. What is drawn with the page comes in with what holds it, and only so. A
stylesheet starts no animation but those of a change of page (`tests/site.test.ts`). What stands below the first
screen goes there through `comeIn` (`site/kit/coming.ts`): the parts of a group come in one after the other once the
group is seen, each its own way (from a side, above or below), to where the stylesheet puts it. An arrival ends by
time, never by frames drawn, so a part off the screen still comes to its end. `animate` in `site/kit/arrival.ts` is the
only call that starts an animation, and its times, easings, distances and angles are tokens of the two stylesheets of values,
which its keyframes name as `var(...)`. Biome reads three rules (`biome/no-animate-call.grit`,
`biome/no-measure-literal.grit`, `biome/no-font-size.grit`, in the overrides of
`biome.json`): no `.animate(` call, `new Animation(` or `new KeyframeEffect(` outside it; no string or template of site code that holds a number with a CSS length, angle or percentage unit; and
no font size set by code (the key `font-size`, `fontSize` or `font`, `setAttribute`, `setProperty`, `style.fontSize = ...`). What the second
one guards: site code names no measure, CSS is the home of measures, and a value that is a token is
written as the token (`tests/site.test.ts` refuses a measure of a stylesheet that is a scale of the tokens, for the
job of that scale). The size of a letter is CSS too: a text of a drawing takes a class, `site/page.css` gives the class a
size, and the size is a token of `site/theme.css` (of `site/kit/scale.css` for a block's) named by what the text writes (`--size-glass-number`, `--size-hook`), shared with a text of the page only when it is the same role, never because the value is equal. A label that stands on the line it is written at takes its baseline from `--label-drop` alone, and code gives it no offset (`tests/labels.test.ts`); the letters of a cube's label fit its face by one rule, from two facts that code writes (`--letters`, the length of its word, and `--face`, the `SIDE` of the block) and two tokens (`--letter-advance`, the measured em advance of a Gabarito bold letter, and `--label-fill`, the share of the face a word fills), up to `--size-cube-label-max`, and a test checks that each command fits; a label is drawn by the `drawLabel` of `labeller` (`site/kit/label.ts`), whose attributes are the closed type `LabelAttributes` (no caller passes `style`) and whose voice is one of a closed list (`LABELS` for Menisk's drawings); an offset in an SVG attribute is a named
constant. The bound: a constant joined to a unit in a template (`${LIFT}px`) is for review, since a computed `${x}px`
is legitimate and the rule cannot tell them apart. `tests/site-rules.test.ts` holds the fixtures of the three rules. Code decides less motion through `lessMotion()` (`site/kit/motion.ts`), the one place
that asks the browser: it asks once, then follows the changes, since a list that is read while it is listened to can
lose a change in Chrome. CSS decides it only for what CSS runs alone: the interface tokens it zeroes, and the changes
of page, whose motions are written for who accepts movement. CSS also decides which way a change of page moves, by the
page that comes in: the home page, whose body names no way home (`data-home`), is the way back. The types of a view
transition are not shared between two documents, and a module may run after the first drawing, too late to set one.

The fonts come with their licences (`site/kit/fonts.ts`): the build copies them beside the pages, and the legal page
links them.

### Drawings and numbers

A frame loop draws; it never reads the page. Frames come from `site/kit/dom.ts` alone (`whileSeen`), only while the
drawing is seen and the reader accepts movement. A drawing measures its box in its ResizeObserver, when the size
changes, and writes only what changed (attributes through `set` in `site/kit/svg.ts`, text through `writeText` in
`site/kit/dom.ts`), so a page at rest is not laid out again on every frame.

What moves by time is apart from the page, so the tests run it with a fake clock: the water of a reel
(`waterOf`), the climb of the hero's amount (`site/sections/climb.ts`) and the weighing of the balance
(`weighingOf`, `weigh`) take the reel, the frames and the paint they are given, and end at a time they know. A
helper that touches an element asks only for what it uses (`Pick<Element, ...>`), so a test hands it a typed fake.

The amount of the title turns on a reel (`site/kit/reel.ts`): every value stands in one window at its place, and
turning the reel moves one registered number, `--reel`; the reel knows where it stands from the turn it started, and
a reader of the page hears the value it stands on, never the ones it passes.
Its water (`site/draw/liquid.ts`) is drawn with the swells of the page's water (`site/draw/water.ts`), and its level
is a function of the reel's position: it rises only while the reel turns.

The area of a cube is the memory of its command. The hundred cubes on the balance are measured, but for the names on
them, which are examples; the commands elsewhere are made up, and the page says so. What was measured lives in
`site/measured.ts`: how many commands, and the cubes in piles, from which the share of each side is computed
(`shareOf`). Each cube is a hundredth of the commands, from the biggest, at the mean memory of its pile. `bun
scripts/site-measures.ts` measures them again from the history of a queue, this machine's by default: it opens the file
read only, leaves out the rows with no peak and those dated ahead, and prints the lines of `site/measured.ts`, with
totals only. Its rule is said twice over: the fewest of the biggest cubes that hold half the memory are the big commands
and the others the small ones, and each side is cut the same way into two piles. It reads with its own statement and not
through the queue of the program, which opens a file to write. The drawing takes one scale for both pans, the largest at
which each pile holds in its own (`pilesOf`). `site/text/measures.ts` puts the figures into words, through the
formatters of the language (`count`, `figure`, `percent`, and `fraction`, the nearest simple fraction of a share); no
text writes one of them.

Numbers in a sentence go through `site/text/numbers.ts`, their one home. `count` spells a count in words up to
`IN_WORDS_UP_TO` ("five", "cinq", "a hundred", "cent"), from a named word table per language, and writes it in
figures above, grouped as the language groups them (4,042, 4 042). In French it counts in the feminine ("vingt et
une"), since what the site counts is commands. `figure` always writes figures, for labels such
as "5 big commands". A sentence that begins with a count gets its capital from `capitalised`, the only code that
changes the case of a word.

### What the tests hold

`tests/site.test.ts` holds the rules: the colours, the imports, one link in the menu for every section, the homes
of less motion. `tests/arrival.test.ts` holds how an arrival ends. `tests/docs.test.ts`
holds the docs: the paths, the links and the commands they name, and what they must say (that a translation has the same blocks is for the engine, as above).
`tests/site-kit-text.test.ts` holds the engine of the pages of text.
`tests/samples.test.ts` lists every sample of `docs/usage.md` (each `$ ` line
of a code block, each block without one, whatever way the block is written): what a command prints is held to what the
program draws, a command to type has nothing below it, and
the example of `rules.json` is read by the program. It lists the permission rules of the agents, which
`tests/docs.test.ts` holds; code in running text, tables and labels is not held by it.
