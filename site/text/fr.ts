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
  otherLanguage: "Read in English",
  copy: "Copier",
  copied: "Copié",
  hero: {
    title: "Votre Mac a 16\u00a0Go.\nVos agents ne le savent pas.",
    lead: "Menisk pèse chaque commande et la lance quand il y a la place. Sinon, elle attend.",
    where: "Pour Claude Code, sur macOS et Linux.",
  },
  how: {
    title: "Menisk fait la queue à leur place.",
    lead: "Quatre agents, un Mac de 16\u00a0Go. Chaque commande passe par la file, et la file répond à l’agent là où il travaille.",
    note: "Commandes inventées, vraies règles de Menisk, huit fois plus vite que la réalité.",
    done: "Fini",
    steps: [
      ["Il pèse", "Il retient le maximum de mémoire que chaque commande a pris récemment."],
      ["Il fait attendre", "Les grosses forment une file. Les petites ont la leur."],
      ["Il laisse entrer", "Dès qu’il y a la place. Quand macOS manque de mémoire, une par une."],
    ],
  },
  example: {
    title: "Cinq commandes sur cent prennent la moitié de la mémoire.",
    lead: "Voici cent commandes lancées par des agents. La surface d’un cube est la mémoire qu’elle prend. Menisk met les grosses dans une file. Les petites passent, presque sans attendre.",
    crowd: "Cent cubes rangés par poids\u00a0: 5 gros, 11 moyens, 84 minuscules.",
    big: "de la mémoire, pour 5 commandes",
    small: "pour les 95 autres",
  },
  mac: {
    title: "Il s’adapte à votre Mac, sans réglage.",
    lead: "Un carré vaut un gigaoctet. Menisk lit la mémoire et les cœurs, et calcule le reste.",
    choose: "Mémoire du Mac",
    start: (n) => (n === 1 ? "Une commande part" : `${count(n)} partent ensemble`),
    wait: (n) => (n === 1 ? "Une attend" : `${count(n)} attendent`),
    noMemory: (next) => `Plus assez de mémoire pour ${next}.`,
    noCore: (cores) => `Il reste de la mémoire, mais les ${cores} cœurs ont assez à faire.`,
    system: "toujours laissés au système",
    small: "pour les petites commandes, ou le système s’il n’y en a pas",
    large: (jobs, threads) => `pour les grosses\u00a0: ${jobs} à la fois, ${threads} fils chacune`,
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
