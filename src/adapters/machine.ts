import { type Capacity, capacityOf } from "../domain/machine.ts";
import type { Machine } from "../domain/queue.ts";
import { system } from "./system.ts";

export function readMachine(): Machine {
  return { capacity: readCapacity(), pressure: system.pressure() };
}

export function readCapacity(): Capacity {
  return capacityOf(system.hardware());
}
