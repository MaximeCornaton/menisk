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

/** What a list of CSS holds, between its commas: a comma parts it where no parenthesis is open. It reads no quoted
    string and no escape: a comma or a parenthesis in one is taken for its own. */
export function commaParts(list: string): string[] {
  const parts: string[] = [];
  let part = "";
  let depth = 0;
  for (const char of list) {
    if (char === "(") depth++;
    else if (char === ")") depth--;
    if (char === "," && depth === 0) {
      parts.push(part.trim());
      part = "";
    } else part += char;
  }
  return [...parts, part.trim()];
}

/** The selectors of a list of them. */
export const selectorsOf: (list: string) => string[] = commaParts;

/** A part of an element that a sheet draws (`::before`, and the four that were first written with one colon), to the end
    of its selector: what is said after it is said of the part. */
const PART = /(?:::|:(?:before|after|first-line|first-letter)\b).*$/;
export const HOVER = ":hover";

/** Whether a selector is about a part of an element, and not about the element. */
export const isPart = (selector: string): boolean => PART.test(selector);

/** The selector of the element that `selector` is about, or about a part of. */
export const elementOf = (selector: string): string => selector.replace(PART, "") || "*";

/** Whether an element takes another look under the pointer: a scrollbar that does is the browser's. */
export const answersPointer = (selector: string): boolean => elementOf(selector).includes(HOVER);

/** What the `:root` rules of a stylesheet that stand in no at-rule give each custom property: the names of a page. */
export const rootOf = (css: string): Map<string, string> => namesOf(css, ":root");

/** The same of the rules whose list of selectors holds `one`. */
export const namesOf = (css: string, one: string): Map<string, string> =>
  new Map(
    rulesOf(css)
      .filter(({ within, selector }) => within.length === 0 && selectorsOf(selector).includes(one))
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
        selector.includes(HOVER) &&
        !within.some((one) => /^@media\s*\(hover:\s*hover\)$/.test(one)),
    )
    .map(({ selector }) => selector);

const VARIABLE = /var\(\s*(--[\w-]+)\s*\)/g;

/** What `names` give a custom property, a `var()` in it read from the same place. */
export function valueIn(names: ReadonlyMap<string, string>, name: string): string {
  const resolved = (token: string, seen: readonly string[]): string => {
    const value = names.get(token);
    if (value === undefined || seen.includes(token))
      throw new Error(`the theme gives ${token} no value`);
    return value.replace(VARIABLE, (_, inner: string) => resolved(inner, [...seen, token]));
  };
  return resolved(name, []);
}

/** The two values of `light-dark(...)`, parted at the comma that stands in no parentheses of their own; none of what
    is no such pair. */
export function pairOf(value: string): string[] {
  const inside = value.match(/^light-dark\((.*)\)$/s)?.[1] ?? "";
  return commaParts(inside).filter(Boolean);
}
