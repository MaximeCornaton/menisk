/** The memory of the page when nothing is known of the reader's machine. */
export const USUAL_MEMORY = 16;

export type Machine = "mac" | "linux" | "windows" | "phone";

/**
 * What the reader is on, as the browser says. On a phone or a tablet the page speaks of the computer where Menisk
 * will be installed, not of the phone. A browser that says nothing is taken for a Mac.
 */
export function machineOfVisitor(): Machine {
  const { userAgent } = navigator;
  if (/iPhone|iPad|Android|Mobile/.test(userAgent)) return "phone";
  if (/Windows/.test(userAgent)) return "windows";
  if (/Linux|X11/.test(userAgent)) return "linux";
  return "mac";
}

/**
 * GB of the computer that shows the page, as its browser tells them: rounded to a power of two, by some browsers
 * only (Chrome and its kin, not Safari or Firefox). 8 often means "8 or more", so it says nothing, and the memory
 * of a phone is not the one of the computer that Menisk is for.
 */
export function memoryOfVisitor(): number {
  const { deviceMemory = 0 } = navigator as { deviceMemory?: number };
  return machineOfVisitor() !== "phone" && deviceMemory > 8 ? deviceMemory : USUAL_MEMORY;
}
