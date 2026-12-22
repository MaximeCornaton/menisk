import { onWindows } from "./platform.ts";

/** What the program prints names paths with the separator of the system: the tests compare them with `/`. */
export const slashed = (text: string): string =>
  onWindows ? text.replace(/\\(?=[.\w])/g, "/") : text;
