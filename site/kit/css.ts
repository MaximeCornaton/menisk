// Reading a stylesheet as text, for the checks a site and the kit make of one.

/** The rules of a stylesheet, each with the at-rules it stands in (comments left out). */
export function rulesOf(
  css: string,
): { within: string[]; selector: string; declarations: string[] }[] {
  const rules: { within: string[]; selector: string; declarations: string[] }[] = [];
  const open: string[] = [];
  let text = "";
  for (const char of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (char === "{") {
      open.push(text.trim());
      text = "";
    } else if (char === "}") {
      const selector = open.pop() ?? "";
      const declarations = text
        .split(";")
        .map((one) => one.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim())
        .filter(Boolean);
      if (declarations.length) rules.push({ within: [...open], selector, declarations });
      text = "";
    } else if (char === ";" && text.trimStart().startsWith("@")) {
      // A statement such as `@import` or `@layer a, b;` ends here: it opens no rule.
      text = "";
    } else text += char;
  }
  return rules;
}

/** What the `:root` rules of a stylesheet that stand in no at-rule give each custom property: the names of a page. */
export const rootOf = (css: string): Map<string, string> =>
  new Map(
    rulesOf(css)
      .filter(({ within, selector }) => within.length === 0 && selector === ":root")
      .flatMap(({ declarations }) => declarations)
      .filter((one) => one.startsWith("--"))
      .map((one) => [
        one.slice(0, one.indexOf(":")).trim(),
        one.slice(one.indexOf(":") + 1).trim(),
      ]),
  );

/**
 * The selectors that answer the pointer outside `@media (hover: hover)`: after a touch, a screen with no pointer keeps
 * them answering. A site holds its published stylesheet against it.
 */
export const stuckHovers = (css: string): string[] =>
  rulesOf(css)
    .filter(
      ({ within, selector }) =>
        selector.includes(":hover") &&
        !within.some((one) => /^@media\s*\(hover:\s*hover\)$/.test(one)),
    )
    .map(({ selector }) => selector);

/**
 * The rules that could show again what a sheet hides where no script runs, each as `sheet: selector`. A rule that comes
 * later and is as precise wins, whatever at-rule the earlier one stands in: the rules of `scripting: none` end their
 * sheet, and no other rule lays out what they hide, save the plain one of the same sheet that they come after.
 */
export function shownAgain(sheets: readonly { name: string; source: string }[]): string[] {
  const read = sheets.map(({ name, source }) => ({
    name,
    rules: rulesOf(source).map((rule) => ({
      ...rule,
      parts: rule.selector.split(",").map((part) => part.trim()),
      unscripted: rule.within.some((one) => /^@media\s*\(scripting:\s*none\)$/.test(one)),
    })),
  }));
  const hidden = read.flatMap(({ name, rules }) =>
    rules
      .filter((rule) => rule.unscripted && rule.declarations.includes("display: none"))
      .flatMap(({ parts }) => parts.map((part) => ({ name, part }))),
  );
  return read.flatMap(({ name, rules }) => {
    const from = rules.findIndex((rule) => rule.unscripted);
    const after = from < 0 ? [] : rules.slice(from).filter((rule) => !rule.unscripted);
    const laidOut = rules.filter(
      (rule) =>
        !rule.unscripted &&
        rule.declarations.some((one) => one.startsWith("display:") && one !== "display: none") &&
        rule.parts.some((part) =>
          hidden.some(
            (one) => part.endsWith(one.part) && !(one.name === name && part === one.part),
          ),
        ),
    );
    return [...new Set([...after, ...laidOut])].map(({ selector }) => `${name}: ${selector}`);
  });
}
