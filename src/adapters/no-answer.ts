/** The machine, git or the database did not answer this time. Asked again, it may. */
export class NoAnswer extends Error {}

/** Another process holds the database. The one answer that a write which must be done waits for. */
export class Busy extends NoAnswer {}

/**
 * The system will never tell: not a missing answer to ask for again, but a system Menisk cannot read
 * (Linux without cgroup v2 hides the limits of a container). Work goes on beside the queue.
 */
export class Unsupported extends Error {}
