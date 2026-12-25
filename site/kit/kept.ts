/** What the reader chose on an earlier visit. */
export interface Store {
  kept(name: string): string | null | undefined;
  keep(name: string, value: string): void;
}

/** The store of a site: its names start with `prefix`, since one address may serve more than one site. */
export function storeOf(prefix: string): Store {
  const keyOf = (name: string) => `${prefix}-${name}`;
  return {
    kept: (name) => storage()?.getItem(keyOf(name)),
    keep: (name, value) => storage()?.setItem(keyOf(name), value),
  };
}

/** A browser that refuses cookies throws on the mere name of it. */
function storage(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}
