import { SHORTEST_PAUSE } from "../../src/domain/memory-watch.ts";
import { PASS_LIFE } from "../../src/domain/pass-life.ts";
import { MENISK } from "../../src/domain/project.ts";
import { POLL } from "../../src/domain/queue.ts";
import { queuedCaller } from "../../src/domain/queued-form.ts";
import { SECOND } from "../../src/domain/units.ts";
import { HOOK_MS } from "../measured.ts";
import { DEMO_COST_GB } from "../repository.ts";
import type { Marks } from "./marks.ts";
import { capitalised, countIn, daysIn } from "./numbers.ts";

const count = countIn("en");
const days = daysIn("en");
/** How many run or wait: none, or a count. */
const howMany = (n: number) => (n === 0 ? "none" : count(n));

export const en = {
  /** What a search result and a shared link say of the home page. The image is the card of the site, in English. */
  meta: {
    title: "Menisk: a memory-aware queue for your AI coding agents",
    description:
      "Menisk weighs the heavy commands your AI coding agents run and starts each one when there is room. Free and open source.",
    imageAlt:
      "Menisk. Heavy commands wait their turn. Three blocks: vitest is in the water, tsc and build wait above it.",
  },
  nav: { how: "How it works", memory: "Your memory", hood: "Under the hood", install: "Install" },
  /** What the menu of the header is called. */
  menu: "Sections",
  lights: { system: "Auto", day: "Light", night: "Dark" },
  /** A share in words, before what it is a share of (words.ts, FRACTIONS). */
  fractions: {
    quarter: "a quarter of",
    third: "a third of",
    half: "half",
    twoThirds: "two thirds of",
    threeQuarters: "three quarters of",
    percent: (percent: string) => `${percent} of`,
  },
  machines: {
    mac: { name: "Mac", one: "one Mac" },
    linux: { name: "machine", one: "one machine" },
    windows: { name: "PC", one: "one PC" },
    unknown: { name: "computer", one: "one computer" },
  },
  copy: "Copy",
  copied: "Copied",
  hero: {
    /** Where the amount goes, then the words that have their own colour. */
    title: (machine: string) => `Your ${machine} has #?\nYour *AI agents* have no idea.`,
    lead: <Part>({ weigh, run, wait }: Marks<Part>) => [
      "Menisk ",
      weigh("weighs"),
      " heavy commands and ",
      run("starts each one"),
      " when there is room. Otherwise, ",
      wait("it waits"),
      ".",
    ],
    on: "on",
    once: "Installed once per machine, nothing in your repositories.",
    systemNames: ["macOS", "Linux", "Windows (WSL2)"],
  },
  how: {
    title: "Menisk queues them for you.",
    lead: (machine: string, memory: string) =>
      `Four agents, ${machine} of ${memory}. The heavy commands Menisk sees go through the queue, and the queue answers the agent where it works.`,
    note: (speed: string) =>
      `Made-up commands, the real rules of Menisk, ${speed} times faster than life.`,
    done: "Done",
    agent: "Agent",
    queue: "The queue",
    nobody: "Nobody, right now.",
    path: "What happens to a command",
    steps: [
      [
        "Your agent asks",
        "Your agent calls Menisk before each command. It is one hook in its settings.",
      ],
      ["Menisk sends it", "Too big to start alone: it goes through the queue. Small ones pass."],
      ["It weighs", "It remembers the most memory each command needed on its past runs."],
      ["It makes them wait", "Big ones form one queue, and each agent gets its turn."],
      ["It lets them in", "As soon as there is room. The output comes back to the agent as usual."],
    ],
  },
  memory: {
    title: (big: string, all: string, share: string) =>
      `${capitalised(big)} commands in ${all} take ${share} the memory.`,
    lead: "So Menisk splits yours: a share for the big ones, a share for the small ones, the rest for the system. Mac or Linux, it works out the sizes itself.",
    big: "big commands",
    few: "small ones",
    part: "of the memory",
    choose: "Memory of the machine",
    run: (n: number) => `${capitalised(howMany(n))} ${n === 1 ? "runs" : "run"}`,
    wait: (n: number) => `${howMany(n)} ${n === 1 ? "waits" : "wait"}`,
    system: "system",
    small: "small",
    large: "big commands",
  },
  hood: {
    agentTool: "Your coding agent",
    title: "Under the hood.",
    lead: "Menisk plugs into your coding agent’s settings with one hook, a command it runs before each of its own. Here is one command, from your agent to its result.",
    menisk: "one program, nothing in the background",
    machine: "Your machine",
    systems: "Mac or Linux",
    system: "The system",
    steps: [
      [
        "before it runs",
        `Your agent shows every command to the hook first. It takes ${HOOK_MS.usual} to ${HOOK_MS.direct} thousandths of a second.`,
      ],
      [
        "too big: queue it",
        "A small command goes straight through. A big one comes back with what to put before it.",
      ],
      [
        `${queuedCaller(MENISK)} …`,
        "The agent sends the same command again, through Menisk this time.",
      ],
      [
        "how big? my turn?",
        `Menisk looks at what this command needed on its past runs, and at who came before. It asks again within ${count(POLL / SECOND)} seconds, sooner when its turn is near.`,
      ],
      [
        "is there room?",
        "It reads the memory, the cores and the pressure. Short of memory, big ones go one at a time.",
      ],
      ["start", "The command starts as usual. A test runner gets a few workers, not one per core."],
      [
        "how much it takes",
        `While it runs, its memory is measured up to ${count(SECOND / SHORTEST_PAUSE)} times a second.`,
      ],
      ["output and result", "The agent gets what the command printed and how it ended."],
      [
        "for next time",
        `Its heaviest moment is written down, so the next estimate is closer. With your own rules, a check that passed can even be skipped on the same files for ${days(PASS_LIFE)}.`,
      ],
    ],
  },
  install: {
    title: "Install it.",
    lead: "No account, nothing else to install.",
    /** What Menisk does not do, beside the install line: the sentences of the README (text/limits.ts). */
    limits: {
      memory:
        "It is for machines whose memory runs short. When there is enough, it makes nothing faster",
      measured: "what was measured",
      tried: (agent: string, others: string) =>
        `It has been tried in ${agent} only: the ${others} others are written from their documentation and not yet run.`,
      unseen: <Part>(code: (words: string) => Part): [string, ...(Part | string)[]] => [
        "It does not see what is behind a script of your own (",
        code("npm run ci"),
        ", a shell script): type ",
        code(queuedCaller(MENISK)),
        " before it, or write a rule, though none reaches a script given to ",
        code("sh"),
        " or ",
        code("bash"),
        ".",
      ],
    },
    onWindows: "On Windows, paste it in a WSL2 terminal.",
    facts: [
      [
        "It adds one hook",
        "to the settings of each coding agent it finds. No other setting changes.",
      ],
      ["Nothing runs in the background.", "Each command checks the queue, then leaves."],
      ["Your data stays on your machine.", "No figure, no name, no command is sent."],
    ],
    /** Around the two lines of repository.ts that show a command wait. */
    seeIt: {
      title: "See a command wait.",
      first: "While no agent is at work, type in one terminal",
      second: "then in a second one",
      outcome: `Both ask for ${count(DEMO_COST_GB)} GB, more than a laptop or a desktop computer holds, so each runs alone: the second says it is waiting, and runs when the first ends.`,
    },
    guide: "Full guide",
    remove: "To remove it:",
  },
  /** Before the name of who made the site, in the footer. */
  madeBy: "Made by",
  /** The columns of the footer: what each leads to. */
  links: {
    here: "On this page",
    home: "Home page",
    docs: "Docs",
    project: "Project",
    source: "GitHub",
    releases: "Releases",
    licence: "Licence",
    security: "Security",
    legal: "Legal and privacy",
  },
  docs: {
    contents: "On this page",
    pages: { usage: "User guide", architecture: "Architecture" },
    edit: "The plain text of this page on GitHub",
    note: "The docs of the repository, drawn for the site. The plain text stays on GitHub.",
  },
  /** The line under the brand, on the legal page. */
  legalNote: "Menisk is free and open source, under the Apache 2.0 licence.",
  lost: {
    title: "This page fell out of the glass.",
    lead: "Nothing is at this address. The rest of Menisk is where it was.",
    back: "Back to Menisk",
  },
  /** The line under the brand, on the home page: how many commands the balance was measured on. */
  footer: (commands: string) =>
    `The size of the cubes on the balance comes from ${commands} commands measured as they ran through Menisk on one Mac, and the queue runs on Menisk’s own code.`,
};
