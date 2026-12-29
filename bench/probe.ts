// What the sensors say of an idle machine, then of one that is asked for more than it has: bun bench/probe.ts <GiB>
import { launch } from "./launch.ts";
import { watch } from "./sensors.ts";

const IDLE = 15_000;
const HELD_SECONDS = 30;
const LOAD_LIMIT = 5 * 60_000;

const [gib = ""] = process.argv.slice(2);
const said = (phase: string, began: number, result: object) =>
  console.log(JSON.stringify({ phase, began, ended: Date.now(), ...result }));

let began = Date.now();
let stop = watch();
await Bun.sleep(IDLE);
said("idle", began, stop());

began = Date.now();
stop = watch();
const load = await launch(
  {
    command: ["bun", "bench/load.ts", gib, `${HELD_SECONDS}`],
    folder: process.cwd(),
    env: process.env,
    log: "/dev/null",
  },
  AbortSignal.timeout(LOAD_LIMIT),
);
said("load", began, { ...stop(), load });
