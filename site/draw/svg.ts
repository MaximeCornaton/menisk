const NAMESPACE = "http://www.w3.org/2000/svg";

type Tags = SVGElementTagNameMap;
export type Attributes = Record<string, string | number>;

export function draw<Tag extends keyof Tags>(
  tag: Tag,
  attributes: Attributes = {},
  parent?: Element,
): Tags[Tag] {
  const element = document.createElementNS(NAMESPACE, tag);
  set(element, attributes);
  parent?.append(element);
  return element;
}

/** Writes what changed only: a frame that draws the same thing again leaves the page as it was. */
export function set(
  element: Pick<Element, "getAttribute" | "setAttribute">,
  attributes: Attributes,
): void {
  for (const [name, value] of Object.entries(attributes)) {
    const text = String(value);
    if (element.getAttribute(name) !== text) element.setAttribute(name, text);
  }
}

/** A colour of the theme. */
export const ink = (name: string) => `var(--${name})`;
