import { digestAt } from "../../src/adapters/hash.ts";

/** One process of the test of the key: waits for the instant it is given, then digests a value, printing the digest. */
const [path = "", value = "", start = "0"] = process.argv.slice(2);
while (Date.now() < Number(start)) {
  // Every process of the test crosses the line together.
}
console.log(digestAt(path)(value));
