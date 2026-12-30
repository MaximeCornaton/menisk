// What the elements of a built page say, read by a parser: for the build, and for who holds a page to its words, as
// the tests of a site do.

/** The text of each element of `html` that `selector` matches, as written. None of them stands in another. */
export function textsOf(html: string, selector: string): string[] {
  const texts: string[] = [];
  new HTMLRewriter()
    .on(selector, {
      element() {
        texts.push("");
      },
      text({ text }) {
        texts.push(texts.pop() + text);
      },
    })
    .transform(html);
  return texts;
}

/** What `name` says on each element of `html` that `selector` matches: null where it is not written. */
export function attributesOf(html: string, selector: string, name: string): (string | null)[] {
  const values: (string | null)[] = [];
  new HTMLRewriter()
    .on(selector, { element: (one) => void values.push(one.getAttribute(name)) })
    .transform(html);
  return values;
}
