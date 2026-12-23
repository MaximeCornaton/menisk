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

/** GB at which the system kills, undefined where it does not tell: the watch then judges nothing. */
export function readCeiling(): number | undefined {
  try {
    return system.ceiling();
  } catch (error) {
    if (error instanceof NoAnswer) return undefined;
    throw error;
  }
}

/** The pressure now. It throws where the system does not tell: the memory watch counts that as no pressure read. */
export const readPressure = (): Pressure => system.pressure();
