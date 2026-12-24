/** The system the tests run on: some of what they prove is a fact of one system only, and is skipped on the others. */
export const PLATFORM = process.platform;
export const onWindows = PLATFORM === "win32";
export const onMacOs = PLATFORM === "darwin";
export const onLinux = PLATFORM === "linux";
/** The name that a release gives the program of this machine: system, then processor. */
const RELEASE_SYSTEM = onWindows ? "windows" : onMacOs ? "darwin" : "linux";
export const RELEASE_SUFFIX = `${RELEASE_SYSTEM}-${process.arch === "arm64" ? "arm64" : "x64"}`;

// What exists on some systems only. A test of one of these is skipped where it does not exist, by its name here.
/** A file that a process holds open can be removed, renamed or replaced: Windows refuses all three. */
export const HELD_FILES_MOVE = !onWindows;
/** A signal that one process gives another reaches its handler: on Windows it ends the process outright. */
export const SIGNALS_REACH = !onWindows;
/** Files have permission bits, which a mode sets and `stat` tells. */
export const POSIX_MODES = !onWindows;
/** The target of a symbolic link is read as it was written: Windows rewrites it with its own separator. */
export const LINKS_KEEP_SPELLING = !onWindows;
/** A file that a process holds shows among its descriptors, looked at by number: Windows gives none for SQLite's. */
export const HELD_FILES_SHOW = !onWindows;
/** A process can hold a file so that no other one writes it: Windows alone, where an open says what it shares. */
export const FILES_CAN_BE_HELD = onWindows;
