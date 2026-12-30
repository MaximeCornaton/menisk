import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { SOURCE } from "../domain/project.ts";
import { within } from "./within.ts";

/** The latest release cannot be reached or read: the message is for the person who asked. */
export class ReleaseError extends Error {}

/** Where the releases of Menisk are, and the one way to read them. */
export interface Release {
  /** The tag or version the latest release carries. */
  latestVersion(timeout: number): Promise<string>;
  /** The text of a file attached to the latest release. */
  file(name: string, timeout: number): Promise<string>;
}

const PROJECT = `${SOURCE}/releases/latest`;
const MOST_REDIRECTS = 5;

/**
 * The release of GitHub, or the folder `MENISK_BASE_URL` names (https or file), which install.sh honours
 * too: its files are those of a release, and `VERSION` holds the number the latest release carries, where
 * GitHub says it by redirecting `releases/latest` to the page of its tag.
 */
export function releaseOf(env: Record<string, string | undefined>): Release {
  const base = env.MENISK_BASE_URL;
  if (base === undefined || base === "") return githubRelease();
  const url = parseBase(base);
  return {
    latestVersion: async (timeout) => (await folderFile(url, "VERSION", timeout)).trim(),
    file: (name, timeout) => folderFile(url, name, timeout),
  };
}

function parseBase(base: string): URL {
  let url: URL | undefined;
  try {
    url = new URL(base);
  } catch {
    // reported below
  }
  if (url === undefined || !["https:", "file:"].includes(url.protocol))
    throw new ReleaseError("MENISK_BASE_URL must be an https or a file address");
  return url;
}

/** What Menisk asks of the network: one request, its answer. A test gives its own. */
export type Web = (url: string, init: BunFetchRequestInit) => Promise<Response>;

/** GitHub itself: https for the address and for every redirect, asked through `web`, which a test replaces. */
export function githubRelease(web: Web = fetch): Release {
  const allowed = ["https:"];
  return {
    latestVersion: (timeout) => tagOfRedirect(PROJECT, { timeout, allowed, web }),
    file: (name, timeout) => fetchText(`${PROJECT}/download/${name}`, { timeout, allowed, web }),
  };
}

interface Options {
  /** Milliseconds, for the whole answer. */
  timeout: number;
  /** The protocols of the address and of each redirect. */
  allowed: string[];
  web?: Web;
}

/** The tag a release page redirects to: one HEAD request, no token, nothing else sent. */
export async function tagOfRedirect(
  page: string,
  { timeout, allowed, web = fetch }: Options,
): Promise<string> {
  if (!allowed.includes(new URL(page).protocol))
    throw new ReleaseError(`${page} is not an address Menisk asks`);
  const response = await limited(timeout, (signal) => ask(web, page, "HEAD", signal));
  const location = response.headers.get("location");
  // Only read, never followed: the tag is all that is wanted of the page.
  const tag = location && /\/releases\/tag\/([^/?#]+)$/.exec(resolve(location, page).pathname);
  if (!tag?.[1]) throw new ReleaseError("the latest release page does not name a version");
  try {
    return decodeURIComponent(tag[1]);
  } catch {
    throw new ReleaseError("the latest release page does not name a version");
  }
}

/** A GET that follows redirects by hand, so that none can leave the allowed protocols. */
export function fetchText(
  first: string,
  { timeout, allowed, web = fetch }: Options,
): Promise<string> {
  return limited(timeout, (deadline) => followRedirects(first, allowed, web, deadline));
}

/**
 * Runs a request that `signal` can abort, and aborts it when `timeout` ms of awake time have passed: the one deadline
 * of the network, which a sleep of the machine does not end. What the aborted request says is what is thrown.
 */
async function limited<T>(
  timeout: number,
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const running = request(controller.signal);
  const answer = await within(timeout, running);
  if (answer !== undefined) return answer;
  controller.abort();
  return running;
}

async function followRedirects(
  first: string,
  allowed: string[],
  web: Web,
  deadline: AbortSignal,
): Promise<string> {
  let url = first;
  for (let hops = 0; hops <= MOST_REDIRECTS; hops++) {
    if (!allowed.includes(new URL(url).protocol))
      throw new ReleaseError(`${url} is not an address Menisk downloads from`);
    const response = await ask(web, url, "GET", deadline);
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      url = resolve(location, url).href;
      continue;
    }
    if (!response.ok) throw new ReleaseError(`${url} answered ${response.status}`);
    try {
      return await response.text();
    } catch (error) {
      throw new ReleaseError(`${new URL(url).host} stopped answering`, { cause: error });
    }
  }
  throw new ReleaseError(`${first} redirects too many times`);
}

/** A redirect that names no address is an answer Menisk cannot use. */
function resolve(location: string, from: string): URL {
  try {
    return new URL(location, from);
  } catch {
    throw new ReleaseError("a redirect names no address");
  }
}

async function ask(
  web: Web,
  url: string,
  method: "HEAD" | "GET",
  signal: AbortSignal,
): Promise<Response> {
  // A project may set NODE_TLS_REJECT_UNAUTHORIZED=0 for its own work: what answers here is run on this machine.
  const tls = { rejectUnauthorized: true };
  // BUN_CONFIG_VERBOSE_FETCH, set for a project's own work, would print the request and the headers of the answer.
  const verbose = false;
  try {
    return await web(url, { method, redirect: "manual", signal, tls, verbose });
  } catch (error) {
    throw new ReleaseError(`could not reach ${new URL(url).host}`, { cause: error });
  }
}

async function folderFile(base: URL, name: string, timeout: number): Promise<string> {
  const url = new URL(`${base.href.replace(/\/$/, "")}/${name}`);
  if (url.protocol === "file:") {
    try {
      return await readFile(fileURLToPath(url), "utf8");
    } catch (error) {
      throw new ReleaseError(`could not read ${url.href}`, { cause: error });
    }
  }
  return fetchText(url.href, { timeout, allowed: ["https:"] });
}
