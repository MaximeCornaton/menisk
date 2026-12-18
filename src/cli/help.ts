import { EXPLAIN_HELP } from "./explain.ts";
import { HISTORY_HELP } from "./history.ts";
import { HOOK_HELP } from "./hook.ts";
import { INSTALL_HELP } from "./install.ts";
import { RUN_HELP } from "./run.ts";
import { STATUS_HELP } from "./status.ts";
import { TOKENS_HELP } from "./tokens.ts";
import { UNINSTALL_HELP } from "./uninstall.ts";
import { UPDATE_HELP } from "./update.ts";
import { VERSION_HELP } from "./version.ts";

export const help = () =>
  [
    RUN_HELP,
    STATUS_HELP,
    HISTORY_HELP,
    EXPLAIN_HELP,
    TOKENS_HELP,
    INSTALL_HELP,
    UPDATE_HELP,
    UNINSTALL_HELP,
    HOOK_HELP,
    VERSION_HELP,
  ].join("\n\n");
