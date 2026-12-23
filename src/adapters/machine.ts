import { type Capacity, capacityOf, type Hardware } from "../domain/machine.ts";
import type { Machine, Pressure } from "../domain/queue.ts";
import { system } from "./system.ts";

export const readHardware = (): Hardware => system.hardware();

export function readMachine(hardware: Hardware = readHardware()): Machine {
  return { capacity: capacityOf(hardware), pressure: system.pressure() };
}

export function readCapacity(): Capacity {
  return capacityOf(readHardware());
}

/** The pressure now. It throws where the system does not tell: the memory watch counts that as no pressure read. */
export const readPressure = (): Pressure => system.pressure();
