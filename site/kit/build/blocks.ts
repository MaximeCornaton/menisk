// HTML cut into its top-level elements, each with what follows it, so that the pieces joined are the HTML given.

/** A character the parser of Markdown never writes: it replaces it in what it reads. */
const CUT = "\u0000";
/** Elements that are never closed. */
const VOID = new Set(["br", "col", "hr", "img", "input", "source", "track", "wbr"]);

export function blocks(html: string): string[] {
  let depth = 0;
  const cut = new HTMLRewriter()
    .on("*", {
      element(element) {
        if (depth === 0) element.before(CUT, { html: true });
        if (VOID.has(element.tagName)) return;
        depth++;
        element.onEndTag(() => void depth--);
      },
    })
    .transform(html);
  if (depth > 0) throw new Error(`an element is left open in ${html.slice(0, 80)}`);
  return cut.split(CUT).filter(Boolean);
}

/** An element between its tags: the tags, and what stands in it. */
export function opened(element: string): [open: string, inside: string, close: string] {
  const [, open, inside, close] = element.match(/^(<[^>]*>)([\s\S]*)(<\/\w+>\s*)$/) ?? [];
  if (open === undefined || inside === undefined || close === undefined)
    throw new Error(`no element whole in ${element.slice(0, 80)}`);
  return [open, inside, close];
}
