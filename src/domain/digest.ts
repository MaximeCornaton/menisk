/** What stands in a store for a value that is never kept: the same value gives the same text, and the text gives nothing back. */
export type Digest = (value: string) => string;

/** Hex digits of a digest: enough to tell values apart in one machine's history, too few to be of use alone. */
export const DIGEST_DIGITS = 12;
/** What stands for every value where there is no key to tell them apart: not hexadecimal, so no stored run holds it. */
export const NO_KEY = "unkeyed";
/** The digest of what is only shown, where no store is: it needs no key. */
export const unkeyed: Digest = () => NO_KEY;
