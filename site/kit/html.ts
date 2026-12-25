// What the kit writes into the HTML of a site as it builds it.

/** `value` as it may stand in the HTML, in an attribute between double quotes or as text. */
export const escaped = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
