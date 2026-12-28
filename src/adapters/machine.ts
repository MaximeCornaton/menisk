import {
  type Capacity,
  capacityOf,
  type Hardware,
  type Limits,
  limitsOf,
} from "../domain/machine.ts";
import { type Choice, type Full, fullOf } from "../domain/mode.ts";
import type { Machine, Pressure } from "../domain/queue.ts";
import { system } from "./system.ts";

export const readHardware = (): Hardware => system.hardware();

/** What a budget is made of, besides the choice of a mode, which the queue keeps. */
export interface Facts {
  hardware: Hardware;
  /** See `System.lendsMemory`. */
  lendsMemory: boolean;
}

/** What the system tells of the machine: with the choice of the queue, it is a `Machine`. */
export interface Sensed extends Facts {
  pressure: Pressure;
}

/** A machine as it was judged, with `full` when that is the mode it was given. */
export interface ModedMachine extends Machine {
  mode?: Full | undefined;
}

export const readFacts = (hardware: Hardware = readHardware()): Facts => ({
  hardware,
  lendsMemory: system.lendsMemory,
});

export function readMachine(hardware?: Hardware): Sensed {
  return { ...readFacts(hardware), pressure: system.pressure() };
}

/** What the large jobs may book under a choice, and `full` when it counts. */
export function budgetOf(
  { hardware, lendsMemory }: Facts,
  choice: Choice | undefined,
): { capacity: Capacity; mode: Full | undefined } {
  const mode = fullOf(choice, lendsMemory);
  return { capacity: capacityOf(hardware, mode?.name ?? "balanced"), mode };
}

/** The one maker of a `Machine`: what the system tells, under the choice that the queue keeps. */
export function machineOf(sensed: Sensed, choice: Choice | undefined): ModedMachine {
  return { ...budgetOf(sensed, choice), pressure: sensed.pressure };
}

/** What the hardware alone decides, for who reads no queue. */
export function readLimits(): Limits {
  return limitsOf(readHardware());
}

/** GB at which the system kills. It throws where the system does not tell: the memory watch counts that as no ceiling. */
export const readCeiling = (): number => system.ceiling();

/** The pressure now. It throws where the system does not tell: the memory watch counts that as no pressure read. */
export const readPressure = (): Pressure => system.pressure();
