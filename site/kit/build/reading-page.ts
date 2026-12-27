// A page of text, made from the shell of a site: what is read stands in the HTML, with no script to wait for. The shell
// gives the boxes, this fills them.
import { escaped } from "../html.ts";
import { leadOut, linksLed } from "./links.ts";
import { idsIn } from "./markdown.ts";
import type { TextPage } from "./text-pages.ts";

/** A link of the switch at the top of a page, between those that lead to each other. */
export interface SwitchLink {
  name: string;
  href: string;
  current: boolean;
}

export interface Around {
  /** None on a page that stands alone. */
  links: readonly SwitchLink[];
  /** What the switch and the rail are called. */
  switchName: string;
  railName: string;
  /** What leads to the file the page is made of, under its text. */
  edit?: { name: string; href: string };
}

const switchOf = (links: readonly SwitchLink[]) =>
  links
    .map(({ name, href, current }) => {
      const here = current ? ' aria-current="page"' : "";
      return `<a href="${escaped(href)}"${here}>${escaped(name)}</a>`;
    })
    .join("");

const editOf = ({ name, href }: NonNullable<Around["edit"]>) =>
  linksLed(`<a id="docs-edit" href="${escaped(href)}">${escaped(name)}</a>`, (a) =>
    leadOut(a, href),
  );

export function readingPage(
  shell: string,
  { opening, parts }: TextPage,
  { links, switchName, railName, edit }: Around,
): string {
  const boxes: Record<string, { inside: string; name?: string }> = {
    "docs-switch": { inside: switchOf(links), name: switchName },
    "docs-opening": { inside: opening },
    "docs-rail": {
      inside: parts.map(({ id, title }) => `<a href="#${id}">${title}</a>`).join(""),
      name: railName,
    },
    "docs-text": {
      inside: [
        ...parts.map(({ id, html }) => `<section class="part prose" id="${id}">${html}</section>`),
        ...(edit ? [editOf(edit)] : []),
      ].join(""),
    },
  };
  const filled = new Set<string>();
  const page = new HTMLRewriter();
  for (const [id, { inside, name }] of Object.entries(boxes))
    page.on(`#${id}`, {
      element(box) {
        filled.add(id);
        box.setInnerContent(inside, { html: true });
        if (name !== undefined) box.setAttribute("aria-label", name);
      },
    });
  const html = page.transform(shell);
  const missing = Object.keys(boxes).filter((id) => !filled.has(id));
  if (missing.length > 0) throw new Error(`the shell has no ${missing.join(", ")}`);
  const ids = idsIn(html);
  const twice = ids.find((id, at) => ids.indexOf(id) !== at);
  if (twice) throw new Error(`the page has two elements named ${twice}`);
  return html;
}
