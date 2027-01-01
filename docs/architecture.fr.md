# Architecture

Menisk met en file les commandes lourdes des agents de code selon la mémoire que chacune devrait demander, et montre où partent vos jetons. Cette page dit comment le programme est construit et pourquoi, pour qui veut contribuer ou lui faire confiance ; chaque mécanisme est raconté en entier dans [Comment Menisk marche à l’intérieur](internals.md).

## Les couches

Une couche n’importe que ce qui est en dessous d’elle. La liste va du haut, qui vous parle, au bas, qui contient les règles.

1. **cli.** `src/cli` fait des arguments des appels, et des résultats du texte. Il importe app, adapters et domain.
2. **app.** `src/app` contient les cas d’usage, un fichier chacun. Il importe adapters et domain.
3. **adapters.** `src/adapters` est le monde extérieur, un fichier pour chacune de ses parties : les transcriptions de Claude Code, les fichiers SQLite, les processus, la machine, git, le fichier de règles. Il importe domain.
4. **domain.** `src/domain` contient les règles : les prix, les reconstructions de cache, l’usage, ce qu’est une commande, l’ordre de la file, qui peut démarrer. Il n’importe rien.

> [!IMPORTANT]
> `tests/architecture.test.ts` impose les couches. Un changement qui les casse ne passe pas les vérifications, si petit qu’il paraisse.

Le domaine est pur : ni fichier, ni horloge, ni processus. Le temps et l’état de la machine lui arrivent comme des valeurs, si bien qu’une règle sur une machine pleine ou une longue attente se teste avec de simples données, sans l’une ni l’autre.

- **Une seule place.** Une règle a une place dans le code, et chaque appelant l’interroge. La ligne d’attente, l’écran vivant et la décision lisent la même réponse, ils ne peuvent donc pas se contredire.
- **Des ports.** Là où le programme demande quelque chose à l’extérieur, il le demande par un port, et un adaptateur répond. La file, le système et les conteneurs sont de tels ports.
- **Personne n’est nommé.** Rien dans le dépôt ne nomme une entreprise, un dépôt ou une personne. Ce sont des faits de ceux qui utilisent Menisk, et ils restent dans leurs propres fichiers.

Quelques noms reviennent dans le code. `enterQueue` est la seule fabrique d’un travail qui arrive dans la file, `penOf` celle de ce avec quoi une page de terminal est dessinée, et `lineJudge` celle de ce qui juge les commandes d’une ligne de shell, pour le hook et `explain`. Le fichier de la file est derrière un port, `StoredQueue` : une façade de `src/adapters/queue` détient la connexion, et une fabrique y construit un dépôt pour chaque partie. Un arrêt est une seule échelle que chaque appelant monte. Le temps se lit par une seule façade, `src/adapters/clock.ts`, et chaque agent et chaque système est une stratégie derrière une même forme.

## Le chemin d’une commande

Un agent a une commande lourde à lancer : une suite de tests complète, une vérification de types, une construction. Voici ce qui lui arrive.

1. **L’agent demande.** Avant chaque commande du shell, l’agent appelle le crochet de Menisk.
2. **Le crochet regarde.** Une commande légère passe. Une lourde est refusée, avec la même commande derrière `menisk run --` à taper à la place.
3. **La file décide.** Le travail attend que la machine ait de la place pour la mémoire qu’il devrait demander.
4. **Elle s’exécute.** La commande reçoit son entrée, sa sortie et son code de sortie comme d’habitude.
5. **Menisk mesure.** Pendant qu’elle tourne, sa mémoire est lue, avec celle des processus qu’elle a lancés.
6. **Elle se termine.** L’agent reçoit le résultat, et ce que le travail a demandé est retenu pour la prochaine fois.

### Avant la file

Le crochet ne fait que refuser, il ne réécrit jamais une commande et n’en autorise jamais une, l’agent garde donc le dernier mot sur ce qu’il peut lancer. Quand le crochet doute, la commande passe : voir [Crochets et agents](internals.md#hooks-and-agents).

Ce qu’un agent apprend d’une commande, et quelle réponse passe avant quelle autre, est une seule fonction pure (`src/domain/advice.ts`). Le crochet et `menisk explain` l’interrogent tous les deux et chacun le dit avec ses mots, les deux ne peuvent donc pas se contredire.

Nommer une commande n’est pas lire une ligne de texte. Menisk regarde derrière les enveloppes qui la précèdent et trouve la règle qui parle d’elle : voir [Ce qu’est une commande](internals.md#what-a-command-is). Vos propres règles vivent dans `~/.menisk/rules.json`, et leurs champs sont listés dans [Vos propres règles](usage.fr.md#vos-propres-règles). Pour les outils des autres langages, ce qui est lourd est une donnée (`src/domain/tools.ts`) lue par un seul lecteur (`src/domain/tool-reading.ts`), et `src/domain/heard.ts` dit quelles lignes le crochet doit juger : voyez [The tools of the table](internals.md#the-tools-of-the-table).

### Dans la file

Il n’y a pas de démon. Chaque `menisk run` lit un fichier partagé et décide avec la même fonction pure que les autres, il n’y a donc aucun serveur à démarrer, à voir tomber ou à tenir à jour : voir [Qui démarre, et qui passe](internals.md#who-starts-and-who-passes).

Tous les travaux attendent dans une seule file, avec un seul budget de mémoire. Un travail qui ne tient pas n’est pas doublé pour toujours : sa place lui est gardée. Les sessions passent à tour de rôle, un agent très actif n’affame donc pas les autres : voir [Les tours entre sessions](internals.md#turns-between-sessions).

L’estimation vient de ce que la même commande a demandé avant, et des commandes du même genre tant qu’elle n’a pas de passé à elle : voir [Comment la mémoire est attendue](internals.md#how-memory-is-expected). La place vient de la machine elle-même et, sur un Mac, du [mode](usage.fr.md#menisk-mode) : voir [Ce qu’une machine peut porter](internals.md#what-a-machine-takes).

La personne voit pourquoi un travail attend, et un agent lit la même raison dans une ligne plus courte : voir [L’écran vivant et la sortie simple](internals.md#the-live-screen-and-the-plain-output).

### Pendant qu’elle tourne

Un agent peut tuer une commande sans prévenir. Menisk garde ensemble les processus d’un travail pour qu’ils finissent ensemble, et pour qu’un lanceur tué ne laisse pas une construction tourner dans son dos : voir [Un travail et ses processus](internals.md#a-job-and-its-processes).

Un travail qui tourne dans un autre travail n’attend pas une deuxième place, qui ne viendrait jamais : voir [Une place, et le travail dans un travail](internals.md#a-place-and-the-job-inside-a-job).

Le système a le dernier mot sur la mémoire. Un travail qui grossit bien au-delà de ce que la machine peut porter est arrêté, et toute place finit un jour : voir [La mémoire, et la garde](internals.md#memory-and-the-guard).

### Quand quelque chose tourne mal

Menisk est une aide, il ne doit donc pas être la raison pour laquelle une commande ne peut pas tourner. Une file qu’on ne peut ni lire ni écrire envoie les travaux à côté d’elle, sans les démarrer tous à la fois : voir [Une file qu’on ne peut pas utiliser](internals.md#a-queue-that-cannot-be-used).

Le programme installé et un plus récent peuvent utiliser le même fichier en même temps, le fichier ne change donc que d’une façon que les deux comprennent : voir [Deux versions sur un fichier](internals.md#two-versions-on-one-file).

L’historique de ce qui a tourné s’écrit à part de ce qui décide, le perdre ne change donc aucune décision : voir [L’historique](internals.md#history). Ce qui est gardé d’une ligne de commande a d’abord ses secrets masqués : voir [Comment un secret est masqué](internals.md#how-a-secret-is-hidden).

## Deux systèmes, un port

Le programme tourne sur macOS et sur Linux, et les règles sont les mêmes sur les deux.

Ce que Menisk demande à un système est un seul port, `System` dans `src/domain/system.ts` : les processus et leur mémoire, la machine et sa pression, et quelques actes comme garder la machine éveillée. `src/adapters/system.ts` est le seul endroit qui choisit une implémentation, `src/adapters/macos` ou `src/adapters/linux`.

La file lit les processus et la mémoire dans le système lui-même, sans outil entre les deux. Seul `menisk status` demande à un outil, pour ce qu’il montre : à `ps`, pour nommer les sessions, et sur un Mac à `top`, pour la mémoire d’un processus d’un autre utilisateur (voir [Qui tient la mémoire](internals.md#who-holds-the-memory)). Une réponse manquante est une erreur, jamais une réponse vide, parce que « je ne sais pas » et « rien ne tourne » mènent à des décisions opposées.

Les deux systèmes ne disent pas les mêmes choses, et Menisk le dit plutôt que de deviner : voir [Deux systèmes](internals.md#two-systems). Ce qui peut encore échapper au compte est listé dans [Les limites connues](internals.md#known-limits).

## Installation et crochets

Un crochet dans les réglages de chaque agent le branche, et un fichier de réglages garde toutes ses autres valeurs.

La ligne d’installation télécharge le programme pour votre système, le vérifie, le met en place et lance `menisk install` : voir [La ligne d’installation](internals.md#the-install-line).

Chaque agent a un fichier dans `src/adapters/agents`, avec tout ce qui le concerne. Aucun fichier hors de ce dossier ne nomme un agent, sauf ce qui lit les transcriptions et les prix de Claude Code, un nouvel agent est donc un fichier et une ligne dans la liste : voir [De quoi chaque agent a été écrit](internals.md#what-each-agent-was-written-from).

La ligne du crochet ne contient aucun chemin de votre machine et elle est la même pour chaque agent :

```sh
"$HOME/.local/bin/menisk" hook || exit 0
```

Le `|| exit 0` compte. Un crochet qui échoue doit être un passage silencieux, sinon un Menisk cassé bloquerait toutes les commandes de l’agent.

Menisk copie un fichier de réglages avant de le changer, et ne réécrit que les lignes qu’il a écrites lui-même : voir [Le crochet dans un fichier de réglages](internals.md#the-hook-in-a-settings-file). `menisk update` lance le même installeur que la première installation, et `menisk status` prévient une personne quand une version plus récente existe : voir [Les mises à jour](internals.md#updates).

## Ce qui tourne à côté de la file

Le crochet tourne avant chaque commande du shell de chaque agent, c’est donc la partie qui doit être la plus prudente.

Il n’a pas de liste de commandes lourdes à lui. Il interroge les règles et l’historique de la file, la commande que la file prendrait est donc celle qui est refusée, et un refus porte ce qu’il faut à l’agent pour la taper de nouveau : voir [Ce que fait le crochet](internals.md#what-the-hook-does).

Il est fait pour s’effacer. Ce qu’il ne peut pas lire, ou pas décider à temps, passe : voir [Dans le doute, la commande passe](internals.md#in-doubt-the-command-passes).

La règle d’une personne qui refuse une commande doit tenir alors que la file met des mots devant elle. Le crochet pose donc une question de plus à une commande qu’il s’apprête à refuser, et à une forme en file que l’agent a tapée : une règle deny ou ask de la personne peut-elle parler d’elle ? Un seul module pur répond (`src/domain/person-rules.ts`), derrière une seule porte (`src/app/refusals-on.ts`) ; le fichier de chaque agent donne ses règles par un seul port, et `src/adapters/session-folders.ts` dit où regarder : voir [Les règles d’une personne](internals.md#the-rules-of-a-person).

Il ne va jamais non plus rien chercher ailleurs. Le crochet et `menisk run` ne peuvent pas atteindre le réseau, et un test le vérifie.

## Ce que vaut une réussite

Une vérification déjà réussie sur les mêmes fichiers n’a pas à tourner de nouveau, mais seulement quand Menisk peut dire ce que « les mêmes » veut dire.

Une réussite est gardée pour les vérifications qui le disent dans leur règle, et aucune règle générale ne le fait, parce que Menisk ne peut pas prouver qu’une commande ne lit rien d’autre que les fichiers du dépôt. Le contenu de l’arbre de travail est relu quand une réussite répond : voir [Les réussites gardées](internals.md#kept-passes).

> [!WARNING]
> Une réussite ne compare pas ce que git ignore, les variables de l’appelant ni les versions des outils. La ligne qui répond par une réussite le dit, et `--fresh` lance la vérification quand même.

C’est pourquoi une vérification à qui vous faites confiance se déclare dans `rules.json`, et n’est pas devinée par Menisk.

## Jetons

`menisk tokens` lit ce que Claude Code a déjà écrit et dit où sont partis les jetons.

Les transcriptions sont la source de vérité. Menisk en tire un index de comptes, qu’on peut supprimer à tout moment : voir [Jetons et prix](internals.md#tokens-and-prices).

Les montants sont des dollars aux prix de l’API, pour comparer les modèles. Sur un abonnement, cela mesure la consommation, pas une facture. Un modèle que Menisk ne connaît pas n’est jamais montré comme gratuit.

Le plus gros coût à surveiller est souvent le contexte que le cache détenait déjà et qui est payé de nouveau. Menisk donne un seul conseil à ce sujet, calculé à partir d’appels qui ont eu lieu plutôt que d’une supposition : voir [Comment le conseil est calculé](internals.md#how-the-advice-is-worked-out).

## Travailler sur Menisk

Lisez cette page avant de changer quoi que ce soit, puis la partie de [Comment Menisk marche à l’intérieur](internals.md) qui couvre ce que vous touchez.

```sh
bun install
bun run check    # lint, types, tests
bun scripts/test.ts ./tests/docs.test.ts
bun run build --outfile menisk
bun run site
```

La première ligne installe les outils, la deuxième lance ce que GitHub lance, la troisième lance un fichier de tests, la quatrième construit le programme comme une version publiée, et la dernière montre la page d’accueil du site en direct sur votre machine. Une pull request est vérifiée sur Linux, une version publiée sur tous les systèmes pour lesquels elle sort.

> [!TIP]
> Lancez les tests avec `bun run check` ou `scripts/test.ts`. Un simple `bun test` depuis la racine est refusé, et depuis un sous-dossier il garde une limite de temps plus courte qui coupe les tests qui lancent des programmes.

Cette porte donne à tout le lancement un seul dossier pour ses fichiers temporaires (`TMPDIR`) et le supprime à la fin, même sur un signal : ce qu’un test y laisse part avec lui. Un programme qu’un test a détaché n’est pas arrêté, et le dossier disparaît sous lui ; si le dossier ne peut pas partir, le lancement le dit. Un tel programme, quand on lui dit de s’arrêter, peut écrire de nouveau son dossier personnel et faire ainsi revenir le dossier supprimé. Un signal que la porte n’entend pas, comme SIGQUIT ou `kill -9`, laisse le dossier.

Le programme est en TypeScript sur Bun, compilé en un fichier. Comment une version est préparée, construite et publiée est dit dans [Les publications](internals.md#releases).

Avant qu’un changement soit fini, demandez-vous ce qui d’autre dit la même chose. Une règle qui vit à deux endroits finit par diverger, et les tests sont écrits pour attraper plusieurs de ces cas.

## Ce site

Les pages de ce site sont faites à partir des fichiers du dépôt, le site et GitHub disent donc la même chose.

Cette page, le guide d’utilisation et la page légale sont en Markdown : `docs/architecture.md`, `docs/usage.md` et `site/legal.md`, chacun avec son fichier français. Le moteur de texte de `site/kit/build` écrit leurs mots dans le HTML à la construction, dans une seule coquille, `site/reading.html`. Son seul script, `site/reading.ts`, ne dessine que ce qui entoure le texte.

Un commutateur mène d’une doc à l’autre, et un lien sous le texte mène à son fichier sur GitHub. Ce que le site montre de la file est calculé par le code du programme lui-même, un dessin ne peut donc pas promettre ce que le programme ne fait pas : voir [Le site](internals.md#the-site).

- **Les mêmes formes.** Le moteur dessine les remarques, les faits courts, les étapes, les replis, le code et les tableaux à partir de Markdown simple, et refuse ce qu’il ne sait pas dessiner.
- **Deux langues.** Le fichier français a les mêmes blocs dans le même ordre, et la construction le refuse sinon.
- **Un tampon.** La dernière ligne d’un fichier français nomme la version du fichier anglais qu’il suit.

Pour changer une page, changez son Markdown, puis regardez-la dans `site/dist`, où `bun run site:build` écrit toutes les pages. Un changement en anglais est suivi d’un changement en français, et la construction vous dit quand ils diffèrent.

<!-- From docs/architecture.md, a0a8d04a3da4 -->
