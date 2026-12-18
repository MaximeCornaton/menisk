import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { AGENTS, type Agent, hooksFile } from "../adapters/agents/index.ts";
import { copiesOf } from "../adapters/hook-file.ts";
import { uninstallHook } from "../app/uninstall-hook.ts";
import { noArguments } from "./arguments.ts";
import { tilde } from "./format.ts";
import { copyKept, hookLine, notDone } from "./hook-words.ts";

export const UNINSTALL_HELP = `menisk uninstall
  Takes the hook of Menisk back out of the hooks of each coding agent, after saving a copy. Deletes no program and no data.`;

/** Deletes nothing but its own hook: the program and the data are the person's to delete, and the text says how. */
export function uninstall(args: string[], agents: readonly Agent[] = AGENTS): string {
  noArguments("uninstall", args);
  const home = homedir();
  const lines = agents.flatMap((agent) => {
    const file = tilde(hooksFile(agent), home);
    const done = uninstallHook(agent);
    if (done.status === "no-agent") return [];
    if (done.status === "left") {
      return [
        notDone(
          done,
          file,
          () =>
            `To take the hook back, delete by hand the entry whose command is: ${hookLine(agent.shape)}`,
          home,
        ),
      ];
    }
    return [
      {
        removed: `Removed the Menisk hook from ${file}${copyKept(done.copy, home)}.`,
        absent: `The Menisk hook was not in ${file}.`,
      }[done.status],
    ];
  });
  const kept = agents.flatMap((agent) =>
    existsSync(dirname(hooksFile(agent))) ? copiesOf(hooksFile(agent)) : [],
  );
  const copies = kept.map((copy) => tilde(copy, home));
  const keptCopies =
    copies.length > 0
      ? [
          `Copies of your settings kept by Menisk, as the files were (secrets included): ${copies.join(", ")}`,
          `To delete them: rm ${kept.map(quoted).join(" ")}`,
        ]
      : [];
  return [
    ...(lines.length > 0 ? lines : ["No coding agent was found: there is no hook to take back."]),
    ...keptCopies,
    "To delete the program: rm ~/.local/bin/menisk",
    "To delete its queue, history and rules: rm -r ~/.menisk",
  ].join("\n");
}

/** One word for a shell, whatever the path holds (a space in the folder of an agent). */
function quoted(path: string): string {
  return `'${path.replaceAll("'", "'\\''")}'`;
}
