import type { Doc } from "./types.ts";

export const usage: Doc = {
  title: "Utiliser Menisk",
  lead: "Menisk met en file les commandes lourdes de vos agents de code et lance chacune quand il y a la place.",
  sections: [
    {
      id: "install",
      title: "Installez-le.",
      short: "Installer",
      lead: "Une commande. Ni Bun, ni Homebrew, ni mot de passe.",
      blocks: [
        {
          kind: "terminal",
          name: "sh",
          place: "macOS ou Linux",
          lines: [
            "$ curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh",
          ],
        },
        {
          kind: "steps",
          items: [
            {
              title: "Il télécharge",
              text: "Le programme de votre machine, dont il vérifie la somme de contrôle.",
            },
            {
              title: "Il branche vos agents",
              text: "Une ligne dans chaque agent de code qu’il trouve.",
            },
            {
              title: "Il vous le dit",
              text: "Une ligne pour le programme, une par agent, et une aide si `~/.local/bin` n’est pas dans votre PATH.",
            },
          ],
        },
        {
          kind: "terminal",
          name: "zsh",
          place: "n’importe quel dossier",
          title: "Vérifiez que ça marche",
          text: "Deux commandes, et une file vide.",
          lines: [
            "$ menisk --version",
            "menisk <version>",
            "$ menisk status",
            "Idle. Nothing runs and nothing waits.",
            "",
            "Small jobs  up to 10 at once, 3.0 GB together",
            "",
            "Large jobs  up to 5 at once, 10.0 GB together",
            "",
            "Only the general rules apply: there is no rule in ~/.menisk/rules.json.",
          ],
        },
        {
          kind: "chips",
          items: ["macOS, Apple silicon ou Intel", "Linux, x64 ou arm64"],
          quiet: ["Pas encore de version Windows"],
        },
      ],
    },
    {
      id: "machine",
      title: "Ce qu’il fait à votre machine.",
      short: "Sur votre machine",
      lead: "Quatre choses, et rien d’autre.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "orange",
              title: "Un programme",
              text: "`~/.local/bin/menisk`, un seul fichier.",
            },
            {
              hue: "violet",
              title: "Une ligne par agent de code",
              text: "Un crochet qui s’exécute avant chaque commande du shell, ajouté aux réglages que l’agent a déjà, après une copie du fichier s’il y en a un.",
            },
            {
              hue: "yellow",
              title: "Un dossier de données",
              text: "`~/.menisk/` contient la file, l’historique, un index de votre usage de jetons, vos règles, `digest.key`, la clé qui masque les secrets, et des comptes du temps que ses commandes ont mis à verrouiller la file et cet index, sur les 7 derniers jours où quelque chose a été compté (des nombres seulement). Il est créé à la première utilisation.",
            },
            {
              hue: "green",
              title: "Rien dans vos dépôts",
              text: "Pas de démon. Les seuls appels réseau sont le téléchargement de l’installation et les deux de la mise à jour. Git n’est utilisé que s’il est là.",
            },
          ],
        },
        {
          kind: "facts",
          title: "Où va le crochet",
          text: "Un agent n’est branché que si son dossier existe. Sans aucun agent, le crochet est ignoré et la file marche quand même.",
          items: [
            { term: "Claude Code", text: "`~/.claude/settings.json`" },
            { term: "Codex", text: "`~/.codex/hooks.json`" },
            { term: "Gemini CLI", text: "`~/.gemini/settings.json`" },
            { term: "GitHub Copilot CLI", text: "`~/.copilot/hooks/menisk.json`" },
          ],
        },
        {
          kind: "details",
          title: "Comment vos fichiers de réglages sont gardés",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Vos réglages",
                  text: "Tous les autres réglages et crochets gardent leur valeur et leur ordre.",
                },
                {
                  term: "Une copie d’abord",
                  text: "Enregistrée à côté du fichier sous le nom `<fichier>.menisk-<heure>`, avec le mode du fichier. Elle contient ce que le fichier contenait, secrets de `env` compris.",
                },
                {
                  term: "Deux fois, c’est une",
                  text: "Relancer `menisk install` ne change rien.",
                },
                {
                  term: "Copilot",
                  text: "GitHub Copilot CLI lit chaque fichier `.json` de son dossier de crochets. Menisk y écrit un fichier à lui et ne touche à aucun des vôtres.",
                },
                {
                  term: "Crochets coupés",
                  text: "Le crochet n’est compté présent que si son groupe correspond à `Bash`. Si vos réglages coupent tous les crochets (`disableAllHooks` pour Claude Code et Copilot, `hooksConfig.enabled` pour Gemini CLI), le message le dit.",
                },
                {
                  term: "Laissé tel quel",
                  text: "Un fichier est laissé tel quel, et le message dit quoi ajouter à la main, quand ce n’est pas du JSON valide ou de l’UTF-8, quand on ne peut pas le réécrire avec les mêmes valeurs, quand c’est un lien, ou quand il est dans un dossier lié.",
                },
              ],
            },
          ],
        },
        {
          kind: "details",
          title: "Où le crochet de chaque agent est lu",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Claude Code",
                  text: "Dans `CLAUDE_CONFIG_DIR` s’il est défini, sinon dans `~/.claude`.",
                },
                {
                  term: "Codex",
                  text: "Dans `CODEX_HOME`, sinon dans `~/.codex`. Codex n’exécute un nouveau crochet qu’une fois que vous lui faites confiance : ouvrez `/hooks` dans Codex (`menisk install` le dit).",
                },
                {
                  term: "Gemini CLI",
                  text: "Dans le dossier `.gemini` de `GEMINI_CLI_HOME`, sinon de votre dossier personnel.",
                },
                {
                  term: "GitHub Copilot CLI",
                  text: "Dans `COPILOT_HOME`, sinon dans `~/.copilot`.",
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "permissions",
      title: "Règles de permission.",
      short: "Permissions",
      lead: "Vos règles lisent une commande depuis son début, et une commande lourde commence désormais par `menisk run --`.",
      blocks: [
        {
          kind: "callout",
          tone: "warning",
          text: "`Bash(npm test *)` ne correspond pas à `menisk run -- npm test`. Cela vaut aussi pour une règle qui refuse ou qui demande : avec `Bash(npm install *)` dans `deny`, `npm install` est arrêtée et `menisk run -- npm install` ne l’est pas.",
        },
        {
          kind: "text",
          text: 'Mettez d’abord `~/.local/bin` dans votre PATH. Sans cela l’agent écrit `"$HOME/.local/bin/menisk" run --`, que les règles ci-dessous ne reconnaissent pas et que les règles de Codex ne peuvent pas exprimer.',
        },
        {
          kind: "text",
          text: "Ces règles comparent du texte. Une commande peut toujours s’écrire d’une façon qu’elles ne voient pas (une option avant `--`, une enveloppe, `sh -c '...'`, pour Codex une redirection) : aucune n’est donc une barrière de sécurité ([un exemple](https://code.claude.com/docs/en/permissions#bash-rule-limits)). Des règles ci-dessous, seules celles de Claude Code ont été essayées.",
        },
        {
          kind: "text",
          text: "Claude Code ne retire pas `menisk` comme il retire `timeout` ([les enveloppes](https://code.claude.com/docs/en/permissions#process-wrappers)). Gardez votre règle et ajoutez-en une pour la forme en file, étroite pour autoriser, large pour refuser ou demander. Le refus l’emporte sur la demande, et la demande sur l’autorisation :",
        },
        {
          kind: "terminal",
          name: "json",
          place: "~/.claude/settings.json",
          lines: [
            '"permissions": {',
            '  "allow": ["Bash(menisk run -- npm test *)"],',
            '  "deny": ["Bash(menisk run * npm install*)"]',
            "}",
          ],
        },
        {
          kind: "callout",
          tone: "warning",
          text: "N’autorisez jamais `Bash(menisk run *)` ni `Bash(menisk run -- *)` : elles autorisent toute commande.",
        },
        {
          kind: "text",
          text: "Codex compare exactement les premiers mots ([les règles](https://developers.openai.com/codex/rules)) :",
        },
        {
          kind: "terminal",
          name: "rules",
          place: "~/.codex/rules/default.rules",
          lines: [
            'prefix_rule(pattern = ["menisk", "run", "--", "npm", "install"], decision = "forbidden")',
          ],
        },
        {
          kind: "text",
          text: "`decision` vaut `allow`, `prompt` ou `forbidden`. Un motif fait seulement de `menisk`, `run`, `--` avec `allow`, la valeur par défaut, lance toute commande hors du bac à sable.",
        },
        {
          kind: "text",
          text: "Gemini CLI accepte une expression régulière, et parmi ses règles la priorité la plus haute l’emporte ([le moteur de règles](https://geminicli.com/docs/reference/policy-engine/)) :",
        },
        {
          kind: "terminal",
          name: "toml",
          place: "~/.gemini/policies/menisk.toml",
          lines: [
            "[[rule]]",
            'toolName = "run_shell_command"',
            'commandRegex = "menisk run .*npm install"',
            'decision = "deny"',
            "priority = 100",
          ],
        },
        {
          kind: "text",
          text: "GitHub Copilot CLI : ses règles en `:*` portent sur le début d’une commande ([la référence des commandes](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference)), donc une règle sur `npm test` ne correspond très probablement pas derrière la file. Vérifiez les vôtres.",
        },
      ],
    },
    {
      id: "commands",
      title: "Les commandes du quotidien.",
      short: "Commandes",
      lead: "Vous les tapez rarement. Votre agent met `menisk run --` devant une commande lourde, et Menisk lui répond.",
      blocks: [
        {
          kind: "commands",
          items: [
            {
              command: "menisk run -- pnpm type-check",
              text: "Lance la commande quand il y a de la place. Son entrée, sa sortie et son code de sortie passent tels quels. Tant qu’elle attend ou tourne, le Mac ne se met pas en veille pour cause d’inactivité.",
            },
            {
              command: "menisk status",
              text: "Ce qui tourne et ce qui attend, dans l’ordre de la file. Les petites et les grosses commandes ont chacune leur voie. Derrière une commande qui ne tient pas, celles qui tiennent démarrent pendant dix minutes au plus, puis la voie l’attend. Annulée puis remise dans la file en moins de dix minutes, elle garde ce qui en est déjà passé. Elle peut encore ne jamais démarrer si elle est annulée plus souvent que sa voie ne met à se vider, ou si sa ligne de commande change à chaque fois. Une commande reste dans ce qui est réservé tant que sa place n’est pas libérée, y compris pendant qu’on l’arrête. Une commande qui tourne à côté de la file n’est pas comptée parmi celles qui tournent, ni dans ce qui est réservé.",
              lines: [
                "1 running, 1 waiting.",
                "",
                "Small jobs  up to 10 at once, 3.0 GB together",
                "",
                "Large jobs  1 of 5 running, 1 waiting, 4.0 GB reserved of 10.0 GB, 3.7 GB used",
                "  STATE         TIME   MEMORY  PROJECT  SESSION        COMMAND",
                "  running     4m 42s   3.7 GB  api      api migration  pnpm type-check",
                "  waiting 1  30m 08s  ~7.0 GB  web      pid 70112      pnpm build",
                "",
                "~ is the memory a waiting job is expected to need.",
                "",
                "Only the general rules apply: there is no rule in ~/.menisk/rules.json.",
              ],
            },
            {
              command: "menisk status --live",
              text: "Un écran vivant par session : ce que chacune a fait, ce qui tourne, ce qui attend. Il demande un terminal, `q` quitte et laisse la dernière image. Sans terminal, il imprime une fois.",
            },
            {
              command: "menisk explain -- pnpm type-check",
              text: "Sa classe et la mémoire qu’elle demande. Ne lance rien.",
              lines: [
                "pnpm type-check goes to the large jobs and needs about 4.0 GB.",
                "",
                "  class   type-check",
                "  why     a type-check loads a whole program in memory",
                "  folder  the top of the repository",
                "  memory  about 4.0 GB, from its rule: not measured enough yet",
                "  lane    large jobs",
                "  limit   30 min",
                "  pass    not kept",
                "",
                "Only the general rules apply: there is no rule in ~/.menisk/rules.json.",
              ],
            },
            {
              command: "menisk history --days 3",
              text: "Ce qu’a fait la file : attentes, durées, estimations, en temps d’éveil. `--days` va jusqu’à 7. Une ligne écrite par une version plus ancienne compte son temps du calendrier, et une note dit combien (`older` dans `--json`).",
              lines: [
                "Last 3 days: 18 commands ran.",
                "",
                "  Wait    half waited 0s or less, 9 in 10 waited 0s or less",
                "  Memory  no run was seen above the estimate",
                "…",
              ],
            },
            {
              command: "menisk tokens --by agent",
              text: "Où sont passés les jetons de Claude Code. `--by` répartit par `session`, `agent`, `type` ou `model`, et `--top` limite les lignes. `Paid again` compte le contexte que le cache tenait déjà : `after an expired cache` quand la pause a duré plus que sa vie, `after a changed context` sinon, y compris un autre modèle ou le mode rapide allumé ou éteint. Les chiffres sont des prix d’API, pas votre facture. Un montant marqué `~` est estimé au prix d’un autre modèle de la famille, et une ligne le nomme. Un modèle sans prix connu est nommé aussi par une ligne, et laissé hors des montants : un montant qui ne compte que ses appels affiche `-`.",
              lines: [
                "$0.22 at API prices in the last 7 days.",
                "",
                "  Calls       6, reading 55k tokens each",
                "  Split       cache read 29%, cache write 27%, output 44%, input 0%",
                "…",
              ],
            },
            {
              command: "menisk install",
              text: "Ajoute le crochet à chaque agent. Sans risque si on le lance deux fois. `menisk uninstall` le retire.",
            },
            {
              command: "menisk update",
              text: "Amène le programme à la dernière version, ou dit qu’il y est déjà.",
            },
          ],
        },
        {
          kind: "details",
          title: "Quand un cache d’une heure aurait coûté moins",
          blocks: [
            {
              kind: "text",
              text: "Sur sept jours ou plus, `menisk tokens` dit aussi quels types d’agents, et si vos conversations principales, auraient coûté moins avec un cache qui vit une heure au lieu de 5 minutes.",
            },
            {
              kind: "terminal",
              name: "zsh",
              place: "menisk tokens",
              lines: [
                "Advice",
                "  1h cache  builder would have cost $52.40 less (17%) at API prices in the last 7 days, with",
                "            cacheTtl: 1h under experimental in the file of its definition.",
                "  1h cache  main session would have cost $14.20 less (15%) at API prices in the last 7 days, with",
                '            "promptCacheTtl": "1h" in the settings of Claude Code.',
                "",
                "A built-in type has no file: a definition of its name replaces its prompt",
                "(https://code.claude.com/docs/en/sub-agents). A setting, a variable or usage credits may win over",
                "one already there.",
              ],
            },
            {
              kind: "facts",
              items: [
                {
                  term: "La règle",
                  text: "Les appels de ces jours sont chiffrés de nouveau : ce qui a été payé encore après une pause d’une heure au plus est lu dans le cache, et toute autre écriture est payée au prix d’une heure, plus élevé. Un type est nommé quand il aurait coûté au moins 1 $ et un dixième de moins, sauf si le dernier cache qu’il a écrit est déjà d’une heure. Cela parle des jours passés : les suivants peuvent avoir moins de pauses, et ce que le changement fait au travail n’est pas compté.",
                },
                {
                  term: "Un agent",
                  text: "`cacheTtl: 1h` dans le bloc `experimental` de sa définition, à partir de Claude Code 2.1.248. Il n’est lu que dans le fichier d’un agent : `--agents` l’ignore.",
                },
                {
                  term: "Les conversations principales",
                  text: '`"promptCacheTtl": "1h"` dans les réglages, à partir de 2.1.242. Sur un abonnement, dans ses limites, elles ont déjà l’heure. Avec elle vient la compaction au repos : une conversation de plus de 200 000 jetons laissée environ une heure est compactée, sauf si `idleCompaction` vaut `false`.',
                },
                {
                  term: "Le conseil reste alors que le réglage est là",
                  text: "Jusqu’à ce que le type écrive son prochain cache, car il est jugé sur le dernier. Ensuite, quelque chose l’emporte sur le réglage. Pour un agent, dans cet ordre, `FORCE_PROMPT_CACHING_5M`, `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL` et `subagentPromptCacheTtl`, et Claude Code ignore le `1h` d’une définition tant qu’un abonnement puise dans les crédits d’usage. Pour les conversations principales, `FORCE_PROMPT_CACHING_5M`, puis `CLAUDE_CODE_PROMPT_CACHE_TTL`.",
                },
                {
                  term: "Il peut se tromper",
                  text: "Quand un type est défini dans deux projets, car leurs appels sont comptés ensemble : le projet qui a le réglage peut cacher le conseil à l’autre, ou le recevoir. Ou quand une pause n’était pas la cause : des outils ou un niveau d’effort ont changé pendant elle, et un cache plus long aurait été réécrit aussi. Et quand une conversation a commencé avant ces jours, l’économie est surestimée de ce qu’une heure ajoute au prix de tout le contexte écrit avant eux et relu pendant.",
                },
                {
                  term: "Moins de sept jours",
                  text: "Aucun conseil (`--days 1`), et une ligne le dit, car ces limites ont été choisies sur sept. Avec `--json`, c’est la liste `oneHourCache` (`type`, `kind` : `session` ou `subagent`, `paid`, `saving`, `estimated`), vide quand il n’y a rien à conseiller et absente quand les jours sont trop peu.",
                },
              ],
            },
          ],
        },
        {
          kind: "details",
          title: "Les secrets d’une ligne de commande",
          blocks: [
            {
              kind: "text",
              text: 'Ce que la file garde d’une commande, et montre dans `menisk status` et `menisk history`, cache ce qui ressemble à un secret. La ligne est lue argument par argument, et un secret finit avec son argument. Un nom qui dit un secret (`token`, `secret`, `password`, `passwd`, `passphrase`, `pwd`, `credential`, `auth` mais pas `author`, clé `api`, `private` ou `access`, et `pass` quand c’est la dernière partie du nom, `DB_PASS`, `dbPass` ou `dbPASS`) et qui donne, par une marque (`=`, `: `, `:=`, `=>`) ou comme option (`--token`), cache tout ce qui le suit dans son argument, ou l’argument suivant quand il ne reste rien. Une variable en majuscules, ou donnée par une ligne `env` lisible par Menisk, est cachée aussi, comme l’utilisateur et le mot de passe d’une adresse. Le prix : ce qui suit un secret dans le même argument n’est plus lisible (`git commit -m "fix(auth): ..."` perd son message), et `env -uGITHUB_TOKEN` cache le mot suivant. Chaque valeur est remplacée par `#` et 12 chiffres qui distinguent les valeurs égales et ne rendent rien, un HMAC-SHA-256 dont la clé est `~/.menisk/digest.key`, un fichier que seul `menisk run` crée. Les exécutions écrites avant, ou par une version plus ancienne, restent telles quelles dans `queue.db`, certaines pour toujours : supprimez le fichier quand rien ne tourne pour vous en défaire.',
            },
            {
              kind: "callout",
              tone: "warning",
              text: 'Ce qui reste en clair : un argument nu (`mysql ...`) et une option courte (`-p ...`) ; un nom qui ne dit rien (`build=...`, `--user u:p`, `-passin pass:...`, `AccountKey=...`, `sig=...`, `--jwt`, `--key`, `Cookie: session=...`, `X-Amz-Signature=...`) ; pass avant la fin d’un nom ou écrit dans un mot plus long (`db_pass_prod=...`, `user_pass2=...`, `mypass=...`, `sshpass=...`) ; un nom hors ASCII (`--clé`) ; une valeur par défaut derrière un nom (`token || ...`, `token ?? ...`), ou une valeur après un signe égal écrit comme un argument à part (`--token = ...`) ; l’encodage par pourcents (`token%3D...`, `https%3A%2F%2F...`) et une adresse sans schéma (`user:password@host`) ; un nom qui n’est pas une option et sa valeur en deux mots, deux arguments ou deux champs (`npm config set _authToken ...`, `echo password ...`, `gh secret set TOKEN --body ...`, `name` et `value`) ; un nom et sa valeur séparés par une virgule ou une parenthèse (`h.set(\'Authorization\', ...)`, `setToken(\'...\')`) ; un index qui contient quelque chose (`TOKEN[0]=...`) et une balise avec des attributs (`<password type="a">...`) ; un nom qui n’est pas tout en capitales, avec un deux-points sans espace (`x-api-key:...`, `authToken:...`) ; une valeur qui commence par deux tirets et une lettre (`--token --...`) ; la suite, après un blanc, d’une variable dont le nom ne dit rien (`-e "CONN=a b"`) ; une here-string après un nom qui n’est pas une option (`gh secret set API_TOKEN <<< ...`) ; un en-tête sans les guillemets que son shell demande, après son premier mot (`-H Authorization: Bearer ...`) ; ce qu’un programme lit après sa propre marque de liste (`parallel t --token ::: ...`) ; une variable donnée par un env dans le texte d’un shell, quand son nom ne dit rien (`sh -c "env conn=... tsc"`) ; une adresse dont le mot de passe contient une barre oblique, un point d’interrogation, un dièse, un guillemet ou un blanc, ou dont les barres obliques sont échappées (`u:a/b@h`, `u:a?b@h`, `u:a#b@h`, `u:a\'b@h`, `u:a b@h`, `https:\\/\\/u:p@h`). Donnez un secret à une commande dans une variable ou une option dont le nom dit ce que c’est.',
            },
          ],
        },
        {
          kind: "chips",
          items: [
            "`--json` sur `status`, `history` et `tokens` pour un script",
            "`menisk --version`",
            "`menisk hook` : c’est l’agent qui l’appelle, pas vous",
          ],
        },
        {
          kind: "facts",
          title: "Options de `menisk run`",
          text: "Une commande démarre quand la mémoire dont elle a besoin est libre. Cette mémoire est mesurée sur les exécutions passées de la même commande dans le même dossier (une règle l’estime tant qu’il n’y en a pas eu assez qui ont réussi), et une commande qu’aucune règle ne décrit apprend aussi du même programme sur d’autres fichiers, et une commande derrière une enveloppe (`timeout 60 npx tsc`) part de la mesure de la commande qui est derrière : rien à régler. Quand il le faut :",
          items: [
            { term: "`--cost GB`", text: "Fixe la mémoire dont cette commande a besoin, en Go." },
            {
              term: "`--timeout MIN`",
              text: "Fixe sa limite de temps, en minutes d’éveil de la machine.",
            },
            { term: "`--priority`", text: "La sert en premier dans sa voie." },
            {
              term: "`--allow-refused`",
              text: "Lance une commande qu’une de vos règles refuse avec `unless-allowed`.",
            },
            {
              term: "`--fresh`",
              text: "Relance une vérification, même si elle a déjà réussi sur les mêmes fichiers.",
            },
          ],
        },
        {
          kind: "facts",
          title: "Codes de sortie de `menisk run`",
          text: "Le code de sortie est celui de la commande. Quand Menisk termine la commande ou ne la lance pas, c’est celui qu’un shell donne :",
          items: [
            {
              term: "`0`",
              text: "Elle a réussi, ou une réussite sur les mêmes fichiers a répondu.",
            },
            {
              term: "`1`",
              text: "Personne ne l’a vue finir, elle n’a pas démarré parce que la file est restée occupée (elle a été arrêtée) ou parce que son dossier n’existe plus ou n’est pas accessible, ou Menisk a planté.",
            },
            {
              term: "`2`",
              text: "Refusée par une de vos règles ou une règle générale, erreur dans ses arguments ou dans `rules.json`, ou machine ou base qui n’a pas répondu.",
            },
            { term: "`124`", text: "Sa limite de temps est passée." },
            {
              term: "`126`",
              text: "Son programme, ou l’interpréteur de son script, existe et ne peut pas être exécuté, ou, là où le système n’a pas `nice`, l’interpréteur de son script n’existe pas.",
            },
            {
              term: "`127`",
              text: "Son programme n’existe pas, ou, là où le système a `nice`, l’interpréteur de son script n’existe pas.",
            },
            {
              term: "`137`",
              text: "Elle s’est emballée : au-dessus de 1,75 fois la mémoire à laquelle la machine tue pendant 1 minute, sous pression mémoire. Là où la machine ne dit pas cette mémoire, l’exécution n’est pas gardée, et le dit sur stderr.",
            },
            {
              term: "`143`",
              text: "Menisk a reçu l’ordre de s’arrêter (un signal envoyé à `menisk run`).",
            },
          ],
        },
      ],
    },
    {
      id: "rules",
      title: "Vos propres règles.",
      short: "Règles",
      lead: "Sans règles, les règles générales s’appliquent, et `menisk status` le dit. Écrivez-en une quand vous savez mieux, par exemple pour une suite de tests qui lance toute une appli.",
      blocks: [
        {
          kind: "terminal",
          name: "rules.json",
          place: "~/.menisk/rules.json",
          title: "Une règle",
          text: "Vos règles sont essayées dans l’ordre, avant les règles générales. Ensuite `menisk explain -- pnpm e2e` répond `class e2e`, `estimate 6.0 GB` et `limit 45 min`.",
          lines: [
            "{",
            '  "rules": [',
            "    {",
            '      "class": "e2e",',
            '      "why": "the browser tests start a whole app",',
            '      "match": "^pnpm e2e\\\\b",',
            '      "cost": 6,',
            '      "timeout": 45,',
            '      "cached": false',
            "    }",
            "  ]",
            "}",
          ],
        },
        {
          kind: "facts",
          title: "Les champs",
          items: [
            {
              term: "`class`",
              text: "Son nom, montré par `explain` et `status`. Pas `other` : c’est une commande qu’aucune règle ne décrit.",
            },
            {
              term: "`why`",
              text: "La raison, montrée par `explain` et quand la commande est refusée.",
            },
            { term: "`match`", text: "Une expression régulière sur la ligne de commande." },
            {
              term: "`cost`",
              text: "Les Go dont la commande a besoin, tant qu’elle n’a pas été assez mesurée.",
            },
            {
              term: "`timeout`",
              text: "Minutes d’exécution pendant que la machine est éveillée (sa veille n’est pas comptée), jusqu’à 1440 (24 heures). À la limite, la commande est arrêtée.",
            },
            {
              term: "`cached`",
              text: "Si c’est une vérification dont la réussite est gardée un jour.",
            },
            {
              term: "`onlyFiles`",
              text: "Facultatif. S’applique seulement quand les cibles sont toutes des fichiers, dont au moins un correspond à cette expression.",
            },
            {
              term: "`repositoryHas`",
              text: "Facultatif. S’applique seulement dans un dépôt dont le dossier racine contient ce chemin.",
            },
            {
              term: "`folder`",
              text: "Facultatif. S’applique seulement dans un dépôt, dans un dossier correspondant à cette expression. Le dossier est relatif à la racine du dépôt, avec une barre finale, et vide à la racine : `^(apps/web/.*)?$` correspond à la racine et à tout ce qui est sous `apps/web` ; `^(apps/web/)?$` correspond à la racine et à `apps/web` seulement, pas à ses sous-dossiers. Tout dépôt où la commande s’exécute est visé : associez-le à `repositoryHas` pour en nommer un.",
            },
            {
              term: "`refused`",
              text: "Facultatif. `unless-allowed` (`--allow-refused` la lance) ou `always`.",
            },
          ],
        },
        {
          kind: "callout",
          tone: "note",
          text: "Un fichier de règles faux arrête tous les travaux avec un message qui nomme la règle.",
        },
        {
          kind: "text",
          text: "Une règle lit la commande derrière ses enveloppes : `^npx tsc` s’applique à `timeout 60 npx tsc`. Une règle à vous qui correspond à la ligne telle qu’écrite et pas à la commande derrière (`^env FORCE=1 npx tsc`) parle de l’enveloppe et passe avant les autres, sauf si la règle de la commande refuse davantage : aucune des deux ne lève un refus de l’autre. Ce qu’a demandé la commande derrière peut relever son coût, jamais l’abaisser. Dans une ligne de shell, `exec`, `command` et `time` sont des mots du shell, qu’aucune règle ne lit. Les lignes qui finissent par `xargs npx eslint` sont une seule commande, quoi qu’elles lui donnent.",
        },
        {
          kind: "details",
          title: "Sauter une vérification déjà réussie",
          blocks: [
            {
              kind: "text",
              text: "Une vérification que votre propre règle marque `cached` n’est pas relancée sur les mêmes fichiers pendant un jour, quand la commande est directe. Une réussite ne compte que dans le worktree où la vérification a tourné, car ce qui est installé peut être différent dans un autre. Un worktree supprimé puis recréé au même chemin compte comme le même. La clé est ce que git contient : les fichiers qu’il ignore (paquets installés, fichiers générés, `.env`), les variables, les versions d’outils et ce qui est hors du dépôt ne sont pas comparés. Ne dites `cached` que d’une vérification dont vous acceptez la réussite à ces conditions. `--fresh` la lance quand même. Une réussite est gardée pour la ligne telle qu’écrite, enveloppes comprises ; une variable posée en dehors d’elle (`CI=1 menisk run -- pnpm e2e`) n’en fait pas partie. Une réussite est vérifiée de nouveau contre les fichiers juste avant d’être donnée : des fichiers modifiés pendant qu’un lancement attendait la même vérification ne reçoivent pas sa réussite.",
            },
            {
              kind: "text",
              text: "Aucune règle générale ne le fait : Menisk ne peut pas savoir ce que lit d’autre votre vérification (fichiers générés, paquets installés, versions d’outils).",
            },
          ],
        },
      ],
    },
    {
      id: "update",
      title: "Mettre à jour et retirer.",
      short: "Mise à jour",
      lead: "Une commande pour mettre à jour. Pour retirer : `menisk uninstall`, puis ce qu’il vous dit.",
      blocks: [
        {
          kind: "cards",
          items: [
            {
              hue: "green",
              title: "Mettre à jour",
              text: "`menisk update` amène le programme à la dernière version, ou dit qu’il y est déjà. Les travaux en cours gardent le leur.",
            },
            {
              hue: "yellow",
              title: "Un avis",
              text: "`menisk status` vous dit quand une version plus récente existe, une fois par jour au plus, et seulement à une personne dans un terminal.",
            },
            {
              hue: "pink",
              title: "Retirer",
              text: "`menisk uninstall` reprend exactement ce crochet, après avoir enregistré une copie des réglages, et liste les copies gardées avec la ligne `rm`. Il ne supprime ni programme ni données de lui-même. Un fichier de réglages que `menisk install` a dû créer reste, avec `{}` : Menisk ne garde pas trace qu’il l’a créé, et ne supprime aucun de vos fichiers sur une supposition.",
            },
          ],
        },
        {
          kind: "terminal",
          name: "zsh",
          place: "pour mettre à jour",
          lines: ["$ menisk update", "Updating menisk from <yours> to <latest>.", "…"],
        },
        {
          kind: "facts",
          title: "Ce que fait `menisk update`",
          items: [
            {
              term: "Il demande d’abord",
              text: "Quand votre version est la dernière, il le dit et ne télécharge rien.",
            },
            {
              term: "L’installeur fait le travail",
              text: "Sinon il récupère `install.sh` de cette version en https et le lance avec `/bin/sh`, comme la ligne d’installation : le téléchargement, la vérification sha256, la mise en place dans `~/.local/bin` et `menisk install` sont faits par ce script et par rien d’autre, donc une mise à jour a les garanties de la première installation. Un fichier qui ne commence pas par `#!/bin/sh` et ne finit pas par la dernière ligne de l’installeur n’est pas lancé.",
            },
            {
              term: "Quand il échoue",
              text: "Si l’installeur échoue (un téléchargement, une somme de contrôle), le programme installé n’est pas touché. Si la version est inaccessible ou illisible, rien n’est lancé. Dans les deux cas le code de sortie est 2, comme pour un programme que l’installeur n’a pas placé.",
            },
            {
              term: "Ce qu’il refuse",
              text: "Il ne met à jour que le programme placé par l’installeur, `~/.local/bin/menisk` (un lien vers lui compte). Toute autre copie, par exemple celle qu’un gestionnaire de paquets a mise ailleurs, est refusée en une ligne, et se met à jour comme elle a été installée.",
            },
            {
              term: "Derrière un proxy",
              text: "Un proxy qui intercepte le TLS peut ne pas être reconnu par `menisk update`, qui porte sa propre liste d’autorités, pas celle de votre système. La ligne d’installation, qui utilise `curl` et votre système, sert de secours. La relancer marche aussi quand `menisk` ne fonctionne plus.",
            },
          ],
        },
        {
          kind: "details",
          title: "L’avis, ce qui est envoyé, et comment le couper",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Qui le reçoit",
                  text: "Une personne dans un terminal : `menisk status` finit par une ligne comme `menisk <latest> is out (you have <yours>): menisk update`. Dans un tube, comme le lance un agent, `status` n’imprime pas cette ligne et ne demande rien, pour qu’un agent ne lise jamais `menisk update` comme quelque chose à faire. `menisk status --json` ne demande jamais : son `newerVersion` est la version retenue d’un jour précédent, ou `null`.",
                },
                {
                  term: "Seulement status",
                  text: "Jamais le crochet, jamais `menisk run`. Au plus une fois par jour, il demande à GitHub la dernière version, et retient la réponse et l’heure dans `~/.menisk/queue.db` (la table `update_check` ; deux `status` au même moment ne demandent qu’une fois ; sans file, il n’y a aucune vérification, car une vérification qu’on ne peut pas retenir demanderait à chaque `status` : rien n’est demandé ni créé).",
                },
                {
                  term: "Quand ça échoue",
                  text: "La question attend 1,5 seconde au plus. Sans réseau ou sans réponse, `status` ne dit rien, et la question est reposée le lendemain, pas au `status` suivant. Les versions sont comparées en semver.",
                },
                {
                  term: "Ce qui est envoyé",
                  text: "Une requête `HEAD` vers `https://github.com/MaximeCornaton/menisk/releases/latest`, qui répond par une redirection vers la page du dernier tag. Le programme lit cette adresse et ne suit rien. Il envoie les en-têtes standard de son environnement d’exécution (`Host`, `Accept`, `Accept-Encoding`, `Connection` et un `User-Agent` de la forme `Bun/<version>`) et rien d’autre : pas d’identifiant, pas de jeton, pas de cookie, pas de version de Menisk, aucune information sur votre machine. GitHub voit votre adresse IP, comme pour toute requête vers lui. Pas d’API, pas de compte. Ce qui revient n’est jamais affiché.",
                },
                {
                  term: "Le couper",
                  text: "Mettez `MENISK_NO_UPDATE_CHECK` à n’importe quoi, par exemple `export MENISK_NO_UPDATE_CHECK=1` dans le profil de votre shell : `status` ne demande plus et ne dit plus rien. Ce n’est pas une ligne de `rules.json`, car ce fichier dit ce qu’est une commande, et une erreur dedans arrête tous les travaux. `menisk update` ne la lit pas : vous l’avez demandé.",
                },
                {
                  term: "Pour les tests",
                  text: "`MENISK_BASE_URL` (une adresse `https://` ou `file://` ; `http` est refusé) dirige `menisk update` et l’avis vers un autre dossier : les fichiers d’une version et un fichier `VERSION` avec son numéro.",
                },
              ],
            },
          ],
        },
        {
          kind: "terminal",
          name: "zsh",
          place: "pour tout retirer",
          lines: ["$ menisk uninstall", "$ rm ~/.local/bin/menisk", "$ rm -r ~/.menisk"],
        },
        {
          kind: "text",
          text: "Le fichier `~/.copilot/hooks/menisk.json`, que seul Menisk écrit, est supprimé dès qu’il ne contient plus rien d’autre. Aucune copie n’en est gardée, et un dossier `hooks/` vide est supprimé aussi.",
        },
      ],
    },
    {
      id: "limits",
      title: "Limites.",
      short: "Limites",
      lead: "Menisk est jeune. Voici ce qu’il ne fait pas.",
      blocks: [
        {
          kind: "callout",
          tone: "warning",
          text: "Le crochet ne fait que rappeler un agent à l’ordre. Il ne voit pas une commande lourde derrière `bash -c`, un script, une variable ou une enveloppe qu’il ne connaît pas (`sudo`, `setsid`). La pression mémoire retient alors quand même la file. Il est là par habitude, pas contre une envie de le contourner.",
        },
        {
          kind: "facts",
          items: [
            {
              term: "Jeune",
              text: "Chaque version est construite et lancée une fois sur macOS arm64, macOS Intel, Linux x64 et Linux arm64, mais les chiffres de mémoire ont été réglés sur un seul Mac.",
            },
            {
              term: "Une machine",
              text: "La file est par machine et par utilisateur. Deux conteneurs qui partagent un même `~/.menisk` prennent les travaux de l’autre pour terminés.",
            },
            {
              term: "Un travail dans un travail",
              text: "Il utilise la place de son parent, et un travail laissé en arrière-plan lui survit.",
            },
            {
              term: "Horloge reculée",
              text: "Sur macOS, si l’horloge a été reculée, un travail d’avant un redémarrage, resté dans la file, peut être pris pour un travail lancé après, car macOS date son propre démarrage d’après l’horloge. Les processus qui ont reçu son numéro de session depuis, et dont le processus meneur est terminé, sont alors pris pour les siens, et peuvent être arrêtés par le balayage du travail abandonné.",
            },
            {
              term: "Commande allégée",
              text: "Une commande qui demande maintenant moins garde son ancien prix tant qu’il n’y a pas eu assez d’exécutions plus récentes réussies avec toute leur mémoire connue. Celle qui, depuis, ne fait qu’échouer, ou dont la mémoire n’est pas connue en entier, le garde aussi longtemps que cela dure. `--cost` fixe le prix tout de suite.",
            },
            { term: "Non pris en charge", text: "Windows, et Linux Musl (Alpine)." },
            {
              term: "Sans cgroup v2",
              text: "Sur un tel Linux, les limites d’un conteneur ne peuvent pas être connues. `menisk run` lance la commande tout de suite à côté de la file, sans garde de la mémoire, dit les deux, et le crochet laisse tout passer.",
            },
            {
              term: "File perdue",
              text: "Quand la file, son dossier ou la clé ne peuvent pas servir, une seule commande à la fois tourne à côté, avec les mêmes limites de workers, la même surveillance de la mémoire, la même limite de temps et le même conteneur que toute autre, et les autres attendent que la place se libère ou que la file soit réparée. Un travail dans un travail en cours démarre tout de suite. La file n’apprend rien d’une commande partie à côté d’elle : réparée pendant que cette commande tourne, elle ne la compte pas jusqu’à sa fin, au plus sa limite de temps, si bien que des travaux peuvent démarrer par-dessus, et sa réussite, sa mémoire et son historique ne sont pas gardés. Une file supprimée puis recréée ne compte pas non plus les travaux qui tournaient. Les travaux déjà lancés continuent ; quand une seule session ne peut pas écrire la file, comme dans un bac à sable, les autres continuent de s’en servir, et sa commande tourne par-dessus les leurs. À côté de la file il n’y a ni ordre, ni priorité, ni voie des petites commandes, et une attente n’a d’autre borne que les limites de temps de celles d’avant. Des commandes qui ont besoin l’une de l’autre (`menisk run -- a | menisk run -- b`) y restent bloquées jusqu’à la limite de la première, et un `menisk run` suspendu garde la place au-delà de sa limite. Une commande qui cache son parent (`env -i`, `env -u`, `sudo`, un autre espace de processus, un bac à sable) à un `menisk run` lancé en son sein attend son propre parent, jusqu’à la limite de celui-ci. Avec un terminal, une commande qui survit à son `menisk run` tué ne tient plus la place ; sans terminal, la suivante peut démarrer pendant que le gardien l’arrête encore. Ce que l’arrêt d’une commande à côté de la file n’a pas pu terminer ne tient la place que jusqu’à la fin de son `menisk run` : aucun balayage ne le connaît. Si un `menisk run` et son gardien sont tous deux tués, plus rien ne connaît une commande à côté de la file. Une version plus ancienne ne connaît pas cette place. Sur un disque plein, une commande en attente attend encore jusqu’à ce que la file ait quelque chose à écrire pour elle, son tour d’abord, puis prend la place à côté. Là où le dossier personnel ne peut pas être verrouillé, ou là où le système ne peut pas être lu, les commandes démarrent tout de suite ; sous Linux, un dossier personnel sur NFS devrait être dans ce cas, non essayé. Deux `HOME` font deux files, et deux places à côté d’elles.",
            },
            {
              term: "Non signé",
              text: "Le programme n’est pas signé avec un certificat de développeur. Celui de macOS est signé ad hoc, ce qui suffit pour le lancer quand il vient de la ligne d’installation.",
            },
          ],
        },
        {
          kind: "details",
          title: "Ce qui a été essayé sur le vrai programme",
          blocks: [
            {
              kind: "text",
              text: "Claude Code est utilisé tous les jours. Rien d’autre n’est installé sur la machine où Menisk est construit. Codex, Gemini CLI et GitHub Copilot CLI sont donc écrits d’après leurs propres pages de documentation : le fichier, sa forme, ce que reçoit le crochet, la réponse qui refuse, le délai. Ils ne sont essayés que contre la ligne de crochet enregistrée, lancée par `sh` depuis un dossier personnel vide avec les champs que listent les pages. Menisk n’a jamais tourné dans aucun d’eux.",
            },
            {
              kind: "text",
              text: "La ligne enregistrée finit par `|| exit 0` pour chaque agent. Un échec de Menisk (programme absent ou plus ancien, plantage, charge qu’il ne connaît pas) est alors un passage silencieux. Les agents qui laissent la commande s’exécuter quand un crochet échoue ou dépasse son délai font du crochet un simple rappel.",
            },
          ],
        },
        {
          kind: "details",
          title: "Agents non pris en charge",
          blocks: [
            {
              kind: "facts",
              items: [
                {
                  term: "Cursor",
                  text: "Pour l’instant : un JSON invalide ou une réponse qui ne correspond pas au schéma bloque l’action, et sans vrai Cursor pour vérifier, un crochet pourrait bloquer toutes les commandes. Il lit aussi seul les crochets de Claude Code : qui a les deux fait tourner la ligne Claude de Menisk dans Cursor, sans vérification.",
                },
                {
                  term: "OpenCode et Amp",
                  text: "Ils n’atteignent leur agent que par des greffons JavaScript, pas par une commande qui refuse.",
                },
                { term: "Windsurf", text: "Il n’a pas de page de crochets à lui." },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "questions",
      title: "Questions.",
      short: "Questions",
      lead: "Les réponses courtes.",
      blocks: [
        {
          kind: "facts",
          items: [
            {
              term: "Ça ralentit mon agent ?",
              text: "Le crochet prend environ 15 ms pour la plupart des commandes et 40 ms pour une qui contient une commande directe. Une petite commande passe tout droit. Une lourde est d’abord refusée puis renvoyée derrière `menisk run` : elle n’attend alors que si la machine n’a pas de place pour elle.",
            },
            {
              term: "Et si Menisk se trompe ?",
              text: "Lancez `menisk explain -- <commande>` pour voir ce qu’il pense, et `menisk history` pour savoir si des commandes ont été mesurées au-dessus de leur estimation. Écrivez ensuite une règle avec le bon `cost` et le bon `timeout`.",
            },
            {
              term: "Envoie-t-il quelque chose sur le réseau ?",
              text: "Seulement pour mettre à jour. `menisk update` télécharge une version, et `menisk status` demande à GitHub quelle est la dernière, une fois par jour au plus et seulement dans un terminal. C’est une requête sans identifiant, et `MENISK_NO_UPDATE_CHECK` la coupe. Le crochet et `menisk run` ne touchent jamais au réseau.",
            },
            {
              term: "Où sont mes données ?",
              text: "Dans `~/.menisk/`. Supprimez-le pour repartir de zéro : `digest.key` part avec, et les valeurs masquées de l’ancien historique ne se comparent plus aux nouvelles.",
            },
            {
              term: "Comment signaler un problème ou proposer une idée ?",
              text: "Dans une issue sur GitHub : votre système, `menisk --version`, la commande, ce que vous attendiez et ce qui s’est passé. `menisk status` et `menisk explain` montrent souvent la cause. Un problème de sécurité se signale en privé, avec Report a vulnerability dans l’onglet Security du dépôt, jamais dans une issue publique. Le code venant de l’extérieur n’est pas accepté pour l’instant. La façon dont Menisk est construit est sur la page d’architecture.",
            },
          ],
        },
      ],
    },
  ],
};
