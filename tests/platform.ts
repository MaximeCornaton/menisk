/** The system the tests run on: some of what they prove is a fact of one system only, and is skipped on the others. */
export const onWindows = process.platform === "win32";
export const onMacOs = process.platform === "darwin";
export const onLinux = process.platform === "linux";
/** The name that a release gives the program of this machine: system, then processor. */
export const RELEASE_SUFFIX = `${onMacOs ? "darwin" : "linux"}-${process.arch === "arm64" ? "arm64" : "x64"}`;
