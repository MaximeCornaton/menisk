// The fonts of scale.css are under the SIL Open Font License, which asks that its text goes with each copy of a font: the
// build of a site serves these beside its pages, and the legal page of the site links them.

/** The licence of each font, a file of fonts/. */
export const FONT_LICENCES = { Gabarito: "gabarito-OFL.txt", Nunito: "nunito-OFL.txt" } as const;

/** Where each licence is read, for a build to copy it under its name. */
export const licenceFiles = () =>
  Object.values(FONT_LICENCES).map((name) => ({
    name,
    from: new URL(`./fonts/${name}`, import.meta.url),
  }));
