/** How the deny and ask rules of the person are said, where the person looks: explain, status and install. */
import type { Refusal } from "../domain/person-rules.ts";
import { type Block, b, type Inline, v } from "./terminal/blocks.ts";

export const ruleWords = ({ pattern, source }: Refusal): Inline => [
  "rule ",
  v.command(pattern),
  " in ",
  v.path(source),
];

export const foldersWords = (folders: readonly string[]): Inline => [
  "of this machine, of you and of ",
  ...folders.flatMap((folder, at): Inline => [at ? ", " : "", v.path(folder)]),
];

export const unreadBlocks = (unread: readonly string[]): Block[] =>
  unread.map((file) =>
    b.warning([
      "Menisk does not read ",
      v.path(file),
      ": a queued command goes around the deny and ask rules it holds.",
    ]),
  );
