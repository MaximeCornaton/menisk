/** The system the tests run on: some of what they prove is a fact of one system only, and is skipped on the others. */
export const onWindows = process.platform === "win32";
export const onMacOs = process.platform === "darwin";
export const onLinux = process.platform === "linux";
/** The name that a release gives the program of this machine: system, then processor. */
const RELEASE_SYSTEM = onWindows ? "windows" : onMacOs ? "darwin" : "linux";
export const RELEASE_SUFFIX = `${RELEASE_SYSTEM}-${process.arch === "arm64" ? "arm64" : "x64"}`;
