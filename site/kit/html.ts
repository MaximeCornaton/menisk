// What the kit writes into the HTML of a site as it builds it.

/** `value` as it may stand in the HTML, in an attribute between double quotes or as text. */
export const escaped = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

/** What `pattern` matches in `html`, replaced; throws unless it matches exactly once. */
export function replaceOnce(html: string, pattern: RegExp, replacement: string): string {
  const found = html.match(new RegExp(pattern.source, "g"))?.length ?? 0;
  if (found !== 1) throw new Error(`the page holds ${pattern.source} ${found} times, not once`);
  return html.replace(new RegExp(pattern.source), () => replacement);
}
