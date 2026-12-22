/** A JSON object: not null, not a list. */
export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The one reading of JSON text: what it says is unknown until it is narrowed, so no `any` flows from it. */
export const parseJson = (text: string): unknown => JSON.parse(text);
