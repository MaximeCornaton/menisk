import { EXPLAIN_HELP } from "./explain.ts";
import { HISTORY_HELP } from "./history.ts";
import { HOOK_HELP } from "./hook.ts";
import { RUN_HELP } from "./run.ts";
import { STATUS_HELP } from "./status.ts";
import { TOKENS_HELP } from "./tokens.ts";

export const help = () =>
  [RUN_HELP, STATUS_HELP, HISTORY_HELP, EXPLAIN_HELP, TOKENS_HELP, HOOK_HELP].join("\n\n");
