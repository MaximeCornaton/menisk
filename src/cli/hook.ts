import { answerPreToolUse, askPreToolUse } from "../adapters/agents/pre-tool-use.ts";
import { Unsupported } from "../adapters/no-answer.ts";
import { RulesFileError } from "../adapters/rules-file-error.ts";
import { commandsOf, goingAround } from "../app/line-of.ts";
import type { HookEnding } from "../domain/exits.ts";
import { hears } from "../domain/heard.ts";
import { parseJson } from "../domain/json.ts";
import type { HelpEntry } from "./help-entry.ts";
import { machineRules, UNTOLD_BY_WRONG_RULES } from "./machine-rules.ts";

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
    const commands = commandsOf(written, cwd);
    // Read here once, for what is heard and for what is said of it. A wrong file ends the hook here, whatever the line.
    const machine = await machineRules();
    const direct = commands.filter(({ line }) => hears(line, machine.rules));
    if (direct.length === 0 && !commands.some(({ queued }) => queued)) return "nothingToSay";
    const { refusalsOn } = await import("../app/refusals-on.ts");
    const person = refusalsOn(cwd);
    const around = goingAround(commands, person);
    if (direct.length === 0 && around.length === 0) return "nothingToSay";
    // Loaded for the few lines that need it: reading files and the database doubles the time.
    const { refusalOf } = await import("./refusal.ts");
    const reason = await refusalOf(direct, around, person, machine);
    if (!reason) return "nothingToSay";
    const { answer } = await import("./answer.ts");
    await answer(JSON.stringify(asked.answer(reason)));
    return "answered";
  } catch (error) {
    // A system that cannot tell what a command costs lets every command pass, and says nothing each time.
    if (error instanceof Unsupported) return "nothingToSay";
    const { say } = await import("./messages.ts");
    const told = error instanceof Error ? error.message : String(error);
    await say(error instanceof RulesFileError ? UNTOLD_BY_WRONG_RULES : told);
    return "nonBlockingError";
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
