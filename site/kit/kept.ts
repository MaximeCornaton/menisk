/**
 * What a reader chooses on a site, by the name the browser keeps it under. The browser keeps one store for an origin, so
 * the sites of one owner served in folders of one origin have one light and one language: a choice made on one of them
 * is the choice on all. A site of that origin that does not use this kit reads and writes the same two names, with the
 * same values.
 */
export type Choice = "light" | "language";

/** What the reader chose on an earlier visit, or on another site of the origin: any text, which this site may not know. */
export const kept = (choice: Choice): string | null | undefined => storage()?.getItem(choice);

export const keep = (choice: Choice, value: string): void => storage()?.setItem(choice, value);

/** Hears that the choice may be another one: made, or taken back with all that is kept, in another tab of the origin. */
export function onChosenElsewhere(choice: Choice, hear: () => void): void {
  window.addEventListener("storage", ({ key }) => {
    if (key === choice || key === null) hear();
  });
}

/** A browser that refuses cookies throws on the mere name of it. */
function storage(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}
