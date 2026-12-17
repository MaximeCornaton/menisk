import type { Text } from "./words.ts";

const count = (n: number) =>
  ["Aucune", "Une", "Deux", "Trois", "Quatre", "Cinq", "Six"][n] ?? String(n);

export const fr: Text = {
  title: "Menisk",
  nav: {
    how: "Comment ça marche",
    example: "Exemple",
    mac: "Votre Mac",
    install: "Installer",
  },
  copy: "Copier",
  copied: "Copié",
  hero: {
    title: (memory) => `Votre Mac a ${memory}.\nVos agents ne le savent pas.`,
    lead: "Menisk pèse chaque commande et la lance quand il y a la place. Sinon, elle attend.",
    where: "Pour Claude Code, sur macOS et Linux.",
  },
  how: {
    title: "Menisk fait la queue à leur place.",
    lead: "Quatre agents, un Mac de 16\u00a0Go. Chaque commande passe par la file, et la file répond à l’agent là où il travaille.",
    note: "Commandes inventées, vraies règles de Menisk, huit fois plus vite que la réalité.",
    done: "Fini",
    agent: "Agent",
    queue: "La file",
    nobody: "Personne pour l’instant.",
    path: "Le trajet d’une commande",
    steps: [
      [
        "L’agent demande",
        "Claude Code appelle Menisk avant chaque commande. C’est une ligne dans ses réglages.",
      ],
      [
        "Menisk l’oriente",
        "Trop grosse pour partir seule, elle passe par la file. Les petites passent.",
      ],
      ["Il pèse", "Il retient le maximum de mémoire que chaque commande a pris récemment."],
      ["Il fait attendre", "Les grosses forment une file, et chaque agent a son tour."],
      [
        "Il laisse entrer",
        "Dès qu’il y a la place. Le résultat revient à l’agent, comme d’habitude.",
      ],
    ],
  },
  example: {
    title: "Cinq commandes sur cent prennent la moitié de la mémoire.",
    lead: "Voici cent commandes lancées par des agents. La surface d’un cube est la mémoire qu’elle prend. Menisk met les grosses dans une file. Les petites passent, presque sans attendre.",
    big: "grosses commandes",
    small: "petites",
    part: "de la mémoire",
    system: "système",
    limit: (memory) => `toute la mémoire\u00a0: ${memory}`,
    together: "Et si les cinq partent ensemble\u00a0?",
    atOnce: "Toutes à la fois",
    tooMuch: (memory) => `${memory} de trop\u00a0: le Mac écrit sur son disque, et tout ralentit.`,
    inTurn: "Avec Menisk",
    fits: (turns) => `${turns} tours, et de la mémoire libre à chacun.`,
  },
  mac: {
    title: "Il s’adapte à votre Mac, sans réglage.",
    lead: "Un carré vaut un gigaoctet. Menisk lit la mémoire et les cœurs, et calcule le reste.",
    choose: "Mémoire du Mac",
    run: (n) => (n === 1 ? "Une tourne" : `${count(n)} tournent`),
    wait: (n) => (n === 1 ? "Une attend" : `${count(n)} attendent`),
    noMemory: (next) => `Plus assez de mémoire pour ${next}.`,
    noCore: (cores) => `Il reste de la mémoire, mais les ${cores} cœurs ont assez à faire.`,
    system: "gardés pour le système",
    small: "pour les petites commandes",
    large: (jobs) => `pour les grosses, ${jobs} à la fois`,
  },
  install: {
    title: "Installez-le.",
    lead: "Pas de compte, rien d’autre à installer avant. Voici ce qu’il affiche.",
    facts: [
      ["Il ajoute une ligne", "à vos réglages Claude Code. Rien d’autre n’est touché."],
      ["Rien ne tourne en arrière-plan.", "Chaque commande regarde la file, puis s’en va."],
      ["Rien ne sort de votre machine.", "Ni chiffre, ni nom, ni commande."],
    ],
    remove: "Pour l’enlever\u00a0:",
  },
  footer:
    "Les cent cubes suivent 4\u00a0042 vraies commandes mesurées sur un Mac. Les carrés sont calculés par le code de Menisk lui-même.",
};
