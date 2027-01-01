import { capacityOf, type Hardware } from "../../src/domain/machine.ts";
import type { Machine, Pressure } from "../../src/domain/queue.ts";

export const SIXTEEN: Hardware = { memory: 16, cores: 10 };

/** A machine in `balanced`, made of its hardware alone. */
export const machineAt = (
  hardware: Hardware = SIXTEEN,
  pressure: Pressure = "normal",
): Machine => ({
  hardware,
  capacity: capacityOf(hardware, "balanced"),
  pressure,
});
