import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { homeEnv } from "./children.ts";
import { onWindows } from "./platform.ts";

const SCRIPT = join(import.meta.dir, "..", "install.sh");

const SYSTEMS = [
  ["Darwin", "arm64", "darwin-arm64"],
  ["Darwin", "x86_64", "darwin-x64"],
  ["Linux", "x86_64", "linux-x64"],
  ["Linux", "aarch64", "linux-arm64"],
] as const;

/** A program that says which one it is, and what `menisk install` was asked in whose home. */
const program = (asset: string) =>
  `#!/bin/sh\ncase "$1" in --version) echo "menisk 9.9.9";; install) echo "$HOME ran install of ${asset}";; esac\n`;

let root: string;
let home: string;
let release: string;
let shims: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-install-"));
  const folder = (name: string) => {
    mkdirSync(join(root, name));
    return join(root, name);
  };
  home = folder("home");
  release = folder("release");
  shims = folder("shims");
  const sums = SYSTEMS.map(([, , asset]) => {
    const file = `menisk-${asset}`;
    writeFileSync(join(release, file), program(asset));
    return `${new Bun.CryptoHasher("sha256").update(program(asset)).digest("hex")}  ${file}`;
  });
  writeFileSync(join(release, "SHA256SUMS"), `${sums.join("\n")}\n`);
});
afterEach(() => rmSync(root, { recursive: true }));

/** Runs install.sh with a system that says it is `os` on `machine`. Only the PATH, HOME and the base URL reach it. */
async function install(system = ["Linux", "x86_64"], script = readFileSync(SCRIPT, "utf8")) {
  const [os, machine] = system;
  writeFileSync(
    join(shims, "uname"),
    `#!/bin/sh\ncase "$1" in -s) echo ${os};; -m) echo ${machine};; esac\n`,
    { mode: 0o755 },
  );
  const child = Bun.spawn(["/bin/sh"], {
    env: {
      PATH: `${shims}:${process.env.PATH}`,
      ...homeEnv(home),
      MENISK_BASE_URL: `file://${release}`,
    },
    stdin: new Blob([script]),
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

const placed = () => join(home, ".local", "bin", "menisk");

// install.sh installs on macOS and Linux with a POSIX shell; Windows has its own installer.
describe.skipIf(onWindows)("install.sh", () => {
  test.each(SYSTEMS)(
    "on %s %s it installs the program %s, checked, and runs menisk install",
    async (os, machine, asset) => {
      const { output, errors, code } = await install([os, machine]);
      expect([errors, code]).toEqual(["", 0]);
      expect(output.split("\n")).toEqual([
        `menisk 9.9.9 (${asset.replace("-", " ")}, checksum verified) is in ~/.local/bin`,
        `${home} ran install of ${asset}`,
        "",
      ]);
      expect(readFileSync(placed(), "utf8")).toBe(program(asset));
      expect(readdirSync(join(home, ".local", "bin"))).toEqual(["menisk"]);
      expect(readdirSync(home)).toEqual([".local"]);
    },
  );

  test("a system without a program says so and touches nothing", async () => {
    for (const system of [
      ["FreeBSD", "x86_64"],
      ["Linux", "riscv64"],
    ] as const) {
      const { output, errors, code } = await install([...system]);
      expect([output, code]).toEqual(["", 1]);
      expect(errors).toBe(
        `menisk install: there is no program for ${system[0]} ${system[1]}: Menisk runs on macOS and Linux, on arm64 and x64\n`,
      );
    }
    expect(readdirSync(home)).toEqual([]);
  });

  test("a program that is not the one published is not installed, and the old one stays", async () => {
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    writeFileSync(placed(), "old");
    writeFileSync(join(release, "menisk-linux-x64"), program("something else"));
    const { output, errors, code } = await install();
    expect([output, code]).toEqual(["", 1]);
    expect(errors).toContain("checksum of menisk-linux-x64 is not the one published");
    expect(readFileSync(placed(), "utf8")).toBe("old");
    expect(readdirSync(join(home, ".local", "bin"))).toEqual(["menisk"]);
  });

  test("a program the checksums do not list is not installed", async () => {
    writeFileSync(join(release, "SHA256SUMS"), "");
    const { errors, code } = await install();
    expect([errors, code]).toEqual([
      "menisk install: SHA256SUMS does not list menisk-linux-x64\n",
      1,
    ]);
    expect(existsSync(placed())).toBe(false);
  });

  test("a program that does not run here is not installed", async () => {
    const broken = "#!/bin/sh\nexit 1\n";
    writeFileSync(join(release, "menisk-linux-x64"), broken);
    const sums = readFileSync(join(release, "SHA256SUMS"), "utf8").replace(
      /^\w+(?= {2}menisk-linux-x64)/m,
      new Bun.CryptoHasher("sha256").update(broken).digest("hex"),
    );
    writeFileSync(join(release, "SHA256SUMS"), sums);
    const { errors, code } = await install();
    expect([errors, code]).toEqual([
      "menisk install: menisk-linux-x64 does not run on this system: nothing was installed\n",
      1,
    ]);
    expect(existsSync(placed())).toBe(false);
  });

  test("a folder where the program goes stops it before anything is replaced", async () => {
    mkdirSync(join(home, ".local", "bin", "menisk"), { recursive: true });
    const { output, errors, code } = await install();
    expect([output, code]).toEqual(["", 1]);
    expect(errors).toContain("is a folder");
    expect(readdirSync(join(home, ".local", "bin"))).toEqual(["menisk"]);
    expect(readdirSync(join(home, ".local", "bin", "menisk"))).toEqual([]);
  });

  test("every download is limited to https, and file only for the test address", () => {
    const script = readFileSync(SCRIPT, "utf8");
    expect(script).toContain("--proto");
    expect(script).toContain("--proto-redir '=https'");
    expect(script).toContain("PROTOCOLS='=https'");
    expect(script.match(/^\s+curl /gm)?.length).toBe(1);
  });

  test("a release that is not there says what could not be downloaded", async () => {
    rmSync(join(release, "menisk-linux-x64"));
    const { errors, code } = await install();
    expect(code).toBe(1);
    expect(errors).toContain("menisk install: could not download file://");
  });

  test("an update replaces the program by rename: a job that runs keeps the file it started from", async () => {
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    writeFileSync(placed(), "the old program");
    linkSync(placed(), join(root, "held-by-a-running-job"));
    expect((await install()).code).toBe(0);
    expect(readFileSync(join(root, "held-by-a-running-job"), "utf8")).toBe("the old program");
    expect(readFileSync(placed(), "utf8")).toBe(program("linux-x64"));
  });

  test("a script cut anywhere runs nothing", async () => {
    const lines = readFileSync(SCRIPT, "utf8").split("\n");
    // Without its last line, `main` is defined and never called.
    for (let kept = 0; kept < lines.length - 2; kept++) {
      const { output } = await install(["Linux", "x86_64"], `${lines.slice(0, kept).join("\n")}\n`);
      expect([kept, output, existsSync(join(home, ".local"))]).toEqual([kept, "", false]);
    }
  });

  test("it stops at the first error, asks for no privilege and downloads from the releases", () => {
    const script = readFileSync(SCRIPT, "utf8");
    expect(script.split("\n").filter((line) => line.startsWith("set "))).toEqual(["set -eu"]);
    expect(script).not.toMatch(/\bsudo\b/);
    expect(script).toContain("https://github.com/MaximeCornaton/menisk/releases/latest/download");
    expect(script.trimEnd().split("\n").at(-1)).toBe('main "$@"');
  });
});
