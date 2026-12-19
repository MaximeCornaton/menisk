import { existsSync } from "node:fs";
import type { Dialect } from "../domain/dialect.ts";
import { dialect as here } from "./system.ts";

/** The home the hook line reads as `$HOME`, which is where the program goes (the rule is the dialect's). */
export const programHome = (
  env: NodeJS.ProcessEnv,
  home: string,
  dialect: Dialect = here,
): string => dialect.hookHome(env, home, existsSync);
