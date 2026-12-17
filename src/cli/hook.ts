import { AGENTS, type Agent } from "../adapters/agents/index.ts";
import { Unsupported } from "../adapters/no-answer.ts";
import { isDirect, withoutWrappers } from "../domain/command-line.ts";
import { JOB_VARIABLE } from "../domain/queue.ts";
import { simpleCommands } from "../domain/shell-line.ts";

export const HOOK_HELP = `menisk hook
  For each coding agent, before each shell command: refuses one that must go through the queue.`;

/**
 * The agent is the one that recognises what it was sent, never a flag: each speaks in its own words, and
 * is answered in them. The hook line sets what a failure here means to the agent (`|| exit 1` where any
 * code but 2 lets the command pass, `|| exit 0` where a failure refuses it): work never stops because
 * Menisk is broken.
 */
export const hook = () => hookOf(AGENTS);

export async function hookOf(agents: readonly Agent[]): Promise<number> {
  try {
    // What a job starts is already under the queue.
    if (process.env[JOB_VARIABLE]) return 0;
    const input = await Bun.stdin.json();
    const asked = agents.flatMap((agent) => {
      const question = agent.ask(input);
      return question ? [{ agent, question }] : [];
    })[0];
    if (!asked) throw new Error("this is not what any coding agent known sends");
    // Not a shell command: nothing to say.
    if (asked.question.command === undefined) return 0;
    const commands = simpleCommands(asked.question.command, asked.question.cwd)
      .map(({ words, folder }) => ({ words: withoutWrappers(words), folder }))
      .filter(({ words }) => isDirect(words));
    if (commands.length === 0) return 0;
    // Loaded for the few lines that need it: reading files and the database doubles the time.
    const { refusalOf } = await import("./refusal.ts");
    const reason = await refusalOf(commands);
    if (reason) console.log(JSON.stringify(asked.agent.answer(reason)));
    return 0;
  } catch (error) {
    // A system that cannot tell what a command costs lets every command pass, and says nothing each time.
    if (error instanceof Unsupported) return 0;
    console.error(`menisk: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
}
