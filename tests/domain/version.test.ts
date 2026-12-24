import { describe, expect, test } from "bun:test";
import { compareVersions, isNewer, parseVersion, plainVersion } from "../../src/domain/version.ts";

describe("parseVersion", () => {
  test("reads a version, a tag, a pre-release and a build", () => {
    expect(parseVersion("0.3.0")).toEqual({ core: [0, 3, 0], pre: [] });
    expect(parseVersion("v10.20.30")).toEqual({ core: [10, 20, 30], pre: [] });
    expect(parseVersion("1.0.0-rc.1")).toEqual({ core: [1, 0, 0], pre: ["rc", "1"] });
    expect(parseVersion("1.0.0+build.5")).toEqual({ core: [1, 0, 0], pre: [] });
    expect(parseVersion("1.0.0-0a.0")).toEqual({ core: [1, 0, 0], pre: ["0a", "0"] });
    expect(parseVersion(" 1.2.3\n")).toEqual({ core: [1, 2, 3], pre: [] });
  });

  test.each([
    "",
    "1",
    "1.2",
    "1.2.3.4",
    "latest",
    "v",
    "1.2.x",
    "1.2.3-",
    "1.2.3-a..b",
    "01.2.3",
    "1.2.3-rc.01",
    "1.2.3+a..b",
    "<html>",
    "99999999999999999999.0.0",
  ])("does not read %p", (text) => expect(parseVersion(text)).toBeUndefined());

  test("plainVersion drops the v and nothing else", () => {
    expect(plainVersion("v0.3.0")).toBe("0.3.0");
    expect(plainVersion("0.3.0-rc.1\n")).toBe("0.3.0-rc.1");
    expect(plainVersion("nope")).toBeUndefined();
  });
});

describe("compareVersions, in the order semver.org gives", () => {
  const ORDER = [
    "1.0.0-alpha",
    "1.0.0-alpha.1",
    "1.0.0-alpha.beta",
    "1.0.0-beta",
    "1.0.0-beta.2",
    "1.0.0-beta.11",
    "1.0.0-rc.1",
    "1.0.0",
    "1.0.1",
    "1.1.0",
    "2.0.0",
    "10.0.0",
  ];

  test("each version is before the next, after the one before, and equal to itself", () => {
    const versions = ORDER.map((text) => parseVersion(text));
    for (const [at, a] of versions.entries()) {
      for (const [other, b] of versions.entries()) {
        if (!a || !b) throw new Error("fixture");
        expect(Math.sign(compareVersions(a, b))).toBe(Math.sign(at - other));
      }
    }
  });

  test("numbers are numbers, not text: 0.10.0 is after 0.9.0", () => {
    expect(isNewer("0.10.0", "0.9.0")).toBe(true);
    expect(isNewer("0.9.0", "0.10.0")).toBe(false);
  });

  test("a build is not a difference", () => {
    expect(isNewer("1.0.0+b", "1.0.0")).toBe(false);
  });
});

describe("isNewer", () => {
  test("is true only for a later version", () => {
    expect(isNewer("0.3.0", "0.2.0")).toBe(true);
    expect(isNewer("v0.3.0", "0.2.9")).toBe(true);
    expect(isNewer("0.2.0", "0.2.0")).toBe(false);
    expect(isNewer("0.1.9", "0.2.0")).toBe(false);
    expect(isNewer("1.0.0", "1.0.0-rc.1")).toBe(true);
  });

  test("is false when either cannot be read", () => {
    expect(isNewer("garbage", "0.2.0")).toBe(false);
    expect(isNewer("0.3.0", "garbage")).toBe(false);
  });
});
