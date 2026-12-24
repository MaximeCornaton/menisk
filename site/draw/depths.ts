import { poseOf } from "../kit/block.ts";
import { whileSeen } from "../kit/dom.ts";
import { onEnd } from "../kit/lifetime.ts";
import { draw, ink, set } from "../kit/svg.ts";
import { type Command, drawCube } from "./cube.ts";

const BUBBLES = 22;
/** What sinks slowly beside the text: where, as a part of the width and of the height. */
const SINKING: [command: Command, x: number, y: number, side: number][] = [
  ["vitest", 0.07, 0.34, 84],
  ["eslint", 0.14, 0.72, 54],
  ["jest", 0.92, 0.26, 66],
  ["build", 0.9, 0.66, 100],
];
/** Beside the text there is no room for them. */
const WIDE = 1250;

/** The life of the water of a box, behind what the box holds, as long as `life` lasts. */
export function drawDepths(box: HTMLElement, life: AbortSignal): void {
  const svg = draw("svg", { "aria-hidden": "true" });
  svg.classList.add("depths");
  const cubes = SINKING.map(([command, x, y, side], index) => {
    return { node: drawCube(command, { x: 0, y: 0, side }, svg), x, y, side, index };
  });
  const line = { fill: "none", stroke: ink("sky"), "stroke-width": 1.5 };
  const bubbles = Array.from({ length: BUBBLES }, (_, index) => {
    const radius = 2 + ((index * 7) % 5) * 1.6;
    return { node: draw("circle", { r: radius, ...line }, svg), radius, index };
  });
  box.prepend(svg);

  let time = 0;
  let width = 0;
  let height = 0;
  const paint = () => {
    for (const { node, radius, index } of bubbles) {
      // Larger ones rise faster, and each one has its own column.
      const rise = (time * (0.022 + radius * 0.006) + index * 197) % (height + 40);
      const x = ((index * 0.381966) % 1) * width + Math.sin(time / 900 + index) * 8;
      set(node, {
        cx: x,
        cy: height + 20 - rise,
        opacity: 0.55 * Math.min(1, (height - rise) / 160),
      });
    }
    for (const { node, x, y, side, index } of cubes) {
      const sway = time / 2600 + index * 1.7;
      const pose = { x: x * width, y: y * height + Math.sin(sway) * 14, side };
      const transform = poseOf({ ...pose, turn: Math.sin(sway * 0.8) * 12 });
      set(node, { transform, opacity: width < WIDE ? 0 : 1 });
    }
  };
  // The page is read when the box changes size, never when it is drawn.
  const sized = new ResizeObserver(() => {
    ({ clientWidth: width, clientHeight: height } = box);
    paint();
  });
  sized.observe(box);
  onEnd(life, () => sized.disconnect());
  whileSeen(
    svg,
    (elapsed) => {
      time += elapsed;
      paint();
    },
    life,
  );
}
