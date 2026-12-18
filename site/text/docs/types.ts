/** The docs of the site are written as blocks, each drawn by its own renderer (site/sections/blocks.ts). A word between backticks is code. */
export type Hue = "orange" | "violet" | "yellow" | "green" | "pink";
export type Tone = "note" | "tip" | "important" | "warning";

export type Block =
  /** A short piece of text. */
  | { kind: "text"; text: string }
  /** A remark: a hue says what kind it is. */
  | { kind: "callout"; tone: Tone; text: string }
  /** Numbered steps, one after the other. */
  | { kind: "steps"; items: { title: string; text: string }[] }
  /** Cards, each with an optional cube of its hue. */
  | { kind: "cards"; items: { title: string; text: string; hue?: Hue }[] }
  /** Layers, from the one that sees most to the one that sees nothing. */
  | { kind: "layers"; items: { name: string; imports: string; text: string; hue: Hue }[] }
  /** Commands, each with what it prints. */
  | { kind: "commands"; items: { command: string; text: string; lines?: string[] }[] }
  /** A window of the terminal; with a title and a text, it sits beside them. */
  | {
      kind: "terminal";
      name: string;
      place: string;
      lines: string[];
      title?: string;
      text?: string;
    }
  /** Short facts: a term and what it says. */
  | { kind: "facts"; title?: string; text?: string; items: { term: string; text: string }[] }
  /** Small labels. */
  | { kind: "chips"; items: string[]; quiet?: string[] }
  /** What the reader opens when they want it. */
  | { kind: "details"; title: string; blocks: Block[] };

export interface Section {
  /** The anchor: `/docs/#install`. */
  id: string;
  title: string;
  /** What the contents say of it. */
  short: string;
  /** One line under the title. */
  lead: string;
  blocks: Block[];
}

export interface Doc {
  title: string;
  lead: string;
  sections: Section[];
}
