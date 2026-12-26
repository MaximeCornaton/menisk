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

/** The selectors of a list: a comma parts them where no parenthesis is open. It reads no quoted string and no escape:
    a comma or a parenthesis in one is taken for its own. */
export function selectorsOf(list: string): string[] {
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

/** A part that a sheet draws of an element (`::before`, and the four that were first written with one colon). */
const PART = /::[\w-]+(?:\([^)]*\))?|:(?:before|after|first-line|first-letter)\b/;
const HOVER = ":hover";
/** What says no more of an element than when, or which part of it: alone, it is of any element. */
const ASIDE = `(?:${HOVER}\\b|${PART.source})`;
const ALONE = new RegExp(`(?<=^|[\\s>+~])${ASIDE}+(?=$|[\\s>+~])`, "g");

/** Whether a selector is about a part of an element, and not about the element. */
export const isPart = (selector: string): boolean => PART.test(selector);

/** A selector of the elements that `selector` is about, whether the pointer is on them or not, and whichever part. */
export const elementOf = (selector: string): string =>
  selector.replace(ALONE, "*").replace(new RegExp(ASIDE, "g"), "");

/** The selector of what the pointer is on when `selector` answers it: up to the end of the last element it says
    `:hover` of. None when it does not answer the pointer. */
export function hoveredIn(selector: string): string | undefined {
  const at = selector.lastIndexOf(HOVER);
  if (at < 0) return undefined;
  const start = at + HOVER.length;
  const { length } =
    selector.slice(start).match(/^(?:\([^)]*\)|\[[^\]]*\]|[^\s>+~([])*/)?.[0] ?? "";
  return selector.slice(0, start + length);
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
        selector.includes(HOVER) &&
        !within.some((one) => /^@media\s*\(hover:\s*hover\)$/.test(one)),
    )
    .map(({ selector }) => selector);
