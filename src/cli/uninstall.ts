import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { AGENTS } from "../adapters/agents/here.ts";
import { type Agent, hooksFile } from "../adapters/agents/index.ts";
import { copiesOf } from "../adapters/hook-file.ts";
import { programHome } from "../adapters/program-home.ts";
import { uninstallHook } from "../app/uninstall-hook.ts";
import { noArguments } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { copyKept, hookLine, leftAsIs } from "./hook-words.ts";
import { deleteCopies, deleteData, deleteProgram, LEFTOVER } from "./program-words.ts";
import { b, type Doc, type Fact, type Report, v } from "./terminal/blocks.ts";

export const UNINSTALL_HELP: HelpEntry = {
  name: "uninstall",
  about:
    "Takes the hook of Menisk back out of the hooks of each coding agent, after saving a copy. Deletes no program and no data.",
};

type Done = ReturnType<typeof uninstallHook>;
type Result = { agent: Agent; file: string; done: Exclude<Done, { status: "no-agent" }> };

/** Deletes nothing but its own hook: the program and the data are the person's to delete, and the text says how. */
export function uninstall(args: string[], agents: readonly Agent[] = AGENTS): Report {
  noArguments("uninstall", args);
  const results = agents.flatMap((agent): Result[] => {
    const done = uninstallHook(agent);
    return done.status === "no-agent" ? [] : [{ agent, file: hooksFile(agent), done }];
  });
  const kept = agents.flatMap((agent) =>
    existsSync(dirname(hooksFile(agent))) ? copiesOf(hooksFile(agent)) : [],
  );
  const home = homedir();
  const bin = join(programHome(process.env, home), ".local", "bin");
  return {
    doc: uninstallDoc(results, kept, deleteProgram(bin, home, undefined, leftoversIn(bin))),
  };
}

/** The copies of the program that an update moved aside and could not delete. */
const leftoversIn = (folder: string): string[] =>
  existsSync(folder) ? readdirSync(folder).filter((name) => LEFTOVER.test(name)) : [];

const agentsOf = (count: number) => `${count} coding agent${count === 1 ? "" : "s"}`;

function uninstallDoc(results: Result[], kept: string[], program: string): Doc {
  return [
    ...(results.length === 0
      ? [b.summary(["No coding agent was found: there is no hook to take back."])]
      : found(results)),
    b.section("To delete the rest"),
    b.facts([
      ...(kept.length > 0
        ? [
            {
              label: "Copies",
              text: [
                v.count(kept.length),
                " of your settings, as the files were (secrets included), kept by Menisk",
              ],
              detail: [["To delete them: ", v.name(deleteCopies(kept))]],
            },
          ]
        : []),
      { label: "Program", text: [v.name(program)] },
      {
        label: "Data",
        text: [v.name(deleteData)],
        detail: [["Its queue, history and rules."]],
      },
    ]),
  ];
}

function found(results: Result[]): Doc {
  const count = (status: string) => results.filter(({ done }) => done.status === status).length;
  const said: [string, (n: number) => string][] = [
    ["removed", (n) => `Removed the Menisk hook from ${agentsOf(n)}.`],
    ["absent", (n) => `The Menisk hook was not in ${agentsOf(n)}.`],
    ["left", (n) => `Left ${agentsOf(n)} as ${n === 1 ? "it is" : "they are"}.`],
  ];
  const sentences = said.flatMap(([status, sentence]) =>
    count(status) ? [sentence(count(status))] : [],
  );
  const left = count("left") > 0;
  return [b.summary([sentences.join(" ")], left ? "plain" : "good"), b.facts(results.map(factOf))];
}

function factOf({ agent, file, done }: Result): Fact {
  if (done.status === "left") {
    const { path, why } = leftAsIs(done, file);
    return {
      label: agent.name,
      mark: "attention",
      text: [v.path(path)],
      detail: [
        why,
        [
          "To take the hook back, delete by hand the entry whose command is: ",
          v.name(hookLine(agent.shape)),
        ],
      ],
    };
  }
  return {
    label: agent.name,
    mark: "done",
    text: [v.path(file)],
    detail: [...(done.status === "absent" ? [["no hook there"]] : []), ...copyKept(done.copy)],
  };
}
