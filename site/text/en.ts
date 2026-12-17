import type { Command } from "../draw/cube.ts";

const count = (n: number) => ["None", "One", "Two", "Three", "Four", "Five", "Six"][n] ?? String(n);

export const en = {
  title: "Menisk",
  nav: { how: "How it works", example: "Example", mac: "Your Mac", install: "Install" },
  otherLanguage: "Lire en français",
  copy: "Copy",
  copied: "Copied",
  hero: {
    title: "Your Mac has 16 GB.\nYour agents don’t know that.",
    lead: "Menisk weighs every command and starts it when there is room. Otherwise, it waits.",
  },
  how: {
    title: "Menisk queues them for you.",
    steps: [
      ["It weighs", "It remembers the most memory each command needed lately."],
      ["It makes them wait", "Big ones go in when there is room. Small ones have their own queue."],
      ["It slows down", "When the Mac is full, whatever the reason, big ones go one at a time."],
    ],
  },
  example: {
    title: "Five commands in a hundred take half the memory.",
    lead: "Here are a hundred commands run by coding agents. The area of a cube is the memory it takes. Menisk queues the big ones. The small ones go by, almost without waiting.",
    crowd: "A hundred cubes sorted by weight: 5 large ones, 11 medium ones, 84 tiny ones.",
    big: "of the memory, for 5 commands",
    small: "for the other 95",
  },
  mac: {
    title: "It fits your Mac. Nothing to set.",
    lead: "One square is one gigabyte. Menisk reads the memory and the cores, and works out the rest.",
    choose: "Memory of the Mac",
    start: (n: number) => (n === 1 ? "One starts" : `${count(n)} start together`),
    wait: (n: number) => (n === 1 ? "One waits" : `${count(n)} wait`),
    noMemory: (next: Command) => `No memory left for ${next}.`,
    noCore: (cores: number) => `There is memory left, but ${cores} cores have enough to do.`,
    system: "always left to the system",
    small: "for small commands, or the system when there are none",
    large: (jobs: number, threads: number) =>
      `for big ones: ${jobs} at a time, ${threads} threads each`,
  },
  install: {
    title: "Install it.",
    lead: "macOS and Linux. No account, nothing else to install first.",
    facts: [
      ["It adds one line", "to your Claude Code settings. Nothing else is touched."],
      ["Nothing runs in the background.", "Each command checks the queue, then leaves."],
      ["Nothing leaves your machine.", "No figure, no name, no command."],
    ],
    remove: "To remove it:",
  },
  footer:
    "The hundred cubes follow 4,042 real commands measured on one Mac. The squares are worked out by Menisk’s own code.",
};
