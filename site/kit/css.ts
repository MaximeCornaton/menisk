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
    } else text += char;
  }
  return rules;
}
