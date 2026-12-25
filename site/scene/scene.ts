import { type Command, drawCube, MEMORY, sideOf } from "../draw/cube.ts";
import type { Part } from "../kit/arrival.ts";
import type { Pose } from "../kit/block.ts";
import { whileSeen } from "../kit/dom.ts";
import { page } from "../kit/lifetime.ts";
import { draw, ink, set } from "../kit/svg.ts";
import { CENTRE, drawGlass, FOOT, halfAt, levelOf, RIM, RIM_HALF, SHADOW_DROP } from "./glass.ts";

const ARRIVING: Command[] = ["build", "jest", "tsc", "vitest"];
/** GB of the glass that the system takes. */
export const SYSTEM = 5;
/** The glass is drawn for this many GB; another memory only changes the numbers on it. */
const DRAWN_FOR = 16;
/** Milliseconds of one step of the movement, and between two arrivals. */
const STEP = 16.7;
const BEAT = 3800;
/** Where the first commands appear, over the glass, and milliseconds until the first does. */
const ABOVE = 20;
const FIRST_FALL = 320;
/** The five bubbles of a splash: the first this far from the middle of the cube, each this much further right. */
const BUBBLE_FIRST = -18;
const BUBBLE_STEP = 9;
/** A command that leaves the glass rises this much. */
const LEAVES_BY = 70;

type Place = "ground" | "rim" | "air" | "glass" | "gone";
type Point = Required<Omit<Pose, "side">>;

interface Move {
  from: Point;
  to: Point;
  /** How high it jumps on the way. */
  jump: number;
  lasts: number;
  done: number;
  then: () => void;
}

interface Cube extends Point {
  memory: number;
  side: number;
  place: Place;
  node: SVGGElement;
  /** In the glass: on the left, 0, or on the right, 1. */
  seat: 0 | 1;
  /** Above or under where it floats, and how fast that changes. */
  bob: number;
  bobSpeed: number;
  turnSpeed: number;
  /** Flattened by a landing. */
  squash: number;
  squashSpeed: number;
  grow: number;
  move?: Move | undefined;
}

interface Bit {
  node: SVGCircleElement;
  x: number;
  y: number;
  radius: number;
  bubble: boolean;
  speedX: number;
  speedY: number;
}

const RIM_TURN = 12;
const onGround = (side: number): Point => ({ x: 380, y: FOOT + 9 - side * 0.65, turn: 0 });
const onRim = (side: number): Point => ({
  x: CENTRE + RIM_HALF - 3,
  y: RIM - side * 0.58 - 3,
  turn: RIM_TURN,
});
const seatX = (seat: 0 | 1) => CENTRE + (seat ? 42 : -43);
const seatTurn = (seat: 0 | 1) => (seat ? 7 : -8);

/** The glass of the first screen: how it comes in, and what writes its reading in the language of the page. */
export interface Scene {
  arrival: Part;
  read: (written: (memory: number) => string) => void;
}

/**
 * One command ends and leaves, the one on the rim drops in, the next climbs on the rim. It opens on an empty glass: the
 * water rises and the first two commands fall in. Shown as it ends, that opening has already happened.
 */
export function drawScene(svg: Element, memory: number): Scene {
  const shadow = draw("ellipse", { cy: FOOT + SHADOW_DROP, ry: 9, fill: ink("glass") }, svg);
  const glass = drawGlass(svg, memory / DRAWN_FOR);
  let cubes: Cube[] = [];
  let bits: Bit[] = [];
  let later: { at: number; act: () => void }[] = [];
  let arrived = 0;
  let now = 0;
  let sinceBeat = 0;
  let level = levelOf(SYSTEM);
  let levelSpeed = 0;
  let ring = 1;

  const at = (place: Place) => cubes.filter((cube) => cube.place === place);
  /** Water rises with the memory of what is in it. */
  const wanted = () => levelOf(at("glass").reduce((sum, { memory }) => sum + memory, SYSTEM));
  const after = (delay: number, act: () => void) => later.push({ at: now + delay, act });

  function arrive(place: Place, pose: (side: number) => Point, seat: 0 | 1 = 0): Cube {
    const command = ARRIVING[arrived++ % ARRIVING.length] ?? "build";
    const memory = MEMORY[command];
    const side = sideOf(memory);
    const point = pose(side);
    const node = drawCube(
      command,
      { ...point, side },
      place === "glass" ? glass.inside : glass.outside,
    );
    const still = { bob: 0, bobSpeed: 0, turnSpeed: 0, squash: 0, squashSpeed: 0, grow: 1 };
    const cube: Cube = { ...point, ...still, memory, side, place, node, seat };
    cubes.push(cube);
    return cube;
  }

  function send(cube: Cube, to: Point, jump: number, lasts: number, then: () => void): void {
    const from = { x: cube.x, y: cube.y, turn: cube.turn };
    cube.move = { from, to, jump, lasts, done: 0, then };
  }

  const land = (cube: Cube) => {
    cube.squashSpeed = 0.045;
  };

  function dive(cube: Cube): void {
    cube.seat = at("glass").some((other) => other.seat === 0) ? 1 : 0;
    fall(cube, 92, 600);
  }

  function fall(cube: Cube, jump: number, lasts: number): void {
    const to = { x: seatX(cube.seat), y: wanted() - 4, turn: seatTurn(cube.seat) };
    send(cube, to, jump, lasts, () => {
      cube.place = "glass";
      glass.inside.append(cube.node);
      cube.bobSpeed = 6.5;
      cube.turnSpeed = cube.seat ? 1.3 : -1.3;
      levelSpeed += 2.4;
      splash(cube);
    });
  }

  function splash({ x, side }: Cube): void {
    ring = 0;
    for (let i = 0; i < 7; i++) {
      const aside = (i - 3) / 3;
      bits.push({
        node: draw("circle", { fill: ink("water") }, glass.outside),
        x: x + aside * side * 0.5,
        y: level,
        radius: 3.2 + (i % 3) * 1.2,
        bubble: false,
        speedX: aside * 1.5,
        speedY: -4.2 - 2 * (1 - Math.abs(aside)) - (i % 2),
      });
    }
    for (let i = 0; i < 5; i++) {
      after(120 + i * 90, () => {
        bits.push({
          node: draw("circle", { fill: ink("shine"), opacity: 0.75 }, glass.bubbles),
          x: x + BUBBLE_FIRST + i * BUBBLE_STEP,
          y: level + side * 0.9 + (i % 2) * 14,
          radius: 2.5 + (i % 3),
          bubble: true,
          speedX: 0,
          speedY: -1.3,
        });
      });
    }
  }

  function beat(): void {
    const [ended] = at("glass");
    const [first] = at("rim");
    const [second] = at("ground");
    if (ended) {
      ended.place = "gone";
      glass.outside.append(ended.node);
      send(ended, { x: ended.x, y: ended.y - LEAVES_BY, turn: ended.turn }, 0, 460, () => {
        ended.node.remove();
        cubes = cubes.filter((cube) => cube !== ended);
      });
    }
    if (first) after(520, () => dive(first));
    if (second) {
      after(1120, () => {
        second.place = "rim";
        send(second, onRim(second.side), 72, 540, () => {
          second.turnSpeed = 1.9;
          land(second);
        });
      });
    }
    after(1560, () => {
      const cube = arrive("ground", (side) => ({ ...onGround(side), x: 520 }));
      send(cube, onGround(cube.side), 30, 560, () => land(cube));
    });
  }

  function advance(cube: Cube, move: Move): void {
    move.done = Math.min(1, move.done + STEP / move.lasts);
    const { from, to, jump, done } = move;
    const eased = done < 0.5 ? 2 * done * done : 1 - 2 * (1 - done) ** 2;
    cube.x = from.x + (to.x - from.x) * eased;
    cube.y = from.y + (to.y - from.y) * (jump ? done : eased) - jump * 4 * done * (1 - done);
    cube.turn = from.turn + (to.turn - from.turn) * eased;
    if (cube.place === "air") cube.grow = Math.min(1, done * 3);
    if (cube.place === "gone") {
      cube.grow = done < 0.3 ? 1 + done * 0.3 : Math.max(0, 1.09 * (1 - ((done - 0.3) / 0.7) ** 2));
    }
    if (done === 1) {
      cube.move = undefined;
      move.then();
    }
  }

  function settle(cube: Cube): void {
    if (cube.place === "glass") {
      cube.bobSpeed = (cube.bobSpeed - cube.bob * 0.016) * 0.95;
      cube.bob += cube.bobSpeed;
      cube.y = level - cube.side * 0.18 + cube.bob;
      cube.turnSpeed = (cube.turnSpeed + (seatTurn(cube.seat) - cube.turn) * 0.014) * 0.96;
      cube.turn += cube.turnSpeed;
    } else if (cube.place === "rim") {
      cube.turnSpeed = (cube.turnSpeed + (RIM_TURN - cube.turn) * 0.012) * 0.985;
      cube.turn += cube.turnSpeed;
    }
  }

  /** Whether the bit is still to be seen. */
  function fly(bit: Bit): boolean {
    bit.x += bit.speedX;
    bit.y += bit.speedY;
    if (bit.bubble) return bit.y >= level + 8;
    bit.speedY += 0.34;
    const back = bit.speedY > 0 && bit.y > level + 4 && Math.abs(bit.x - CENTRE) < halfAt(level);
    return !back && bit.y <= FOOT;
  }

  function step(): void {
    now += STEP;
    sinceBeat += STEP;
    if (sinceBeat > BEAT) {
      sinceBeat = 0;
      beat();
    }
    const due = later.filter((one) => one.at <= now);
    later = later.filter((one) => one.at > now);
    for (const { act } of due) act();

    levelSpeed = levelSpeed * 0.88 + (wanted() - level) * 0.014;
    level += levelSpeed;
    ring = Math.min(1, ring + STEP / 900);

    for (const cube of [...cubes]) {
      cube.squashSpeed = (cube.squashSpeed - cube.squash * 0.09) * 0.84;
      cube.squash += cube.squashSpeed;
      if (cube.move) advance(cube, cube.move);
      else settle(cube);
    }
    bits = bits.filter((bit) => {
      const seen = fly(bit);
      if (!seen) bit.node.remove();
      return seen;
    });
    if (opened()) opening.resolve();
  }

  function paint(): void {
    glass.pour(level, ring);
    const [ground] = at("ground");
    set(shadow, { cx: ground ? ground.x + 3 : 0, rx: ground ? ground.side * 0.55 : 0 });
    for (const { node, x, y, turn, side, squash, grow } of cubes) {
      const size = (side / 100) * grow;
      const down = y + squash * side * 0.5;
      set(node, {
        transform: `translate(${x.toFixed(2)} ${down.toFixed(2)}) rotate(${turn.toFixed(2)}) scale(${(size * (1 + squash)).toFixed(4)} ${(size * (1 - squash)).toFixed(4)})`,
      });
    }
    for (const { node, x, y, radius } of bits) set(node, { cx: x, cy: y, r: radius });
  }

  /** The opening is over: nothing in the air, nothing flying, no ring spreading, nothing due. */
  const opened = () =>
    !cubes.some(({ place }) => place === "air") && !bits.length && ring === 1 && !later.length;
  const opening = Promise.withResolvers<void>();

  for (const seat of [0, 1] as const) {
    const pose = () => ({ x: seatX(seat), y: ABOVE, turn: seatTurn(seat) });
    const cube = arrive("air", pose, seat);
    cube.grow = 0;
    after(FIRST_FALL + seat * 260, () => fall(cube, 40, 520));
  }
  arrive("rim", onRim);
  arrive("ground", onGround);
  level = levelOf(0);
  step();
  paint();
  whileSeen(
    svg,
    (elapsed) => {
      for (let left = elapsed; left > 0; left -= STEP) step();
      paint();
    },
    page.life,
  );
  return {
    arrival: {
      // The frames of the glass play the opening; the arrival waits for it to be over.
      play: () => opening.promise,
      end: () => {
        while (!opened()) step();
        paint();
      },
    },
    read: (written) => {
      glass.read(written);
      paint();
    },
  };
}
