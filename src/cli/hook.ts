import { answerPreToolUse, askPreToolUse } from "../adapters/agents/pre-tool-use.ts";
import { Unsupported } from "../adapters/no-answer.ts";
import { lineOf } from "../app/line-of.ts";
import type { HookEnding } from "../domain/exits.ts";
import { hears } from "../domain/heard.ts";
import { parseJson } from "../domain/json.ts";
import { JOB_VARIABLE } from "../domain/queue.ts";
import { askedOf } from "../domain/queued-form.ts";
import { simpleCommands } from "../domain/shell-line.ts";
import type { HelpEntry } from "./help-entry.ts";
import { meniskFile } from "./menisk-file.ts";

export const HOOK_HELP: HelpEntry = {
  name: "hook",
  about:
    "For each coding agent, before each shell command: refuses one that must go through the queue. Called by the agents, not by you.",
};

/**
 * The agent is the one that recognises what it was sent, never a flag: each speaks in its own words, and
 * is answered in them. Anything else passes in silence (exit 0, nothing on stdout), as a failure does: the
 * hook line ends `|| exit 0`, so work never stops because Menisk is broken, whichever way an agent reads
 * an exit code.
 */
export async function hook(): Promise<HookEnding> {
  try {
    const asked = await askedBy(parseJson(await Bun.stdin.text()));
    // Not what any agent known sends, or not a shell command: nothing to say.
    if (!asked || asked.question.command === undefined) return "nothingToSay";
    const { command: written, cwd } = asked.question;
    const commands = askedOf(written, simpleCommands(written, cwd)).map(
      ({ command: { words, folder }, asked, queued }) => ({
        line: lineOf(words),
        folder,
        asked,
        queued,
      }),
    );
    // What a job starts is already under the queue: only what goes around a rule of the person is told of there.
    const unqueued = process.env[JOB_VARIABLE] ? [] : commands;
    // The rules of the person are read only when a command is not heard without them.
    const own = unqueued.every(({ line }) => hears(line, [])) ? undefined : await ownRules();
    const direct = unqueued.filter(({ line }) => hears(line, own?.rules ?? []));
    const queued = commands.flatMap(({ line, folder, queued }) =>
      queued ? [{ line, folder, asked: queued.asked, runs: lineOf(queued.runs) }] : [],
    );
    if (direct.length === 0 && queued.length === 0) return "nothingToSay";
    const { refusalsOn } = await import("../app/refusals-on.ts");
    const person = refusalsOn(cwd);
    const around = queued.filter((command) => person.speakOf(command.asked));
    if (direct.length === 0 && around.length === 0) return "nothingToSay";
    // Loaded for the few lines that need it: reading files and the database doubles the time.
    const { refusalOf } = await import("./refusal.ts");
    const reason = await refusalOf(direct, around, person);
    if (!reason) return "nothingToSay";
    const { answer } = await import("./answer.ts");
    await answer(JSON.stringify(asked.answer(reason)));
    return "answered";
  } catch (error) {
    // A system that cannot tell what a command costs lets every command pass, and says nothing each time.
    if (error instanceof Unsupported) return "nothingToSay";
    const { say } = await import("./messages.ts");
    await say(String(error instanceof Error ? error.message : error));
    return "nonBlockingError";
  }
}

/** The rules of the person, none without a file of theirs, or with a wrong one: a job says what is wrong with it. */
async function ownRules() {
  const file = meniskFile("rules.json");
  if (!(await Bun.file(file).exists())) return undefined;
  const { RulesFileError, readRules } = await import("../adapters/rules-file.ts");
  try {
    return readRules(file);
  } catch (error) {
    if (error instanceof RulesFileError) return undefined;
    throw error;
  }
}

/**
 * The form that most agents speak (`PreToolUse`) is read by a file of its own, loaded with the hook: on
 * every command, one more file costs more than the rest of the answer. The other agents, with their folders
 * and shapes, load only for a question that form does not read.
 */
async function askedBy(input: unknown) {
  const question = askPreToolUse(input);
  if (question) return { question, answer: answerPreToolUse };
  const asked = (await import("../adapters/agents/index.ts")).askedBy(input);
  return asked && { question: asked.question, answer: asked.agent.answer };
}
