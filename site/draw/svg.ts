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

export function set(element: Element, attributes: Attributes): void {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
}

/** A colour of the theme. */
export const ink = (name: string) => `var(--${name})`;
