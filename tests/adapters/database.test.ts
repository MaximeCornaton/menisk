import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

setDefaultTimeout(60_000);

const SOURCE = join(import.meta.dir, "..", "..", "src", "adapters", "database.ts");
const PROCESSES = 4;
const DATABASES = 20;

test("several processes may open the same new database at the same time", async () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  // Every process opens database n at the same instant.
  const script = `
    const { openDatabase } = await import(${JSON.stringify(SOURCE)});
    for (let n = 0; n < ${DATABASES}; n++) {
      await Bun.sleep(${Date.now() + 2000} + n * 50 - Date.now());
      openDatabase(${JSON.stringify(folder)} + "/" + n, "create table if not exists one (id integer)").close();
    }`;
  const openers = Array.from({ length: PROCESSES }, () =>
    Bun.spawn([process.execPath, "-e", script], { stderr: "ignore" }),
  );
  const codes = await Promise.all(openers.map((opener) => opener.exited));
  expect(codes).toEqual(Array(PROCESSES).fill(0));
  rmSync(folder, { recursive: true });
});
