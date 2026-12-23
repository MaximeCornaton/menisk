/** A list: the one reading of `Array.isArray`, which tells `any[]` where this tells `unknown[]`. */
export const isList = (value: unknown): value is unknown[] => Array.isArray(value);

/** A JSON object: not null, not a list. */
export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !isList(value);

/** The one reading of JSON text: what it says is unknown until it is narrowed, so no `any` flows from it. */
export const parseJson = (text: string): unknown => JSON.parse(text);
