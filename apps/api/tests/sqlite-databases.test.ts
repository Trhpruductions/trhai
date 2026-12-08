import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// The SQLite side of the database tools (TASKS P4-4): finding databases, reading them in a child
// process of their own, and changing them only in one transaction, after a whole copy.

const {
  changeDatabase, changeRefusal, describeDatabase, findDatabases, formatDescription, formatQueryResult,
  isReadingStatement, isSqliteFile, maxQueryRows, queryDatabase, splitStatements, statementKind, DatabaseWorkError
} = await import("../src/services/sqliteDatabases.js");

function sampleDatabase(folder: string, name = "shop.db"): string {
  const file = path.join(folder, name);
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, note TEXT, photo BLOB);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, customer INTEGER, total REAL);
    CREATE VIEW big_orders AS SELECT * FROM orders WHERE total > 100;
  `);
  const add = db.prepare("INSERT INTO customers (name, note, photo) VALUES (?, ?, ?)");
  add.run("Ada; Lovelace", "first", new Uint8Array([1, 2, 3]));
  add.run("Grace", "x".repeat(2000), null);
  for (let index = 0; index < 250; index += 1) db.prepare("INSERT INTO orders (customer, total) VALUES (?, ?)").run(1, index);
  db.close();
  return file;
}

test("statements are split on semicolons outside quotes and comments", () => {
  assert.deepEqual(splitStatements("select 1; select 2;"), ["select 1", "select 2"]);
  assert.deepEqual(splitStatements("select 'a;b'; select \"c;d\" -- e;f\n; /* g;h */ select [i;j]"), [
    "select 'a;b'",
    "select \"c;d\" -- e;f",
    "/* g;h */ select [i;j]"
  ]);
  assert.deepEqual(splitStatements("select 'it''s; fine'"), ["select 'it''s; fine'"]);
  assert.deepEqual(splitStatements("  ; -- only a comment\n ;"), []);
  assert.equal(statementKind("/* hi */ -- there\n  update t set a = 1"), "UPDATE");
  assert.equal(isReadingStatement("WITH x AS (SELECT 1) SELECT * FROM x"), true);
  assert.equal(isReadingStatement("delete from t"), false);
});

test("databases are found by their header, not their name", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "dbfind-"));
  sampleDatabase(root);
  mkdirSync(path.join(root, "nested", "node_modules"), { recursive: true });
  sampleDatabase(path.join(root, "nested"), "app.sqlite");
  sampleDatabase(path.join(root, "nested", "node_modules"), "skipped.db");
  writeFileSync(path.join(root, "fake.db"), "not a database at all, just text");
  assert.equal(isSqliteFile(path.join(root, "shop.db")), true);
  assert.equal(isSqliteFile(path.join(root, "fake.db")), false);
  const found = (await findDatabases(root)).map((entry) => path.relative(root, entry.path)).sort();
  assert.deepEqual(found, [path.join("nested", "app.sqlite"), "shop.db"]);
});

test("a database is described with its tables, views, columns and row counts", async () => {
  const file = sampleDatabase(mkdtempSync(path.join(tmpdir(), "dbdescribe-")));
  const description = await describeDatabase(file);
  assert.deepEqual(description.tables.map((table) => [table.name, table.kind, table.rows]), [
    ["big_orders", "view", null],
    ["customers", "table", 2],
    ["orders", "table", 250]
  ]);
  const customers = description.tables.find((table) => table.name === "customers")!;
  assert.deepEqual(customers.columns[0], { name: "id", type: "INTEGER", notNull: false, primaryKey: true });
  assert.equal(customers.columns[1].notNull, true);
  const text = formatDescription("shop.db", description);
  assert.match(text, /customers \(2 rows\): id INTEGER \(key\), name TEXT/);
  assert.match(text, /big_orders \(view\)/);
});

test("a query reads, caps rows and cells, and shows blobs by size", async () => {
  const file = sampleDatabase(mkdtempSync(path.join(tmpdir(), "dbquery-")));
  const people = await queryDatabase(file, "SELECT name, note, photo FROM customers ORDER BY id;");
  assert.deepEqual(people.columns, ["name", "note", "photo"]);
  assert.equal(people.rows[0][0], "Ada; Lovelace");
  assert.equal(people.rows[0][2], "<3 bytes>");
  assert.equal(String(people.rows[1][1]).length, 500, "a long cell is cut");
  assert.equal(people.rows[1][2], null);
  const text = formatQueryResult(people);
  assert.match(text, /\| name \| note \| photo \|/);
  assert.match(text, /\| Grace \| x+… \| NULL \|/);
  // What chat shows: a table, then the count as a sentence - not one line of pipes (seen in the
  // live view 2026-12-08). A pipe inside a value stays in its cell.
  const { inlineText, parseMarkdown } = await import("@ascend/shared");
  const shown = parseMarkdown(formatQueryResult({ columns: ["name", "said"], rows: [["Ada", "a | b"], ["Linus", null]], truncated: false }));
  assert.deepEqual(shown.map((block) => block.kind), ["table", "paragraph"]);
  const table = shown[0];
  assert.ok(table.kind === "table");
  assert.deepEqual(table.rows.map((row) => row.map(inlineText)), [["Ada", "a | b"], ["Linus", "NULL"]]);

  const orders = await queryDatabase(file, "select * from orders");
  assert.equal(orders.rows.length, maxQueryRows);
  assert.equal(orders.truncated, true);
  assert.match(formatQueryResult(orders), /200 rows shown; there are more/);

  const count = await queryDatabase(file, "select count(*) as n from orders");
  assert.deepEqual(count.rows, [[250]]);
});

test("a query never changes anything, and only one runs at a time", async () => {
  const file = sampleDatabase(mkdtempSync(path.join(tmpdir(), "dbreadonly-")));
  await assert.rejects(queryDatabase(file, "delete from orders"), /goes through change_database/);
  await assert.rejects(queryDatabase(file, "select 1; delete from orders"), /one query at a time/);
  // Dressed as a read, a write still meets a read-only file.
  await assert.rejects(queryDatabase(file, "WITH gone AS (SELECT 1) DELETE FROM orders"), DatabaseWorkError);
  await assert.rejects(queryDatabase(file, "select * from no_such_table"), /no such table/);
  const left = await queryDatabase(file, "select count(*) from orders");
  assert.deepEqual(left.rows, [[250]]);
});

test("a change runs in one transaction after a whole copy, and a failed one changes nothing", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dbchange-"));
  const file = sampleDatabase(folder);
  const backup = path.join(folder, "copy.db");
  const result = await changeDatabase(file, "UPDATE orders SET total = 0 WHERE id <= 10; INSERT INTO customers (name) VALUES ('Linus');", { backup });
  assert.equal(result.changes, 11);
  assert.equal(result.lastInsertRowid, 3);
  assert.deepEqual((await queryDatabase(file, "select count(*) from orders where total = 0")).rows, [[10]]);
  assert.deepEqual((await queryDatabase(backup, "select count(*) from customers")).rows, [[2]], "the copy is from before");

  await assert.rejects(changeDatabase(file, "DELETE FROM orders; INSERT INTO nowhere VALUES (1)"), /no such table/);
  assert.deepEqual((await queryDatabase(file, "select count(*) from orders")).rows, [[250]], "rolled back whole");
});

test("a change may not end its own transaction, reach another file, or be only a read", async () => {
  assert.match(changeRefusal("COMMIT; DELETE FROM t") ?? "", /COMMIT cannot be part of a change/);
  assert.match(changeRefusal("ATTACH 'C:/other.db' AS o; DELETE FROM o.t") ?? "", /ATTACH cannot/);
  assert.match(changeRefusal("VACUUM") ?? "", /VACUUM cannot/);
  assert.match(changeRefusal("select * from t") ?? "", /only reads/);
  assert.equal(changeRefusal("  "), "There is nothing to run.");
  assert.equal(changeRefusal("update t set a = 1; delete from u"), null);
  await assert.rejects(changeDatabase("unused.db", "ROLLBACK", {}, async () => assert.fail("never run")), /ROLLBACK cannot/);
});

test("work that runs past its time is stopped, and describing falls back to no counts", async () => {
  const requests: Array<{ mode: string; counts?: boolean }> = [];
  const slowCounts = async (request: { mode: string; counts?: boolean }) => {
    requests.push(request);
    if (request.counts) throw new DatabaseWorkError("It took longer than 15 seconds and was stopped. Nothing was changed.");
    return { tables: [], countsSkipped: true, more: 0 };
  };
  const description = await describeDatabase("big.db", slowCounts as never);
  assert.equal(description.countsSkipped, true);
  assert.deepEqual(requests.map((request) => request.counts), [true, false]);

  const { runInChild } = await import("../src/services/sqliteDatabases.js");
  const folder = mkdtempSync(path.join(tmpdir(), "dbslow-"));
  const file = sampleDatabase(folder);
  const started = Date.now();
  // A query that would run for minutes: a recursive count to a billion.
  await assert.rejects(
    runInChild({ mode: "query", file, sql: "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 1000000000) SELECT count(*) FROM n", maxRows: 1, maxCell: 10 }, 1500),
    /longer than 2 seconds and was stopped/
  );
  assert.ok(Date.now() - started < 10_000, "stopped on time, not run to the end");
});
