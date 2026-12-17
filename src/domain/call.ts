/** Tokens of one API call, split the way they are priced. */
export interface Tokens {
  input: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  output: number;
}

/** One call to the model, made by one conversation. */
export interface Call {
  id: string;
  /** The conversation that made the call: a session, or one of its subagents. */
  conversation: string;
  model: string;
  fast: boolean;
  /** Epoch milliseconds. */
  at: number;
  tokens: Tokens;
}

/** Everything the model read for this call. */
export function contextOf(tokens: Tokens): number {
  return tokens.input + tokens.cacheRead + tokens.cacheWrite5m + tokens.cacheWrite1h;
}
