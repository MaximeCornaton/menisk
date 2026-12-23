import { answerPreToolUse, askPreToolUse } from "../adapters/agents/pre-tool-use.ts";
import { Unsupported } from "../adapters/no-answer.ts";
import { lineOf } from "../app/line-of.ts";
import { isDirect } from "../domain/command-line.ts";
import { parseJson } from "../domain/json.ts";
import { JOB_VARIABLE } from "../domain/queue.ts";
import { simpleCommands } from "../domain/shell-line.ts";
import type { HelpEntry } from "./help-entry.ts";

export const HOOK_HELP: HelpEntry = {
  name: "hook",
  about:
    "For each coding agent, before each shell command: refuses one that must go through the queue. Called by the agents, not by you.",
};

/**
 * The exit codes of the hook are those of the protocol of the agents, not those of `menisk run`. A refusal is said on
 * stdout with a 0. A failure of Menisk is said on stderr with a 1, which the `|| exit 0` of the
 * stored line turns into a pass for every agent: work never stops because Menisk is broken.
 */
export const HOOK_EXIT_CODES = {
  /**
   * Nothing to say: a command under the queue, one that is not for it, one the system cannot weigh, or
   * one no rule refuses.
   */
  nothingToSay: 0,
  /** A refusal, said on stdout. */
  answered: 0,
  /** A failure of Menisk. */
  nonBlockingError: 1,
} as const;

/**
 * The agent is the one that recognises what it was sent, never a flag: each speaks in its own words, and
 * is answered in them. Anything else passes in silence (exit 0, nothing on stdout), as a failure does: the
 * hook line ends `|| exit 0`, so work never stops because Menisk is broken, whichever way an agent reads
 * an exit code.
 */
export async function hook(): Promise<number> {
  try {
    // What a job starts is already under the queue.
    if (process.env[JOB_VARIABLE]) return HOOK_EXIT_CODES.nothingToSay;
    const asked = await askedBy(parseJson(await Bun.stdin.text()));
    // Not what any agent known sends, or not a shell command: nothing to say.
    if (!asked || asked.question.command === undefined) return HOOK_EXIT_CODES.nothingToSay;
    const commands = simpleCommands(asked.question.command, asked.question.cwd)
      .map(({ words, folder }) => ({ line: lineOf(words), folder }))
      .filter(({ line }) => isDirect(line));
    if (commands.length === 0) return HOOK_EXIT_CODES.nothingToSay;
    // Loaded for the few lines that need it: reading files and the database doubles the time.
    const { refusalOf } = await import("./refusal.ts");
    const reason = await refusalOf(commands);
    if (!reason) return HOOK_EXIT_CODES.nothingToSay;
    console.log(JSON.stringify(asked.answer(reason)));
    return HOOK_EXIT_CODES.answered;
  } catch (error) {
    // A system that cannot tell what a command costs lets every command pass, and says nothing each time.
    if (error instanceof Unsupported) return HOOK_EXIT_CODES.nothingToSay;
    const { forAgent } = await import("./terminal/terminal.ts");
    console.error(`menisk: ${forAgent(String(error instanceof Error ? error.message : error))}`);
    return HOOK_EXIT_CODES.nonBlockingError;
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
