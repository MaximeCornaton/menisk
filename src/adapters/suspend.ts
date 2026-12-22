import { signalTo } from "./stop.ts";

/** Stops this process as Ctrl-Z does, until the shell continues it: a screen gives the terminal back before. */
export function suspendThisProcess(): void {
  signalTo(process.pid, "SIGSTOP");
}
