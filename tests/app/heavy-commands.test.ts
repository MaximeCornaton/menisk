import { expect, test } from "bun:test";
import { heavyCommands } from "../../src/app/heavy-commands.ts";
import type { FolderReads } from "../../src/app/known-command.ts";
import { lineOf } from "../../src/app/line-of.ts";
import { NO_PAST } from "../../src/domain/estimate.ts";
import { capacityOf } from "../../src/domain/machine.ts";
import { FAKE_DIGEST } from "../support.ts";

test("each folder of a line is looked at once, however many of its commands start there", async () => {
  const looked: string[] = [];
  const read: FolderReads = async (path) => {
    looked.push(path);
    const place = { isFolder: () => false, repositoryHas: () => false };
    return { top: undefined, repository: undefined, folder: path, place };
  };
  const line = lineOf(["cargo", "test"]);
  const commands = ["/a", "/a", "/b", "/a"].map((folder) => ({ line, folder }));
  const heavy = await heavyCommands(
    commands,
    [],
    () => NO_PAST,
    capacityOf({ memory: 16, cores: 10 }, "balanced"),
    FAKE_DIGEST,
    read,
  );
  expect([looked, heavy.length]).toEqual([["/a", "/b"], 4]);
});
