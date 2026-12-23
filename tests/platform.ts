/** The system the tests run on: some of what they prove is a fact of one system only, and is skipped on the others. */
export const PLATFORM = process.platform;
export const onWindows = PLATFORM === "win32";
export const onMacOs = PLATFORM === "darwin";
export const onLinux = PLATFORM === "linux";
/** The name that a release gives the program of this machine: system, then processor. */
const RELEASE_SYSTEM = onWindows ? "windows" : onMacOs ? "darwin" : "linux";
export const RELEASE_SUFFIX = `${RELEASE_SYSTEM}-${process.arch === "arm64" ? "arm64" : "x64"}`;
