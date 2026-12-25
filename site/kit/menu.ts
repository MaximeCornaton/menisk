/** One entry of the menu: what it says and where it goes. */
export interface Entry {
  name: string;
  href: string;
}

/**
 * The menu of the page: one entry for each section of the home page, the last being the call to act. `nav` names each
 * section by its id; `home` is the way from the page to the folder that holds the home page.
 */
export function menu(nav: Record<string, string>, home: string): Entry[] {
  return Object.entries(nav).map(([id, name]) => ({ name, href: `${home}#${id}` }));
}
