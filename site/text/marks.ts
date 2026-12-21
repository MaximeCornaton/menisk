/** The words of a sentence that wear a colour of the queue: weighed, started, waiting. */
export interface Marks<Part> {
  weigh: (words: string) => Part;
  run: (words: string) => Part;
  wait: (words: string) => Part;
}
