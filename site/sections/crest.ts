import { drawCube, MEMORY, sideOf } from "../draw/cube.ts";
import { find } from "../kit/dom.ts";
import { CENTRE, drawGlass, levelOf, RIM } from "../scene/glass.ts";
import { SYSTEM } from "../scene/scene.ts";

/** Two commands in the water, one on the rim, still: the glass of the home page at rest. */
export function drawCrest(): void {
  const svg = find("docs-crest");
  const glass = drawGlass(svg, 1);
  const inside = [
    ["tsc", -43, -8],
    ["build", 42, 7],
  ] as const;
  const level = levelOf(inside.reduce((sum, [command]) => sum + MEMORY[command], SYSTEM));
  // No reading and no ring: the glass is a drawing here, not a meter.
  glass.pour(level, 1);
  for (const [command, at, turn] of inside)
    drawCube(
      command,
      { x: CENTRE + at, y: level - 4, side: sideOf(MEMORY[command]), turn },
      glass.inside,
    );
  const rim = sideOf(MEMORY.jest);
  drawCube("jest", { x: CENTRE + 6, y: RIM - rim * 0.58 - 3, side: rim, turn: 6 }, glass.outside);
}
