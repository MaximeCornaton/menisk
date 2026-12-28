import { afterAll, afterEach, beforeAll, describe, expect, mock, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fetchText,
  githubRelease,
  ReleaseError,
  releaseOf,
  tagOfRedirect,
  type Web,
} from "../../src/adapters/release.ts";
import * as timing from "../../src/adapters/within.ts";

const HTTP = ["http:"];
let server: ReturnType<typeof Bun.serve>;
let seen: Request[] = [];
const at = (path: string) => `http://127.0.0.1:${server.port}${path}`;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    // Bun would close a silent request by itself after seconds, and its asker would seem to have given up.
    idleTimeout: 0,
    async fetch(request) {
      seen.push(request);
      const { pathname } = new URL(request.url);
      if (pathname === "/latest") {
        return new Response(null, {
          status: 302,
          headers: { location: `/o/menisk/releases/tag/v0.3.0` },
        });
      }
      if (pathname === "/latest-elsewhere") {
        return new Response(null, { status: 302, headers: { location: "/login" } });
      }
      if (pathname === "/no-redirect") return new Response("a page");
      // Never answers: a request of it ends only if its asker gives up.
      if (pathname === "/silent") return new Promise<Response>(() => {});
      if (pathname === "/file") return new Response("the file");
      if (pathname === "/to-file")
        return new Response(null, { status: 302, headers: { location: "/file" } });
      if (pathname === "/loop")
        return new Response(null, { status: 302, headers: { location: "/loop" } });
      if (pathname === "/to-https") {
        return new Response(null, {
          status: 302,
          headers: { location: "https://example.invalid/x" },
        });
      }
      return new Response("missing", { status: 404 });
    },
  });
});
afterAll(() => server.stop(true));

/**
 * What a request failed with, awaited outside of `expect`: the limit of a test ends none that waits inside `rejects`,
 * so a request that is never given up would hold the whole run.
 */
const failureOf = (request: Promise<unknown>) =>
  request.then(
    () => undefined,
    (error: unknown) => error,
  );

// A request that is never given up holds its test to the limit of a test, before anything the test would do after it:
// the spies are taken back from outside, so that the tests that follow count their own calls.
afterEach(() => {
  mock.restore();
});

/** The limits, in milliseconds, that these requests were given. */
async function limitsOf(requests: () => Promise<void>): Promise<number[]> {
  const within = spyOn(timing, "within");
  await requests();
  return within.mock.calls.map(([milliseconds]) => milliseconds);
}

describe("the tag of the latest release page", () => {
  test("is read from its redirect, which is not followed", async () => {
    seen = [];
    expect(await tagOfRedirect(at("/latest"), { timeout: 2000, allowed: HTTP })).toBe("v0.3.0");
    expect(seen.map((request) => [request.method, new URL(request.url).pathname])).toEqual([
      ["HEAD", "/latest"],
    ]);
  });

  test("sends the request and nothing of the person: the line, the host and four standard headers", async () => {
    // A bare socket sees every byte, which a server framework would tidy.
    const received = Promise.withResolvers<string>();
    const socket = createServer((client) => {
      client.once("data", (bytes) => {
        received.resolve(bytes.toString());
        client.end(
          "HTTP/1.1 302 Found\r\nlocation: /o/r/releases/tag/v1.0.0\r\ncontent-length: 0\r\n\r\n",
        );
      });
    });
    await new Promise<void>((done) => socket.listen(0, "127.0.0.1", done));
    const address = socket.address();
    if (address === null || typeof address === "string") throw new Error("the server has no port");
    const { port } = address;
    await tagOfRedirect(`http://127.0.0.1:${port}/o/r/releases/latest`, {
      timeout: 2000,
      allowed: HTTP,
    });
    socket.close();
    const [line, ...headers] = (await received.promise).trimEnd().split("\r\n");
    expect(line).toBe("HEAD /o/r/releases/latest HTTP/1.1");
    expect(headers.map((header) => header.split(":")[0]?.toLowerCase()).sort()).toEqual([
      "accept",
      "accept-encoding",
      "connection",
      "host",
      "user-agent",
    ]);
    expect(headers.join("\n")).not.toMatch(/menisk/i);
  });

  test("a page that does not redirect to a tag is an error", async () => {
    for (const path of ["/no-redirect", "/latest-elsewhere", "/missing"]) {
      await expect(tagOfRedirect(at(path), { timeout: 2000, allowed: HTTP })).rejects.toThrow(
        ReleaseError,
      );
    }
  });

  test("does not wait longer than its timeout", async () => {
    const limits = await limitsOf(async () => {
      const request = tagOfRedirect(at("/silent"), { timeout: 300, allowed: HTTP });
      expect(await failureOf(request)).toBeInstanceOf(ReleaseError);
    });
    expect(limits).toEqual([300]);
  });

  test("a closed port is an error, not a crash", async () => {
    await expect(
      tagOfRedirect("http://127.0.0.1:1/latest", { timeout: 1000, allowed: HTTP }),
    ).rejects.toThrow(ReleaseError);
  });

  test("an address that is not allowed is not asked", async () => {
    seen = [];
    await expect(
      tagOfRedirect(at("/latest"), { timeout: 1000, allowed: ["https:"] }),
    ).rejects.toThrow("not an address");
    expect(seen).toEqual([]);
  });
});

describe("a file of a release", () => {
  test("is read, through redirects of the allowed protocols", async () => {
    expect(await fetchText(at("/file"), { timeout: 2000, allowed: HTTP })).toBe("the file");
    expect(await fetchText(at("/to-file"), { timeout: 2000, allowed: HTTP })).toBe("the file");
  });

  test("is not read from a redirect that leaves the allowed protocols", async () => {
    seen = [];
    await expect(fetchText(at("/to-https"), { timeout: 2000, allowed: HTTP })).rejects.toThrow(
      "not an address",
    );
    expect(seen).toHaveLength(1);
  });

  test("an answer that is not a success, a loop and no answer are errors", async () => {
    await expect(fetchText(at("/nothing"), { timeout: 2000, allowed: HTTP })).rejects.toThrow(
      "404",
    );
    await expect(fetchText(at("/loop"), { timeout: 2000, allowed: HTTP })).rejects.toThrow(
      "too many",
    );
    const silent = fetchText(at("/silent"), { timeout: 300, allowed: HTTP });
    expect(await failureOf(silent)).toBeInstanceOf(ReleaseError);
  });
});

describe("a folder named by MENISK_BASE_URL", () => {
  let folder: string;
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), "menisk-release-"));
    mkdirSync(join(folder, "r"));
    writeFileSync(join(folder, "r", "VERSION"), "0.4.0\n");
    writeFileSync(join(folder, "r", "install.sh"), "echo hi\n");
  });
  afterAll(() => rmSync(folder, { recursive: true }));

  test("a file address gives the version and the files of the release", async () => {
    const release = releaseOf({ MENISK_BASE_URL: `file://${join(folder, "r")}` });
    expect(await release.latestVersion(1000)).toBe("0.4.0");
    expect(await release.file("install.sh", 1000)).toBe("echo hi\n");
    await expect(release.file("missing", 1000)).rejects.toThrow(ReleaseError);
  });

  test("http is refused, and so is anything that is not an address", () => {
    for (const base of ["http://example.com/r", "ftp://example.com/r", "/a/folder", "nonsense"]) {
      expect(() => releaseOf({ MENISK_BASE_URL: base })).toThrow(
        "must be an https or a file address",
      );
    }
  });

  test("nothing set, or empty, is GitHub: no refusal", () => {
    expect(() => releaseOf({})).not.toThrow();
    expect(() => releaseOf({ MENISK_BASE_URL: "" })).not.toThrow();
  });
});

/** What github.com answers, without the network: the options the real object sends are what is checked. */
describe("the release of GitHub, as it runs in production", () => {
  type Ask = { url: string; init: RequestInit };
  const web = (answers: (url: string, at: number) => Response | Promise<Response>) => {
    const asked: Ask[] = [];
    const doFetch: Web = async (url, init) => {
      asked.push({ url, init });
      return answers(url, asked.length - 1);
    };
    return { asked, doFetch };
  };
  const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });
  const PAGE = "https://github.com/MaximeCornaton/menisk/releases/latest";

  test("the version is one HEAD on the release page, not followed, with the timeout it was given", async () => {
    const { asked, doFetch } = web(() => redirect("/MaximeCornaton/menisk/releases/tag/v0.3.0"));
    expect(await githubRelease(doFetch).latestVersion(1500)).toBe("v0.3.0");
    expect(asked.map(({ url, init }) => [url, init.method, init.redirect])).toEqual([
      [PAGE, "HEAD", "manual"],
    ]);
  });

  test("the HEAD gives up at its timeout", async () => {
    const waiting: Web = (_, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const started = Date.now();
    const limits = await limitsOf(async () => {
      const request = githubRelease(waiting).latestVersion(200);
      expect(await failureOf(request)).toBeInstanceOf(ReleaseError);
    });
    // A lower bound, which a busy machine only helps.
    expect(Date.now() - started).toBeGreaterThanOrEqual(150);
    expect(limits).toEqual([200]);
  });

  test("a file follows the redirects of GitHub to its asset hosts, all https, each asked by hand", async () => {
    const { asked, doFetch } = web((url) =>
      url.startsWith(PAGE)
        ? redirect("https://github.com/MaximeCornaton/menisk/releases/download/v0.3.0/install.sh")
        : url.includes("/releases/download/")
          ? redirect("https://release-assets.githubusercontent.com/x?sig=1")
          : new Response("#!/bin/sh\n"),
    );
    expect(await githubRelease(doFetch).file("install.sh", 5000)).toBe("#!/bin/sh\n");
    expect(asked.map(({ url }) => new URL(url).protocol)).toEqual(["https:", "https:", "https:"]);
    expect(asked.map(({ init }) => init?.redirect)).toEqual(["manual", "manual", "manual"]);
    expect(asked[0]?.url).toBe(`${PAGE}/download/install.sh`);
  });

  test("a redirect to http, or to anything that is not https, is not followed", async () => {
    for (const location of ["http://example.com/install.sh", "file:///etc/passwd", "ftp://x/y"]) {
      const { asked, doFetch } = web(() => redirect(location));
      await expect(githubRelease(doFetch).file("install.sh", 5000)).rejects.toThrow(ReleaseError);
      expect(asked).toHaveLength(1);
    }
  });

  test("a tag that cannot be decoded is a ReleaseError, not a URIError", async () => {
    const { doFetch } = web(() => redirect("/MaximeCornaton/menisk/releases/tag/%E0"));
    await expect(githubRelease(doFetch).latestVersion(1500)).rejects.toThrow(ReleaseError);
  });

  test("a redirect that names no address is a ReleaseError", async () => {
    const { doFetch } = web(() => redirect("http://[::1"));
    await expect(githubRelease(doFetch).latestVersion(1500)).rejects.toThrow(ReleaseError);
    await expect(githubRelease(doFetch).file("install.sh", 1500)).rejects.toThrow(ReleaseError);
  });

  test("a body that is cut is a ReleaseError", async () => {
    const cut = new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new Error("ECONNRESET"));
        },
      }),
    );
    const { doFetch } = web(() => cut);
    await expect(githubRelease(doFetch).file("install.sh", 1500)).rejects.toThrow(ReleaseError);
  });
});

describe("a body that stops, from a real server", () => {
  test("is a ReleaseError at the timeout, not a TimeoutError", async () => {
    const stalled = Bun.serve({
      port: 0,
      idleTimeout: 0,
      fetch: () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode("#!/bin/sh\n"));
            },
          }),
        ),
    });
    try {
      const limits = await limitsOf(async () => {
        const url = `http://127.0.0.1:${stalled.port}/`;
        const request = fetchText(url, { timeout: 300, allowed: HTTP });
        expect(await failureOf(request)).toBeInstanceOf(ReleaseError);
      });
      expect(limits).toEqual([300]);
    } finally {
      stalled.stop(true);
    }
  });
});
