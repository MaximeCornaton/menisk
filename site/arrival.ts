import { lessMotion } from "./motion.ts";

/** Sections that came in once stay in, even when the language changes and they are drawn again. */
const arrived = new Set<string>();

/** A section comes in as it enters the screen, once: its blocks, then the steps of its lists, rise one after the other. */
export function comeIn(section: HTMLElement): void {
  if (lessMotion().matches || arrived.has(section.id)) return;
  const blocks = [
    ...section.querySelectorAll<HTMLElement>(":scope > .page > :not(ol), :scope > .page > ol > li"),
  ];
  blocks.forEach((block, index) => {
    block.classList.add("coming");
    block.style.setProperty("--i", String(index));
  });
  const watch = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      arrived.add(section.id);
      for (const block of blocks) {
        block.classList.add("in");
        // Once in, a block keeps nothing of its coming: its own transitions are its own again.
        block.addEventListener("transitionend", function settled(event) {
          if (event.target !== block || event.propertyName !== "translate") return;
          block.classList.remove("coming", "in");
          block.removeEventListener("transitionend", settled);
        });
      }
      watch.disconnect();
    },
    { threshold: 0.12 },
  );
  watch.observe(section);
}
