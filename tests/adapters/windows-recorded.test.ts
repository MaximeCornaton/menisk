import { expect, test } from "bun:test";
import { coresOf, machineOf, processesOf } from "../../src/adapters/windows/parse.ts";

// Bytes that windows-latest (Windows Server, 64-bit) wrote, with what Windows itself said of the same machine at
// the same time (`Get-Process`, `Win32_Process`, `Win32_OperatingSystem` and `Win32_Processor` of PowerShell). Every
// other test of the layouts builds its bytes from the offsets of the code, which cannot say they are the right ones.

const hex = (text: string) => Uint8Array.from(Buffer.from(text, "hex"));

/** The first 208 bytes of the record of a `bun` that held 100 MB, in `SystemProcessInformation`. */
const CHILD = hex(
  "f00500000b00000000e00d08000000006c0000000b00000093b4960800000000" +
    "959b52f84292dd015a62020000000000b4c40400000000000e00100000000000" +
    "c8d406c136020000060000000000000070200000000000001423000000000000" +
    "a00000000200000000000000000000000000e7b0020000000000e7b002000000" +
    "149300000000000000d01e090000000000301e0900000000e82c050000000000" +
    "702c050000000000285f000000000000b03200000000000000603e1400000000" +
    "00d046140000000000603e1400000000",
);
/** The same, for its parent. */
const PARENT = hex(
  "080a00001800000000307f0200000000010000001800000033deed7b00000000" +
    "4aa02af84292dd015c995a0000000000de391a00000000001000180000000000" +
    "d0ce06c136020000060000000000000014230000000000008c10000000000000" +
    "8802000002000000000000000000000000a0ab280902000000b0a42809020000" +
    "a8790000000000000010f006000000000010f00600000000e879070000000000" +
    "8879070000000000485401000000000068020100000000000040dd0200000000" +
    "0040dd02000000000040dd0200000000",
);
/** `PERFORMANCE_INFORMATION` as `K32GetPerformanceInfo` wrote it. */
const PERFORMANCE_INFORMATION = hex(
  "68000000000000009ac70b0000000000bf7a4b000000000045740c0000000000" +
    "bffa3f0000000000b9f4340000000000230d0c00000000006327010000000000" +
    "038600000000000060a100000000000000100000000000002bd5000096000000" +
    "2d07000000000000",
);
/** The two records `GetLogicalProcessorInformationEx(RelationProcessorCore)` wrote, 96 bytes. */
const CORES = hex(
  "0000000030000000010000000000000000000000000000000000000000000100" +
    "0300000000000000000000000000000000000000300000000100000000000000" +
    "000000000000000000000000000001000c000000000000000000000000000000",
);

/** What PowerShell said of the machine and of the child, at the time. */
const WINDOWS_SAID = {
  child: {
    pid: 8304,
    parent: 8980,
    startAsFileTime: 134_424_380_222_643_093n,
    privateBytes: 339_632_128,
  },
  parentPid: 8980,
  visibleMemoryKilobytes: 16_771_836,
  cores: 2,
};

test("the record of a process that Windows wrote says its pid, its parent, its start and its private bytes", () => {
  expect(processesOf(CHILD)).toEqual([
    {
      pid: WINDOWS_SAID.child.pid,
      parent: WINDOWS_SAID.child.parent,
      born: WINDOWS_SAID.child.startAsFileTime,
      privateBytes: WINDOWS_SAID.child.privateBytes,
      threads: 11,
    },
  ]);
});

test("the record of its parent that Windows wrote is the one of its pid", () => {
  expect(processesOf(PARENT).map((record) => record.pid)).toEqual([WINDOWS_SAID.parentPid]);
});

test("the memory of the machine that Windows wrote is the memory it says it has", () => {
  const KILOBYTE = 1024;
  expect(machineOf(PERFORMANCE_INFORMATION).memory).toBe(
    WINDOWS_SAID.visibleMemoryKilobytes * KILOBYTE,
  );
});

test("the cores that Windows wrote are the cores it says it has", () => {
  expect(coresOf(CORES, CORES.length)).toBe(WINDOWS_SAID.cores);
});
