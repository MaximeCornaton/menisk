// A tree of processes for the proofs, each line of FILE naming one: "label pid".
//   command    this process; it starts the child, and Git Bash when PROOF_BASH names it
//   child      starts the grandchild, which is detached: no job of Bun's holds it, only the one of Menisk
//   bash       Git Bash, which starts `sleep 120 &` and waits
// Windows pids of the msys processes are read from /proc/<pid>/winpid. Usage: bun tree.ts FILE [level]
import { appendFileSync } from "node:fs";

const [file = "", level = "command"] = Bun.argv.slice(2);
const note = (label: string, pid: number | string) => appendFileSync(file, `${label} ${pid}\n`);
const again = (next: string, options: object = {}) =>
  Bun.spawn([process.execPath, import.meta.path, file, next], { stdout: "ignore", ...options });

if (level === "command") {
  note("command", process.pid);
  again("child");
  const bash = process.env.PROOF_BASH;
  if (bash) {
    Bun.spawn(
      [
        bash,
        "-c",
        'echo "bash $(cat /proc/$$/winpid)" >> "$1"; sleep 120 & echo "sleep $(cat /proc/$!/winpid)" >> "$1"; wait',
        "_",
        file.replaceAll("\\", "/"),
      ],
      { stdout: "ignore" },
    );
  }
}
if (level === "child") {
  note("child", process.pid);
  again("grandchild", { detached: true });
}
if (level === "grandchild") note("grandchild", process.pid);
await Bun.sleep(120_000);
