import { answerPreToolUse, askPreToolUse } from "../adapters/agents/pre-tool-use.ts";
import { Unsupported } from "../adapters/no-answer.ts";
import { lineOf } from "../app/line-of.ts";
import { isDirect } from "../domain/command-line.ts";
import type { HookEnding } from "../domain/exits.ts";
import { parseJson } from "../domain/json.ts";
import { commandWords, unqueued } from "../domain/person-rules.ts";
import { JOB_VARIABLE } from "../domain/queue.ts";
import { simpleCommands } from "../domain/shell-line.ts";
import type { HelpEntry } from "./help-entry.ts";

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
    // What a job starts is already under the queue.
    if (process.env[JOB_VARIABLE]) return "nothingToSay";
    const asked = await askedBy(parseJson(await Bun.stdin.text()));
    // Not what any agent known sends, or not a shell command: nothing to say.
    if (!asked || asked.question.command === undefined) return "nothingToSay";
    const commands = simpleCommands(asked.question.command, asked.question.cwd).map((typed) => ({
      line: lineOf(typed.words),
      folder: typed.folder,
      typed,
    }));
    const direct = commands.filter(({ line }) => isDirect(line));
    const queued = commands.flatMap((command) => {
      const stage = unqueued(command.typed.stage);
      if (stage === command.typed.stage) return [];
      return [{ ...command, runs: lineOf(commandWords(stage)) }];
    });
    if (direct.length === 0 && queued.length === 0) return "nothingToSay";
    const { refusalsOn } = await import("../app/refusals-on.ts");
    const person = refusalsOn(asked.question.cwd);
    const around = queued.filter(({ typed }) => person.speakOf(typed).length > 0);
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
