import { FONT_LICENCES } from "../../kit/fonts.ts";
import { SITE } from "../../repository.ts";
import type { Doc } from "./types.ts";

export const legal: Doc = {
  title: "Legal and privacy",
  lead: "Who publishes this site, who hosts it, and what it knows about you: nothing, apart from what its host logs.",
  sections: [
    {
      id: "notice",
      title: "Legal notice.",
      short: "Legal notice",
      lead: "Who publishes this site and who hosts it.",
      blocks: [
        {
          kind: "facts",
          items: [
            {
              term: "Publisher",
              text: "The Menisk maintainers: a free, open-source project, published without commercial purpose. The publisher is a person acting in a non-professional capacity and stays anonymous, as article 1-1 II of the French law no. 2004-575 of 21 June 2004 allows. The publisher has given their identification details to the host.",
            },
            {
              term: "Contact",
              text: "Open an issue in the [GitHub repository](https://github.com/MaximeCornaton/menisk/issues). For a security problem, use Report a vulnerability in the Security tab of the repository, as [SECURITY.md](https://github.com/MaximeCornaton/menisk/blob/main/SECURITY.md) says: the report stays private.",
            },
            {
              term: "Host",
              text: "GitHub, Inc., 88 Colin P. Kelly Jr. St., San Francisco, CA 94107, United States, through GitHub Pages. GitHub gives no telephone number: its terms say it does not offer telephone support.",
            },
            {
              term: "Licence",
              text: `The code is under the [Apache License 2.0](https://github.com/MaximeCornaton/menisk/blob/main/LICENSE). The licence covers the code, not the name or the logo. The fonts of the site, Gabarito and Nunito, keep their own licence, the SIL Open Font License: [that of Gabarito](${SITE}${FONT_LICENCES.Gabarito}) and [that of Nunito](${SITE}${FONT_LICENCES.Nunito}).`,
            },
            {
              term: "No warranty",
              text: "The software and this site are provided as they are, with no warranty and no liability, as sections 7 and 8 of the Apache License 2.0 say.",
            },
          ],
        },
      ],
    },
    {
      id: "privacy",
      title: "Privacy.",
      short: "Privacy",
      lead: "This site collects nothing. Its host may log your visit.",
      blocks: [
        {
          kind: "facts",
          items: [
            {
              term: "No cookie, no analytics",
              text: "No cookie, no analytics, no tracker, no advertising.",
            },
            {
              term: "Nothing from third parties",
              text: "The fonts, the images and the scripts all come from this site. Your browser contacts no other server to show a page.",
            },
            {
              term: "On your device",
              text: "The site keeps your choice of theme and language in the `localStorage` of your browser. It stays on your device and is never sent anywhere. Clear the data of the site in your browser to remove it.",
            },
            {
              term: "The host",
              text: "GitHub Pages serves this site, and the project cannot see what GitHub logs. [GitHub says](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages) that when a Pages site is visited, the visitor’s IP address is logged and stored for security purposes. Its [privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) lists the data it collects, such as IP address, device information, session details and the date and time of requests.",
            },
            {
              term: "The program",
              text: "Menisk collects nothing and sends nothing, with two exceptions, both to GitHub. At most once a day, and only for a person at a terminal, `menisk status` sends one request to read the number of the latest version. Set `MENISK_NO_UPDATE_CHECK=1` to turn it off. `menisk update` downloads the new release only when you ask. In both cases GitHub sees your IP address, as for any request to it. The user guide says exactly what is sent.",
            },
            {
              term: "Your data",
              text: "The project collects no personal data and keeps none, so there is nothing to access or delete on its side. For what GitHub holds, see its privacy statement.",
            },
          ],
        },
        { kind: "text", text: "Last updated on 25 December 2026." },
      ],
    },
  ],
};
