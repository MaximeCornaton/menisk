import { join } from "node:path";
import { digestAt } from "../../src/adapters/hash.ts";

/**
 * One process of the test of the key: waits for the instant it is given, then, on one fresh folder after another,
 * digests a value and prints the digest. The processes behind catch up with the one that makes a key, so each folder is
 * a new meeting of them.
 */
const [home = "", value = "", start = "0", rounds = "0"] = process.argv.slice(2);
while (Date.now() < Number(start)) {
  // Every process of the test crosses the line together.
}
for (let round = 0; round < Number(rounds); round++) {
  console.log(digestAt(join(home, String(round), "digest.key"))(value));
}
