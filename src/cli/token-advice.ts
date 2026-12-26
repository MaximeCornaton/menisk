import type { AdvisedCache, TokenReport } from "../app/token-report.ts";
import { LEAST_WINDOW } from "../domain/one-hour-cache.ts";
import { DAY } from "../domain/units.ts";
import { type Block, b, type Inline, v } from "./terminal/blocks.ts";

/** The page of Claude Code on the definition of an agent. */
const DEFINITIONS_PAGE = "https://code.claude.com/docs/en/sub-agents";

const isMain = ({ kind }: AdvisedCache): boolean => kind === "session";

/** Where a person asks for a cache of one hour. */
const place = (saving: AdvisedCache): Inline =>
  isMain(saving)
    ? [v.name('"promptCacheTtl": "1h"'), " in the settings of Claude Code."]
    : [
        v.name("cacheTtl: 1h"),
        " under ",
        v.name("experimental"),
        " in the file of its definition.",
      ];

/**
 * What to change, and what it would have saved on the days that were looked at. The label is a fixed word, never the
 * type: the labels of a page line up, and a long name would push every fact. Nothing to change and days too few to judge
 * are told apart: who looks at one day after a change would take a silence for its effect.
 */
export function adviceBlocks(savings: TokenReport["oneHourCache"], days: number): Block[] {
  if (!savings)
    return [b.note([`A cache of one hour is judged on ${LEAST_WINDOW / DAY} days or more.`])];
  if (savings.length === 0) return [b.note(["No cache of one hour to advise on these days."])];
  return [
    b.section("Advice"),
    b.facts(
      savings.map((one) => ({
        label: "1h cache",
        text: [
          v.text(one.type),
          " would have cost ",
          v.money(one.saving, one.estimated),
          " less (",
          v.percent(one.saving, one.paid),
          `) at API prices in the last ${days} days, with `,
          ...place(one),
        ],
      })),
    ),
    ...(savings.every(isMain)
      ? []
      : [
          b.note([
            `A built-in type has no file: a definition of its name replaces its prompt (${DEFINITIONS_PAGE}). `,
            "A setting, a variable or usage credits may win over one already there.",
          ]),
        ]),
  ];
}
