import { type Containers, NoContainer } from "../../domain/container.ts";
import { NoAnswer } from "../no-answer.ts";

const NONE = "Windows has no job container yet";

/**
 * Windows keeps no container for a job: the command is started and reached as it was before containers
 * (it shares the console of its wrapper, and a stop ends the tree below it). So no container is ever
 * stored here, and none can be asked about.
 */
export const windowsContainers: Containers = {
  enter: () => {},
  hasTerminal: () => true,
  start: () => Promise.reject(new NoContainer(NONE)),
  members: () => {
    throw new NoAnswer(NONE);
  },
  memory: () => {
    throw new NoAnswer(NONE);
  },
  stop: () => {
    throw new NoAnswer(NONE);
  },
};
