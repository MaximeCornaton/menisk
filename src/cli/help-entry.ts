/** What `menisk help` says of one command: the name, what it answers, and its options on one line. */
export interface HelpEntry {
  name: string;
  about: string;
  options?: string;
}
