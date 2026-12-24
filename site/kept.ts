import { storeOf } from "./kit/kept.ts";

export const STORE = storeOf("menisk");
export const { kept, keep } = STORE;
