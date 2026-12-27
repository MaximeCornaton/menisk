import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** A sheet that no page loads: one that the build draws with, under a build/ of the site or of its kit. */
export const isBuildSheet = (name: string): boolean => /^(kit\/)?build\/.*\.css$/.test(name);

/** One file of a tree: its name from the root, and its text. */
export interface SourceFile {
  name: string;
  source: string;
}

/** A tree of files read once, and the one way to ask it for a file by name. */
export interface SourceTree {
  /** By name, whatever the machine. */
  files: SourceFile[];
  /** The text of a file. A name that is not one is a mistake of the test, never an empty file. */
  sourceOf(name: string): string;
  /** A value derived once from each file, never an absent one, and the lookup of it by name, which refuses the same way. */
  derive<Value extends NonNullable<unknown>>(
    read: (file: SourceFile) => Value,
  ): (name: string) => Value;
}

/**
 * Factory: reads the files of `root` that `keep` accepts, once, and answers for them under the name `home`.
 * Every test that reads a tree of sources goes through it, so that a renamed file is an error, not an empty text.
 */
export function readSourceTree(
  root: string,
  home: string,
  keep: (name: string) => boolean,
): SourceTree {
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter(keep)
    // A disk lists its files in an order of its own, which a test may not lean on.
    .sort()
    .map((name) => ({ name, source: readFileSync(join(root, name), "utf8") }));
  const derive = <Value extends NonNullable<unknown>>(read: (file: SourceFile) => Value) => {
    const table = new Map(files.map((file) => [file.name, read(file)]));
    return (name: string): Value => {
      const value = table.get(name);
      if (value === undefined) throw new Error(`${name} is not a file of ${home}`);
      return value;
    };
  };
  return { files, sourceOf: derive(({ source }) => source), derive };
}
