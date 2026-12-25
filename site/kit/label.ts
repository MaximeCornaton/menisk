import { writeText } from "./dom.ts";
import { draw } from "./svg.ts";

/**
 * The texts of a drawing that stand on the line they are written at, however big their letters: base.css drops their
 * baseline by a third of their letters (`--label-drop`), so code gives the line and never an offset of its own. Every
 * such text is drawn by a `drawLabel` of `labeller`, which gives it this class.
 */
export const LABEL_CLASS = "label";

/** What a label may carry to place and colour it: its line and its anchor, never an offset of its own. */
export const LABEL_ATTRIBUTES = ["x", "y", "text-anchor", "fill", "opacity"] as const;

/**
 * The custom properties of a label: the facts base.css fits a block's label from, written by `drawLabel` alone. The
 * length of the word (`--letters`) and the side of the face that carries it (`--face`, in the units of the drawing).
 */
export const LETTERS = "--letters";
export const FACE = "--face";

/** All that a caller may give a label: the closed list of its attributes, and the two facts of its fit. */
export type LabelAttributes = Partial<
  Record<(typeof LABEL_ATTRIBUTES)[number], string | number>
> & {
  letters?: number;
  face?: number;
};

/**
 * A factory: the `drawLabel` of a closed list of voices, each a class that gives its letters their size. It draws a
 * centred label: at `x` and `y` (the line it stands on), and no other position.
 */
export const labeller =
  <Voice extends string>() =>
  (parent: Element, voice: Voice, attributes: LabelAttributes, words = "") => {
    const { letters, face, ...placed } = attributes;
    const facts = [
      ...(letters === undefined ? [] : [`${LETTERS}: ${letters}`]),
      ...(face === undefined ? [] : [`${FACE}: ${face}`]),
    ];
    const style = facts.length > 0 ? { style: facts.join("; ") } : {};
    const text = draw("text", { ...placed, ...style, class: `${LABEL_CLASS} ${voice}` }, parent);
    writeText(text, words);
    return text;
  };
