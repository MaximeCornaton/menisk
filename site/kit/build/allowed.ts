// What a page of text may hold: what Markdown writes, and `details`. Markdown lets any HTML through, and a page of text
// must load nothing, run nothing and leave the boxes it is written in to the shell.

const NONE: readonly string[] = [];
/** Each element, with the attributes it may have. */
const ALLOWED: ReadonlyMap<string, readonly string[]> = new Map([
  ...["h1", "h2", "h3", "h4", "h5", "h6"].map((heading) => [heading, ["id"]] as const),
  ...["p", "br", "hr", "strong", "em", "del", "blockquote", "pre"].map(
    (tag) => [tag, NONE] as const,
  ),
  ...["ul", "li", "table", "thead", "tbody", "tr", "summary"].map((tag) => [tag, NONE] as const),
  ["ol", ["start"]],
  ["th", ["align"]],
  ["td", ["align"]],
  ["code", ["class"]],
  ["a", ["href", "title"]],
  ["details", ["open"]],
]);
/** `<` begins a tag in what the parser writes, and is `&lt;` in the words. */
const END_TAG = /<\/[a-z]/gi;

/** What the HTML of a file holds and a page of text may not; nothing when all is allowed. */
export function strayIn(html: string): string | undefined {
  const strays: string[] = [];
  let closed = 0;
  new HTMLRewriter()
    .on("*", {
      element(element) {
        const { tagName } = element;
        const attributes = ALLOWED.get(tagName);
        if (!attributes) strays.push(`<${tagName}>`);
        for (const [name] of element.attributes)
          if (attributes && !attributes.includes(name)) strays.push(`<${tagName} ${name}>`);
        if (element.canHaveContent) element.onEndTag(() => void closed++);
      },
    })
    .transform(html);
  if ((html.match(END_TAG)?.length ?? 0) > closed) strays.push("an end with no beginning");
  return strays[0];
}
