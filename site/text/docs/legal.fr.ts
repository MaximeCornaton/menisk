import { FONT_LICENCES } from "../../kit/fonts.ts";
import { SITE } from "../../repository.ts";
import type { Doc } from "./types.ts";

export const legal: Doc = {
  title: "Mentions légales et confidentialité",
  lead: "Qui publie ce site, qui l’héberge, et ce qu’il sait de vous : rien, sauf ce que son hébergeur enregistre.",
  sections: [
    {
      id: "notice",
      title: "Mentions légales.",
      short: "Mentions légales",
      lead: "Qui publie ce site et qui l’héberge.",
      blocks: [
        {
          kind: "facts",
          items: [
            {
              term: "Éditeur",
              text: "Les mainteneurs de Menisk : un projet libre et gratuit, publié sans but commercial. L’éditeur est une personne qui agit à titre non professionnel et reste anonyme, comme l’article 1-1 II de la loi n° 2004-575 du 21 juin 2004 le permet. L’éditeur a communiqué ses éléments d’identification à l’hébergeur.",
            },
            {
              term: "Contact",
              text: "Ouvrez une issue dans le [dépôt GitHub](https://github.com/MaximeCornaton/menisk/issues). Pour un problème de sécurité, utilisez Report a vulnerability dans l’onglet Security du dépôt, comme l’explique [SECURITY.md](https://github.com/MaximeCornaton/menisk/blob/main/SECURITY.md) : le signalement reste privé.",
            },
            {
              term: "Hébergeur",
              text: "GitHub, Inc., 88 Colin P. Kelly Jr. St., San Francisco, CA 94107, États-Unis, via GitHub Pages. GitHub ne donne pas de numéro de téléphone : ses conditions disent qu’il n’offre pas de support par téléphone.",
            },
            {
              term: "Licence",
              text: `Le code est sous [licence Apache 2.0](https://github.com/MaximeCornaton/menisk/blob/main/LICENSE). La licence couvre le code, pas le nom ni le logo. Les polices du site, Gabarito et Nunito, gardent leur propre licence, la SIL Open Font License : [celle de Gabarito](${SITE}${FONT_LICENCES.Gabarito}) et [celle de Nunito](${SITE}${FONT_LICENCES.Nunito}).`,
            },
            {
              term: "Aucune garantie",
              text: "Le logiciel et ce site sont fournis tels quels, sans garantie et sans responsabilité, comme le disent les sections 7 et 8 de la licence Apache 2.0.",
            },
          ],
        },
      ],
    },
    {
      id: "privacy",
      title: "Confidentialité.",
      short: "Confidentialité",
      lead: "Ce site ne collecte rien. Son hébergeur peut enregistrer votre visite.",
      blocks: [
        {
          kind: "facts",
          items: [
            {
              term: "Ni cookie, ni statistiques",
              text: "Pas de cookie, pas de statistiques, pas de traceur, pas de publicité.",
            },
            {
              term: "Rien de tiers",
              text: "Les polices, les images et les scripts viennent tous de ce site. Votre navigateur ne contacte aucun autre serveur pour afficher une page.",
            },
            {
              term: "Sur votre appareil",
              text: "Le site garde votre choix de thème et de langue dans le `localStorage` de votre navigateur. Il reste sur votre appareil et n’est jamais envoyé. Effacez les données du site dans votre navigateur pour le retirer.",
            },
            {
              term: "L’hébergeur",
              text: "GitHub Pages sert ce site, et le projet ne voit pas ce que GitHub enregistre. [GitHub indique](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages) que lorsqu’un site Pages est visité, l’adresse IP du visiteur est enregistrée et conservée pour des raisons de sécurité. Sa [déclaration de confidentialité](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) (en anglais) liste les données qu’il collecte, comme l’adresse IP, les informations sur l’appareil, les détails de session et la date et l’heure des requêtes.",
            },
            {
              term: "Le programme",
              text: "Menisk ne collecte rien et n’envoie rien, avec deux exceptions, toutes deux vers GitHub. Au plus une fois par jour, et seulement pour une personne devant un terminal, `menisk status` envoie une requête pour lire le numéro de la dernière version. Définissez `MENISK_NO_UPDATE_CHECK=1` pour la couper. `menisk update` ne télécharge la nouvelle version que si vous le demandez. Dans les deux cas, GitHub voit votre adresse IP, comme pour toute requête vers lui. Le guide d’utilisation dit exactement ce qui est envoyé.",
            },
            {
              term: "Vos données",
              text: "Le projet ne collecte aucune donnée personnelle et n’en garde aucune : il n’y a donc rien à consulter ni à supprimer de son côté. Pour ce que GitHub détient, voyez sa déclaration de confidentialité.",
            },
          ],
        },
        { kind: "text", text: "Dernière mise à jour le 25 décembre 2026." },
      ],
    },
  ],
};
