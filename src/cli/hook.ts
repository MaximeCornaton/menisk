import { Unsupported } from "../adapters/no-answer.ts";
import { isDirect, withoutWrappers } from "../domain/command-line.ts";
import { JOB_VARIABLE } from "../domain/queue.ts";
import { simpleCommands } from "../domain/shell-line.ts";

export const HOOK_HELP = `menisk hook
  For Claude Code and Codex, before each Bash command: refuses one that must go through the queue.`;

/**
 * Claude Code and Codex let the command pass on any exit code but 2, so a failure here is 1: work never stops
 * because Menisk is broken.
 */
export async function hook(): Promise<number> {
  try {
    // What a job starts is already under the queue.
    if (process.env[JOB_VARIABLE]) return 0;
    const { cwd, tool_name, tool_input } = await Bun.stdin.json();
    // Codex also sends the patches it applies, with the patch in `command`: only a shell command is read.
    if (tool_name !== undefined && tool_name !== "Bash") return 0;
    const commands = simpleCommands(tool_input.command, cwd)
      .map(({ words, folder }) => ({ words: withoutWrappers(words), folder }))
      .filter(({ words }) => isDirect(words));
    if (commands.length === 0) return 0;
    // Loaded for the few lines that need it: reading files and the database doubles the time.
    const { refusalOf } = await import("./refusal.ts");
    const reason = await refusalOf(commands);
    if (reason) console.log(denied(reason));
    return 0;
  } catch (error) {
    // A system that cannot tell what a command costs lets every command pass, and says nothing each time.
    if (error instanceof Unsupported) return 0;
    console.error(`menisk: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
}

function denied(reason: string): string {
  const decision = { permissionDecision: "deny", permissionDecisionReason: reason };
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } });
}
