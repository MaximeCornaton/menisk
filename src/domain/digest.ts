/** What stands in a store for a value that is never kept: the same value gives the same text, and the text gives nothing back. */
export type Digest = (value: string) => string;
