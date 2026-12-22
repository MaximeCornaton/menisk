import { readdirSync } from "node:fs";

/** Every file below `folder`, by its path from there, written with `/` on every system. */
export const filesBelow = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" }).map((name) =>
    name.replaceAll("\\", "/"),
  );
