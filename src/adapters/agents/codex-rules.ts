/**
 * The two forms of a rule of Codex: `prefix_rule` of its `.rules` files (Starlark, of which only literals are read)
 * and `rules.prefix_rules` of `requirements.toml`. Each rule that is not an allow becomes one refusal for each
 * combination of its alternatives, a word that cannot be told standing for any.
 */
import { isList, isObject } from "../../domain/json.ts";
import { refusalsOf } from "../../domain/person-rules.ts";
import type { AgentRefusals } from "./agent.ts";
import { together } from "./refusal-files.ts";

/** A literal of Starlark: a text or a list; undefined for what is computed. */
type Value = string | Value[] | undefined;
/** The words a command starts with, one list of choices for each, undefined for one that cannot be told. */
type Prefix = readonly (readonly string[] | undefined)[];

/** A comment, a text in its quotes, a word, or one other character. */
const TOKEN =
  /\s+|#[^\n]*|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\w+|.)/gy;
const OPENS = new Set(["(", "[", "{"]);
const CLOSES = new Set([")", "]", "}"]);
const ENDS = new Set([",", ...CLOSES]);
const QUOTED = /^("""|'''|"|')([\s\S]*)\1$/;
/** The decision that refuses nothing, and that a rule which says none has. */
const ALLOW = "allow";
/** A word that stands for any. */
const ANY = "*";
/** Past this many refusals for one rule, a word is read as any: wider, never narrower. */
const MOST_COMBINATIONS = 256;

const tokensOf = (text: string) =>
  [...text.matchAll(TOKEN)].flatMap(([, token]) => (token === undefined ? [] : [token]));

class Reader {
  at = 0;
  constructor(private readonly tokens: readonly string[]) {}

  peek(ahead = 0): string {
    const token = this.tokens[this.at + ahead];
    if (token === undefined) throw new Error("a call without its end");
    return token;
  }

  /** One value, up to the comma or the bracket that ends it. */
  value(): Value {
    const token = this.peek();
    let value: Value;
    const quoted = QUOTED.exec(token);
    if (quoted) {
      value = quoted[2];
      this.at++;
    } else if (token === "[") {
      this.at++;
      const list: Value[] = [];
      while (this.peek() !== "]") {
        list.push(this.value());
        if (this.peek() === ",") this.at++;
      }
      this.at++;
      value = list;
    }
    return this.skipped() ? undefined : value;
  }

  /** Passes what follows a value up to its end; whether there was anything, which makes it computed. */
  private skipped(): boolean {
    const from = this.at;
    let depth = 0;
    while (depth > 0 || !ENDS.has(this.peek())) {
      if (OPENS.has(this.peek())) depth++;
      else if (CLOSES.has(this.peek())) depth--;
      this.at++;
    }
    return this.at > from;
  }
}

/**
 * The arguments of a call whose opening parenthesis was passed, by name or by place; undefined when some are spread from
 * a value, as `**{...}`: their names are then not known.
 */
function argumentsOf(reader: Reader): Map<string | number, Value> | undefined {
  const given = new Map<string | number, Value>();
  for (let place = 0; reader.peek() !== ")"; place++) {
    if (reader.peek() === "*") return undefined;
    const named = reader.peek(1) === "=" && reader.peek(2) !== "=";
    const name = named ? reader.peek() : place;
    if (named) reader.at += 2;
    given.set(name, reader.value());
    if (reader.peek() === ",") reader.at++;
    else if (reader.peek() !== ")") throw new Error("a call that cannot be read");
  }
  return given;
}

/** A rule whose words say nothing is told as a file not understood: it refuses something, and what is not known. */
function refusalsFor(prefix: Prefix, file: string): AgentRefusals {
  let patterns = [""];
  for (const choices of prefix) {
    const words =
      choices && patterns.length * choices.length <= MOST_COMBINATIONS ? choices : [ANY];
    patterns = patterns.flatMap((start) =>
      words.map((word) => (start ? `${start} ${word}` : word)),
    );
  }
  const rules = patterns.flatMap((pattern) => refusalsOf(pattern, file));
  return { rules, unread: rules.length > 0 ? [] : [file] };
}

const textsOf = (value: Value): readonly string[] | undefined => {
  if (typeof value === "string") return [value];
  if (!value) return undefined;
  const texts = value.filter((one) => typeof one === "string");
  return texts.length === value.length && texts.length > 0 ? texts : undefined;
};

export function prefixRules(text: string, file: string): AgentRefusals {
  const tokens = tokensOf(text);
  const reader = new Reader(tokens);
  const found = tokens.flatMap((token, at): AgentRefusals[] => {
    if (token !== "prefix_rule") return [];
    reader.at = at + 2;
    // Named without a call, as for an alias, or called with what cannot be read: what it refuses is not known.
    const given = tokens[at + 1] === "(" ? argumentsOf(reader) : undefined;
    if (!given) return [refusalsFor([], file)];
    const said = given.has("decision") || given.has(1);
    if (!said || (given.get("decision") ?? given.get(1)) === ALLOW) return [];
    const pattern = given.get("pattern") ?? given.get(0);
    return [refusalsFor(isList(pattern) ? pattern.map(textsOf) : [], file)];
  });
  return together(found);
}

/** `{ token = "rm" }` or `{ any_of = ["push", "commit"] }`. */
function choicesOf(element: unknown): readonly string[] | undefined {
  if (!isObject(element)) return undefined;
  if (typeof element.token === "string") return [element.token];
  const any = isList(element.any_of) ? element.any_of : [];
  const texts = any.filter((one) => typeof one === "string");
  return texts.length > 0 ? texts : undefined;
}

export function requiredRules(text: string, file: string): AgentRefusals {
  const said: unknown = Bun.TOML.parse(text);
  const rules = isObject(said) && isObject(said.rules) ? said.rules : {};
  const written = isList(rules.prefix_rules) ? rules.prefix_rules : [];
  return together(
    written.flatMap((rule): AgentRefusals[] => {
      const { pattern, decision } = isObject(rule) ? rule : {};
      if (decision === ALLOW) return [];
      return [refusalsFor(isList(pattern) ? pattern.map(choicesOf) : [], file)];
    }),
  );
}
