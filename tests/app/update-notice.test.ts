import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { QueueStore, UpdateMemo } from "../../src/adapters/queue-store.ts";
import { type Release, ReleaseError } from "../../src/adapters/release.ts";
import { latestVersion } from "../../src/app/latest-release.ts";
import { newerVersion } from "../../src/app/update-notice.ts";
import { CHECK_EVERY } from "../../src/domain/update-check.ts";

let folder: string;
let store: QueueStore;
let memo: UpdateMemo;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-notice-"));
  store = new QueueStore(join(folder, "queue.db"));
  // The queue exists, as it does once a `menisk run` has made it: the memo is written into it and never makes it.
  store.transaction(() => store.jobs());
  memo = new UpdateMemo(join(folder, "queue.db"), 0);
});
afterEach(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

const NOW = 1_800_000_000_000;

/** A release that says what it is told to, and counts the questions. */
function releaseSaying(answer: () => string) {
  const asked: number[] = [];
  const release: Release = {
    latestVersion: async (timeout) => {
      asked.push(timeout);
      return answer();
    },
    file: async () => "",
  };
  return { release, asked };
}

const offline = () => {
  throw new ReleaseError("offline");
};

test("the latest version is a plain number, whatever the release says", async () => {
  expect(await latestVersion(releaseSaying(() => "v0.3.0").release, 1000)).toBe("0.3.0");
  await expect(latestVersion(releaseSaying(() => "<html>").release, 1000)).rejects.toThrow(
    ReleaseError,
  );
});

test("a newer version is told, and asked for with a short timeout", async () => {
  const { release, asked } = releaseSaying(() => "v0.3.0");
  expect(await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW })).toBe("0.3.0");
  expect(asked).toEqual([1500]);
});

test("the same version, or an older one, tells nothing", async () => {
  const same = releaseSaying(() => "0.2.0").release;
  expect(await newerVersion(memo, same, "0.2.0", { ask: true, now: NOW })).toBeUndefined();
  const older = releaseSaying(() => "0.1.0").release;
  expect(
    await newerVersion(memo, older, "0.2.0", { ask: true, now: NOW + CHECK_EVERY }),
  ).toBeUndefined();
});

test("it asks once a day: the answer is remembered and still told, with no question", async () => {
  const { release, asked } = releaseSaying(() => "0.3.0");
  await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW });
  expect(await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW + 1000 })).toBe("0.3.0");
  expect(
    await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW + CHECK_EVERY - 1 }),
  ).toBe("0.3.0");
  expect(asked).toHaveLength(1);
  expect(await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW + CHECK_EVERY })).toBe(
    "0.3.0",
  );
  expect(asked).toHaveLength(2);
});

test("an update that was installed silences the line without a question", async () => {
  const { release, asked } = releaseSaying(() => "0.3.0");
  await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW });
  expect(
    await newerVersion(memo, release, "0.3.0", { ask: true, now: NOW + 1000 }),
  ).toBeUndefined();
  expect(asked).toHaveLength(1);
});

test("a question that fails is silent, counts as asked, and keeps the last answer", async () => {
  let answer = () => "0.3.0";
  const { release, asked } = releaseSaying(() => answer());
  await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW });
  answer = offline;
  expect(await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW + CHECK_EVERY })).toBe(
    "0.3.0",
  );
  expect(
    await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW + CHECK_EVERY + 5000 }),
  ).toBe("0.3.0");
  expect(asked).toHaveLength(2);
  expect(store.transaction(() => store.updateCheck())).toEqual({
    askedAt: NOW + CHECK_EVERY,
    latest: "0.3.0",
  });
});

test("a first question that fails tells nothing and is not repeated before tomorrow", async () => {
  const { release, asked } = releaseSaying(offline);
  expect(await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW })).toBeUndefined();
  expect(
    await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW + 1000 }),
  ).toBeUndefined();
  expect(asked).toHaveLength(1);
});

test("an answer that is not a version counts as a failure", async () => {
  const { release } = releaseSaying(() => "soon");
  expect(await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW })).toBeUndefined();
  expect(store.transaction(() => store.updateCheck())).toEqual({ askedAt: NOW, latest: null });
});

test("without ask, it tells what is remembered and neither asks nor writes", async () => {
  const { release, asked } = releaseSaying(() => "0.3.0");
  expect(await newerVersion(memo, release, "0.2.0", { ask: false, now: NOW })).toBeUndefined();
  expect(store.transaction(() => store.updateCheck())).toBeUndefined();
  await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW });
  expect(
    await newerVersion(memo, release, "0.2.0", { ask: false, now: NOW + 2 * CHECK_EVERY }),
  ).toBe("0.3.0");
  expect(asked).toHaveLength(1);
  expect(store.transaction(() => store.updateCheck())?.askedAt).toBe(NOW);
});

test("two statuses at the due moment ask once: the day is claimed before the question", async () => {
  const other = new UpdateMemo(join(folder, "queue.db"), 0);
  const gate = Promise.withResolvers<string>();
  const asked: number[] = [];
  const slow: Release = {
    latestVersion: async () => {
      asked.push(1);
      return gate.promise;
    },
    file: async () => "",
  };
  const first = newerVersion(memo, slow, "0.2.0", { ask: true, now: NOW });
  await Bun.sleep(50);
  // The second one comes while the first still waits for its answer.
  expect(await newerVersion(other, slow, "0.2.0", { ask: true, now: NOW + 10 })).toBeUndefined();
  gate.resolve("0.3.0");
  expect(await first).toBe("0.3.0");
  expect(asked).toHaveLength(1);
});

test("the text of an answer is never in the error of a bad one", async () => {
  const bad = releaseSaying(() => "\u001b[31mred\nmenisk update");
  const error = await latestVersion(bad.release, 1000).catch((one) => one);
  expect(error).toBeInstanceOf(ReleaseError);
  expect(error.message).not.toMatch(/red|menisk update/);
});

test("a queue deleted since it was looked for is no queue: it is not made again to remember", async () => {
  store.close();
  rmSync(join(folder, "queue.db"));
  const { release, asked } = releaseSaying(() => "0.3.0");
  expect(await newerVersion(memo, release, "0.2.0", { ask: true, now: NOW })).toBe("0.3.0");
  expect(asked).toHaveLength(1);
  expect(existsSync(join(folder, "queue.db"))).toBe(false);
});

test("with no queue it asks as it would, tells the answer, and makes no queue", async () => {
  const bare = join(folder, "none", "queue.db");
  const none = new UpdateMemo(bare, 0);
  const { release, asked } = releaseSaying(() => "0.3.0");
  expect(await newerVersion(none, release, "0.2.0", { ask: true, now: NOW })).toBe("0.3.0");
  expect(await newerVersion(none, release, "0.2.0", { ask: true, now: NOW + 1000 })).toBe("0.3.0");
  expect(asked).toHaveLength(2);
  expect(await newerVersion(none, release, "0.2.0", { ask: false, now: NOW })).toBeUndefined();
  expect(existsSync(join(folder, "none"))).toBe(false);
});
