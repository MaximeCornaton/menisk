/** The system the tests run on: some of what they prove is a fact of one system only, and is skipped on the others. */
export const onWindows = process.platform === "win32";
