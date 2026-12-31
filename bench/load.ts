// Holds memory the system cannot compress, and touches all of it now and then: bun bench/load.ts <GiB> <seconds> [sweep]
// With a sweep, every page is read once in each <sweep> seconds, a slice at a time, which takes next to no processor.
// Without it the memory is held and never read. It says "holding" once all of it is there, and at its end, by SIGTERM
// too, the processor time it took.
import { randomFillSync } from "node:crypto";

const CHUNK = 256 * 1024 * 1024;
const BYTES_PER_GIB = 1024 ** 3;
/** The size of a page of an Apple processor; a smaller page only means that some are not read. */
const PAGE = 16 * 1024;
const SLICE_MS = 100;
const MICROSECONDS = 1e6;

const [gib = "", seconds = "", sweep = ""] = process.argv.slice(2);
const bytes = Number(gib) * BYTES_PER_GIB;
const held: Uint8Array[] = [];
for (let left = bytes; left > 0; left -= CHUNK) {
  // Random bytes: the compressor cannot make them small.
  held.push(randomFillSync(new Uint8Array(Math.min(CHUNK, left))));
}

let read = 0;
let sink = 0;
let chunk = 0;
let at = 0;
function touch(pages: number): void {
  for (let n = 0; n < pages; n++) {
    const current = held[chunk];
    if (!current) return;
    sink ^= current[at] ?? 0;
    read++;
    at += PAGE;
    if (at >= current.length) {
      at = 0;
      chunk = (chunk + 1) % held.length;
    }
  }
}

const atHolding = process.cpuUsage();
const say = () => {
  const { user, system } = process.cpuUsage(atHolding);
  console.log(JSON.stringify({ cpuSeconds: (user + system) / MICROSECONDS, read, sink }));
  process.exit(0);
};
process.on("SIGTERM", say);
console.log("holding");
if (sweep) {
  const perSlice = Math.ceil(bytes / PAGE / ((Number(sweep) * 1000) / SLICE_MS));
  setInterval(() => touch(perSlice), SLICE_MS);
}
setTimeout(say, Number(seconds) * 1000);
