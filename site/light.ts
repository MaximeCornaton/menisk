import { STORE } from "./kept.ts";
import { lightsIn } from "./kit/light.ts";

export const LIGHT = lightsIn(STORE);
export const { lightNow, shine } = LIGHT;
