// The public projects the benchmark works on, each at one commit: the one home of what is installed and asked.

export interface Command {
  name: string;
  /** A command an agent waits for: lint of one file, one test file. Its time is reported apart. */
  small: boolean;
  argv: readonly string[];
}

export interface Project {
  name: string;
  repository: string;
  commit: string;
  /** Run once in the installed folder, in order. */
  install: readonly (readonly string[])[];
  /** What the project's own CI sets for these commands. */
  env: Record<string, string>;
  commands: readonly Command[];
}

const check = (name: string, ...argv: string[]): Command => ({ name, small: false, argv });
const small = (name: string, ...argv: string[]): Command => ({ name, small: true, argv });

export const PROJECTS: readonly Project[] = [
  {
    name: "excalidraw",
    repository: "https://github.com/excalidraw/excalidraw",
    commit: "65d0ecd9010eb5aaba3e504ca7c5bf851e36489e",
    install: [["pnpm", "install", "--frozen-lockfile"]],
    env: {},
    commands: [
      check("type-check", "pnpm", "exec", "tsc"),
      check("tests", "pnpm", "test:app", "--watch=false", "packages/element"),
      check("build", "pnpm", "--dir", "excalidraw-app", "build:app"),
      small("lint one file", "pnpm", "exec", "eslint", "packages/common/src/utils.ts"),
      small(
        "one test file",
        "pnpm",
        "test:app",
        "--watch=false",
        "packages/common/tests/binary-heap",
      ),
    ],
  },
  {
    name: "outline",
    repository: "https://github.com/outline/outline",
    commit: "d75ff5a5cd152ee32848cdcae224bcea48749ca1",
    install: [["yarn", "install", "--immutable"]],
    env: { NODE_OPTIONS: "--max-old-space-size=8192", TZ: "UTC" },
    commands: [
      check("type-check", "yarn", "tsc", "--incremental", "false"),
      check("tests", "yarn", "test:app"),
      check("build", "yarn", "vite:build"),
      small("lint one file", "yarn", "oxlint", "shared/utils/LRUCache.ts"),
      small("one test file", "yarn", "vitest", "run", "shared/utils/LRUCache.test.ts"),
    ],
  },
  {
    name: "mantine",
    repository: "https://github.com/mantinedev/mantine",
    commit: "25622f303f15f04abc2a9a26f1fcb9dcd6e622ec",
    install: [
      ["yarn", "install", "--immutable"],
      ["npm", "run", "setup"],
      ["npm", "run", "build", "all"],
    ],
    env: {},
    commands: [
      check("type-check", "yarn", "tsc", "--noEmit"),
      check("tests", "yarn", "jest", "packages/@mantine/dates"),
      check("build", "npm", "run", "build", "all"),
      small(
        "lint one file",
        ...["yarn", "exec", "oxlint", "-c", "oxlint.config.mjs"],
        "packages/@mantine/core/src/components/Button/Button.tsx",
      ),
      small(
        "one test file",
        "yarn",
        "jest",
        "packages/@mantine/core/src/components/Button/Button.test",
      ),
    ],
  },
];

export function projectNamed(name: string): Project {
  const found = PROJECTS.find((project) => project.name === name);
  if (!found) throw new Error(`no project ${name}`);
  return found;
}
