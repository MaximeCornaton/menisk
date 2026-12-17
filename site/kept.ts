/** What the reader chose on an earlier visit. */
export const kept = (name: string) => storage()?.getItem(`menisk-${name}`);
export const keep = (name: string, value: string) => storage()?.setItem(`menisk-${name}`, value);

/** A browser that refuses cookies throws on the mere name of it. */
function storage(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}
