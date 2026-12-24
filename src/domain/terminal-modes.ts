/** What `take` throws when the terminal will not have the modes of a screen. */
export const MODES_REFUSED = "the terminal does not take the modes of a screen";

/** The modes of the terminal a person types on: a screen takes them and gives them back. Neither waits for it. */
export interface TerminalModes {
  /**
   * Each byte typed is read at once, and none is shown or means a signal; what is written goes out as it is, so a
   * screen ends its own lines (`\r\n`). Throws when the terminal refuses.
   */
  take: () => void;
  /** The modes `take` found. A terminal that is gone has none left to give back: that is no error. */
  giveBack: () => void;
}
