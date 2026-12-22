/** A value that must be there: reading what is not is a fault, said as one, where a cast would hide it. */
export function present<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`there is no ${what}`);
  return value;
}
