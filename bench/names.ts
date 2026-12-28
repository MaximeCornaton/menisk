// How the contenders are called, for what runs them and for what reads their results.
export const NOTHING = "nothing";
export const MENISK = "Menisk";
export const FIRST_RUN = "Menisk 0.13.0, first run";
export const FIRST_RUN_NEXT = "Menisk next, first run";
export const SLOTS = [2, 3, 4] as const;
export const slotsName = (count: number) => `${count} slots`;
