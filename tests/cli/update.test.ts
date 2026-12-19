import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../../package.json";
import { onWindows } from "../../src/adapters/system.ts";

/** A version above the one of this program, whatever it is: the next minor. */
const NEWER = ((major: string, minor: string) => `${major}.${Number(minor) + 1}.0`)(
  ...(version.split(".") as [string, string]),
);

const ROOT = join(import.meta.dir, "..", "..");

/** The program as a release carries it: compiled, so that it is a file that can be where the installer puts it. */
let compiled: string;
beforeAll(async () => {
  if (onWindows) return;
  compiled = join(mkdtempSync(join(tmpdir(), "menisk-compiled-")), "menisk");
  const build = Bun.spawn(
    [
      "bun",
      "build",
      "--compile",
      "--splitting",
      "--no-compile-autoload-dotenv",
      "--no-compile-autoload-bunfig",
      join(ROOT, "src", "cli", "main.ts"),
      "--outfile",
      compiled,
    ],
    { cwd: ROOT, stdout: "ignore", stderr: "inherit" },
  );
  expect(await build.exited).toBe(0);
});
afterAll(() => {
  if (!onWindows) rmSync(join(compiled, ".."), { recursive: true });
});

setDefaultTimeout(60_000);

const ASSETS = ["darwin-arm64", "darwin-x64", "linux-x64", "linux-arm64"];

/** A program of a release: it says its version and what it was asked, and does nothing else. */
const program = (number: string) =>
  `#!/bin/sh\ncase "$1" in --version) echo "menisk ${number}";; install) echo "install ran in $HOME";; esac\n`;

let root: string;
let home: string;
let release: string;
beforeEach(() => {
  if (onWindows) return;
  root = mkdtempSync(join(tmpdir(), "menisk-update-"));
  home = join(root, "home");
  release = join(root, "release");
  mkdirSync(join(home, ".local", "bin"), { recursive: true });
  mkdirSync(release);
  put(installed());
  publish(NEWER);
});
afterEach(() => {
  if (!onWindows) rmSync(root, { recursive: true });
});

function put(where: string) {
  copyFileSync(compiled, where);
  chmodSync(where, 0o755);
}
/** The installed program is the one that was put there, byte for byte. */
const untouched = () => expect(readFileSync(installed()).equals(readFileSync(compiled))).toBe(true);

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
  return updateWith(installed(), env, ...args);
}

async function updateWith(program: string, env: Record<string, string>, ...args: string[]) {
  const child = Bun.spawn([program, "update", ...args], {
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

// install.sh and its fixtures are shell scripts. On Windows `menisk update` runs install.ps1: it is proven by the
// install proof of the release workflow (.github/windows/install-proof.ps1), against a real Windows.
describe.skipIf(onWindows)("menisk update", () => {
  test("a newer release is installed by the installer of that release, and says what changed", async () => {
    const { output, errors, code } = await update();
    expect([errors, code]).toEqual(["", 0]);
    expect(output.split("\n")).toEqual([
      `Updating menisk from ${version} to ${NEWER}.`,
      expect.stringMatching(
        new RegExp(
          `^menisk ${NEWER.replaceAll(".", "\\.")} \\((darwin|linux) (arm64|x64), checksum verified\\) is in ~/\\.local/bin$`,
        ),
      ),
      `install ran in ${home}`,
      "",
    ]);
    expect(readFileSync(installed(), "utf8")).toBe(program(NEWER));
    expect(readdirSync(join(home, ".local", "bin"))).toEqual(["menisk"]);
  });

  test("the release that is the one installed says so, and nothing is downloaded", async () => {
    publish(version);
    // Nothing of the release is there to download but its number.
    for (const name of readdirSync(release)) if (name !== "VERSION") rmSync(join(release, name));
    const { output, errors, code } = await update();
    expect([output, errors, code]).toEqual([`menisk ${version} is the latest version.\n`, "", 0]);
    untouched();
  });

  test("a release older than this program is not installed over it", async () => {
    publish("0.0.1");
    const { output, code } = await update();
    expect([output, code]).toEqual([
      `menisk ${version} is ahead of the latest release (0.0.1): nothing to update.\n`,
      0,
    ]);
    untouched();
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
    untouched();
    expect(readdirSync(join(home, ".local", "bin"))).toEqual(["menisk"]);
  });

  test("a program that is not the one published is not installed: the checksum stays the installer's", async () => {
    for (const asset of ASSETS) writeFileSync(join(release, `menisk-${asset}`), program("6.6.6"));
    const { errors, code } = await update();
    expect(code).toBe(1);
    expect(errors).toContain("is not the one published: nothing was installed");
    untouched();
  });

  test("http is refused, before anything is asked", async () => {
    const { output, errors, code } = await update({
      MENISK_BASE_URL: "http://127.0.0.1:1/release",
    });
    expect([output, code]).toEqual(["", 2]);
    expect(errors).toBe("menisk: MENISK_BASE_URL must be an https or a file address\n");
    untouched();
  });

  test("a release that cannot be read is told as it is, and nothing changes", async () => {
    rmSync(join(release, "VERSION"));
    const { output, errors, code } = await update();
    expect([output, code]).toEqual(["", 2]);
    expect(errors).toContain("menisk: could not read file://");
    writeFileSync(join(release, "VERSION"), "soon\n");
    const unreadable = await update();
    expect(unreadable.errors).toContain("names no version Menisk reads");
    untouched();
  });

  test("a copy that is not the one the installer manages does not update, and asks nothing", async () => {
    const elsewhere = join(root, "elsewhere-menisk");
    put(elsewhere);
    const { output, errors, code } = await updateWith(elsewhere, {
      MENISK_BASE_URL: `file://${release}`,
    });
    expect([output, code]).toEqual(["", 1]);
    expect(errors).toContain("is not the one the installer manages");
    untouched();
  });

  test("a link to the installed program is the installed program", async () => {
    const link = join(root, "link-menisk");
    symlinkSync(installed(), link);
    expect((await updateWith(link, { MENISK_BASE_URL: `file://${release}` })).code).toBe(0);
    expect(readFileSync(installed(), "utf8")).toBe(program(NEWER));
  });

  test("a script that is not the installer is never run", async () => {
    writeFileSync(join(release, "install.sh"), "#!/bin/sh\ntouch $HOME/ran\n");
    const { output, errors, code } = await update();
    expect([output, code]).toEqual([`Updating menisk from ${version} to ${NEWER}.\n`, 2]);
    expect(errors).toContain("is not the script Menisk runs: nothing was run");
    expect(existsSync(join(home, "ran"))).toBe(false);
    writeFileSync(join(release, "install.sh"), '<html>not found</html>\nmain "$@"\n');
    expect((await update()).code).toBe(2);
    untouched();
  });

  test("what the network said is never printed: a version made of escape sequences is only refused", async () => {
    writeFileSync(join(release, "VERSION"), "\u001b[31mred\u001b[0m\nmenisk update\n");
    const { output, errors, code } = await update();
    expect([output, code]).toEqual(["", 2]);
    expect(errors).toBe("menisk: the latest release names no version Menisk reads\n");
    untouched();
  });

  test("it takes no argument", async () => {
    const { code, errors } = await update(undefined, "--now");
    expect([code, errors]).toEqual([2, "menisk: update takes no argument\n"]);
    expect(existsSync(join(home, ".menisk"))).toBe(false);
  });
});
