/** The Mac of the page when nothing is known of the reader's. */
export const USUAL_MEMORY = 16;

/**
 * GB of the machine that shows the page, as its browser tells them: rounded to a power of two, and
 * only by some browsers. 8 often means "8 or more", so it says nothing.
 */
export function memoryOfVisitor(): number {
  const { deviceMemory = 0 } = navigator as { deviceMemory?: number };
  return deviceMemory > 8 ? deviceMemory : USUAL_MEMORY;
}

export type Machine = "mac" | "linux" | "windows";

/** What the reader is on, as the browser says; a phone, or a browser that says nothing, is taken for a Mac. */
export function machineOfVisitor(): Machine {
  const { userAgent } = navigator;
  if (/Windows/.test(userAgent)) return "windows";
  if (/Linux|X11/.test(userAgent) && !/Android/.test(userAgent)) return "linux";
  return "mac";
}
