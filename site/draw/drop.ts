import { draw, ink } from "../kit/svg.ts";

/** A drop of the water of the page, about to fall: it points to what is below. */
export function drawDrop(): SVGSVGElement {
  const svg = draw("svg", { viewBox: "-14 -22 28 38", width: 30, "aria-hidden": "true" });
  draw(
    "path",
    { d: "M0-20C5-10 12-4 12 3A12 12 0 0 1-12 3C-12-4-5-10 0-20Z", fill: ink("accent") },
    svg,
  );
  const shine = { fill: "none", stroke: ink("on-cube"), "stroke-linecap": "round", opacity: 0.6 };
  draw("path", { d: "M-7 3A7 7 0 0 0-2 9.5", "stroke-width": 2.6, ...shine }, svg);
  return svg;
}
