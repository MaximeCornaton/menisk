import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../../package.json";
import { MAIN } from "./machine.ts";

setDefaultTimeout(60_000);

const ASSETS = ["darwin-arm64", "darwin-x64", "linux-x64", "linux-arm64"];

/** A program of a release: it says its version and what it was asked, and does nothing else. */
const program = (number: string) =>
  `#!/bin/sh\ncase "$1" in --version) echo "menisk ${number}";; install) echo "install ran in $HOME";; esac\n`;

let root: string;
let home: string;
let release: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-update-"));
  home = join(root, "home");
  release = join(root, "release");
  mkdirSync(join(home, ".local", "bin"), { recursive: true });
  mkdirSync(release);
  writeFileSync(installed(), "the installed program", { mode: 0o755 });
  publish("0.3.0");
});
afterEach(() => rmSync(root, { recursive: true }));

const installed = () => join(home, ".local", "bin", "menisk");

/** The files of a release carrying this version: the one installer of the repository, and a program per system. */
function publish(number: string) {
  copyFileSync(join(import.meta.dir, "..", "..", "install.sh"), join(release, "install.sh"));
  writeFileSync(join(release, "VERSION"), `${number}\n`);
  const sums = ASSETS.map((asset) => {
    writeFileSync(join(release, `menisk-${asset}`), program(number));
    return `${new Bun.CryptoHasher("sha256").update(program(number)).digest("hex")}  menisk-${asset}`;
  });
  writeFileSync(join(release, "SHA256SUMS"), `${sums.join("\n")}\n`);
}

async function update(
  env: Record<string, string> = { MENISK_BASE_URL: `file://${release}` },
  ...args: string[]
) {
  const child = Bun.spawn([process.execPath, "--no-env-file", MAIN, "update", ...args], {
    cwd: root,
    env: { HOME: home, PATH: process.env.PATH ?? "", ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [output, errors, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { output, errors, code };
}

describe("menisk update", () => {
  test("a newer release is installed by the installer of that release, and says what changed", async () => {
    const { output, errors, code } = await update();
    expect([errors, code]).toEqual(["", 0]);
    expect(output.split("\n")).toEqual([
      `Updating menisk: ${version} -> 0.3.0`,
      expect.stringMatching(
        /^menisk 0\.3\.0 \((darwin|linux) (arm64|x64), checksum verified\) is in ~\/\.local\/bin$/,
      ),
      `install ran in ${home}`,
      "",
    ]);
    expect(readFileSync(installed(), "utf8")).toBe(program("0.3.0"));
    expect(readdirSync(join(home, ".local", "bin"))).toEqual(["menisk"]);
  });

  test("the release that is the one installed says so, and nothing is downloaded", async () => {
    publish(version);
    // Nothing of the release is there to download but its number.
    for (const name of readdirSync(release)) if (name !== "VERSION") rmSync(join(release, name));
    const { output, errors, code } = await update();
    expect([output, errors, code]).toEqual([`menisk ${version} is the latest version.\n`, "", 0]);
    expect(readFileSync(installed(), "utf8")).toBe("the installed program");
  });

  test("a release older than this program is not installed over it", async () => {
    publish("0.0.1");
    const { output, code } = await update();
    expect([output, code]).toEqual([
      `menisk ${version} is ahead of the latest release (0.0.1): nothing to update.\n`,
      0,
    ]);
    expect(readFileSync(installed(), "utf8")).toBe("the installed program");
  });

  test("a download that fails leaves the installed program untouched, and the exit code says it", async () => {
    rmSync(
      join(
        release,
        `menisk-${process.platform === "darwin" ? "darwin" : "linux"}-${process.arch === "arm64" ? "arm64" : "x64"}`,
      ),
    );
    const { errors, code } = await update();
    expect(code).toBe(1);
    expect(errors).toContain("menisk install: could not download file://");
    expect(errors).toContain("the installer stopped");
    expect(readFileSync(installed(), "utf8")).toBe("the installed program");
    expect(readdirSync(join(home, ".local", "bin"))).toEqual(["menisk"]);
  });

  test("a program that is not the one published is not installed: the checksum stays the installer's", async () => {
    for (const asset of ASSETS) writeFileSync(join(release, `menisk-${asset}`), program("6.6.6"));
    const { errors, code } = await update();
    expect(code).toBe(1);
    expect(errors).toContain("is not the one published: nothing was installed");
    expect(readFileSync(installed(), "utf8")).toBe("the installed program");
  });

  test("http is refused, before anything is asked", async () => {
    const { output, errors, code } = await update({
      MENISK_BASE_URL: "http://127.0.0.1:1/release",
    });
    expect([output, code]).toEqual(["", 2]);
    expect(errors).toBe("menisk: MENISK_BASE_URL must be an https or a file address\n");
    expect(readFileSync(installed(), "utf8")).toBe("the installed program");
  });

  test("a release that cannot be read is told as it is, and nothing changes", async () => {
    rmSync(join(release, "VERSION"));
    const { output, errors, code } = await update();
    expect([output, code]).toEqual(["", 2]);
    expect(errors).toContain("menisk: could not read file://");
    writeFileSync(join(release, "VERSION"), "soon\n");
    const unreadable = await update();
    expect(unreadable.errors).toContain("names no version Menisk reads (soon)");
    expect(readFileSync(installed(), "utf8")).toBe("the installed program");
  });

  test("it takes no argument", async () => {
    const { code, errors } = await update(undefined, "--now");
    expect([code, errors]).toEqual([2, "menisk: update takes no argument\n"]);
    expect(existsSync(join(home, ".menisk"))).toBe(false);
  });
});
