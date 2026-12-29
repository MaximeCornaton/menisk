// Holds more memory than the machine has, to see that the sensors say so: bun bench/load.ts <GiB> <seconds>
import { randomFillSync } from "node:crypto";

const CHUNK = 256 * 1024 * 1024;
const BYTES_PER_GIB = 1024 ** 3;

const [gib = "", seconds = ""] = process.argv.slice(2);
const held: Uint8Array[] = [];
for (let bytes = 0; bytes < Number(gib) * BYTES_PER_GIB; bytes += CHUNK) {
  // Random bytes: the compressor cannot make them small.
  held.push(randomFillSync(new Uint8Array(CHUNK)));
}
console.log(`holding ${held.length} chunks`);
await Bun.sleep(Number(seconds) * 1000);
