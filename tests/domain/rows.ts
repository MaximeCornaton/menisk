// What the rows of types are written with (the `*.rows.ts` files): a row that stops being true is TS2344 in
// `tsc --noEmit`, which `bun run check` runs; nothing of them is run and nothing is silenced.

export type IsAssignable<A, B> = [A] extends [B] ? true : false;
export type Refused<A, B> = IsAssignable<A, B> extends true ? false : true;
export type Expect<T extends true> = T;
