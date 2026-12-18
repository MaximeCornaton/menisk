/** What a browser tells a page that another is about to replace it (Chrome: `pageswap`). */
interface Swap extends Event {
  viewTransition?: { types: Set<string> } | null;
  activation?: { entry: { url: string } } | null;
}

/**
 * The glass is one element in two pages: the one of the home page and the one of the docs. The browser may morph one into
 * the other, but only when it is on the screen: from nowhere it would fly in.
 */
export function carryGlass(id: string): void {
  addEventListener("pageswap", (event) => {
    const { viewTransition, activation } = event as Swap;
    const glass = document.getElementById(id);
    if (glass) {
      const box = glass.getBoundingClientRect();
      glass.style.setProperty(
        "view-transition-name",
        box.bottom > 0 && box.top < innerHeight ? "glass" : "none",
      );
    }
    // To the docs the new page comes from the right, back to the home page from the left.
    const going = activation ? new URL(activation.entry.url).pathname.includes("/docs") : true;
    viewTransition?.types.add(going ? "forward" : "back");
  });
}
