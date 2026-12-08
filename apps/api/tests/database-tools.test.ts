import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// The four database tools as the assistant has them (TASKS P4-4): offered when a request is about a
// database, reading freely, and changing one only after a yes to the exact SQL - which then runs as
// it was shown, after a whole copy is kept.

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-database-tools-"));
process.env.ASCEND_WORKSPACE = workspace;

const { availableTools, runTool } = await import("../src/services/agentTools.js");
const { asksAboutDatabases, asksToChangeADatabase } = await import("../src/services/sqliteDatabases.js");
const { actionAskedFor } = await import("../src/services/requiredAction.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");
const { describePendingAction, getPendingConfirmation, recordPendingConfirmation } = await import("../src/services/pendingConfirmation.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { listBackups } = await import("../src/services/fileBackups.js");
const { armCommands, disarmCommands } = await import("../src/services/commandRunner.js");

const context = { memories: [], knowledge: [], sessionId: "db-tools" };

function shop(relative = "shop.db"): string {
  const file = path.join(workspace, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL); DELETE FROM customers;");
  db.exec("INSERT INTO customers (name) VALUES ('Ada'), ('Grace')");
  db.close();
  return file;
}

function names(file: string): string[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare("SELECT name FROM customers ORDER BY id").all().map((row) => String(row.name));
  } finally {
    db.close();
  }
}

test("the database tools are offered when a request is about a database, and only then", () => {
  for (const message of ["what tables are in shop.db?", "query the database for customers", "show me the sqlite schema", "how many rows does the orders table have"]) {
    assert.equal(asksAboutDatabases(message), true, message);
  }
  for (const message of ["make a table of my week in a document", "what's the weather", "read notes.txt"]) {
    assert.equal(asksAboutDatabases(message), false, message);
  }
  const offered = (databases: boolean) => availableTools(true, { databases }).map((tool) => tool.function.name);
  assert.equal(offered(false).some((name) => name.endsWith("_database") || name === "list_databases"), false);
  assert.deepEqual(offered(true).filter((name) => name.includes("database")), ["list_databases", "describe_database", "query_database", "change_database"]);
  // A question does not change anything.
  assert.equal(availableTools(true, { writes: false }).some((tool) => tool.function.name === "change_database"), false);
  assert.equal(availableTools(true, { changes: false }).some((tool) => tool.function.name === "change_database"), false);

  assert.deepEqual([1, 1, 1, 3], ["list_databases", "describe_database", "query_database", "change_database"].map(permissionLevelOf));
});

test("asked plainly for a change, the turn is held to change_database", () => {
  for (const message of ["add Linus to the customers table in shop.db", "please delete the test rows from the database", "update the price column in the sqlite db"]) {
    assert.equal(asksToChangeADatabase(message), true, message);
    assert.deepEqual(actionAskedFor(message)?.tools, ["change_database"], message);
  }
  for (const message of ["how do I delete rows in sql?", "what's in shop.db?", "make a spreadsheet of the customers in shop.db"]) {
    assert.notDeepEqual(actionAskedFor(message)?.tools, ["change_database"], message);
  }
});

test("finding, describing and querying run without asking", async () => {
  shop();
  shop(path.join("projects", "store", "data.sqlite"));
  const listed = await runTool({ name: "list_databases", arguments: {} }, context);
  assert.equal(listed.ok, true);
  assert.match(listed.content, /2 SQLite databases in/);
  assert.match(listed.content, /data\.sqlite/);

  const described = await runTool({ name: "describe_database", arguments: { database: "shop.db" } }, context);
  assert.match(described.content, /customers \(2 rows\): id INTEGER \(key\), name TEXT/);

  // A bare name further down the workspace is found.
  const queried = await runTool({ name: "query_database", arguments: { database: "data.sqlite", sql: "select name from customers order by name" } }, context);
  assert.equal(queried.ok, true);
  assert.match(queried.content, /\| name \|\n\| --- \|\n\| Ada \|\n\| Grace \|/);

  const refused = await runTool({ name: "query_database", arguments: { database: "shop.db", sql: "delete from customers" } }, context);
  assert.equal(refused.ok, false);
  assert.match(refused.content, /goes through change_database/);
  assert.deepEqual(names(path.join(workspace, "shop.db")), ["Ada", "Grace"]);

  const missing = await runTool({ name: "describe_database", arguments: { database: "nope.db" } }, context);
  assert.match(missing.content, /There is no database at/);
});

test("a database outside the workspace needs machine access", async () => {
  const outside = path.join(mkdtempSync(path.join(tmpdir(), "trhai-db-outside-")), "elsewhere.db");
  new DatabaseSync(outside).close();
  disarmCommands();
  try {
    const result = await runTool({ name: "describe_database", arguments: { database: outside } }, context);
    assert.equal(result.ok, false);
    assert.match(result.content, /outside my workspace/);
  } finally {
    armCommands();
  }
});

test("a change is held with the full path and the exact SQL, and refused early when it could only fail", async () => {
  const file = shop();
  const held = await runTool({ name: "change_database", arguments: { database: "shop.db", sql: " INSERT INTO customers (name) VALUES ('Linus') " } }, { ...context, confirmedActions: new Set() });
  assert.equal(held.needsConfirmation, true);
  assert.deepEqual(names(file), ["Ada", "Grace"], "nothing ran");

  const early = await runTool({ name: "change_database", arguments: { database: "shop.db", sql: "COMMIT; DELETE FROM customers" } }, context);
  assert.equal(early.needsConfirmation, undefined);
  assert.match(early.content, /COMMIT cannot be part of a change/);

  const unattended = await runTool({ name: "change_database", arguments: { database: "shop.db", sql: "DELETE FROM customers" } }, { ...context, unattended: true });
  assert.match(unattended.content, /A scheduled run has nobody to approve/);

  const pending = { tool: "change_database", arguments: { database: file, sql: "DELETE FROM customers WHERE name = 'Ada'" }, request: "remove Ada", askedAt: Date.now() };
  assert.deepEqual(describePendingAction(pending), { verb: "Change this database", target: `${file}\n\nDELETE FROM customers WHERE name = 'Ada'` });
});

test("approved, the change runs in one go after a whole copy, and the copy is listed", async () => {
  const file = shop();
  const before = listBackups().length;
  const done = await runTool(
    { name: "change_database", arguments: { database: "shop.db", sql: "INSERT INTO customers (name) VALUES ('Linus'); UPDATE customers SET name = 'Ada L.' WHERE name = 'Ada'" } },
    { ...context, confirmedActions: new Set(["change_database"]) }
  );
  assert.equal(done.ok, true, done.content);
  assert.match(done.content, /^Changed shop\.db: 2 statements ran, 2 rows changed\. A copy of the database from just before is at /);
  assert.deepEqual(names(file), ["Ada L.", "Grace", "Linus"]);
  const backups = listBackups();
  assert.equal(backups.length, before + 1);
  assert.equal(backups[0].original, path.resolve(file));
  assert.deepEqual(names(backups[0].copy), ["Ada", "Grace"], "the copy is from before the change");

  const failed = await runTool(
    { name: "change_database", arguments: { database: "shop.db", sql: "DELETE FROM customers; INSERT INTO nowhere VALUES (1)" } },
    { ...context, confirmedActions: new Set(["change_database"]) }
  );
  assert.equal(failed.ok, false);
  assert.match(failed.content, /^Nothing was changed in shop\.db: no such table: nowhere/);
  assert.deepEqual(names(file), ["Ada L.", "Grace", "Linus"]);
  assert.equal(listBackups().length, before + 1, "a copy of a change that did not happen is not kept");
  assert.equal(existsSync(backups[0].copy), true);
});

test("a yes runs the change exactly as it was shown; a no changes nothing", async () => {
  const file = shop();
  recordPendingConfirmation("db-yes", { tool: "change_database", arguments: { database: file, sql: "DELETE FROM customers WHERE name = 'Grace'" }, request: "remove Grace from shop.db" });
  const yes = await runAssistantOrchestrator({ mode: "general", sessionId: "db-yes", userMessage: "yes" });
  assert.equal(yes.strategy, "database");
  assert.match(yes.assistantMessage, /^Changed shop\.db: 1 statement ran, 1 row changed\./);
  assert.deepEqual(names(file), ["Ada"]);

  recordPendingConfirmation("db-no", { tool: "change_database", arguments: { database: file, sql: "DELETE FROM customers" }, request: "empty shop.db" });
  const no = await runAssistantOrchestrator({ mode: "general", sessionId: "db-no", userMessage: "no" });
  assert.equal(no.assistantMessage, "Not changed. The database is as it was.");
  assert.equal(getPendingConfirmation("db-no"), null);
  assert.deepEqual(names(file), ["Ada"]);
});

test("a plain look at databases is answered without a model", async () => {
  const { parseDatabaseLookup } = await import("../src/services/sqliteDatabases.js");
  assert.deepEqual(parseDatabaseLookup("list databases"), { tool: "list_databases", args: {} });
  assert.deepEqual(parseDatabaseLookup("What databases are there?"), { tool: "list_databases", args: {} });
  assert.deepEqual(parseDatabaseLookup("what's in shop.db?"), { tool: "describe_database", args: { database: "shop.db" } });
  assert.deepEqual(parseDatabaseLookup("show me the tables in data/app.sqlite"), { tool: "describe_database", args: { database: "data/app.sqlite" } });
  assert.deepEqual(parseDatabaseLookup("what tables does shop.db have"), { tool: "describe_database", args: { database: "shop.db" } });
  assert.deepEqual(parseDatabaseLookup("query shop.db: SELECT name FROM customers"), { tool: "query_database", args: { database: "shop.db", sql: "SELECT name FROM customers" } });
  for (const message of ["list databases I should learn", "what's in shop.db and why is it slow", "query shop.db: delete from customers", "what is a database?"]) {
    assert.equal(parseDatabaseLookup(message), null, message);
  }

  shop();
  const described = await runAssistantOrchestrator({ mode: "general", sessionId: "db-lookup", userMessage: "what's in shop.db?" });
  assert.equal(described.strategy, "database");
  assert.match(described.assistantMessage, /^shop\.db: 1 table\n- customers \(2 rows\)/);
  const queried = await runAssistantOrchestrator({ mode: "general", sessionId: "db-lookup", userMessage: "query shop.db: select count(*) as people from customers" });
  assert.match(queried.assistantMessage, /\| people \|\n\| --- \|\n\| 2 \|/);
});

test("in the agent loop, a change asked for is held for the person, not run", async () => {
  const file = shop();
  const { fakeEngine } = await import("./helpers/fakeEngine.js");
  const { runAgent } = await import("../src/services/agentLoop.js");
  const question = "add Linus to the customers table in shop.db";
  const engine = await fakeEngine({
    models: ["llama3.1-8b"],
    reply: [
      { message: { content: "", tool_calls: [{ function: { name: "describe_database", arguments: { database: "shop.db" } } }] } },
      { message: { content: "", tool_calls: [{ function: { name: "change_database", arguments: { database: "shop.db", sql: "INSERT INTO customers (name) VALUES ('Linus')" } } }] } },
      { message: { content: "Added Linus." } }
    ]
  });
  try {
    const config = { baseUrl: engine.baseUrl, model: "llama3.1:8b", modelFromEnv: true, timeoutMs: 5000 };
    const result = await runAgent(config, question, { memories: [], knowledge: [], request: question, sessionId: "db-loop" } as never);
    const firstOffer = (engine.chats[0].tools ?? []).map((tool: { function: { name: string } }) => tool.function.name);
    assert.ok(firstOffer.includes("change_database"), "the family is offered");
    assert.equal(firstOffer.includes("run_command"), false, "and the shell is not");
    assert.equal(result.ok, true);
    assert.deepEqual(result.ok && result.awaitingConfirmation, {
      tool: "change_database",
      arguments: { database: file, sql: "INSERT INTO customers (name) VALUES ('Linus')" }
    });
    assert.deepEqual(names(file), ["Ada", "Grace"], "nothing ran before the yes");
  } finally {
    engine.server.close();
  }
});
