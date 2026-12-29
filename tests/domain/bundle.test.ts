import { expect, test } from "bun:test";
import { bundleOf } from "../../src/domain/bundle.ts";

test("a bundle is a .app with its Contents: a folder that ends in .app is none", () => {
  expect(bundleOf("/srv/secret-client.app/bin/node")).toBeUndefined();
  expect(bundleOf("/Applications/A.app/Contents/MacOS/A")).toEqual({
    path: "/Applications/A.app",
    name: "A",
  });
});

test("the outermost bundle, below a folder of any name, a line break included", () => {
  const inner = "A.app/Contents/Frameworks/B.app/Contents/MacOS/B";
  expect(bundleOf(`/tmp/a\nb/secret.app/${inner}`)).toEqual({
    path: "/tmp/a\nb/secret.app/A.app",
    name: "A",
  });
});
