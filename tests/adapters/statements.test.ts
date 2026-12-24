import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NotOneStatement, OpenDatabase } from "../../src/adapters/open-database.ts";
import { attemptOf, simulatedProcess } from "../support.ts";

// Bun's `run` of a script goes on after a statement that fails and says how the last one ended, so a failure in the
// middle of a schema was swallowed and the act committed; its `query` of one runs the first statement alone. The one
// door to a statement refuses a script, so every test of the program holds the program to it.

test("a failing statement in the middle of a schema is thrown, and nothing of the schema stays", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  const connection = simulatedProcess().open(file, {
    noun: "the queue",
    mode: "write",
    busy: "none",
    create: true,
    schema: {
      create: [
        "create table one (id integer not null)",
        "insert into one (id) values (null)",
        "create table three (id integer)",
      ],
      steps: [],
    },
  });
  expect(() => connection.write(attemptOf(), () => undefined)).toThrow("NOT NULL");
  connection.close();
  const db = new Database(file, { readonly: true });
  expect(db.query("select name from sqlite_master").all()).toEqual([]);
  db.close();
  rmSync(folder, { recursive: true });
});

describe("the door to a statement", () => {
  const open = () => new OpenDatabase(":memory:", { create: true });

  test.each([
    ["two statements", "select 1; select 2"],
    ["a statement and its semicolon", "select 1;"],
    ["a statement and one more semicolon", "select 1;;"],
    ["a comment after the semicolon", "select 1; -- one"],
  ])("refuses %s, by `query` and by `run`, every time", (_, sql) => {
    const db = open();
    for (let time = 0; time < 2; time++) {
      expect(() => db.query(sql)).toThrow(NotOneStatement);
      expect(() => db.run(sql)).toThrow(NotOneStatement);
    }
    db.close();
  });

  // Bun refuses these itself, before there is a statement to look at.
  test.each(["-- nothing", "  ", ""])("refuses %j, which has nothing to run", (sql) => {
    const db = open();
    expect(() => db.query(sql)).toThrow("Statement has finalized");
    expect(() => db.run(sql)).toThrow("Statement has finalized");
    db.close();
  });

  test.each([
    "select ?1 as one",
    "select $first + $second as sum",
    "select ';' as semicolon",
    "/* what it reads */ select 1",
    "select 1 -- why",
    "select 1\n",
  ])("takes %j", (sql) => {
    const db = open();
    expect(() => db.query(sql)).not.toThrow();
    db.close();
  });

  // SQLite writes into the schema the text of an `alter table`: what runs is what was given, and nothing after it.
  test("leaves the schema that an `alter table` writes readable", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const db = new OpenDatabase(file, { create: true });
    db.run("create table one (id integer)");
    db.run("alter table one add column shape text");
    db.close();
    const again = new OpenDatabase(file, { create: false });
    expect(again.query("select sql from sqlite_master").all()).toEqual([
      { sql: "CREATE TABLE one (id integer, shape text)" },
    ]);
    again.close();
    rmSync(folder, { recursive: true });
  });

  test("prepares a text once and keeps it, however many there are, then lets them all go", () => {
    const db = open();
    const texts = Array.from({ length: 30 }, (_, n) => `select ${n}`);
    const first = texts.map((sql) => db.query(sql));
    expect(texts.every((sql, n) => db.query(sql) === first[n])).toBe(true);
    db.close();
    expect(first.filter((statement) => !statement.isFinalized)).toEqual([]);
  });
});
