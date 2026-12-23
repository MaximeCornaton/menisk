import { type Capacity, capacityOf, type Hardware } from "../domain/machine.ts";
import type { Machine, Pressure } from "../domain/queue.ts";
import { NoAnswer } from "./no-answer.ts";
import { system } from "./system.ts";

export const readHardware = (): Hardware => system.hardware();

export function readMachine(hardware: Hardware = readHardware()): Machine {
  return { capacity: capacityOf(hardware), pressure: system.pressure() };
}

export function readCapacity(): Capacity {
  return capacityOf(readHardware());
}

/** The pressure now, undefined when the system does not tell: a reading that is not there stops nothing. */
export function readPressure(): Pressure | undefined {
  try {
    return system.pressure();
  } catch (error) {
    if (error instanceof NoAnswer) return undefined;
    throw error;
  }
}
