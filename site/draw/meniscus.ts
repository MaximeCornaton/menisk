import { draw } from "./svg.ts";

/** The shape of the page: water that climbs along both edges of what holds it. */
export function drawMeniscus(): SVGSVGElement {
  const svg = draw("svg", { viewBox: "0 0 1440 90", preserveAspectRatio: "none" });
  svg.classList.add("meniscus");
  draw("path", { d: "M0 0C30 58 130 84 330 84H1110C1310 84 1410 58 1440 0V91H0Z" }, svg);
  return svg;
}
