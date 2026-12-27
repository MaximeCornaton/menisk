// Installs the projects once, each at its commit: bun bench/prepare.ts <root> [project...]
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { installed } from "./copies.ts";
import { PROJECTS, projectNamed } from "./projects.ts";

const [root = "", ...names] = process.argv.slice(2);
if (!root) throw new Error("no root folder");

for (const project of names.length > 0 ? names.map(projectNamed) : PROJECTS) {
  const folder = installed(root, project);
  mkdirSync(folder, { recursive: true });
  const run = (argv: readonly string[]) => {
    const [program = "", ...args] = argv;
    console.log(`${project.name}: ${argv.join(" ")}`);
    execFileSync(program, args, {
      cwd: folder,
      stdio: "inherit",
      env: { ...process.env, ...project.env },
    });
  };
  run(["git", "init", "-q"]);
  run(["git", "fetch", "-q", "--depth", "1", project.repository, project.commit]);
  run(["git", "checkout", "-q", "--detach", "FETCH_HEAD"]);
  for (const step of project.install) run(step);
}
