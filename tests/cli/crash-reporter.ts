// Stands for a program whose crash reporter never answers, as an editor's that is broken: `under <program> <args>`
// runs the program below such a reporter. `told` prints how many reporters would be told of a crash of this very process.
import { dlopen, FFIType } from "bun:ffi";
import {
  EXCEPTION_DEFAULT,
  EXCEPTION_PORTS,
  NO_STATE,
} from "../../src/adapters/macos/crash-handler.ts";
import { LIB_SYSTEM } from "../../src/adapters/macos/library.ts";

const { i32, u32, ptr } = FFIType;
const { symbols: mach } = dlopen(LIB_SYSTEM, {
  ...EXCEPTION_PORTS,
  mach_port_allocate: { args: [u32, u32, ptr], returns: i32 },
  mach_port_insert_right: { args: [u32, u32, u32, u32], returns: i32 },
  task_get_exception_ports: { args: [u32, u32, ptr, ptr, ptr, ptr, ptr], returns: i32 },
});
/** Of <mach/port.h>, <mach/message.h> and <mach/exception_types.h>. */
const RIGHT_TO_RECEIVE = 1;
const MAKE_SEND = 20;
const EXC_TYPES_COUNT = 14;
/**
 * What a reporter registers for: EXC_CRASH, EXC_RESOURCE and EXC_GUARD. Said here and not read from the source, which
 * would hide a mask that leaves one out.
 */
const CRASHES = (1 << 10) | (1 << 11) | (1 << 12);

const self = mach.task_self_trap();

function must(answer: number): void {
  if (answer !== 0) throw new Error(`macOS refused, with ${answer}`);
}

function listenAndNeverAnswer(): void {
  const name = new Uint32Array(1);
  must(mach.mach_port_allocate(self, RIGHT_TO_RECEIVE, name));
  const [port = 0] = name;
  must(mach.mach_port_insert_right(self, port, port, MAKE_SEND));
  must(mach.task_set_exception_ports(self, CRASHES, port, EXCEPTION_DEFAULT, NO_STATE));
}

function reportersOfThis(): number {
  const list = () => new Uint32Array(EXC_TYPES_COUNT);
  const ports = list();
  const count = Uint32Array.of(EXC_TYPES_COUNT);
  must(mach.task_get_exception_ports(self, CRASHES, list(), count, ports, list(), list()));
  return ports.subarray(0, count[0]).filter((port) => port !== 0).length;
}

const [does, ...program] = process.argv.slice(2);
if (does === "told") {
  console.log(`${reportersOfThis()} told`);
} else {
  listenAndNeverAnswer();
  process.exitCode = await Bun.spawn(program, { stdio: ["inherit", "inherit", "inherit"] }).exited;
}
