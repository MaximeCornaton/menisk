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
import type { Text } from "./words.ts";

const count = countIn("fr");
const days = daysIn("fr");

export const fr: Text = {
  meta: {
    title: "Menisk\u00a0: la file d’attente mémoire de vos agents de code IA",
    description:
      "Menisk pèse les commandes lourdes de vos agents de code IA et lance chacune quand il y a la place. Gratuit et open source.",
    imageAlt:
      "Carte Menisk : « Heavy commands wait their turn. » Trois blocs : vitest est dans l’eau, tsc et build attendent au-dessus.",
  },
  nav: {
    how: "Comment ça marche",
    memory: "Votre mémoire",
    hood: "Sous le capot",
    install: "Installer",
  },
  menu: "Rubriques",
  lights: { system: "Auto", day: "Clair", night: "Sombre" },
  fractions: {
    quarter: "un quart",
    third: "un tiers",
    half: "la moitié",
    twoThirds: "les deux tiers",
    threeQuarters: "les trois quarts",
    percent: (percent) => percent,
  },
  machines: {
    mac: { name: "Mac", one: "un Mac" },
    linux: { name: "machine", one: "une machine" },
    windows: { name: "PC", one: "un PC" },
    unknown: { name: "ordinateur", one: "un ordinateur" },
  },
  copy: "Copier",
  copied: "Copié",
  hero: {
    title: (machine: string) => `Votre ${machine} a #\u00a0?\nVos *agents IA* n’en savent rien.`,
    lead: <Part>({ weigh, run, wait }: Marks<Part>) => [
      "Menisk ",
      weigh("pèse"),
      " les commandes lourdes et ",
      run("lance chacune"),
      " quand il y a la place. Sinon, ",
      wait("elle attend"),
      ".",
    ],
    on: "sur",
    once: "Une seule installation par machine, rien dans vos dépôts.",
    systemNames: ["macOS", "Linux", "Windows (WSL2)"],
  },
  how: {
    title: "Menisk fait la queue à leur place.",
    lead: (machine, memory) =>
      `Quatre agents, ${machine} de ${memory}. Les commandes lourdes que Menisk voit passent par la file, et la file répond à l’agent là où il travaille.`,
    note: (speed: string) =>
      `Commandes inventées, vraies règles de Menisk, ${speed} fois plus vite que la réalité.`,
    done: "Fini",
    agent: "Agent",
    queue: "La file",
    nobody: "Personne pour l’instant.",
    path: "Le trajet d’une commande",
    steps: [
      [
        "L’agent demande",
        "Votre agent appelle Menisk avant chaque commande. C’est un crochet dans ses réglages.",
      ],
      [
        "Menisk l’oriente",
        "Trop grosse pour partir seule, elle passe par la file. Les petites passent.",
      ],
      [
        "Il pèse",
        "Il retient le maximum de mémoire que chaque commande a pris les fois précédentes.",
      ],
      ["Il fait attendre", "Les grosses forment une file, et chaque agent a son tour."],
      [
        "Il laisse entrer",
        "Dès qu’il y a la place. Le résultat revient à l’agent, comme d’habitude.",
      ],
    ],
  },
  memory: {
    title: (big, all, share) =>
      `${capitalised(big)} commandes sur ${all} prennent ${share} de la mémoire.`,
    lead: "Alors Menisk partage la vôtre\u00a0: une part pour les grosses, une part pour les petites, le reste pour le système. Mac ou Linux, il calcule les tailles tout seul.",
    big: "grosses commandes",
    few: "petites",
    part: "de la mémoire",
    choose: "Mémoire de la machine",
    // None is "aucune", and its verb is negated: "aucune ne tourne".
    run: (n) =>
      n === 0 ? "Aucune ne tourne" : `${capitalised(count(n))} ${n === 1 ? "tourne" : "tournent"}`,
    wait: (n) => (n === 0 ? "aucune n’attend" : `${count(n)} ${n === 1 ? "attend" : "attendent"}`),
    system: "système",
    small: "petites",
    large: "grosses commandes",
  },
  hood: {
    agentTool: "Votre agent",
    title: "Sous le capot.",
    lead: "Menisk se branche sur les réglages de votre agent par un crochet, une commande qu’il lance avant chacune des siennes. Voici une commande, de votre agent jusqu’à son résultat.",
    menisk: "un programme, rien en arrière-plan",
    machine: "Votre machine",
    systems: "Mac ou Linux",
    system: "Le système",
    steps: [
      [
        "avant de partir",
        `Votre agent montre d’abord chaque commande au crochet. Ça prend ${HOOK_MS.usual} à ${HOOK_MS.direct} millièmes de seconde.`,
      ],
      [
        "trop grosse\u00a0: la file",
        "Une petite commande passe tout droit. Une grosse revient avec ce qu’il faut mettre devant.",
      ],
      [
        `${queuedCaller(MENISK)} …`,
        "L’agent renvoie la même commande, en passant par Menisk cette fois.",
      ],
      [
        "quel poids\u00a0? mon tour\u00a0?",
        `Menisk regarde ce qu’elle a pris les fois précédentes, et qui est arrivé avant. Il redemande en ${count(POLL / SECOND)} secondes au plus, plus tôt quand son tour approche.`,
      ],
      [
        "y a-t-il la place\u00a0?",
        "Il lit la mémoire, les cœurs et la pression. Si la mémoire manque, les grosses passent une par une.",
      ],
      [
        "départ",
        "La commande démarre comme d’habitude. Un lanceur de tests reçoit quelques workers, pas un par cœur.",
      ],
      [
        "ce qu’elle prend",
        `Pendant qu’elle tourne, sa mémoire est mesurée jusqu’à ${count(SECOND / SHORTEST_PAUSE)} fois par seconde.`,
      ],
      ["sortie et résultat", "L’agent reçoit ce que la commande a affiché et comment elle a fini."],
      [
        "pour la prochaine",
        `Son moment le plus lourd est noté, donc la prochaine estimation sera plus juste. Avec vos propres règles, un contrôle réussi peut même être sauté sur les mêmes fichiers pendant ${days(PASS_LIFE)}.`,
      ],
    ],
  },
  install: {
    title: "Installez-le.",
    lead: "Pas de compte, rien d’autre à installer.",
    limits: {
      memory:
        "Il est fait pour les machines qui manquent de mémoire. Quand il y en a assez, il n’accélère rien",
      measured: "ce qui a été mesuré",
      tried: (agent, others) =>
        `Il n’a été essayé que dans ${agent}\u00a0: les ${others} autres sont écrits d’après leur documentation et pas encore lancés.`,
      unseen: <Part>(code: (words: string) => Part): [string, ...(Part | string)[]] => [
        "Il ne voit pas ce qu’il y a derrière un script à vous (",
        code("npm run ci"),
        ", un script shell)\u00a0: tapez ",
        code(queuedCaller(MENISK)),
        " devant, ou écrivez une règle, mais aucune n’atteint un script donné à ",
        code("sh"),
        " ou ",
        code("bash"),
        ".",
      ],
    },
    onWindows: "Sur Windows, collez-la dans un terminal WSL2.",
    facts: [
      [
        "Il ajoute un crochet",
        "aux réglages de chaque agent qu’il trouve. Aucun autre réglage ne change.",
      ],
      ["Rien ne tourne en arrière-plan.", "Chaque commande regarde la file, puis s’en va."],
      ["Vos données restent chez vous.", "Aucun chiffre, aucun nom, aucune commande n’est envoyé."],
    ],
    seeIt: {
      title: "Voyez une commande attendre.",
      first: "Quand aucun agent ne travaille, tapez dans un terminal",
      second: "puis dans un second",
      outcome: `Les deux demandent ${count(DEMO_COST_GB)} Go, plus que n’en a un ordinateur portable ou de bureau, et chacune tourne donc seule\u00a0: la seconde dit qu’elle attend, et s’exécute quand la première finit.`,
    },
    guide: "Guide complet",
    remove: "Pour l’enlever\u00a0:",
  },
  /** Before the name of who made the site, in the footer. */
  madeBy: "Fait par",
  /** The columns of the footer: what each leads to. */
  links: {
    here: "Sur cette page",
    home: "Page d’accueil",
    docs: "Documentation",
    project: "Projet",
    source: "GitHub",
    releases: "Versions",
    licence: "Licence",
    security: "Sécurité",
    legal: "Mentions légales",
  },
  docs: {
    contents: "Sur cette page",
    pages: { usage: "Guide d’utilisation", architecture: "Architecture" },
    edit: "Le texte brut de cette page sur GitHub",
    note: "Les docs du dépôt, mises en page pour le site. Le texte brut reste sur GitHub.",
  },
  legalNote: "Menisk est libre et gratuit, sous licence Apache 2.0.",
  lost: {
    title: "Cette page est tombée du verre.",
    lead: "Il n’y a rien à cette adresse. Le reste de Menisk est toujours là.",
    back: "Retour à Menisk",
  },
  footer: (commands) =>
    `La taille des cubes de la balance vient de ${commands} commandes mesurées, lancées par Menisk sur un Mac, et la file tourne avec le vrai code de Menisk.`,
};
