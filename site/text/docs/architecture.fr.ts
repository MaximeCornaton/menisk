import { PASSES_TO_TRUST, REMEMBERED_RUNS } from "../../../src/domain/estimate.ts";
import { LIGHT, SMALL_AT_MOST } from "../../../src/domain/machine.ts";
import { POLL, POLL_PER_PLACE } from "../../../src/domain/queue.ts";
import { wordsIn } from "../words.ts";
import type { Doc } from "./types.ts";

const { duration, gigabytes } = wordsIn("fr");

export const architecture: Doc = {
  title: "Architecture",
  lead: "Menisk met en file les commandes lourdes des agents de code selon la mémoire que chacune devrait demander, et montre où partent vos jetons.",
  sections: [
    {
      id: "layers",
      title: "Quatre couches.",
      short: "Couches",
      lead: "Une couche n’importe que ce qui est en dessous d’elle.",
      blocks: [
        {
          kind: "layers",
          items: [
            {
              hue: "violet",
              name: "src/cli",
              imports: "toutes",
              text: "Des arguments en entrée, du texte en sortie.",
            },
            {
              hue: "orange",
              name: "src/app",
              imports: "domain, adapters",
              text: "Un fichier par cas d’usage.",
            },
            {
              hue: "yellow",
              name: "src/adapters",
              imports: "domain",
              text: "Le monde extérieur, un fichier chacun : transcriptions, SQLite, processus, la machine, git, le fichier de règles.",
            },
            {
              hue: "green",
              name: "src/domain",
              imports: "aucune",
              text: "Les règles : prix, usage, ordre de la file, qui peut démarrer. Des fonctions pures, sans fichier ni horloge.",
            },
          ],
        },
        {
          kind: "callout",
          tone: "important",
          text: "`tests/architecture.test.ts` impose ce tableau, que seul `adapters/system.ts` touche à `macos/` et `linux/`.",
        },
        {
          kind: "text",
          text: "Rien dans le dépôt ne nomme une entreprise, un dépôt ou une personne : ce sont des faits de ceux qui l’utilisent, gardés dans leurs propres règles.",
        },
      ],
    },
    {
      id: "path",
      title: "Le chemin d’une commande.",
      short: "Une commande",
      lead: "Six étapes, de votre agent à la fin de la commande.",
      blocks: [
        {
          kind: "steps",
          items: [
            {
              title: "Votre agent demande",
              text: "Avant chaque commande du shell, il appelle le crochet.",
            },
            {
              title: "Le crochet regarde",
              text: "Les petites commandes passent tout de suite. Une lourde est refusée, avec `menisk run --` à mettre devant.",
            },
            {
              title: "La file décide",
              text: "La commande attend son tour : les grosses forment une seule file, et chaque agent y a son tour.",
            },
            {
              title: "Elle s’exécute",
              text: "Elle démarre dès qu’il y a de la place. Entrée, sortie et code de sortie passent comme d’habitude.",
            },
            {
              title: "Menisk mesure",
              text: "Pendant qu’elle tourne, sa mémoire est lue tout de suite, puis toutes les 250 ms.",
            },
            {
              title: "Elle se termine",
              text: "L’agent reçoit le résultat. Le moment le plus lourd est noté, pour que la prochaine estimation soit meilleure.",
            },
          ],
        },
        {
          kind: "cards",
          items: [
            {
              hue: "violet",
              title: "Pas de démon",
              text: `Chaque \`menisk run\` décide seul sur \`~/.menisk/queue.db\`, avec une seule fonction pure : \`decide\` dans \`src/domain/decide.ts\`, qui appelle \`serve(waiting, running, machine).starting\` de \`src/domain/queue.ts\`. Elle nomme tous les travaux qui peuvent démarrer maintenant, et chaque processus démarre le sien. Un processus qui attend redemande : dans la file, après ${duration(POLL_PER_PLACE)} fois sa place dans sa voie et ${duration(POLL)} au plus ; sans place, après ${duration(POLL)}. Chaque fois, il regarde sous un verrou partagé et ne prend le verrou exclusif que s’il a quelque chose à changer, ou s’il vient d’arrêter une commande. Un fichier de file a une seule connexion par processus (\`Connections\`, une deuxième est \`AlreadyOpen\`), parce qu’une deuxième connexion qui rencontre un verrou occupé casse la première sur le SQLite système de macOS, et toute attente de la file est un acte d’une seule table, \`ACT_WAITS\`, avec son propre budget compté dans le temps passé à prendre les verrous. Le temps que chaque acte met à verrouiller le fichier de la file, ou son abandon, est compté dans \`~/.menisk/waits-1/\`, des nombres seulement, sur les 7 derniers jours où quelque chose a été compté ; le crochet et \`menisk explain\` n’en gardent rien.`,
            },
            {
              hue: "orange",
              title: "Deux voies",
              text: "Les petits et les gros travaux ne s’attendent pas. La voie d’un travail découle de la mémoire dont il a besoin, jamais d’une déclaration. Une voie démarre, dans son ordre, les travaux qui tiennent ensemble. Celui qui ne tient pas est doublé par ceux qui tiennent pendant dix minutes, puis la voie l’attend : un gros travail qui reste dans la file n’est donc pas doublé pour toujours. Un travail prioritaire n’est jamais doublé. Les dix minutes appartiennent à sa ligne de commande : un travail annulé puis remis dans la file en moins de dix minutes garde ce qui est déjà passé. Un travail annulé plus souvent que sa voie ne met à se vider peut encore ne jamais démarrer, tout comme celui dont la ligne de commande change à chaque fois.",
            },
            {
              hue: "green",
              title: "Rien à régler",
              text: "Ce qu’une machine peut porter, c’est `capacityOf` dans `src/domain/machine.ts` : une fonction pure de sa mémoire et de ses cœurs physiques. Les gros travaux utilisent cinq huitièmes de la mémoire.",
            },
            {
              hue: "yellow",
              title: "Des tours équitables",
              text: "Dans une voie, les travaux prioritaires d’abord, puis les sessions à tour de rôle, celle servie le plus anciennement en premier. Une session est un processus d’un agent de code, ou le parent de `menisk run` quand il n’y en a pas : ce qu’il lance partage ses tours.",
            },
            {
              hue: "pink",
              title: "Des estimations tirées du passé",
              text: `On attend d’un travail le plus haut pic de ses ${REMEMBERED_RUNS} dernières exécutions de la même commande, dans le même dossier du même dépôt, et de ses ${PASSES_TO_TRUST} dernières réussites complètes, même anciennes.`,
            },
            {
              hue: "violet",
              title: "La mémoire est mesurée",
              text: "Le lanceur lit la mémoire de l’arbre de processus de sa commande. Il compte ce qui a été compressé ou envoyé en swap : la taille résidente, non, et elle montrait 0,3 Go pour une vérification de types qui en demandait 4 sur une machine pleine. Sur macOS, la mémoire anonyme partagée compte une fois pour chaque processus qui la projette.",
            },
            {
              hue: "orange",
              title: "Le système a le dernier mot",
              text: "À court de mémoire, les gros travaux passent un par un. Sans mémoire du tout, un travail ne démarre que si aucun ne tourne. Une commande au-dessus de 1,75 fois la mémoire à laquelle la machine tue (la RAM, et sur Linux le `memory.max` de son conteneur, jamais un `memory.high`) pendant 1 minute, sous pression mémoire, est arrêtée comme emballée. Cela fait gagner des minutes sans empêcher le mal, et là où une limite tue, le noyau termine d’ordinaire un tel travail avant.",
            },
            {
              hue: "green",
              title: "Une place finit toujours",
              text: "À sa limite de temps, ou quand elle s’emballe, le lanceur arrête l’arbre de processus de sa commande, `TERM` puis `KILL`. Si quelque chose est encore là après le `KILL`, sa place est gardée jusqu’à sa fin, ou 30 secondes après le `KILL`.",
            },
          ],
        },
        {
          kind: "callout",
          tone: "tip",
          text: "Un Mac de 16 Go à 10 cœurs fait tourner jusqu’à cinq gros travaux dans 10 Go, à 3 fils chacun au plus, à côté de petits dans 3 Go. `menisk status` montre les limites, `tests/domain/machine.test.ts` celles de vrais Mac.",
        },
        {
          kind: "details",
          title: "Priorité, tours et estimations",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Voies",
                  text: "Les travaux d’une voie sont comptés et pesés ensemble, et celui qui demande plus que ce que sa voie peut utiliser y tourne seul.",
                },
                {
                  term: "Petits travaux",
                  text: `Ils se partagent la moitié de ce qui reste après les gros, au plus un par cœur et au moins deux à la fois, si leur poids le permet. Chacun demande au plus la moitié de cette part, jamais plus de ${gigabytes(SMALL_AT_MOST)}, jamais moins des ${gigabytes(LIGHT)} de la commande la plus légère, et jamais plus que la part elle-même.`,
                },
                {
                  term: "Priorité",
                  text: "Les travaux prioritaires passent tant qu’il en vient. Quand il reste une place pour les deux voies, le travail prioritaire la prend, puis le plus ancien.",
                },
                {
                  term: "Pas de famine",
                  text: "`tests/domain/queue.test.ts` simule une machine qui ne rattrape jamais son retard, à chaque niveau de pression : tout travail démarre après un nombre borné de tours.",
                },
                {
                  term: "Tant qu’on ne sait pas",
                  text: `Tant que moins de ${PASSES_TO_TRUST} exécutions ont réussi avec toute leur mémoire connue (les ${PASSES_TO_TRUST} dernières de ce genre sont gardées, même anciennes), elles peuvent relever ce que dit la règle, jamais l’abaisser : une exécution qui échoue tôt a peu demandé. Un travail est pesé une fois, quand il entre dans la file : ce que donne \`--cost\`, sinon ce que disent ses exécutions et sa règle. Un travail arrêté sur demande n’est pas compté.`,
                },
                {
                  term: "Les commandes du même genre",
                  text: `Une commande qu’aucune règle ne décrit apprend du même programme sur d’autres fichiers : quand ${PASSES_TO_TRUST} exécutions de ce genre ont réussi, elle demande le plus haut pic d’entre elles et des siennes. Aucune autre classe n’apprend de son genre : sa règle en est déjà le prix mesuré. Quelle que soit la classe, une commande derrière une enveloppe sans mesure à elle prend celle de la commande qui est derrière, jamais sa réussite, et jamais pour abaisser une règle qui parle de l’enveloppe.`,
                },
                {
                  term: "Ses propres commandes",
                  text: "Une commande de Menisk lui-même (`menisk status`, pas `menisk run`) a sa propre règle, petite, pour ne jamais attendre derrière du vrai travail.",
                },
              ],
            },
          ],
        },
        {
          kind: "details",
          title: "Fin, plantages et travaux dans des travaux",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "À qui est une place",
                  text: "Une place appartient au lanceur et à la commande qu’il a démarrée : chaque ligne porte le pid et l’heure de démarrage des deux, et une ligne dont les deux processus ont fini n’est pas comptée par la décision, et le premier tour d’attente ou `menisk status` qui la voit la supprime.",
                },
                {
                  term: "Après le lanceur",
                  text: "Une fois le lanceur parti, le prochain `menisk run` (chaque run balaie à son arrivée), ou `menisk status`, demande à la commande de finir quand sa limite est passée à l’horloge, et un suivant la force 10 secondes plus tard au plus tôt. Un arrêt que le lanceur avait commencé est repris par eux tout de suite.",
                },
                {
                  term: "Un travail dans un travail",
                  text: "Il utilise la place de son parent : `MENISK_RUN` dans son environnement nomme le `menisk run` qui l’a lancé, et `MENISK_JOB` la ligne de celui-ci. Tant que l’un des deux tourne encore, il démarre tout de suite, avec sa propre règle, ses refus et sa limite de temps.",
                },
                {
                  term: "Jamais perdu",
                  text: "Un travail qui attend n’est pas perdu pour une réponse manquante ou une base occupée : il redemande au tour suivant. Si sa ligne a disparu, il arrive de nouveau.",
                },
                {
                  term: "Code de sortie",
                  text: "Une fois la commande lancée, son propre code de sortie est ce que reçoit l’appelant. Une file qui ne peut pas l’enregistrer le dit sur stderr. Une commande ne se termine jamais par un nombre : elle se termine par un nom de la table de son protocole ou par le statut d’un programme qu’elle a lancé (`PassedThrough`). Le convertisseur de la table (`Exit.run`, `Exit.hook`, `Exit.guard`) fait le nombre, et `cli/end-with.ts` est le seul endroit qui le donne au système. Une erreur qui échappe à une commande se termine comme le `crashed` ou le `told` de sa propre table.",
                },
                {
                  term: "Environnement",
                  text: "Un travail reçoit l’environnement de son appelant, plus `MENISK_RUN`, `MENISK_JOB` et une limite sur les fils et les workers des lanceurs de tests et des linters.",
                },
              ],
            },
          ],
        },
        {
          kind: "details",
          title: "Historique et base partagée",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Ce qui est gardé",
                  text: "Une ligne pour chaque travail terminé (réussi, échoué, limite de temps, emballé, arrêté), et une pour chaque commande non lancée parce qu’une réussite répondait. Les lignes de plus de 7 jours sont supprimées par l’insertion suivante. `menisk history` les lit.",
                },
                {
                  term: "Jamais dans le chemin",
                  text: "L’historique s’écrit dans une transaction à part. Ce qui décide, libère une place, apprend une estimation ou garde une réussite n’en dépend jamais. `menisk hook` n’y touche jamais.",
                },
                {
                  term: "Deux programmes, un fichier",
                  text: "`queue.db` est partagé par le binaire installé et un plus récent tant que d’anciens processus vivent : un changement de schéma n’ajoute donc qu’une table, ou une colonne qui peut rester vide (null) et que l’ancien ne nomme jamais. `tests/adapters/coexistence.test.ts` fait tourner le schéma et les requêtes figés de l’ancien contre les actuels, dans les deux sens.",
                },
                {
                  term: "Ni ps, ni sysctl",
                  text: "Processus, mémoire et pression sont lus dans le système lui-même. Git est le seul sous-processus, asynchrone et hors de toute transaction. Une réponse manquante est une erreur (`NoAnswer`), jamais « rien ne tourne ».",
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "systems",
      title: "Deux systèmes, un port.",
      short: "Systèmes",
      lead: "Le programme tourne sur macOS et sur Linux (x64 et arm64). Rien d’autre ne diffère.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "orange",
              title: "macOS",
              text: "`adapters/macos` : des appels à `libproc` et `sysctl`, tels quels. L’empreinte est ce que montre le Moniteur d’activité. Il lance aussi `caffeinate -i -w <pid>` pour chaque `menisk run`, une fois, avant d’attendre son tour : le Mac ne se met pas en veille pour cause d’inactivité jusqu’à la fin du run. Le gardien s’arrête avec le run même si celui-ci est tué et ne retient que la veille d’inactivité : le capot, une batterie faible et la chaleur mettent toujours le Mac en veille. Un wrapper suspendu par Ctrl-Z garde sa retenue tant qu’il est arrêté. Un `menisk run` dans un travail place son propre gardien (environ 2 Mo) dans le conteneur de son parent, ce qui est sans effet. Linux ne retient rien : son outil n’est pas encore validé sur un vrai poste.",
            },
            {
              hue: "yellow",
              title: "Linux",
              text: "`adapters/linux` : des fichiers de `/proc` et `/sys/fs/cgroup`. `parse.ts` est pur et testé sur du texte tel que l’écrit le noyau ; `system.ts` lit les fichiers.",
            },
          ],
        },
        {
          kind: "text",
          text: "Tout ce que le programme demande au système est le port `System` de `src/domain/system.ts` : pour chaque pid son parent, son démarrage, son programme, son dossier de travail et sa mémoire ; pour la machine sa mémoire, ses cœurs physiques et sa pression mémoire ; pour un run, de garder la machine éveillée. `adapters/system.ts` est le seul endroit qui choisit.",
        },
        {
          kind: "details",
          title: "Comment Linux est lu",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Zombies",
                  text: "Un zombie a fini : l’état de `/proc/<pid>/stat` (Z, X) est lu comme aucun processus.",
                },
                {
                  term: "Un processus",
                  text: "Son pid et son démarrage, que Linux compte en ticks après le boot. L’identifiant du boot vient d’abord (`<boot_id>:<ticks>`) : le même pid et les mêmes ticks après un redémarrage ne sont pas le même processus.",
                },
                {
                  term: "Mémoire",
                  text: "`Pss` plus `SwapPss` de `smaps_rollup` : une page partagée compte une fois en tout, et la mémoire en swap compte. Quand on ne peut pas le lire, `VmRSS` plus `VmSwap` de `status` le remplace : il ne dit jamais moins.",
                },
                {
                  term: "Conteneurs",
                  text: "Le plus petit `memory.max` ou `memory.high` et le plus petit `cpu.max` du cgroup du processus et de chacun au-dessus. Le plafond que lit la garde contre l’emballement (`ceiling`) ne compte que la RAM et `memory.max`. Sans cgroup v2 ils sont inconnus : la machine le dit (`Unsupported`) plutôt que de prendre la mémoire de son hôte pour la sienne.",
                },
                {
                  term: "Pression",
                  text: "Le pire de tout ce qui est connu (`pressureOf` dans `parse.ts`) : le PSI de la machine et du cgroup, et ce qui reste de mémoire. Les seuils sont jugés, pas mesurés.",
                },
                {
                  term: "Coût",
                  text: "Une lecture de `smaps_rollup` prend de 0,4 à 1,6 ms pour un petit processus, et de 7 ms (arm64) à 30 ms (x64) pour un qui tient 2 Go, mesurées par `tests/adapters/linux-live.test.ts` sur les machines de GitHub.",
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "install",
      title: "Installation et crochets.",
      short: "Installation",
      lead: "Un fichier de réglages garde toutes ses autres valeurs et est copié avant que Menisk le change. Menisk n’a de préférence pour personne.",
      blocks: [
        {
          kind: "steps",
          items: [
            {
              title: "Il télécharge",
              text: "`install.sh` nomme le programme d’après le système (`uname`) et le télécharge avec `SHA256SUMS` depuis la dernière version.",
            },
            {
              title: "Il vérifie",
              text: "Il vérifie le sha256 et lance le programme une fois (`--version`).",
            },
            {
              title: "Il le met en place",
              text: "Un renommage dans `~/.local/bin` : un travail en cours garde le fichier d’où il est parti.",
            },
            {
              title: "Il branche",
              text: "Il lance `menisk install`, qui ajoute un crochet avant la commande du shell dans le fichier de chaque agent de code dont le dossier existe.",
            },
          ],
        },
        {
          kind: "cards",
          items: [
            {
              hue: "violet",
              title: "Un fichier par agent",
              text: "`src/adapters/agents/` contient `claude.ts`, `codex.ts`, `gemini.ts` et `copilot.ts`, chacun avec tout ce qui concerne son agent. Un nouvel agent, c’est un fichier là et une ligne dans `index.ts`. Aucun fichier hors de ce dossier ne nomme un agent.",
            },
            {
              hue: "green",
              title: "La ligne ne contient aucun chemin",
              text: '`"$HOME/.local/bin/menisk" hook || exit 0`, la même pour chaque agent : un échec est un passage silencieux, exit 0 et rien sur stdout.',
            },
            {
              hue: "orange",
              title: "Seulement ce qui est à nous",
              text: "L’installation réécrit les formes que Menisk a écrites avant. Tout le reste, comme une ligne de garde à vous qui appelle aussi `menisk hook`, est à vous et n’est jamais modifié ni retiré.",
            },
            {
              hue: "yellow",
              title: "Rien de perdu",
              text: "Une écriture passe par un fichier temporaire, l’ancien fichier est écarté en un seul renommage, et ses octets sont comparés à ceux lus : une écriture tardive de votre part n’est jamais perdue.",
            },
          ],
        },
        {
          kind: "details",
          title: "La mise à jour et l’avis",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "`menisk update`",
                  text: "Il n’a pas d’installeur à lui. `adapters/release.ts` demande quelle version est la dernière (un `HEAD` sur `releases/latest`, dont la redirection nomme le tag : pas d’API, pas de jeton) et lit des fichiers de cette version, chaque redirection restant en https. `adapters/installer.ts` passe l’`install.sh` récupéré à `sh` et laisse sa sortie passer, mais seulement un script qui commence par `#!/bin/sh` et finit par la dernière ligne de l’installeur, et seulement depuis le programme que l’installeur a placé (`isPlacedProgram`). La somme de contrôle et le renommage restent dans `install.sh`, testés une fois. Un autre système ajoute son installeur dans `adapters/installer.ts` seulement.",
                },
                {
                  term: "La version",
                  text: "`https://github.com/.../releases/latest`, ou le dossier que nomme `MENISK_BASE_URL` (https ou file), avec un fichier `VERSION` là où GitHub a la redirection : cela rend les deux commandes testables hors ligne.",
                },
                {
                  term: "L’écran vivant",
                  text: "`menisk status --live` est un écran vivant, demandé et jamais deviné : l’entrée et la sortie sont des terminaux, `TERM` n’est pas `dumb` et `--json` n’est pas donné, sinon il imprime une fois et dit pourquoi sur stderr. Il lit la file sur une connexion de lecture chaque seconde (la file garde un journal de retour arrière, pas WAL, donc une lecture tient un verrou partagé quelques millisecondes), n’arrête rien et ne libère aucune place, et `q` ou Ctrl-C rend le terminal et laisse la dernière image. Si son terminal disparaît, il s’arrête. Ce qu’il montre est dessiné par une seule fonction pure de la lecture (`cli/status-threads.ts`), donc la mise en page peut changer sans toucher à la lecture de la file. `menisk status` seul, un tube, `--json` et un agent reçoivent le même texte qu’avant. Pourquoi un travail attend vient d’une seule règle de la file, lue par l’écran et par la ligne d’attente d’un agent.",
                },
                {
                  term: "L’avis",
                  text: "`menisk status` finit par une ligne quand une version plus récente existe (`app/update-notice.ts`). Quand demander est une fonction pure (`isDue`, une fois en 24 heures, `src/domain/update-check.ts`), et les versions sont comparées en semver dans `src/domain/version.ts`. L’heure et la dernière réponse sont une ligne de `update_check` dans `queue.db`, une table à elle créée par la première écriture qui en a besoin, donc un menisk plus ancien n’est pas touché. Elle est écrite dans une file qui existe : sans file, il n’y a aucune vérification (`QueueStore.hasQueue`, demandé une fois dans `newerVersion`), car une vérification qu’on ne peut pas retenir demanderait à chaque `status`, et aucune file n’est créée. Une question qui échoue compte comme posée et garde la dernière réponse. Elle attend 1,5 s et tout échec est silencieux.",
                },
                {
                  term: "Qui est prévenu",
                  text: "Une personne dans un terminal reçoit la ligne et la question. Un tube (un agent) n’a ni l’une ni l’autre, et `--json` seulement la version retenue, car un agent lirait `menisk update` comme un ordre. Le jour est réservé dans la transaction qui le trouve échu, avant la question. `MENISK_NO_UPDATE_CHECK` le coupe, lu dans `cli/update-notice.ts` seulement.",
                },
                {
                  term: "La garde",
                  text: "`tests/architecture.test.ts` vérifie qu’aucun fichier hors `adapters/release.ts` ne contient de code réseau, et que `menisk hook` et `menisk run` ne peuvent pas l’atteindre.",
                },
              ],
            },
          ],
        },
        {
          kind: "details",
          title: "La publication",
          blocks: [
            {
              kind: "text",
              text: "La version est `version` dans `package.json`, donnée par `menisk --version`. Le workflow de publication (`.github/workflows/release.yml`), sur un tag `v*`, construit chaque programme sur son propre système (macOS arm64 et Intel, Linux x64 et arm64), signe ceux de macOS ad hoc, vérifie que le tag dit la version, lance `--help`, `status` et `run -- true`, lance `install.sh` sur le fichier, et ne prépare qu’ensuite une version en brouillon avec `SHA256SUMS` et `install.sh`. Une personne la publie.",
            },
          ],
        },
      ],
    },
    {
      id: "hook",
      title: "Ce qui tourne à côté de la file.",
      short: "Le crochet",
      lead: "`menisk hook` s’exécute avant chaque commande du shell, pour les sessions et leurs sous-agents.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "violet",
              title: "Il ne fait que refuser",
              text: "Il refuse une commande directe que la file lancerait comme un gros travail. Il n’autorise jamais et ne réécrit jamais : sans réponse, l’agent décide comme s’il n’y avait pas de crochet. Les petits travaux restent libres.",
            },
            {
              hue: "green",
              title: "Dans le doute, il laisse passer",
              text: "La ligne transforme tout échec en exit 0, sans rien sur stdout. La base est ouverte en lecture et attendue 50 ms, et l’agent abandonne après 2 secondes.",
            },
            {
              hue: "orange",
              title: "Rapide",
              text: "Il s’exécute avant chaque appel Bash : le code n’est donc chargé que par la commande qui en a besoin, environ 15 ms pour la plupart des lignes, 40 ms pour une qui contient une commande directe.",
            },
            {
              hue: "yellow",
              title: "Il lit le shell",
              text: "Une ligne de shell est découpée en commandes par une seule fonction pure (`src/domain/shell-line.ts`), qui suit `cd`, les guillemets, les substitutions et les here-documents. Les enveloppes devant une commande (`nice`, `timeout`, `env`, `xargs`, `find -exec` et les autres, une seule table) ne la cachent pas ; une forme que la table ne lit pas avec certitude passe, et un mot que le shell calcule est inconnu. `exec`, `command` et `time` sont des mots du shell, lus avec leurs options avant de chercher un `cd`.",
            },
            {
              hue: "yellow",
              title: "Il masque les secrets",
              text: "Ce qui ressemble à un secret est caché avant que le stockage le voie, par une seule façade (`hideLine` dans `src/domain/redaction.ts`) et un seul lecteur qui va argument par argument, un secret finissant avec son argument ; quels noms disent un secret n’a qu’une maison, `src/domain/secret-name.ts`. Chaque valeur est remplacée par un HMAC-SHA-256 de 12 chiffres dont la clé est `~/.menisk/digest.key`, un fichier de 32 octets (mode 0600) que seul `menisk run` crée. La clé d’un job et sa ligne affichée sont faites de ce seul résultat, et sont des types marqués, les seuls que le stockage accepte ; la règle et les vérifications lisent la ligne telle qu’écrite. Une clé abîmée arrête `menisk run` avec un message, et le hook juge sans son historique une commande qui a une valeur cachée.",
            },
          ],
        },
        {
          kind: "details",
          title: "Une base qui ne peut pas répondre",
          blocks: [
            {
              kind: "text",
              text: "Un dossier en lecture seule (le bac à sable d’un agent), ou un fichier qui n’est pas une base ou qui est corrompu, lève `Unusable`, un `Unsupported` (`src/adapters/database.ts`) : le crochet laisse tout passer, et `menisk run` lance la commande à côté de la file avec une ligne qui dit pourquoi. Une base occupée n’est pas ce cas : on redemande.",
            },
            {
              kind: "text",
              text: "Une seule commande à la fois y tourne, pour qu’une file perdue par beaucoup de travaux ne les lance pas tous : elle tient un verrou sur le dossier personnel, que le système reprend avec elle. Les autres attendent et redemandent la file (`orBeside` dans `src/app/beside.ts`). Un travail dans un travail en cours démarre tout de suite, comme sur un système qu’on ne peut jamais lire. La file n’apprend rien d’une commande qui y tourne : un travail qui attendait avec une ligne la retire (`src/app/leave-queue.ts`). Elle est lancée comme toute autre, avec les limites de workers, la surveillance de la mémoire et un conteneur.",
            },
          ],
        },
      ],
    },
    {
      id: "pass",
      title: "Ce que vaut une réussite.",
      short: "Réussites",
      lead: "La même vérification sur le même contenu d’un worktree ne tourne qu’une fois : une réussite est gardée un jour.",
      blocks: [
        {
          kind: "text",
          text: "Un deuxième appelant attend le premier tant que celui-ci peut encore donner un résultat. `--fresh` lance la vérification quand même, et une vérification qui échoue reprend sa réussite. Trois conditions, toutes des listes d’autorisation :",
        },
        {
          kind: "cards",
          items: [
            {
              hue: "violet",
              title: "Sa règle dit que c’est une vérification",
              text: "`cached` dans la règle. Aucune règle générale ne le met, car la clé ne peut pas prouver qu’une vérification ne lit rien d’autre. Vos propres règles l’activent pour une vérification que vous connaissez.",
            },
            {
              hue: "orange",
              title: "La commande est directe",
              text: "`isDirect` dans `src/domain/command-line.ts` : un vérificateur ou lanceur de scripts connu, aucun shell nulle part, aucune option qui la déplace (`-C`, `--cwd`, `--dir`, `--prefix`), aucun argument qui contient une commande entière.",
            },
            {
              hue: "green",
              title: "Les fichiers sont connus",
              text: "`contentOf` dans `src/adapters/git.ts` : le worktree, le commit, puis chaque fichier modifié ou non suivi avec son mode et son texte. On ne peut pas le dire, par exemple, quand plus de 200 fichiers ont changé : la commande tourne alors, et rien n’est gardé.",
            },
          ],
        },
        {
          kind: "callout",
          tone: "note",
          text: "La clé ne contient pas ce que git ignore (dépendances installées, fichiers générés, `.env`), ni les variables de l’appelant, les versions d’outils ou les fichiers hors du dépôt. C’est pourquoi une réussite ne vit qu’un jour, reste dans son worktree (reconnu à son chemin), et est donnée avec une ligne qui dit ce qui n’a pas été comparé.",
        },
        {
          kind: "callout",
          tone: "note",
          text: "Une réussite répond pour les fichiers tels qu’ils sont au moment de répondre : ils sont relus d’abord, après une attente comme à l’arrivée. S’ils ont changé, la tâche arrive de nouveau avec la nouvelle clé. Si la réussite a été retirée entre-temps, elle arrive de nouveau. S’ils ne peuvent pas être connus, elle tourne. À l’arrivée, cela apporte peu (la fenêtre y dure environ une lecture, remplacée par une fenêtre de même taille) et reste pour que chaque réussite réponde par une seule règle. La fenêtre qui reste dure une lecture et l’écriture de sa ligne d’historique. Une tâche qui attend puis tourne ne lit ses fichiers qu’à son arrivée et à sa fin : des fichiers modifiés puis remis entre les deux (un stash, puis un pop) lui donnent une réussite.",
        },
      ],
    },
    {
      id: "rules",
      title: "Une règle de `rules.json`.",
      short: "Règles",
      lead: '`{"caller": "...", "rules": [...]}`. Les règles sont essayées dans l’ordre.',
      blocks: [
        {
          kind: "text",
          text: "`caller` est facultatif : ce que le crochet dit aux agents de mettre devant une commande lourde, `menisk run --` par défaut.",
        },
        {
          kind: "facts",
          items: [
            {
              term: "`class`",
              text: "Son nom, montré par `menisk explain` et `menisk status`. Pas `other`, la classe d’une commande qu’aucune règle ne décrit.",
            },
            {
              term: "`why`",
              text: "La raison, montrée par `menisk explain` et quand la commande est refusée.",
            },
            { term: "`match`", text: "Une expression régulière sur la ligne de commande." },
            {
              term: "`onlyFiles`",
              text: "Facultatif. S’applique seulement quand les cibles, après ce que `match` a trouvé, sont toutes des fichiers, dont au moins un correspond à cette expression.",
            },
            {
              term: "`repositoryHas`",
              text: "Facultatif. S’applique seulement dans un dépôt dont le dossier racine contient ce chemin.",
            },
            {
              term: "`folder`",
              text: "Facultatif. S’applique seulement dans un dépôt, dans un dossier correspondant à cette expression. Le dossier est relatif à la racine du dépôt, avec une barre finale, et vide à la racine : `^(apps/web/.*)?$` correspond à la racine et à tout ce qui est sous `apps/web` ; `^(apps/web/)?$` correspond à la racine et à `apps/web` seulement, pas à ses sous-dossiers. Tout dépôt où la commande s’exécute est visé : associez-le à `repositoryHas` pour en nommer un.",
            },
            { term: "`cost`", text: "Des Go, tant que la commande n’a pas été assez mesurée." },
            {
              term: "`timeout`",
              text: "Minutes d’exécution, jusqu’à 1440 (24 heures). À la limite, la commande est arrêtée.",
            },
            {
              term: "`cached`",
              text: "Si c’est une vérification, dont la réussite est gardée quand la commande est directe.",
            },
            {
              term: "`refused`",
              text: "Facultatif. `unless-allowed` (`--allow-refused` la lance) ou `always`.",
            },
          ],
        },
      ],
    },
    {
      id: "tokens",
      title: "Jetons.",
      short: "Jetons",
      lead: "Une seule unité : des dollars aux prix de l’API, pour pouvoir comparer les modèles.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "green",
              title: "Une mesure, pas une facture",
              text: "Les prix sont des données, dans `src/domain/prices.json`, comparées chaque jour à la page officielle. Sur un abonnement, cela mesure la consommation. Un modèle sans prix prend celui du plus récent de sa famille, marqué `~` ; un modèle d’aucune famille connue est compté à part, jamais comme gratuit.",
            },
            {
              hue: "violet",
              title: "Les transcriptions font foi",
              text: "`~/.menisk/usage.db` est un index de comptes et de titres, construit en ne lisant que ce qui a été ajouté depuis la dernière fois. Le supprimer ne perd rien de ce que les transcriptions contiennent encore.",
            },
            {
              hue: "orange",
              title: "Une reconstruction se paie encore",
              text: "Un contexte que le cache tenait déjà est payé de nouveau au prix d’écriture, bien au-dessus du prix de lecture. Le cache d’un sous-agent vit 5 minutes, celui d’une session principale une heure. Chaque modèle a son propre cache, et un pour chaque vitesse.",
            },
          ],
        },
        {
          kind: "details",
          title: "Les réglages qui y répondent presque tous",
          blocks: [
            {
              kind: "text",
              text: "Menisk n’ajoute aucun mécanisme à lui : les réglages de Claude Code répondent. Ils sont dans la définition de chaque type d’agent, dans vos propres fichiers d’agents, car les meilleures valeurs dépendent de l’agent et de l’espace de travail.",
            },
            {
              kind: "facts",
              items: [
                {
                  term: "`autoCompactWindow: 250000`",
                  text: "Chaque appel relit tout le contexte, et sans plafond un agent a grossi jusqu’à un million de jetons : 62 % de ce que coûtaient les sous-agents venaient d’appels au-dessus de 200k.",
                },
                {
                  term: "`experimental.cacheTtl: 1h`",
                  text: "Écrire le cache coûte alors plus cher que pour 5 minutes, ce qui ne paie que pour les agents qui attendent entre 5 minutes et une heure : `menisk tokens` dit lesquels des vôtres. C’est le seul conseil que donne Menisk, car son économie est un nouveau prix d’appels qui ont eu lieu, jugé par `src/domain/one-hour-cache.ts` sur sept jours ou plus.",
                },
                {
                  term: "`disallowedTools`",
                  text: "Avec les serveurs MCP qu’un agent n’utilise pas : les noms de leurs outils quittent son contexte. 1 300 noms pesaient 9 400 jetons à chaque appel.",
                },
                {
                  term: "`omitClaudeMd: true`",
                  text: "Et un prompt qui dit quelles règles lire avant de toucher à un dépôt. Les règles et l’index de mémoire pesaient 13 000 jetons à chaque appel.",
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "known-limits",
      title: "Limites connues.",
      short: "Limites",
      lead: "Ce que la file ne couvre pas.",
      blocks: [
        {
          kind: "facts",
          items: [
            {
              term: "Un ancien et un nouveau programme",
              text: "Les programmes qui partagent la file lisent la voie d’un travail sur le poids inscrit sur sa ligne. Une ligne écrite par un programme plus ancien sans `--cost` n’en a pas, et chacun la pèse selon sa propre règle : deux versions peuvent donc différer sur sa voie tant que les deux tournent.",
            },
            {
              term: "Trois places contre cinq",
              text: "Un travail de la 0.7.0 encore en attente compte trois places pour les gros travaux là où un programme plus récent en compte cinq : un flux continu de travaux plus récents peut donc démarrer avant lui aussi longtemps qu’il dure.",
            },
            {
              term: "Travaux en arrière-plan",
              text: "Un travail dans un travail laissé en arrière-plan survit à la place de son parent, et plusieurs dans le même parent ne sont pas comptés. La pression mémoire retient quand même les nouveaux travaux.",
            },
            {
              term: "Une base supprimée",
              text: "Un travail qui tournait pendant que `queue.db` était supprimé n’est pas compté avant d’avoir fini.",
            },
            {
              term: "Dossier partagé",
              text: "Deux conteneurs qui partagent un même `~/.menisk` prennent chacun les travaux de l’autre pour terminés : un pid et un démarrage ne signifient quelque chose que dans un seul espace de pid.",
            },
            {
              term: "Priorité et vérifications",
              text: "Un travail prioritaire qui demande une vérification déjà dans la file attend cette exécution, à la place qu’il a.",
            },
            {
              term: "Derrière `bash -c`",
              text: "Le crochet ne voit pas une commande lourde derrière `bash -c`, un script, une variable ou une enveloppe qu’il ne connaît pas (`sudo`, `setsid`). Il est là par habitude, pas contre une envie de le contourner.",
            },
            {
              term: "Veille",
              text: "Les attentes et les durées de `menisk history` sont du temps d’éveil, qui laisse de côté la veille de la machine, comme la limite de temps. Une ligne sans temps d’éveil (écrite par une version plus ancienne, ou par une machine qui ne lit pas l’horloge) est dans les durées avec son temps du calendrier, qui compte la veille comme avant cette version, et `menisk history` dit combien il y en a (`older` dans `--json`).",
            },
          ],
        },
      ],
    },
    {
      id: "working",
      title: "Comment il est construit.",
      short: "Le construire",
      lead: "Le programme est du TypeScript sur Bun, compilé en un seul fichier.",
      blocks: [
        {
          kind: "terminal",
          name: "zsh",
          place: "le dépôt",
          lines: [
            "$ bun install",
            "$ bun run check",
            "$ bun run build --outfile menisk",
            "$ bun run site",
          ],
        },
        {
          kind: "facts",
          items: [
            {
              term: "`bun run check`",
              text: "Lint, types et tests. GitHub lance la même chose sur Linux pour une pull request, sur quatre systèmes pour une version.",
            },
            {
              term: "`bun run build`",
              text: "Le programme compilé, le même build qu’une version.",
            },
            {
              term: "`bun run site`",
              text: "La page qui présente Menisk, en direct sur cette machine.",
            },
            {
              term: "Une version",
              text: "`bun run release <version>` écrit la version dans chaque fichier qui la montre (`scripts/release-files.ts`). Puis un tag `v<version>` : GitHub construit les quatre programmes, essaie chacun sur son système et prépare une version en brouillon avec les sommes de contrôle, qu’une personne publie ensuite. Dès lors, ses notes dans le journal des changements restent telles quelles (`scripts/changelog-kept.ts`).",
            },
          ],
        },
      ],
    },
    {
      id: "site",
      title: "Ce site.",
      short: "Le site",
      lead: "`site/` présente Menisk : une page d’accueil, la documentation et une page de mentions légales, en anglais et en français, sans aucune dépendance.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "violet",
              title: "Il fait tourner les règles qu’il montre",
              text: "Les agents de « How it works » et la machine de « Your memory » passent par les vrais `serve` et `capacityOf` du programme : le code d’une page importe `src/domain` et rien d’autre du programme.",
            },
            {
              hue: "orange",
              title: "Deux fichiers de jetons",
              text: "Chaque couleur, taille de texte et durée est nommée dans `site/kit/scale.css` ou `site/theme.css`, avec les distances que les pages partagent. Une couleur à deux valeurs les a côte à côte, `light-dark(day, night)`.",
            },
            {
              hue: "green",
              title: "Les cubes sont de la mémoire",
              text: "L’aire d’un cube est la mémoire de sa commande. Les cent cubes de la balance sont mesurés, les commandes ailleurs sont inventées, et la page le dit.",
            },
            {
              hue: "yellow",
              title: "Ces docs",
              text: "Écrites en blocs dans `site/text/docs/`, en anglais et en français. `docs/*.md` restent la version simple pour GitHub, et `tests/site.test.ts` vérifie que les deux disent les mêmes choses.",
            },
          ],
        },
      ],
    },
  ],
};
