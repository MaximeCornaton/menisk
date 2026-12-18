/** What the program prints names paths with the separator of the system: the tests compare them with `/`. */
export const slashed = (text: string): string =>
  process.platform === "win32" ? text.replace(/\\(?=[.\w])/g, "/") : text;
