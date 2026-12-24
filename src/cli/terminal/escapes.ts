/** The bytes a terminal reads as orders: how one starts, and what a colour looks like in a line. */
export const ESCAPE = String.fromCharCode(27);
export const CSI = `${ESCAPE}[`;
/** The pattern of one order of colour or weight, for a `RegExp`. */
export const SGR = `${ESCAPE}\\[[0-9;]*m`;
