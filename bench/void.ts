// Says why a cell does not count, when it fails before the benchmark itself can: bun bench/void.ts <file> <case> <round> <why>
import { writeCell } from "./result.ts";

const [file = "", name = "", round = "", why = ""] = process.argv.slice(2);
writeCell(file, {
  os: process.platform,
  case: name,
  round: Number(round),
  void: why,
  outcomes: [],
});
