import type { Command } from "../draw/cube.ts";

const count = (n: number) => ["None", "One", "Two", "Three", "Four", "Five", "Six"][n] ?? String(n);

export const en = {
  title: "Menisk",
  nav: { how: "How it works", example: "Example", mac: "Your Mac", install: "Install" },
  copy: "Copy",
  copied: "Copied",
  hero: {
    title: (memory: string) => `Your Mac has ${memory}.\nYour agents don’t know that.`,
    lead: "Menisk weighs every command and starts it when there is room. Otherwise, it waits.",
    where: "For Claude Code, on macOS and Linux.",
  },
  how: {
    title: "Menisk queues them for you.",
    lead: "Four agents, one Mac of 16 GB. Each command goes through the queue, and the queue answers the agent where it works.",
    note: "Made-up commands, the real rules of Menisk, eight times faster than life.",
    done: "Done",
    agent: "Agent",
    queue: "The queue",
    nobody: "Nobody, right now.",
    path: "What happens to a command",
    steps: [
      [
        "Your agent asks",
        "Claude Code calls Menisk before each command. It is one line in its settings.",
      ],
      ["Menisk sends it", "Too big to start alone: it goes through the queue. Small ones pass."],
      ["It weighs", "It remembers the most memory each command needed lately."],
      ["It makes them wait", "Big ones form one queue, and each agent gets its turn."],
      ["It lets them in", "As soon as there is room. The output comes back to the agent as usual."],
    ],
  },
  example: {
    title: "Five commands in a hundred take half the memory.",
    lead: "Here are a hundred commands run by coding agents. The area of a cube is the memory it takes. Menisk queues the big ones. The small ones go by, almost without waiting.",
    big: "big commands",
    small: "small ones",
    part: "of the memory",
    system: "system",
    limit: (memory: string) => `all the memory: ${memory}`,
    together: "And if the five start together?",
    atOnce: "All at once",
    tooMuch: (memory: string) =>
      `${memory} too many: the Mac writes to its disk, and everything slows down.`,
    inTurn: "With Menisk",
    fits: (turns: number) => `${turns} turns, and memory to spare in each.`,
  },
  mac: {
    title: "It fits your Mac. Nothing to set.",
    lead: "One square is one gigabyte. Menisk reads the memory and the cores, and works out the rest.",
    choose: "Memory of the Mac",
    run: (n: number) => (n === 1 ? "One runs" : `${count(n)} run`),
    wait: (n: number) => (n === 1 ? "One waits" : `${count(n)} wait`),
    noMemory: (next: Command) => `No memory left for ${next}.`,
    noCore: (cores: number) => `There is memory left, but ${cores} cores have enough to do.`,
    system: "kept for the system",
    small: "for small commands",
    large: (jobs: number) => `for big ones, ${jobs} at a time`,
  },
  install: {
    title: "Install it.",
    lead: "No account, and nothing else to install first. This is what it prints.",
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
