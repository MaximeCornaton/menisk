# Utiliser Menisk

Menisk met en file les commandes lourdes de vos agents de code et lance chacune quand il y a la place.

## Installer

Une commande. Ni Bun, ni Homebrew, ni mot de passe.

```sh
curl -fsSL https://github.com/MaximeCornaton/menisk/releases/latest/download/install.sh | sh
```

1. **Il télécharge.** Le programme de votre machine, dont il vérifie la somme de contrôle.
2. **Il branche vos agents.** Il ajoute un crochet à chaque agent de code qu’il trouve.
3. **Il vous le dit.** Une ligne pour le programme, une par agent, et une aide si `~/.local/bin` n’est pas dans votre PATH.

Le programme ne parle qu’anglais. Vérifiez que ça marche, dans n’importe quel dossier :

```console
$ menisk --version
menisk <version>
$ menisk status
Idle. Nothing runs and nothing waits.

Queue  up to 10 at once, 13.6 GB together

Hooked: Claude Code.

Only the general rules apply: there is no rule in ~/.menisk/rules.json.
```

Menisk fonctionne sur macOS (Apple silicon ou Intel), sur Linux (x64 ou arm64) et sur Windows dans WSL2.

> [!NOTE]
> Sur Windows, tapez la ligne d’installation dans un terminal [WSL2](https://learn.microsoft.com/windows/wsl/install) et lancez-y aussi vos agents de code : un agent lancé en dehors ne passe pas par la file. Il faut WSL 2.5 ou plus récent (`wsl --update`). Il n’y a pas encore de version Windows native.

## Ce qu’il fait à votre machine

Quatre choses, et rien d’autre.

- **Un programme.** `~/.local/bin/menisk`, un seul fichier.
- **Un crochet par agent de code.** Une commande qu’il lance avant chaque commande du shell. Il est ajouté aux réglages que l’agent a déjà, après une copie du fichier s’il y en a un.
- **Un dossier de données.** `~/.menisk/` contient la file, l’historique, un index de votre usage de jetons, vos règles, `digest.key` (la clé qui masque les secrets), et des comptes du temps que ses commandes ont mis à verrouiller la file et cet index, sur les 7 derniers jours où quelque chose a été compté (des nombres seulement). Il est créé à la première utilisation.
- **Rien dans vos dépôts.** Il n’y a pas de démon. Git n’est utilisé que s’il est là.

Les seuls appels réseau sont le téléchargement de l’installation et les deux de la [mise à jour](#mettre-à-jour-et-retirer). Le crochet va dans un fichier par agent :

| Agent              | Fichier qui reçoit le crochet  |
| ------------------ | ------------------------------ |
| Claude Code        | `~/.claude/settings.json`      |
| Codex              | `~/.codex/hooks.json`          |
| Gemini CLI         | `~/.gemini/settings.json`      |
| GitHub Copilot CLI | `~/.copilot/hooks/menisk.json` |

Menisk n’a été essayé que dans Claude Code : les trois autres sont écrits d’après leur documentation et n’ont pas encore tourné ([limites](#limites)).

Un agent n’est branché que si son dossier existe. Sans aucun agent, le crochet est ignoré et la file marche quand même.

<details>
<summary>Comment vos fichiers de réglages et votre dossier de données sont gardés</summary>

- **Vos réglages.** Tous les autres réglages et crochets gardent leur valeur et leur ordre. L’espacement, l’indentation et les fins de ligne sont gardés aussi, mais seuls les valeurs et leur ordre sont promis.
- **Une copie d’abord.** Elle est enregistrée à côté du fichier sous le nom `<file>.menisk-<time>`. Elle garde le mode du fichier et contient ce que le fichier contenait, secrets de `env` compris.
- **Deux fois, c’est une.** Relancer `menisk install` ne change rien.
- **Copilot.** GitHub Copilot CLI lit chaque fichier `.json` de son dossier de crochets. Menisk y écrit un fichier à lui et ne touche à aucun des vôtres.
- **Crochets coupés.** Le crochet n’est compté présent que si son groupe correspond à `Bash`. Si vos réglages coupent tous les crochets (`disableAllHooks` pour Claude Code et GitHub Copilot CLI, `hooksConfig.enabled` pour Gemini CLI), le message le dit.
- **Laissé tel quel.** Le message dit quoi ajouter à la main quand un fichier n’est pas du JSON valide ou pas de l’UTF-8, quand on ne peut pas le réécrire avec les mêmes valeurs, quand c’est un lien, ou quand il est dans un dossier lié (tout dossier depuis celui de l’agent jusqu’au fichier).
- **Votre dossier de données.** Il est à vous seul : Menisk reprend l’accès des autres utilisateurs quand le dossier en a, même un dossier que vous avez créé à la main. Une liste d’accès (ACL) que vous avez ajoutée sur macOS reste. Un `~/.menisk` qui est un lien mène à un dossier que vous avez choisi, dont Menisk laisse le mode tel quel.

</details>

<details>
<summary>Où le crochet de chaque agent est lu</summary>

- **Claude Code.** Dans `CLAUDE_CONFIG_DIR` s’il est défini, sinon dans `~/.claude`.
- **Codex.** Dans `CODEX_HOME`, sinon dans `~/.codex`. Codex n’exécute un nouveau crochet qu’une fois que vous lui faites confiance : ouvrez `/hooks` dans Codex (`menisk install` le dit).
- **Gemini CLI.** Dans le dossier `.gemini` de `GEMINI_CLI_HOME`, sinon de votre dossier personnel.
- **GitHub Copilot CLI.** Dans `COPILOT_HOME`, sinon dans `~/.copilot`.

</details>

## Les commandes qu’il met en file

Le crochet demande la file quand votre agent lance directement un de ces programmes : ni par `bash -c` ni par un script à vous, ni depuis un autre dossier (`-C`, `--cwd`, `--dir`, `--prefix`, un chemin extérieur). Près de chaque programme figurent les mots qui rendent sa ligne lourde.

| Langage | Programmes |
| ------- | ---------- |
| JavaScript | `tsc`, `tsgo`; `vitest`; `jest`; `playwright`; `eslint`, `oxlint`, `biome`; `npm`, `npx`, `pnpm`, `yarn`, `bun`, `bunx`, `corepack`; `node` (`--test`); `webpack`; `vite` (`build`); `next` (`build`, `lint`); `turbo` (`test`, `build`, `type-check`, `typecheck`, `check-types`, `lint`) |
| Python | `pytest`; `unittest`; `manage.py` (`test`); `mypy`; `pyright` |
| Rust | `cargo` (`test`, `t`, `nextest`, `bench`, `build`, `b`, `check`, `c`, `clippy`, `doc`, `d`, `install`) |
| Go | `go` (`test`, `build`, `vet`, `install`) |
| Java | `mvn`, `mvnw` (`test`, `verify`, `integration-test`, `install`, `deploy`, `compile`, `test-compile`, `package`); `gradle`, `gradlew` (`test`, `check`, `connected`, `integrationTest`, `build`, `assemble`, `compile`, `jar`, `bootJar`, `war`, `bootWar`, `bundle`) |
| .NET | `dotnet` (`test`, `build`, `publish`, `pack`) |
| Swift | `swift` (`test`, `build`) |
| C, C++ | `make` (`test`, `check`, `build`, `all`, `type-check`, `typecheck`, `check-types`, `lint`); `cmake` (`--build`); `ctest` |

Les installations de paquets JavaScript sont aussi mises en file. `tsc`, `vitest`, `jest`, `playwright` et les linters sont lus comme des lignes entières : un script `test`, `build`, `type-check` ou `lint` de `npm`, `pnpm`, `yarn` ou `bun` est lourd comme le serait l’outil qu’il nomme. `biome` est léger : le crochet le laisse passer. `pytest`, `unittest`, `mypy`, `pyright`, `ctest` et `webpack` sont lourds sans aucun mot, et un `make` seul aussi.

- **Derrière un lanceur.** `python -m`, `uv run`, `uv tool run`, `uvx`, `poetry run`, `pdm run`, `hatch run`, `pipenv run`, `coverage run`, `bash` ou `sh` à qui on donne un script (`bash gradlew test`) et les lanceurs de JavaScript (`npx`, `pnpm exec` et les autres) sont traversés, quand ce qu’ils lancent est un de ces programmes.
- **Ce qu’on donne à un lanceur est passé.** `npm -w app test`, `yarn workspace app test` et `pnpm --filter app lint` sont mis en file comme le sont `npm test`, `yarn test` et `pnpm lint`, et `node node_modules/jest/bin/jest.js` comme l’est `jest`. Ne sont pas entendus : `yarn workspaces foreach`, et une ligne où une option que Menisk ne connaît pas prend sa valeur après une espace, comme `npm --loglevel silent test`.
- **Les questions qu’il connaît passent.** `make -n`, `pytest --co`, `go help build` ou `turbo run build --dry` ne lancent rien de votre dépôt.
- **Ce qu’il sait ne jamais finir passe.** Une commande qui surveille, comme `webpack serve`, `vite build --watch`, `gradle test -t` ou `npm run test:watch`, garderait une place jusqu’à sa limite : le crochet la laisse. Tous les serveurs ne sont pas vus : `turbo run lint dev` et `cmake --build build --target run` sont mis en file.
- **Les fichiers de test nommés passent.** Une exécution de `pytest`, `unittest`, `node --test`, `vitest` ou `jest` qui nomme des fichiers de test et rien d’autre est légère. Une option que Menisk ne connaît pas est comptée sans valeur, un fichier donné à l’une d’elles est donc compté comme nommé.
- **Une exécution filtrée coûte comme une autre.** `pytest -k a` n’apprend que de ses propres exécutions, et d’aucune autre ligne de ces outils. En attendant, son premier chiffre vient de mesures de projets publics sous Linux, quand son outil a été mesuré, ou est sinon souvent de 4 Go, et les vôtres le remplacent après trois exécutions réussies. Les 2 Go de `pytest`, `mypy`, `swift` et `dotnet` ne sont pas une mesure : c’est le moins qui vaille une place dans la file.

Il ne connaît pas `docker`, dont la mémoire est hors des processus que Menisk mesure, ni `tox`, `nox`, `deno`, `mix`, `xcodebuild`, `bazel`, `pip install` ou `uv sync`. Pour ceux-là, [une règle à vous](#un-programme-que-menisk-ne-connaît-pas) suffit. `menisk explain -- <command>` dit si votre agent est prié de mettre une ligne en file, et pourquoi.

## Règles de permission

Les règles de permission de votre agent lisent une commande depuis son début, et une commande lourde commence désormais par `menisk run --` : `Bash(npm test *)` ne correspond pas à `menisk run -- npm test`. Ce que cela change dépend de ce que fait la règle.

### Une règle qui refuse ou qui demande

Laissez-la telle quelle. Le crochet lit les règles `deny` et `ask` des fichiers de Claude Code et les règles de Codex. Quand l’une d’elles peut parler d’une commande, il ne dit pas à l’agent de la mettre en file : la commande se lance hors de la file, où votre règle s’applique. Quand l’agent écrit de lui-même la forme en file d’une telle commande, le crochet la refuse et demande de l’écrire sans `menisk run`, sauf si elle est écrite là où Menisk ne regarde pas, comme entre guillemets ou entre accents graves. Avec `Bash(npm install *)` dans `deny`, `npm install` est laissée à cette règle et `menisk run -- npm install` est refusée.

Ne déplacez jamais une telle règle vers la forme en file : une commande légère, ou toute commande quand Menisk échoue, se lancerait alors sans règle.

Menisk ne juge pas une règle comme le fait votre agent, il les lit large à dessein : une commande qui porte tous les mots d’une de vos règles est laissée hors de la file. Des commandes qu’aucune règle ne vise en restent donc hors, elles aussi : avec `Bash(npm test)`, c’est le cas de `npm run test:unit`, et avec une règle sur `> /dev/*` de toute commande d’une ligne qui porte `2>/dev/null`. Une telle commande se lance tout de suite, quelle que soit la mémoire qu’elle demande. `menisk explain` nomme la règle et les dossiers qu’il a lus.

> [!WARNING]
> Une commande en file contourne les règles que Menisk ne lit pas : celles de Gemini CLI et de GitHub Copilot CLI, un profil de macOS, un fichier qu’il ne peut pas lire ou ne comprend pas (`menisk status`, `explain` et `install` nomment les fichiers), les `disallowed-tools` d’un skill, les règles d’une session, de `--settings` ou d’un programme bâti sur le SDK d’un agent. Elle contourne aussi les règles `Read` et `Edit` que Claude Code applique à `cat`, `head`, `sed` ou `tee` : elles ne sont pas suivies derrière `menisk run`. Il en va de même de vos propres hooks que Claude Code filtre par commande avec leur champ `if` (d’après sa documentation, non essayé ici). Pour celles-là, gardez votre règle et ajoutez-en une seconde pour la forme en file. Comme toute règle d’un agent, ce que Menisk lit est du texte, et n’est pas une barrière de sécurité.

### Une règle qui autorise

Il lui faut une seconde forme, étroite, pour la commande en file. Mettez d’abord `~/.local/bin` dans votre PATH : sans cela l’agent écrit `"$HOME/.local/bin/menisk" run --`, que les règles ci-dessous ne reconnaissent pas et que les règles de Codex ne peuvent pas exprimer. Une commande peut toujours s’écrire d’une façon qu’elles ne voient pas (une option avant `--`, une enveloppe, `sh -c '...'`, pour Codex une redirection) ([un exemple](https://code.claude.com/docs/en/permissions#bash-rule-limits)). Des règles ci-dessous, seules celles de Claude Code ont été essayées.

**Claude Code** ne retire pas `menisk` comme il retire `timeout` ([les enveloppes](https://code.claude.com/docs/en/permissions#process-wrappers)). Le refus l’emporte sur la demande, et la demande sur l’autorisation. Dans `~/.claude/settings.json` :

```json
"permissions": {
  "allow": ["Bash(menisk run -- npm test *)"]
}
```

> [!WARNING]
> N’autorisez jamais `Bash(menisk run *)` ni `Bash(menisk run -- *)` : elles autorisent toute commande. Ni une règle pour un programme qui exécute n’importe quel code, comme `Bash(menisk run -- python *)` : en [mode auto](https://code.claude.com/docs/en/permission-modes), Claude Code écarte `Bash(python *)`, et ne dit pas qu’il fait de même derrière Menisk.

**Codex** compare exactement les premiers mots ([les règles](https://developers.openai.com/codex/rules)). Dans `~/.codex/rules/default.rules` :

```text
prefix_rule(pattern = ["menisk", "run", "--", "npm", "test"], decision = "allow")
```

Un motif fait seulement de `menisk`, `run`, `--` avec `allow`, la valeur par défaut, lance toute commande hors du bac à sable.

**Gemini CLI** accepte une expression régulière, et parmi ses règles la priorité la plus haute l’emporte ([le moteur de règles](https://geminicli.com/docs/reference/policy-engine/)). Menisk ne lit pas ses règles : pour refuser aussi la forme en file, ajoutez à côté de votre règle, dans `~/.gemini/policies/menisk.toml` :

```toml
[[rule]]
toolName = "run_shell_command"
commandRegex = "menisk run .*npm install"
decision = "deny"
priority = 100
```

**GitHub Copilot CLI** : ses règles en `:*` portent sur le début d’une commande ([la référence des commandes](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference)), donc une règle sur `npm test` ne correspond très probablement pas derrière la file. Menisk ne lit pas ses règles : vérifiez les vôtres.

## Les commandes du quotidien

Vous les tapez rarement : votre agent met `menisk run --` devant une commande lourde, et Menisk lui répond. Elles sont pour vous, pour regarder et comprendre.

> [!TIP]
> Ajoutez `--json` à `status`, `history` et `tokens` quand un script lit la réponse.

### `menisk run`

Lance la commande quand il y a de la place. Son entrée, sa sortie et son code de sortie passent tels quels. Tant qu’elle attend ou tourne, ou qu’il lui reste un dernier message que personne n’a lu, le Mac ne se met pas en veille pour cause d’inactivité.

```console
$ menisk run -- pnpm type-check
```

### `menisk status`

Ce qui tourne et ce qui attend, dans l’ordre de la file, imprimé une fois. Il n’y a qu’une file pour toutes les commandes, légères ou lourdes. `--live` ouvre un écran vivant.

```console
$ menisk status
1 running, 1 waiting.

Queue  1 of 10 running, 1 waiting, 4.0 GB reserved of 13.6 GB, 3.7 GB used
  STATE         TIME    MEMORY  PROJECT  SESSION        COMMAND
  running     4m 42s    3.7 GB  api      api migration  pnpm type-check
  waiting 1  30m 08s  ~11.0 GB  web      pid 70112      pnpm build

~ is the memory a waiting job is expected to need.

Hooked: Claude Code.

Only the general rules apply: there is no rule in ~/.menisk/rules.json.
```

`Hooked` nomme les agents de code à qui il est demandé de mettre leurs commandes lourdes en file. Un agent dont les crochets sont coupés, ou dont le fichier ne se lit pas, est nommé à part, et `status --json` les donne tous dans `agents`. À côté d’un agent branché, `Not hooked` nomme celui qui a tourné ici et n’a pas de crochet. `menisk install leaves the file of` nomme celui dont il n’écrira pas le fichier, avec la raison : ajoutez le crochet vous-même. Quand le programme que lance le crochet `is not there or cannot be run`, le crochet laisse passer toutes les commandes : relancez la ligne d’installation. Pour Codex, il faut aussi que vous ayez approuvé le crochet, ce que `status` ne peut pas voir : dans un terminal, il vous le rappelle. Il lit le fichier de chaque agent du tableau de [l’installation](#ce-quil-fait-à-votre-machine) et aucun autre : des crochets coupés dans les réglages d’un projet, ou par une politique, ne sont pas vus.

Quand la machine manque de mémoire, `status` dit aussi qui la tient quand ce n’est pas la file : le programme hors de la file qui tient plus que toutes les commandes en cours réunies, sous la forme `Outside the queue, "node" holds 19.5GB in 3 processes (largest: pid 41230), more than all the queue's jobs together. Menisk does not stop it: only whoever started it should.` Un programme, ce sont tous les processus hors de la file qui exécutent le même fichier, ou un fichier de la même `.app` la plus englobante. Un processus dont le fichier ne peut pas être lu (sous Linux, celui d’un autre utilisateur) compte seul. Rien d’autre n’en est dit, ni dossier, ni âge, ni argument, ni ligne de commande, et `status --json` donne les mêmes faits dans `holder`. Personne n’est nommé sans manque de mémoire, quand aucun programme n’en tient autant, ou quand la mémoire d’une commande ne peut pas être dite. La mémoire que des processus partagent peut être comptée pour chacun, et ce que le système ne dit pas est laissé de côté : le chiffre peut donc être au-dessus ou au-dessous de la vérité. Un nom de fichier qui est un numéro de version, ou qui n’a aucune lettre, n’est pas montré : le programme est alors `a program with no name to show`, avec ses processus et leur mémoire. Sous WSL2, ce que tient Windows n’est pas vu.

Quand c’est un processus de macOS, `status` le dit : `... Menisk does not stop it, and only an administrator can: a restart of the Mac starts it afresh.` Un cas connu est `fseventsd`, le service des événements de fichiers, qui peut cesser de rendre sa mémoire. Redémarrer le Mac la libère. Sinon, vous pouvez redémarrer ce seul service avec `sudo killall fseventsd` (macOS le relance), mais quittez d’abord Docker Desktop, les serveurs de développement, les observateurs de tests et les agents de code : Docker Desktop peut planter, et les programmes qui surveillent des fichiers peuvent ne plus voir les changements, sans erreur, jusqu’à leur réouverture. N’utilisez pas `kill -9`.

### `menisk mode`

La mémoire que les commandes peuvent réserver ensemble. Il y a deux modes, sur un Mac :

- **`balanced`.** Celui dans lequel Menisk démarre : les commandes réservent 85 % de la mémoire, 13,6 GB sur un Mac de 16 GB.
- **`full`.** Les commandes réservent toute la mémoire, 16 GB sur un Mac de 16 GB.

```console
$ menisk mode full
full: jobs may book 16.0 GB
```

`menisk mode` seul dit le mode. `menisk mode full` et `menisk mode balanced` le choisissent, à un terminal. Sans terminal elles sont refusées, et c’est ainsi que les agents lancent d’ordinaire une commande ; un agent à qui l’on donne un terminal peut le choisir. Il vaut pour tous les agents de la machine jusqu’à ce que vous le changiez, et `menisk status` le dit tant qu’il est `full`. Il s’applique aux prochains démarrages, aussi pour les commandes qui attendent déjà : rien de ce qui tourne n’est arrêté.

`full` démarre plus de commandes à la fois, si bien qu’elles attendent parfois moins les unes derrière les autres. Quand le Mac manque de mémoire, ce mode n’apporte rien, car pas plus de cinq huitièmes de la mémoire ne peuvent alors être réservés, quel que soit le mode. Il peut même coûter un peu : plus de commandes à la fois peuvent mener le Mac à ce manque plus tôt. Il laisse moins de mémoire à votre éditeur, à votre navigateur et à vos agents. Sous Linux et dans WSL2, qui tuent un processus quand la mémoire vient à manquer, il n’y a pas de `full`.

### `menisk explain`

Si votre agent est prié de mettre la commande en file, et sa classe et la mémoire qu’elle demande quand une règle la décrit ou que des exécutions semblables ont été mesurées. Ne lance rien. Si l’estimation semble fausse, [écrivez une règle](#vos-propres-règles).

Un argument seul est lu comme une ligne de shell, comme celle de votre agent : `menisk explain -- 'cd web && npx tsc'`. Des commandes d’une ligne, il parle de celles dont votre agent est averti, ou de chacune quand il n’est averti d’aucune.

```console
$ menisk explain -- pnpm type-check
Your agent is told to queue pnpm type-check: it needs about 4.0 GB.

  class       type-check
  why         a type-check loads a whole program in memory
  folder      the top of the repository
  memory      about 4.0 GB, from its rule: not measured enough yet
  limit       30 min
  pass        not kept
  rules read  of this machine, of you and of ~/web

Only the general rules apply: there is no rule in ~/.menisk/rules.json.
```

### `menisk history`

Ce qu’a fait la file : attentes, durées, estimations, mémoire occupée. `--days` va jusqu’à 7. Les lignes plus anciennes ne sont pas lues, et quittent le fichier deux par deux à mesure que les commandes finissent, une autre s’écrivant à chaque fois : après une semaine chargée, certaines peuvent donc rester longtemps sur le disque. HELD est la part de la mémoire occupée sur ces jours : ce que chaque exécution a réservé, multiplié par sa durée. Une exécution arrêtée compte, une commande à qui une réussite a répondu ne compte pas. Les classes sont listées selon cette part, et une classe où elle est haute est celle à alléger. Avec `--json`, `held` est en GB.h. Work et Wait additionnent les durées d’exécution et les attentes des commandes : les agents travaillent côte à côte, aucun des deux n’est donc une durée de votre journée, et rien de ce qui est noté ne dit ce qui serait arrivé sans la file. Les attentes ne comptent que les travaux démarrés : un travail abandonné pendant son attente n’est dans aucune. UNDER est une part des exécutions mesurées, et non de toutes : une exécution finie avant sa première mesure, arrêtée ou emballée est laissée de côté, et quand il n’y en a pas d’autre la colonne affiche `-`. SAVED est le temps que la machine aurait passé à exécuter les commandes à qui une réussite a répondu, d’après leur durée habituelle. Ce n’est pas votre temps : vous avez pu attendre l’exécution qui a donné la réussite. Avec `--json`, c’est `saved`, en millisecondes, `measured` est le nombre d’exécutions dont viennent `peak`, `estimate` et `under`, et `ranAway` le nombre de celles qui se sont emballées. Quand `other`, les commandes qu’aucune règle ne décrit, a occupé bien plus que toute classe, une ligne dit qu’[une règle à vous](#vos-propres-règles) les nomme. La ligne Memory dit combien d’exécutions mesurées ont été vues au-dessus de leur estimation, le plus haut pic parmi elles, combien d’exécutions sont laissées de côté, et combien de celles-là se sont emballées. La légende sous les tableaux explique les colonnes que la fenêtre montre : une fenêtre étroite en omet, `--json` les a toutes.

```console
$ menisk history
Last 24 hours: 18 commands ran.

  Work    16m 36s of run time, added up over the commands
  Wait    0s added up, half waited 0s or less, 9 in 10 waited 0s or less
  Memory  0 of 18 measured runs seen above the estimate (0%), the largest at 4.0 GB

By class
…
```

### `menisk tokens`

Où sont passés les jetons de Claude Code. `--by` répartit le total par `session`, `agent`, `type` ou `model`, et `--top` limite les lignes.

```console
$ menisk tokens
$0.22 at API prices in the last 7 days.

  Calls       6, reading 55k tokens each
  Split       cache read 29%, cache write 27%, output 44%, input 0%
  Paid again  $0.00: $0.00 after an expired cache, $0.00 after a changed context

By session
…
```

### `menisk install`

Ajoute le crochet à chaque agent. Sans risque si on le lance deux fois. La ligne d’installation le lance pour vous.

### Les autres commandes

- **`menisk update`.** Amène le programme à la dernière version, ou dit qu’il y est déjà ([mettre à jour](#mettre-à-jour-et-retirer)).
- **`menisk uninstall`.** Retire le crochet ([retirer](#mettre-à-jour-et-retirer)).
- **`menisk --version`.** La version du programme.
- **`menisk hook`.** Vous n’avez rien à taper : l’agent l’appelle avant chaque commande du shell.

`--help` ou `-h` juste après le nom de n’importe laquelle de ces commandes, ou de celles du dessus, dit ce qu’elle fait et ne lance rien.

### Options et codes de sortie de `menisk run`

Une commande démarre quand la mémoire dont elle a besoin est libre. Aucun réglage n’est nécessaire. Quand il le faut, `menisk run` accepte ces options :

- **`--cost GB`.** Fixe la mémoire dont cette commande a besoin, en Go. Cette valeur vaut tant que les dernières exécutions de la même commande, au même endroit, n’ont pas pris plus. Sinon, c’est la plus haute de ses dernières exécutions qui est réservée, et `menisk run` le dit en une ligne, jusqu’à ce qu’une exécution plus récente réussisse sans dépasser `GB`. Celle qui demande plus que ce qui peut être réservé tourne seule, quand aucune autre commande ne tourne.
- **`--timeout MIN`.** Fixe sa limite de temps, en minutes d’éveil de la machine.
- **`--priority`.** La sert en premier.
- **`--allow-refused`.** Lance une commande qu’une de vos règles refuse avec `unless-allowed`.
- **`--fresh`.** Relance une vérification, même si elle a déjà réussi sur les mêmes fichiers.

Le code de sortie de `menisk run` est celui de sa commande. Quand Menisk termine la commande ou ne la lance pas, c’est celui qu’un shell donne :

| Code | Pourquoi |
| ---- | -------- |
| 0    | Elle a réussi, ou une réussite sur les mêmes fichiers a répondu. |
| 1    | Personne ne l’a vue finir, elle n’a pas démarré parce que la file est restée occupée (elle a été arrêtée) ou parce que son dossier n’existe plus ou n’est pas accessible, ou Menisk a planté. |
| 2    | Refusée par une de vos règles ou une règle générale, erreur dans ses arguments ou dans `rules.json`, ou machine ou base qui n’a pas répondu. |
| 124  | Sa limite de temps est passée. |
| 126  | Son programme, ou l’interpréteur de son script, existe et ne peut pas être exécuté, ou, là où Menisk la lance sans `nice` (le système n’en a pas, ou un bac à sable le refuse), l’interpréteur de son script n’existe pas. |
| 127  | Son programme n’existe pas, ou, là où Menisk la lance avec `nice`, l’interpréteur de son script n’existe pas. |
| 137  | Elle s’est emballée : au-dessus de 1,75 fois la mémoire à laquelle la machine tue pendant 1 minute, sous pression mémoire. Là où la machine ne dit pas cette mémoire, ou sa pression, l’exécution n’est pas gardée, et le dit sur stderr. |
| 143  | Menisk a reçu l’ordre de s’arrêter (un signal envoyé à `menisk run`). |

Une commande qui ne peut pas démarrer est dite en une ligne sur stderr, et sa place est rendue. [Un travail et ses processus](internals.md#a-job-and-its-processes) dit ce qui se passe d’autre à la fin d’une exécution.

### La mémoire qu’une commande demande

Menisk la mesure sur les exécutions passées de la même commande dans le même dossier, et l’estime d’après une règle tant qu’il n’y en a pas eu assez qui ont réussi. Menisk retient les 10 dernières exécutions, et les 3 dernières qui ont compté, aussi anciennes soient-elles : tant que 3 d’entre elles ne comptent pas, ce que dit la règle est le minimum attendu. Ce que la machine peut prendre est calculé d’après sa mémoire et ses cœurs.

Une exécution dont le système n’a pas dit toute la mémoire ne compte pas comme une réussite, et ne peut que relever ce qui est attendu. [Comment la mémoire est estimée](internals.md#how-memory-is-expected) en dit plus.

### Quand une commande doit attendre

La file est servie dans son ordre. La première commande qui ne tient pas laisse passer celles qui tiennent, pendant dix minutes au plus. Ensuite sa place lui est due : seules les commandes qui la lui laissent passent devant. La place d’une commande prioritaire qui ne tient pas lui est due tout de suite.

Une session a un seul tour, quel que soit le poids de ce qu’elle lance : celle qui vient de lancer une commande légère passe aussi après les autres pour la lourde suivante.

Annulée puis remise dans la file en moins de dix minutes, elle garde ce qui en est déjà passé. Elle peut encore ne jamais démarrer si elle est annulée plus souvent que la file ne met à se vider, ou si sa ligne de commande change à chaque fois. [Qui démarre, et qui passe devant](internals.md#who-starts-and-who-passes) dit ce que signifient les lignes d’attente.

### L’écran vivant

`menisk status --live` relit la file chaque seconde et la montre par session : ce que chacune a fait dernièrement (done), ce qui tourne pour elle (now) et ce qui l’attend (next). Une commande y est nommée par sa sorte (`tests`, `build`), ou par sa ligne quand aucune règle ne la décrit, sauf une fois finie.

```console
$ menisk status --live
4 running, 4 waiting.  16.0 GB, 10 cores

  ██████████████████▓▓▓▓▓▓▓▓▓██████████████████████████▓▓░░░░░

                 reserved   in use
  █ type-check     4.0 GB   4.5 GB
  ▓ tests          2.0 GB   1.8 GB
  █ build          6.0 GB   2.5 GB
  ▓ lint           0.5 GB   0.3 GB
  ░ free           1.1 GB

         done               now                next
shop     ✓ tests x2 41s     ● type-check 26s   ○ deploy 2nd
         ✗ bun test 1s      ● lint 9s
         ✓ tests 14s        ● tests 1s

mobile   ✗ type-check 10s   ● build 58s        ○ type-check 1st, the queue lacks 2.9 GB for this job
                                                 any job that fits may pass it for 10m 00s
                                               ○ tests x2 3rd, 4th

blog     ✓ check 3m 41s                        ! waits for you 4m 00s

Only the general rules apply: there is no rule in ~/.menisk/rules.json.
```

`q` ou Ctrl-C pour quitter. La dernière image reste dans votre terminal, écrite une fois, et le code de sortie est 0. Ctrl-Z arrête l’écran et `fg` le reprend. L’écran ne fait que lire : il n’arrête rien, ne libère aucune place et n’écrit rien dans la file.

- **La barre.** La mémoire que les commandes peuvent réserver. La légende en dessous donne, pour chaque part, `reserved` (sa part) et `in use` (ce que ses processus tiennent maintenant).
- **done.** Les commandes que Menisk a lancées pour la session, nommées par leur classe. Réussie s’écrit `✓` et ratée `✗` (`ok` et `x` sans Unicode).
- **next.** L’ordre de la file, priorité comprise, qui n’est pas toujours l’ordre de démarrage. La première commande qui ne peut pas démarrer dit ce qu’elle attend.
- **Laissée derrière.** Une commande dont le `menisk run` est parti, ou que plus personne ne surveille, apparaît comme telle, à arrêter.
- **waits for you.** Affiché seulement quand l’agent le dit dans son propre fichier de session. Menisk ne voit jamais ce que l’agent compte faire ensuite.

Une session sans rien qui tourne, rien qui attend et aucune étape depuis une heure n’est pas montrée. Une fenêtre courte dit combien de sessions sont cachées, et sous environ 100 colonnes les trois parties d’une session sont empilées.

`--live` demande un terminal en entrée comme en sortie, `TERM` différent de `dumb` et pas de `--json`. Sans cela, il imprime une fois, comme `status`, et dit pourquoi sur stderr. Il n’est jamais lancé pour vous : un agent qui lance `menisk status` obtient toujours une seule réponse. `NO_COLOR` est respecté. Une file qu’un écrivain garde est attendue au moins 5 secondes. [L’écran vivant et la sortie simple](internals.md#the-live-screen-and-the-plain-output) dit comment ils sont dessinés.

<details>
<summary>La sortie pour un programme</summary>

Dans un tube, `status` est du texte simple :

```console
$ menisk status | cat
1 running, 1 waiting.
Queue: 1 of 10 running, 1 waiting, 4.0GB reserved of 13.6GB, 3.7GB used
state	time	memory	project	session	command
running	4m42s	3.7GB	~/DEV/api	48213	pnpm type-check
waiting#1	30m08s	~11.0GB	~/DEV/web	70112	pnpm build
Hooked: Claude Code.
Only the general rules apply: there is no rule in ~/.menisk/rules.json.
```

Une commande plus large que 200 cellules (une lettre large ou un emoji en prend deux) y est coupée en son milieu, de sorte que son début et sa fin disent encore laquelle c’est. Seul `status --json` la rend entière.

La ligne de la file dit ce que ses commandes en cours ont réservé, sur ce qui peut l’être à cet instant, à côté de ce qu’elles utilisent. Un chiffre suivi de `+` (`1.2GB+`) est un minimum, parce que le système ne dit pas la mémoire de chaque processus de la commande ; quand il en dit trop peu, il affiche `?`. `status --json` le donne à part, dans `usedComplete`.

</details>

<details>
<summary>Les programmes terminés qui gardent de la mémoire</summary>

Sur un Mac, un programme qui plante attend le rapporteur de plantage de l’application d’où il a été lancé. Quand ce rapporteur est cassé, le programme reste pour toujours avec sa mémoire, et aucun signal ne le termine, `kill -9` compris. `status` le dit alors à une personne dans un terminal, à partir de 1 Go :

```text
104 programs have ended and still hold 36.7 GB, and no signal can free them. Started from Visual
Studio Code: quit it, or restart the computer.
```

Ils partent quand l’application qui devait répondre se ferme. Fermer ses fenêtres ne suffit pas. Une commande lancée par `menisk run` n’attend pas ce rapporteur. `status --json` les donne à un script dans `stuck` (`programs`, `used` en Go, `usedComplete`, `apps`), `null` quand il n’y en a pas. Un agent qui lit `status` sans `--json` à travers un tube n’en apprend rien : quitter une application, c’est à vous de le décider.

</details>

<details>
<summary>Lire vos jetons : les chiffres et le conseil du cache d’une heure</summary>

`Paid again` compte le contexte que le cache tenait déjà : `after an expired cache` quand la pause a duré plus que sa vie, `after a changed context` sinon. Les chiffres sont des prix d’API, pas votre facture : sur un abonnement, ils mesurent la consommation. Un montant marqué `~` prend le prix d’un autre modèle de sa famille, et un modèle sans prix connu est laissé hors des montants : un montant fait de ses seuls appels affiche `-`. Une ligne nomme les deux.

Un transcript ou un dossier qui ne peut pas être lu est laissé de côté : un avertissement le nomme, et le reste est compté.

Sur sept jours ou plus, `menisk tokens` dit aussi quels types d’agents, et si vos conversations principales, auraient coûté moins avec un cache qui vit une heure au lieu de 5 minutes. La fin de sa sortie se lit alors :

```console
Advice
  1h cache  builder would have cost $52.40 less (17%) at API prices in the last 7 days, with
            cacheTtl: 1h under experimental in the file of its definition.
  1h cache  main session would have cost $14.20 less (15%) at API prices in the last 7 days, with
            "promptCacheTtl": "1h" in the settings of Claude Code.

A built-in type has no file: a definition of its name replaces its prompt
(https://code.claude.com/docs/en/sub-agents). A setting, a variable or usage credits may win over
one already there.
```

- **Un agent.** Il prend `cacheTtl: 1h` dans le bloc `experimental` de sa [définition](https://code.claude.com/docs/en/sub-agents#supported-frontmatter-fields), à partir de Claude Code 2.1.248. Il n’est lu que dans le fichier d’un agent : `--agents` l’ignore.
- **Les conversations principales.** Elles prennent `"promptCacheTtl": "1h"` dans les [réglages](https://code.claude.com/docs/en/settings-reference#promptcachettl), à partir de 2.1.242. Sur un abonnement, dans ses limites, elles ont déjà l’heure. Avec elle vient la [compaction au repos](https://code.claude.com/docs/en/settings-reference#idlecompaction) : une conversation de plus de 200 000 jetons laissée environ une heure est compactée, sauf si `idleCompaction` vaut `false`.
- **Moins de sept jours.** Aucun conseil (`--days 1`), et une ligne le dit. Avec `--json`, c’est la liste `oneHourCache`.

Le conseil est une estimation sur les jours passés, et il peut se tromper. [Comment le conseil est calculé](internals.md#how-the-advice-is-worked-out) dit quand, et ce qui peut l’emporter sur le réglage.

</details>

<details>
<summary>Les secrets d’une ligne de commande</summary>

Ce que la file garde d’une commande, et montre (`menisk status`, `menisk history`), cache ce qui ressemble à un secret. La ligne est lue argument par argument et aucun guillemet n’est lu : un secret finit avec son argument.

- Un nom qui dit un secret et qui donne cache tout ce qui le suit, jusqu’à la fin de son argument, quoi qu’il contienne. Un nom dit un secret, quelle que soit la casse, quand il contient `token`, `secret`, `password`, `passwd`, `passphrase`, `pwd`, `credential`, `auth` (mais pas `author`), `api key`, `private key` ou `access key` (écrits attachés ou avec `-`, `_` ou `.`), ou `pass` comme dernière partie (`--pass`, `DB_PASS`, `dbPass`, `dbPASS`, pas `pass.word` ni `pass-on-no-patterns`).
- Il donne par une marque, après d’éventuels parenthèses, guillemets, barres obliques inversées et blancs : une suite de `= : + > ! ? |` qui contient `=` (`=`, `+=`, `:=`, `==`, `=>`), un `>` sans blanc devant (`<password>...`), ou un deux-points (`Authorization: ...`, `"password": ...`). Un deux-points qui touche ce qui est de ses deux côtés, après un nom qui n’est pas écrit comme un en-tête, n’en est pas une (`auth:test`, `HEAD:src/Token.ts`). Une option n’a pas besoin de marque (`--token ...`).
- Quand il ne reste que des parenthèses, des guillemets et des blancs après le nom d’une option, ou après une marque, l’argument suivant est caché en entier (`--token ...`, `--token= ...`, `-H "Authorization: " ...`). Si cet argument se lit comme une option qui dit un secret, celui d’après est caché aussi. Un argument vide, un argument qui commence par `--` et une lettre et un mot d’enveloppe (`:::`, `{}`, `;`, `+`) ne sont jamais la valeur, pas plus que ce qui suit une variable vide donnée par `env` (`env TOKEN= npx tsc`).
- Une variable dont le nom ne dit rien est cachée aussi quand elle est tout en capitales ou donnée à une commande par un `env` que Menisk sait lire. L’argument par lequel `env` la donne est caché après son premier `=` ; ailleurs (`sh -c 'CI=1 npx tsc'`, `-DFOO=...`) sa valeur s’arrête au premier blanc.
- Dans une adresse, l’utilisateur et le mot de passe (`https://user:password@host`, quelle que soit la casse, jusqu’au dernier `@` avant l’hôte), à l’intérieur d’un argument.

Le prix : ce qui suit un secret dans le même argument n’est plus lisible. `sh -c "API_TOKEN=... npx tsc"` est montré comme `sh -c API_TOKEN=#...`, `git commit -m "fix(auth): the login"` et `git commit -m "auth: ..."` perdent leur message, et une option dont le nom dit un secret et qui ne prend pas de valeur cache le mot suivant (`docker run -eGITHUB_TOKEN img`, `env -uGITHUB_TOKEN npx tsc`). Les commandes restent distinguées, par les chiffres. Pour garder une ligne lisible, écrivez `API_TOKEN=... menisk run -- npx tsc` ou `env API_TOKEN=... npx tsc`.

Chaque valeur est remplacée par `#` et 12 chiffres hexadécimaux, qui distinguent les valeurs égales et ne rendent rien. La clé est `~/.menisk/digest.key` : un fichier de clé qui ne peut pas être lu, ou d’une autre longueur, est une erreur qui dit quoi faire, et `menisk run` et `menisk explain` s’arrêtent dessus dès qu’ils ont une valeur à masquer. Un `menisk run` que le système ne nomme jamais lance quand même sa commande, puisqu’il ne garde rien. Copier `queue.db` seul montre quelles valeurs sont égales et rien qu’on puisse en deviner. [Comment un secret est masqué](internals.md#how-a-secret-is-hidden) en dit plus sur la clé.

Les exécutions écrites avant cette version, ou par une plus ancienne qui travaille encore sur le même fichier, restent dans `queue.db` comme elles ont été écrites, secrets en clair compris, et certaines pour toujours. Pour vous en défaire, supprimez le fichier quand aucun `menisk run` n’attend ni ne tourne : l’historique repart de zéro.

Ce qui reste en clair :

- un argument nu (`mysql ...`) et une option courte (`-p ...`) ;
- un nom qui ne dit rien : `build=...`, `--user u:p`, `-passin pass:...`, `AccountKey=...`, `sig=...`, `--jwt`, `--key`, `Cookie: session=...`, `X-Amz-Signature=...` ;
- pass avant la fin d’un nom ou écrit dans un mot plus long : `db_pass_prod=...`, `user_pass2=...`, `mypass=...`, `sshpass=...` ;
- un nom hors ASCII (`--clé`) ;
- une valeur par défaut derrière un nom (`token || ...`, `token ?? ...`), et une valeur après un signe égal écrit comme un argument à part (`--token = ...`) ;
- un nom ou une adresse écrits avec l’encodage par pourcents (`token%3D...`, `https%3A%2F%2F...`), et une adresse sans schéma (`user:password@host`) ;
- un nom qui n’est pas une option et sa valeur en deux mots ou deux arguments (`npm config set _authToken ...`, `echo password ...`, `gh secret set TOKEN --body ...`), ou en deux champs (`name` et `value`) ;
- un nom et sa valeur séparés par une virgule ou une parenthèse (`h.set('Authorization', ...)`, `setToken('...')`) ;
- un index qui contient quelque chose (`TOKEN[0]=...`), et une balise avec des attributs (`<password type="a">...`) ;
- un nom qui n’est pas tout en capitales, avec un deux-points sans espace (`x-api-key:...`, `authToken:...`) ;
- après une option, une valeur qui commence par deux tirets et une lettre (`--token --...`) ;
- la suite, après un blanc, d’une variable dont le nom ne dit rien (`-e "CONN=a b"`) ;
- une here-string après un nom qui n’est pas une option (`gh secret set API_TOKEN <<< ...`) ;
- un en-tête sans les guillemets que son shell demande, après son premier mot (`-H Authorization: Bearer ...`) ;
- ce qu’un programme lit après sa propre marque de liste (`parallel t --token ::: ...`) ;
- une variable donnée par un env écrit dans le texte d’un shell, quand son nom ne dit rien et n’est pas en capitales (`sh -c "env conn=... tsc"`) ;
- une adresse dont le mot de passe contient une barre oblique, un point d’interrogation, un dièse, un guillemet ou un blanc, ou dont les barres obliques sont échappées (`u:a/b@h`, `u:a?b@h`, `u:a#b@h`, `u:a'b@h`, `u:a b@h`, `https:\/\/u:p@h`).

Ce qu’une commande affiche lui appartient, et n’est pas masqué, pas plus que ce que `nice` dit d’un script dont il ne peut pas lancer l’interpréteur : il nomme le script, avec son chemin. Pour garder un secret hors de l’historique, donnez-le à la commande dans une variable ou une option dont le nom dit ce que c’est.

</details>

## Vos propres règles

Sans règles, les règles générales s’appliquent, et `menisk status` le dit. Écrivez-en une quand vous savez mieux, par exemple pour une suite de tests qui lance toute une appli.

Vos règles sont essayées dans l’ordre, avant les règles générales. Dans `~/.menisk/rules.json` :

```json
{
  "rules": [
    {
      "class": "e2e",
      "why": "the browser tests start a whole app",
      "match": "^pnpm e2e\\b",
      "cost": 6,
      "timeout": 45,
      "cached": false
    }
  ]
}
```

Ensuite `menisk explain -- pnpm e2e` répond `class e2e`, `memory about 6.0 GB` et `limit 45 min`.

| Champ           | Signification |
| --------------- | ------------- |
| `class`         | Son nom, montré par `explain` et `status`. Pas `other` : c’est une commande qu’aucune règle ne décrit. |
| `why`           | La raison, montrée par `explain` et quand la commande est refusée. |
| `match`         | Une expression régulière sur la ligne de commande. |
| `cost`          | Les Go dont la commande a besoin, tant qu’elle n’a pas été assez mesurée. Un nombre positif et fini. |
| `timeout`       | Minutes d’exécution pendant que la machine est éveillée (sa veille n’est pas comptée), jusqu’à 1440 (24 heures). À la limite, la commande est arrêtée. |
| `cached`        | Si c’est une vérification dont la réussite est gardée un jour. |
| `onlyFiles`     | Facultatif. S’applique seulement quand les cibles sont toutes des fichiers, dont au moins un correspond à cette expression. |
| `repositoryHas` | Facultatif. S’applique seulement dans un dépôt dont le dossier racine contient ce chemin. |
| `folder`        | Facultatif. S’applique seulement dans un dépôt, dans un dossier correspondant à cette expression. Le dossier est relatif à la racine du dépôt, avec une barre finale, et vide à la racine : `^(apps/web/.*)?$` correspond à la racine et à tout ce qui est sous `apps/web` ; `^(apps/web/)?$` correspond à la racine et à `apps/web` seulement, pas à ses sous-dossiers. Tout dépôt où la commande s’exécute est visé : associez-le à `repositoryHas` pour en nommer un. |
| `refused`       | Facultatif. `unless-allowed` (`--allow-refused` la lance) ou `always`. |

> [!NOTE]
> Tant que le fichier de règles est faux, aucun nouveau travail ne démarre et aucun agent n’est prié de mettre une commande en file : ses commandes se lancent telles quelles.
> `menisk status` dit ce qui est faux.

Menisk ne vérifie pas le temps que prennent vos expressions, et l’agent arrête le hook au bout de 2 secondes puis lance la commande, y compris une qu’une règle refuse. Une expression est essayée depuis chaque position d’une ligne : une qui lit loin depuis beaucoup d’entre elles, comme `deploy .*--prod`, prend environ quatre fois plus de temps sur une ligne qui répète `deploy` deux fois plus. Quand vous le pouvez, commencez-la par `^`, comme dans `^pnpm deploy .*--prod`, qui n’est essayée que depuis le début. Une expression qui revient trop en arrière, comme `^(a+)+$` sur trente `a` et un `!`, occupe le moteur puis le fait abandonner, ce qui compte comme aucune correspondance : une règle qui refuse laisse alors passer la commande.

### Un programme que Menisk ne connaît pas

Une règle à vous fait aussi demander la file par le crochet, pour tout programme par lequel la ligne commence. Pour `tox` :

```json
{
  "rules": [
    { "class": "tox", "why": "tox runs every environment", "match": "^tox\\b", "cost": 4, "timeout": 30, "cached": false }
  ]
}
```

### Les enveloppes

Une règle lit la commande derrière ses enveloppes (`env`, `timeout`, `nice`, `xargs`, `find -exec` et les autres) : `^npx tsc` s’applique à `timeout 60 npx tsc`. Une règle à vous qui correspond à la ligne telle qu’écrite et pas à la commande derrière, comme `^env FORCE=1 npx tsc` ou `^timeout \d+ bun`, parle de l’enveloppe et passe avant les autres, sauf si la règle de la commande refuse davantage : aucune des deux ne lève un refus de l’autre.

Une règle qui parle d’une enveloppe est lue depuis le début de la ligne : `^timeout 60 npx` ne voit pas `env A=1 timeout 60 npx`. Ce qu’a demandé la commande derrière peut relever son coût, jamais l’abaisser. Les règles générales ne lisent que la commande derrière. Un lanceur comme `uv run` ou `python -m` est lu de la même façon, mais ce qu’il lance est une autre commande : elle ne prend aucune mesure de la commande seule. Dans une ligne de shell, `exec`, `command` et `time` (écrit ainsi, pas `/usr/bin/time`) sont des mots du shell : aucune règle ne les lit, et après `command cd` le dossier est inconnu, car bash s’y déplace et zsh non. Deux lignes qui finissent dans `xargs npx eslint`, l’une avec un fichier et l’autre avec un dépôt entier, sont une seule commande pour Menisk, avec un seul historique.

<details>
<summary>Sauter une vérification déjà réussie</summary>

Une vérification que votre propre règle marque `cached` n’est pas relancée sur les mêmes fichiers pendant un jour, quand la commande est directe. Une réussite ne compte que dans le worktree où la vérification a tourné, car ce qui est installé peut être différent dans un autre. Un worktree supprimé puis recréé au même chemin compte comme le même.

La clé est ce que git contient : les fichiers qu’il ignore (paquets installés, fichiers générés, `.env`), les variables, les versions d’outils et ce qui est hors du dépôt ne sont pas comparés. Ne dites `cached` que d’une vérification dont vous acceptez la réussite à ces conditions. `--fresh` la lance quand même.

Une réussite est gardée pour la ligne telle qu’écrite, enveloppes comprises, donc `env CI=1 pnpm e2e` ne prend jamais la réussite de `pnpm e2e`. Une variable posée en dehors de la ligne (`CI=1 menisk run -- pnpm e2e`) n’en fait pas partie. Une réussite est vérifiée de nouveau contre les fichiers juste avant d’être donnée : des fichiers modifiés pendant qu’un lancement attendait la même vérification ne reçoivent pas sa réussite.

Aucune règle générale ne le fait : Menisk ne peut pas savoir ce que lit d’autre votre vérification (fichiers générés, paquets installés, versions d’outils).

</details>

## Mettre à jour et retirer

Une commande pour mettre à jour. Pour retirer, `menisk uninstall`, puis ce qu’il vous dit.

```console
$ menisk update
Updating menisk from <yours> to <latest>.
…
```

- **Il demande d’abord.** Quand votre version est la dernière, il le dit et ne télécharge rien.
- **L’installeur fait le travail.** Sinon il récupère `install.sh` de cette version en https et le lance avec `/bin/sh`, comme la ligne d’installation, donc une mise à jour a les garanties de la première installation. Un fichier qui ne commence pas par `#!/bin/sh`, ou ne finit pas par la dernière ligne de l’installeur, n’est pas lancé. Les travaux en cours gardent leur programme.
- **Quand il échoue.** Si l’installeur échoue (un téléchargement, une somme de contrôle), le programme installé n’est pas touché. Si la version est inaccessible ou illisible, rien n’est lancé. Dans les deux cas le code de sortie est 2, comme pour un programme que l’installeur n’a pas placé.
- **Ce qu’il refuse.** Il ne met à jour que le programme placé par l’installeur, `~/.local/bin/menisk` (un lien vers lui compte). Toute autre copie, par exemple celle qu’un gestionnaire de paquets a mise ailleurs, est refusée en une ligne, et se met à jour comme elle a été installée.
- **Derrière un proxy.** Un proxy qui intercepte le TLS peut ne pas être reconnu par `menisk update`, qui porte sa propre liste d’autorités, pas celle de votre système. La ligne d’installation, qui utilise `curl` et votre système, sert de secours. La relancer marche aussi quand `menisk` ne fonctionne plus.

`menisk status` dit à une personne quand une version plus récente existe, dans une dernière ligne :

```text
menisk <latest> is out (you have <yours>): menisk update
```

<details>
<summary>L’avis, ce qui est envoyé, et comment le couper</summary>

- **Qui le reçoit.** Une personne dans un terminal, qui décide de mettre à jour. Dans un tube, comme le lance un agent, `status` n’imprime pas cette ligne et ne demande rien, pour qu’un agent ne lise jamais `menisk update` comme quelque chose à faire. `menisk status --json` ne demande jamais non plus : son `newerVersion` est la version retenue d’un jour précédent, ou `null`.
- **Seulement status.** Jamais le crochet, jamais `menisk run`. Au plus une fois par jour, dans un terminal, il demande à GitHub la dernière version et retient la réponse.
- **Quand la question échoue.** Elle attend 1,5 seconde au plus. Sans réseau ou sans réponse, `status` ne dit rien, et la question est reposée le lendemain.
- **Ce qui est envoyé.** Une requête `HEAD` vers `https://github.com/MaximeCornaton/menisk/releases/latest`, qui répond par une redirection vers la page du dernier tag. Le programme lit cette adresse et ne suit rien. Il envoie les en-têtes standard de son environnement d’exécution (`Host`, `Accept`, `Accept-Encoding`, `Connection` et un `User-Agent` de la forme `Bun/<version>`) et rien d’autre : pas d’identifiant, pas de jeton, pas de cookie, pas de version de Menisk, aucune information sur votre machine. GitHub voit votre adresse IP, comme pour toute requête vers lui. Il n’utilise ni API ni compte. Ce qui revient n’est jamais affiché.
- **Le couper.** Mettez `MENISK_NO_UPDATE_CHECK` à n’importe quoi (`export MENISK_NO_UPDATE_CHECK=1` dans le profil de votre shell) : `status` ne demande plus et ne dit plus rien. `menisk update` ne la lit pas : vous l’avez demandé.

</details>

Pour retirer Menisk, lancez :

```console
$ menisk uninstall
```

Il reprend exactement son crochet, après avoir enregistré une copie des réglages. Un fichier de réglages que `menisk install` a dû créer reste, avec `{}` : Menisk ne garde pas trace qu’il l’a créé, et ne supprime aucun de vos fichiers sur une supposition. Le crochet de GitHub Copilot CLI est dans un fichier que seul Menisk écrit, `~/.copilot/hooks/menisk.json`, qui est supprimé dès qu’il ne contient plus rien d’autre : aucune copie n’en est gardée, et un dossier `hooks/` vide est supprimé aussi.

Il vous dit comment supprimer les copies qu’il a gardées (il les liste, avec la ligne `rm`). Il ne supprime ni programme ni données de lui-même, donc il vous dit de supprimer le reste :

```console
$ rm ~/.local/bin/menisk
$ rm -r ~/.menisk
```

## Quand une exécution est interrompue ou que la file ne sert plus

Menisk nettoie derrière une commande qui a perdu son `menisk run`, et continue à lancer des commandes quand sa file est hors d’atteinte.

### Un `menisk run` tué

Sans terminal, comme quand un agent le lance (Codex peut en donner un à une commande), la commande et ce qu’elle a démarré sont arrêtés en quelques secondes et la place est libérée, même après un `kill -9`. Un navigateur lancé par un lanceur de tests est arrêté aussi. Un démon qui a quitté la session de son travail, une fois son parent terminé, est laissé tranquille et ne tient aucune place.

Avec un terminal, la commande reçoit à sa limite de temps la demande de finir par un `menisk run` ou un `menisk status`, et est forcée par un suivant, 10 secondes plus tard au plus tôt. Une commande qui se termine en laissant un enfant le laisse là.

Un arrêt met fin à tout ce que le travail tient, et force ce qui reste après 10 secondes. Si quelque chose ne peut pas recevoir de signal, `menisk run` dit `something of it is still there after the stop: its place is held until that ends, or 30 s after the KILL`, et finit avec le même code de sortie que d’habitude. Si Menisk ne peut pas garder un travail ainsi, il le dit en une ligne et lance la commande comme avant. [Un travail et ses processus](internals.md#a-job-and-its-processes) dit comment, avec les cas rares.

### Une file qui ne peut pas servir

La file, son dossier ou la clé peuvent être hors d’atteinte : un dossier où l’on ne peut pas écrire, comme dans le bac à sable d’un agent, ou une base endommagée. Alors `menisk run` lance une seule commande à la fois à côté de la file, sur macOS comme sur Linux. Les autres attendent, le disent une fois, et continuent d’interroger la file, donc elles y reviennent quand elle est réparée.

Il en va de même quand le système refuse de dire à Menisk une chose dont il a besoin, même si la file pouvait être écrite. Le bac à sable où un agent peut lancer ses commandes sur macOS ne laisse pas lire la pression mémoire : là, chaque commande tourne à côté de la file, une à la fois, après la ligne `macOS refuses to tell its memory pressure, so the command runs beside the queue`. `menisk status` lancé dans un tel bac à sable dit la première partie et ne montre aucune file. Le hook y fonctionne encore.

Sur un Linux qui ne dit pas son démarrage (`/proc/sys/kernel/random/boot_id` refusé, absent ou vide, comme un bac à sable peut le laisser), ou qui ne montre pas à `menisk run` son propre processus dans `/proc`, Menisk ne peut pas nommer l’exécution, donc il ne pourrait pas savoir ce qui tourne à l’intérieur. Là, chaque commande démarre tout de suite à côté de la file, sans attendre de tour, après une ligne comme `Linux does not tell its boot (EACCES), so the command runs beside the queue`. Sans terminal, elle peut aussi ne pas avoir de conteneur, ce qu’une seconde ligne dit : un arrêt atteint la commande et ce qui est encore en dessous d’elle, pas ce qui est devenu orphelin en chemin, et un `menisk run` tué la laisse tourner. `menisk status` dit la première partie et ne montre aucune file. Le hook y fonctionne encore.

Une commande lancée à côté de la file reçoit les mêmes limites de workers, la même surveillance de la mémoire, la même limite de temps et le même conteneur que toute autre, avec deux exceptions sur Linux : sans cgroup v2, aucune commande ne reçoit de limites de workers ni de surveillance de la mémoire ([Limites](#limites)), et là où Menisk ne peut pas nommer l’exécution, il peut ne pas y avoir de conteneur. Dans un bac à sable qui refuse la pression mémoire, une commande qui s’emballe n’est pas arrêtée, et `menisk run` dit que l’exécution n’est pas gardée. Un travail lancé dans un travail en cours démarre tout de suite. Sur un disque plein, une commande en attente attend encore jusqu’à pouvoir prendre son tour à côté de la file.

Ce qu’il ne fait pas :

- La file ne compte pas une commande qui tourne à côté d’elle, même réparée : des travaux peuvent démarrer par-dessus. Sa réussite, sa mémoire et son historique ne sont pas gardés.
- Les travaux déjà lancés continuent. Une file supprimée puis recréée ne les compte pas non plus.
- À côté de la file il n’y a ni ordre ni priorité, donc une attente n’a d’autre borne que les limites de temps des commandes d’avant.
- Des commandes qui ont besoin l’une de l’autre (`menisk run -- a | menisk run -- b`) y restent bloquées jusqu’à la limite de la première.
- Une commande qui cache son parent (`env -i`, `sudo`, un bac à sable) à un `menisk run` lancé en son sein attend son propre parent.

[Les cas rares](internals.md#a-queue-that-cannot-be-used) sont listés à part.

## Quand il aide, et quand il n’aide pas

Menisk vaut la peine quand les commandes de vos agents demandent ensemble plus de mémoire que la machine n’en a. Quand il y a de la place pour toutes, il n’accélère rien, et les grosses commandes reviennent plus tard.

Les mesures qui suivent datent d’une version où les petites commandes avaient une place à part. Elles n’ont pas été refaites avec une seule file.

Mesuré en décembre 2026 sur des machines Linux de GitHub à 4 fils de processeur. Cinq agents travaillaient en même temps, chacun dans sa propre copie d’un projet public (excalidraw, outline ou mantine), et demandaient une vérification des types, les tests d’un paquet, un build, le lint d’un fichier et un fichier de test. Le même travail a été fait avec 13,6 Go pour les commandes, tout sauf ce que la machine gardait pour elle, et avec 8 Go seulement : ce manque a été choisi, pour voir ce qui se passe alors. Médianes de 10 tours, avec Menisk une fois chaque commande mesurée 3 fois :

|                                                          | 8 Go, sans file | 8 Go, 2 à la fois | 8 Go, Menisk | 13,6 Go, sans file | 13,6 Go, 2 à la fois | 13,6 Go, Menisk |
| -------------------------------------------------------- | --------------- | ----------------- | ------------ | ------------------ | -------------------- | --------------- |
| Tout le travail fini                                     | 594 s           | 474 s             | 474 s        | 415 s              | 396 s                | 404 s           |
| Une petite commande, de la demande à la fin              | 4,2 s           | 27,5 s            | 3,6 s        | 3,5 s              | 19,5 s               | 4,0 s           |
| Une grosse commande, de la demande à la fin              | 120 s           | 83 s              | 109 s        | 76 s               | 72 s                 | 96 s            |
| Mémoire occupée au plus haut, par toute la machine       | 9,1 Go          | 6,6 Go            | 5,2 Go       | 11,6 Go            | 6,2 Go               | 7,2 Go          |
| Déplacé sur le disque et ramené, faute de mémoire (swap) | 12,1 Go         | 0                 | 0            | 0                  | 0                    | 0               |
| Processus tués, sur les 10 tours                         | 16              | 0                 | 0            | 0                  | 0                    | 0               |

- **Quand la mémoire manque, rien n’est tué.** Avec 8 Go et sans file, des processus ont été tués dans 5 des 10 tours, leurs commandes ont été relancées, et 4 vérifications de types ont échoué trois fois sans jamais finir. Le tour le plus long a pris 1 299 s, contre 625 avec Menisk. Dans les 5 autres, Menisk a fini plus tôt 2 fois et plus tard 3 fois.
- **Quand il y a de la place, le travail prend autant de temps.** Avec 13,6 Go, Menisk a fini plus tôt que sans file dans 5 tours sur 10, plus tard dans 5, et a occupé 4,4 Go de moins. Une grosse commande est revenue plus tard : elle a attendu son tour.
- **Face à un nombre fixe de commandes à la fois.** Avec 2 à la fois, tout le travail a fini un peu plus tôt qu’avec Menisk, dans 17 des 20 tours, d’environ 2 % (la médiane des tours), et une grosse commande est revenue plus tôt. Mais une petite a attendu derrière les grosses : 27,5 et 19,5 s, contre 3,6 et 4,0. Avec 3 à la fois, le travail a fini environ 3 % plus tôt, dans 15 tours sur 20, une grosse commande a pris 80 et 76 s, et une petite 7,2 et 7,5. Si vos agents n’attendent jamais une petite commande, un nombre fixe adapté à votre machine et à vos commandes fait un peu mieux.
- **Les premières fois sont plus lentes.** Tant que Menisk n’a pas mesuré une commande, il se fie à ce qu’une telle commande demande le plus souvent, et une petite peut attendre derrière des grosses. Dans une mesure plus ancienne de 10 tours avec 5 agents et 13,6 Go, sur des commandes jamais lancées, la moitié des petites commandes ont pris plus de 22,7 s, contre 3,8 s sans file, et la plus lente d’un tour 113 s, contre 16. Quand vous savez qu’une commande est petite, [une règle à vous](#vos-propres-règles) le dit dès sa première fois.

Les mêmes cinq agents ont ensuite été mesurés sur un Mac de GitHub à 3 cœurs et 7 Go, là aussi avec Menisk une fois chaque commande mesurée 3 fois. Un tour était abandonné au bout de 20 minutes. Médianes de 12 tours :

|                                                       | Sans file          | 2 à la fois | Menisk    |
| ----------------------------------------------------- | ------------------ | ----------- | --------- |
| Tours où les 25 commandes ont fini en 20 minutes      | 3 sur 12           | 12 sur 12   | 12 sur 12 |
| Tout le travail fini                                  | 1 106 s dans ces 3 | 644 s       | 678 s     |
| Une petite commande, de la demande à la fin           | 8,0 s              | 49,5 s      | 5,2 s     |
| Une grosse commande, de la demande à la fin           | 389 s              | 130 s       | 143 s     |
| Part du temps où macOS signalait un manque de mémoire | 74 %               | 0           | 0         |
| Déplacé sur le disque, faute de mémoire (swap)        | 2,8 Go             | 0           | 0         |

- **Par rapport au travail sans file, Menisk a fini plus tôt dans les 12 tours.** Sans file, 189 des 300 commandes ont fini à temps. Rien ne montre qu’une petite commande revienne plus tôt : elle l’a fait dans 5 tours, est revenue plus tard dans 1, et 6 n’ont pas donné de différence nette.
- **Face à 2 à la fois, Menisk a fini plus tard, d’environ 5 % (la médiane des tours).** Quand un écart de moins de 5 % ne compte pas, il a fini plus tôt dans 3 tours, en même temps dans 3 et plus tard dans 6, et une grosse commande est revenue plus tard dans 8. Ce que Menisk apportait alors, c’est qu’une petite commande n’attendait pas derrière les grosses, dans les 12 tours.
- **Pas mesuré.** Un ordinateur où un éditeur et un navigateur sont ouverts, un Mac qui n’est pas une machine virtuelle ou qui a plus de 7 Go, et deux ou trois agents sur un Mac. Deux agents n’ont été mesurés qu’avec une version plus ancienne : le travail a pris 263 s contre 259 sans file, pour la même mémoire.

Le code est public, pour [la mesure sur Linux](https://github.com/MaximeCornaton/menisk/tree/aa69497/bench), pour [celle sur un Mac](https://github.com/MaximeCornaton/menisk/tree/7b6e267/bench), pour celle des [premières fois](https://github.com/MaximeCornaton/menisk/tree/7abc2ee/bench) et pour celle de [deux agents](https://github.com/MaximeCornaton/menisk/tree/6afdd59/bench).

## Limites

Menisk est jeune. Voici ce qu’il ne fait pas.

> [!WARNING]
> Le crochet ne fait que rappeler un agent à l’ordre. Il ne voit pas une commande lourde derrière `bash -c`, un script, une variable ou une enveloppe qu’il ne connaît pas (`sudo`, `setsid`). La pression mémoire retient alors quand même la file. Il est là par habitude, pas contre une envie de le contourner.

- **Essayé sur peu de machines.** Chaque version est construite et lancée une fois sur macOS arm64, macOS Intel, Linux x64 et Linux arm64, mais les chiffres de mémoire ont été réglés sur un seul Mac.
- **Une machine.** La file est par machine et par utilisateur. Quand un même `~/.menisk` est partagé, sur une machine, par des processus qui ne se voient pas (deux conteneurs, ou un bac à sable de Linux qui a ses propres numéros de processus et son propre `/proc`, et ce qui tourne en dehors), chaque côté ne compte et ne montre que ses propres travaux en attente ou en cours, et les lance sans attendre ceux de l’autre. Les travaux terminés sont montrés à tous, et deux sessions d’agent qui y ont le même numéro de processus n’en font qu’une pour l’ordre de passage et pour les refus. Un Menisk plus ancien sur ce dossier prend toujours pour terminés les travaux qu’il ne voit pas, et ceux qu’il a mis en file sont toujours pris pour terminés par un côté qui ne les voit pas.
- **Un travail dans un travail.** Il utilise la place de son parent, et un travail laissé en arrière-plan lui survit.
- **Une commande allégée.** Une commande qui demande maintenant moins garde son ancien prix tant qu’il n’y a pas 10 exécutions plus récentes, dont 3 ont réussi avec toute leur mémoire connue. Avec un `--cost` à son nouveau prix, elle ne garde l’ancien que pour une exécution : dès que celle-ci a réussi avec toute sa mémoire connue, le `--cost` vaut. Celle qui, depuis, ne fait qu’échouer, ou dont la mémoire n’est pas connue en entier, garde l’ancien prix aussi longtemps que cela dure, avec ou sans `--cost`.
- **Une horloge reculée.** Sur macOS, après un redémarrage et une horloge reculée, Menisk peut prendre d’autres processus pour ceux d’un ancien travail, et les arrêter ([pourquoi](internals.md#known-limits)).
- **Windows.** Seulement dans WSL2. Menisk voit la mémoire que Windows donne à WSL2 (la moitié de celle du PC, sauf si vous l’avez changée) et rien de ce qui tourne en dehors. Les tests de Menisk y sont lancés sur une machine Windows Server, avec Ubuntu. Aucun agent de code n’y a été essayé.
- **Non pris en charge.** WSL 1 et Linux Musl (Alpine).
- **Sans cgroup v2.** Sur un tel Linux, les limites d’un conteneur ne peuvent pas être connues. `menisk run` lance la commande tout de suite à côté de la file, sans limite de ses workers ni garde de la mémoire, dit qu’elle tourne à côté de la file et sans garde, et le crochet laisse tout passer.
- **Non signé.** Le programme n’est pas signé avec un certificat de développeur. Celui de macOS est signé ad hoc, ce qui suffit pour le lancer quand il vient de la ligne d’installation.

<details>
<summary>Ce qui a été essayé sur le vrai programme</summary>

Claude Code est utilisé tous les jours. Rien d’autre n’est installé sur la machine où Menisk est construit. Codex, Gemini CLI et GitHub Copilot CLI sont donc écrits d’après leurs propres pages de documentation. Ils ne sont essayés que contre la ligne de crochet enregistrée. Menisk n’a jamais tourné dans aucun d’eux.

La ligne enregistrée finit par `|| exit 0` pour chaque agent. Un échec de Menisk (programme absent ou plus ancien, plantage, charge qu’il ne connaît pas) est alors un passage silencieux. Les agents qui laissent la commande s’exécuter quand un crochet échoue ou dépasse son délai font du crochet un simple rappel. [Crochets et agents](internals.md#hooks-and-agents) dit d’après quoi chacun a été écrit.

</details>

<details>
<summary>Agents non pris en charge</summary>

- **Cursor.** Pas pour l’instant : un JSON invalide ou une réponse qui ne correspond pas au schéma bloque l’action, et sans vrai Cursor pour vérifier, un crochet pourrait bloquer toutes les commandes. Il lit aussi seul les crochets de Claude Code : qui a les deux fait tourner la ligne Claude de Menisk dans Cursor, sans vérification.
- **OpenCode et Amp.** Ils n’atteignent leur agent que par des greffons JavaScript, pas par une commande qui refuse.
- **Windsurf.** Il n’a pas de page de crochets à lui.

</details>

## Questions

Les réponses courtes.

- **Ça ralentit mon agent ?** Le crochet prend environ 15 ms pour la plupart des commandes et 40 ms pour une qui contient une commande directe. Une petite commande passe tout droit. Une lourde est d’abord refusée puis renvoyée derrière `menisk run` : elle attend alors que Menisk prévoie qu’elle tient, ce qui peut coûter du temps sur une machine qui aurait tout supporté ([ce qui a été mesuré](#quand-il-aide-et-quand-il-naide-pas)).
- **Et si Menisk se trompe ?** Lancez `menisk explain -- <command>` pour voir ce qu’il pense, et `menisk history` pour savoir si des exécutions ont été mesurées au-dessus de leur estimation. Écrivez ensuite une règle avec le bon `cost` et le bon `timeout`.
- **Envoie-t-il quelque chose sur le réseau ?** Seulement pour [mettre à jour](#mettre-à-jour-et-retirer). Le crochet et `menisk run` ne touchent jamais au réseau.
- **Marche-t-il dans VS Code ?** Oui avec Claude Code : l’extension lit les mêmes fichiers de réglages que le terminal, donc le crochet s’applique là aussi. Sur Windows, VS Code doit être connecté à WSL.
- **Où sont mes données ?** Dans `~/.menisk/`. Supprimez-le pour repartir de zéro : `digest.key` part avec, et les valeurs masquées de l’ancien historique ne se comparent plus aux nouvelles.
- **Comment signaler un problème ou proposer une idée ?** Dans une issue sur GitHub : votre système (avec `wsl --version` sur Windows), `menisk --version`, la commande, ce que vous attendiez et ce qui s’est passé. `menisk status` et `menisk explain` montrent souvent la cause.
- **Et un problème de sécurité ?** Il se signale en privé, avec Report a vulnerability dans l’onglet Security du dépôt (voir [SECURITY.md](../SECURITY.md)), jamais dans une issue publique.
- **Puis-je envoyer du code ?** Le code venant de l’extérieur n’est pas accepté pour l’instant (voir [CONTRIBUTING.md](../CONTRIBUTING.md)).
- **Où en lire plus ?** La façon dont Menisk est construit est dans [l’architecture](architecture.fr.md). La version courte de cette page est dans le [README](../README.md).

<!-- From docs/usage.md, 2300b804c1e4 -->
