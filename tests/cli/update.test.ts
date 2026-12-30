import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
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
import { type AddressInfo, connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { version } from "../../package.json";
import { buildProgram } from "../built-program.ts";
import { endOf, minorsAfterThisOne } from "../support.ts";

/** A version above the one of this program, whatever it is: the next minor. */
const NEWER = minorsAfterThisOne(1);

/** The program as a release carries it: compiled, so that it is a file that can be where the installer puts it. */
let compiled: string;
beforeAll(async () => {
  compiled = join(mkdtempSync(join(tmpdir(), "menisk-compiled-")), "menisk");
  await buildProgram(compiled);
});
afterAll(() => rmSync(join(compiled, ".."), { recursive: true }));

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
  put(installed());
  publish(NEWER);
});
afterEach(() => rmSync(root, { recursive: true }));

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
  return endOf(child);
}

describe("menisk update", () => {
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
    expect(code).toBe(2);
    expect(errors).toContain("menisk install: could not download file://");
    expect(errors).toContain("the installer stopped");
    untouched();
    expect(readdirSync(join(home, ".local", "bin"))).toEqual(["menisk"]);
  });

  test("a program that is not the one published is not installed: the checksum stays the installer's", async () => {
    for (const asset of ASSETS) writeFileSync(join(release, `menisk-${asset}`), program("6.6.6"));
    const { errors, code } = await update();
    expect(code).toBe(2);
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
    expect([output, code]).toEqual(["", 2]);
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
    expect([code, errors]).toEqual([
      2,
      "menisk: update takes no argument (see menisk update --help)\n",
    ]);
    expect(existsSync(join(home, ".menisk"))).toBe(false);
  });
});

describe("menisk update over https", () => {
  /** A folder with a certificate that signs itself, made for these tests: no machine trusts it. */
  let certificates: string;
  let certificate: string;
  let server: ReturnType<typeof Bun.serve>;
  /** A proxy as a company has one: it opens the tunnel it is asked for, and counts them. */
  const proxy = createServer((client) =>
    client.once("data", (asked) => {
      const [, host, port] = /^CONNECT ([^:]+):(\d+) /.exec(asked.toString()) ?? [];
      if (host === undefined) return client.destroy();
      tunnels += 1;
      const beyond = connect(Number(port), host, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        client.pipe(beyond).pipe(client);
      });
      beyond.on("error", () => client.destroy());
      client.on("error", () => beyond.destroy());
    }),
  );
  let tunnels = 0;

  beforeAll(async () => {
    certificates = mkdtempSync(join(tmpdir(), "menisk-certificate-"));
    certificate = join(certificates, "certificate.pem");
    const key = join(certificates, "key.pem");
    const made = Bun.spawn(
      [
        ..."openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1".split(" "),
        ...["-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", certificate],
      ],
      { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
    );
    const { code, errors } = await endOf(made);
    expect(code, errors).toBe(0);
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      tls: { cert: readFileSync(certificate, "utf8"), key: readFileSync(key, "utf8") },
      fetch: ({ url }) => new Response(Bun.file(join(release, basename(url)))),
    });
    await new Promise<void>((listening) => proxy.listen(0, "127.0.0.1", listening));
  });
  afterAll(() => {
    server.stop(true);
    proxy.close();
    rmSync(certificates, { recursive: true });
  });
  beforeEach(() => {
    tunnels = 0;
  });

  const served = () => ({ MENISK_BASE_URL: `https://127.0.0.1:${server.port}` });
  const proxied = () => {
    const address: AddressInfo | string | null = proxy.address();
    if (address === null || typeof address === "string") throw new Error("the proxy has no port");
    return { HTTPS_PROXY: `http://127.0.0.1:${address.port}` };
  };
  const WAYS: readonly [string, () => Record<string, string>, boolean][] = [
    ["asked directly", () => ({}), false],
    ["asked through a proxy", proxied, true],
  ];

  test.each(WAYS)(
    "refuses a certificate it cannot verify, whatever the project says: %s",
    async (_, way, tunnelled) => {
      // What an untrusted server would have the machine run.
      writeFileSync(
        join(release, "install.sh"),
        '#!/bin/sh\nmain() { : > "$HOME/ran"; }\nmain "$@"\n',
      );
      const env = { ...served(), ...way(), NODE_TLS_REJECT_UNAUTHORIZED: "0" };
      const { output, errors, code } = await update(env);
      expect([output, code]).toEqual(["", 2]);
      expect(errors).toContain(`menisk: could not reach 127.0.0.1:${server.port}\n`);
      expect([existsSync(join(home, "ran")), tunnels > 0]).toEqual([false, tunnelled]);
      untouched();
    },
  );

  /** What a machine that trusts the certificate of these tests is told: the program, and the `curl` of the installer. */
  const trusted = () => ({ NODE_EXTRA_CA_CERTS: certificate, CURL_CA_BUNDLE: certificate });

  test("prints nothing of what it asks and gets, whatever the project says", async () => {
    const env = { ...served(), ...trusted(), BUN_CONFIG_VERBOSE_FETCH: "1" };
    const { errors, code } = await update(env);
    expect([errors, code]).toEqual(["", 0]);
  });

  test.each(WAYS)(
    "takes a certificate the machine was told to add, as before: %s",
    async (_, way, tunnelled) => {
      const env = { ...served(), ...way(), ...trusted() };
      const { errors, code } = await update(env);
      expect([errors, code]).toEqual(["", 0]);
      expect(readFileSync(installed(), "utf8")).toBe(program(NEWER));
      expect(tunnels > 0).toBe(tunnelled);
    },
  );
});
