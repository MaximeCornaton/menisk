import { platform } from "../system.ts";
import { EVERY_AGENT, forSystem } from "./index.ts";

/** The agents that get the hook on this system: all of them, but on Windows. Every agent is still known by its process. */
export const AGENTS = forSystem(EVERY_AGENT, platform);
