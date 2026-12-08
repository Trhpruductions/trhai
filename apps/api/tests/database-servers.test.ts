import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";

// MySQL and MariaDB servers for the database tools (TASKS P4-4): saved in Settings with the person's
// own password, kept encrypted and never sent back; looked at read-only; changed only after a yes.
// No test here reaches a real server: every one goes to a fake, a small SQLite database standing in.

const workspace = mkdtempSync(path.join(tmpdir(), "trhai-database-servers-"));
process.env.ASCEND_WORKSPACE = workspace;
const connectionsFile = path.join(mkdtempSync(path.join(tmpdir(), "trhai-db-connections-")), "database-connections.json");
process.env.ASSIST_DATABASE_CONNECTIONS_FILE = connectionsFile;

const connections = await import("../src/services/databaseConnections.js");
const servers = await import("../src/services/serverDatabases.js");
const { runTool } = await import("../src/services/agentTools.js");
const { describePendingAction, recordPendingConfirmation } = await import("../src/services/pendingConfirmation.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { parseDatabaseLookup } = await import("../src/services/sqliteDatabases.js");
const { looksEncrypted } = await import("../src/services/dataInventory.js");
const { buildExport, heldBy } = await import("../src/services/privacy.js");

const secret = "s3cret-Pa55";
const context = { memories: [], knowledge: [], sessionId: "db-servers" };

/** A stand-in server: SQLite underneath, answering the statements the tools send a MySQL server. */
function fakeServer() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE players (citizenid TEXT PRIMARY KEY, name TEXT, money INTEGER); INSERT INTO players VALUES ('A1', 'Ada', 500), ('G2', 'Grace', 1200);");
  const sent: string[] = [];
  const opened: Array<{ user: string; password: string; database?: string }> = [];
  let readOnly = false;
  const connector: import("../src/services/serverDatabases.js").ServerConnector = async (connection, database) => {
    opened.push({ user: connection.user, password: connection.password, database: database ?? connection.database });
    return {
      async run(sql, options) {
        sent.push(sql);
        const trimmed = sql.trim();
        if (/^START TRANSACTION READ ONLY$/i.test(trimmed)) { readOnly = true; db.exec("BEGIN"); return { columns: [], rows: [], truncated: false }; }
        if (/^START TRANSACTION$/i.test(trimmed)) { readOnly = false; db.exec("BEGIN"); return { columns: [], rows: [], truncated: false }; }
        if (/^(COMMIT|ROLLBACK)$/i.test(trimmed)) { readOnly = false; db.exec(trimmed); return { columns: [], rows: [], truncated: false }; }
        if (/^SELECT VERSION\(\)$/i.test(trimmed)) return { columns: ["VERSION()"], rows: [["10.11.6-MariaDB-log"]], truncated: false };
        if (/^SHOW DATABASES$/i.test(trimmed)) return { columns: ["Database"], rows: [["information_schema"], ["mysql"], ["qbcore"], ["logs"]], truncated: false };
        if (/information_schema\.TABLES/i.test(trimmed)) return { columns: ["TABLE_NAME", "TABLE_TYPE", "TABLE_ROWS"], rows: [["players", "BASE TABLE", 2]], truncated: false };
        if (/information_schema\.COLUMNS/i.test(trimmed)) {
          return { columns: [], rows: [["players", "citizenid", "varchar(50)", "PRI"], ["players", "name", "varchar(255)", ""], ["players", "money", "int(11)", ""]], truncated: false };
        }
        const statement = db.prepare(trimmed);
        const columns = statement.columns().map((column) => column.name);
        if (columns.length > 0) {
          const rows = statement.all().map((row) => columns.map((name) => row[name] as string | number | null));
          return { columns, rows: rows.slice(0, options.maxRows), truncated: rows.length > options.maxRows };
        }
        if (readOnly) throw Object.assign(new Error("Cannot execute statement in a READ ONLY transaction"), { code: "ER_CANT_EXECUTE_IN_READ_ONLY_TRANSACTION" });
        return { columns: [], rows: [], truncated: false, affectedRows: Number(statement.run().changes) };
      },
      async close() { /* nothing open */ }
    };
  };
  return { db, sent, opened, connector };
}

function addServer(extra: Record<string, unknown> = {}) {
  const saved = connections.saveConnection({ name: "Game-Server", host: "LocalHost", user: "fivem", password: secret, database: "qbcore", ...extra });
  assert.ok(saved.ok, saved.ok ? "" : saved.message);
  return saved;
}

test("a server is saved with the password kept encrypted and never shown", () => {
  connections.removeAllConnections();
  const saved = addServer();
  assert.ok(saved.ok);
  assert.deepEqual({ ...saved.connection, savedAt: "" }, { name: "game-server", host: "localhost", port: 3306, user: "fivem", database: "qbcore", tls: false, savedAt: "", hasPassword: true });
  assert.equal(JSON.stringify(connections.listConnections()).includes(secret), false);
  assert.equal(looksEncrypted(connectionsFile), true);
  assert.equal(readFileSync(connectionsFile, "utf8").includes(secret), false);
  assert.equal(readFileSync(connectionsFile, "utf8").includes("fivem"), false, "the whole file is encrypted, not just the password");

  // Changing it without typing the password keeps the saved one.
  const changed = connections.saveConnection({ name: "game-server", host: "localhost", user: "fivem", database: "logs" });
  assert.ok(changed.ok);
  assert.equal(connections.readConnection("game-server")?.password, secret);
  assert.equal(connections.readConnection("GAME-SERVER")?.database, "logs");

  connections.resetConnectionsForTests();
  assert.equal(connections.readConnection("game-server")?.password, secret, "read back from disk");

  for (const [body, message] of [
    [{ name: "has space", host: "localhost", user: "u" }, /short name/],
    [{ name: "ok", host: "local host", user: "u" }, /not a server address/],
    [{ name: "ok", host: "localhost", user: "u", port: 70000 }, /port must be/],
    [{ name: "ok", host: "localhost", user: "" }, /user name/],
    [{ name: "ok", host: "localhost", user: "u", database: "a;drop" }, /not a database name/]
  ] as const) {
    const refused = connections.saveConnection(body);
    assert.equal(refused.ok, false);
    assert.match(refused.ok ? "" : refused.message, message);
  }
  assert.equal(connections.mentionsSavedServer("how many players are in game-server?"), true);
  assert.equal(connections.mentionsSavedServer("my game server is slow"), false);
});

test("describing and querying a server runs read-only, and a write dressed as a read is refused by the server", async () => {
  connections.removeAllConnections();
  addServer();
  const fake = fakeServer();
  servers.useServerConnectorForTests(fake.connector);
  try {
    const listed = await runTool({ name: "list_databases", arguments: { folder: "game-server" } }, context);
    assert.match(listed.content, /game-server holds 2 databases: qbcore, logs\./);

    const described = await runTool({ name: "describe_database", arguments: { database: "game-server" } }, context);
    assert.equal(described.ok, true);
    assert.match(described.content, /^game-server\/qbcore: 1 table\n- players \(about 2 rows\): citizenid varchar\(50\) \(key\), name varchar\(255\), money int\(11\)/);
    assert.deepEqual(fake.opened.at(-1), { user: "fivem", password: secret, database: "qbcore" });

    const queried = await runTool({ name: "query_database", arguments: { database: "game-server/qbcore", sql: "SELECT name, money FROM players ORDER BY money DESC" } }, context);
    assert.equal(queried.ok, true);
    assert.match(queried.content, /\| name \| money \|\n\| --- \| --- \|\n\| Grace \| 1200 \|\n\| Ada \| 500 \|/);
    const around = fake.sent.slice(-3);
    assert.deepEqual([around[0], around[2]], ["START TRANSACTION READ ONLY", "ROLLBACK"]);

    for (const [sql, why] of [
      ["DELETE FROM players", /goes through change_database/],
      ["SELECT * FROM players INTO OUTFILE '/tmp/x'", /goes through change_database/],
      ["SELECT * FROM players FOR UPDATE", /goes through change_database/],
      ["SELECT 1; SELECT 2", /one query at a time/]
    ] as const) {
      const refused = await runTool({ name: "query_database", arguments: { database: "game-server", sql } }, context);
      assert.equal(refused.ok, false, sql);
      assert.match(refused.content, why, sql);
    }
    const dressed = await runTool({ name: "query_database", arguments: { database: "game-server", sql: "WITH x AS (SELECT 1) DELETE FROM players" } }, context);
    assert.equal(dressed.ok, false);
    assert.equal(fake.db.prepare("SELECT count(*) AS n FROM players").get()?.n, 2);
    assert.equal(JSON.stringify([listed, described, queried, dressed]).includes(secret), false, "no reply holds the password");
  } finally {
    servers.useServerConnectorForTests(null);
  }
});

test("a change on a server is held with a warning that no copy is kept, and a yes runs it in one transaction", async () => {
  connections.removeAllConnections();
  addServer();
  const fake = fakeServer();
  servers.useServerConnectorForTests(fake.connector);
  try {
    const held = await runTool({ name: "change_database", arguments: { database: "game-server", sql: "UPDATE players SET money = money + 100 WHERE citizenid = 'A1'" } }, { ...context, confirmedActions: new Set() });
    assert.equal(held.needsConfirmation, true);
    assert.equal(fake.opened.length, 0, "nothing is even opened before the yes");

    const pending = { tool: "change_database", arguments: { database: "game-server/qbcore", sql: "UPDATE players SET money = 0", server: true }, request: "zero the money", askedAt: Date.now() };
    assert.equal(describePendingAction(pending).verb, "Change this database on a server (no copy is kept first)");

    for (const [sql, why] of [
      ["GRANT ALL ON *.* TO 'x'", /GRANT cannot be part of a change/],
      ["CREATE USER 'x' IDENTIFIED BY 'y'", /server's own tools/],
      ["SET GLOBAL max_connections = 1", /SET cannot be part of a change/],
      ["LOAD DATA LOCAL INFILE 'C:/secrets.txt' INTO TABLE players", /LOAD cannot be part of a change/],
      ["SELECT * FROM players", /only reads/]
    ] as const) {
      const refused = await runTool({ name: "change_database", arguments: { database: "game-server", sql } }, context);
      assert.equal(refused.needsConfirmation, undefined, sql);
      assert.match(refused.content, why, sql);
    }

    recordPendingConfirmation("db-server-yes", {
      tool: "change_database",
      arguments: { database: "game-server/qbcore", sql: "UPDATE players SET money = money + 100 WHERE citizenid = 'A1'; UPDATE players SET money = money + 1 WHERE citizenid = 'G2'", server: true },
      request: "give Ada 100"
    });
    const yes = await runAssistantOrchestrator({ mode: "general", sessionId: "db-server-yes", userMessage: "yes" });
    assert.equal(yes.strategy, "database");
    assert.equal(yes.assistantMessage, "Changed game-server/qbcore: 2 statements ran, 2 rows changed. No copy was kept: databases on a server are not copied first.");
    assert.deepEqual(fake.db.prepare("SELECT money FROM players ORDER BY citizenid").all().map((row) => row.money), [600, 1201]);
    assert.deepEqual([fake.sent.at(-4), fake.sent.at(-1)], ["START TRANSACTION", "COMMIT"]);

    const failed = await runTool(
      { name: "change_database", arguments: { database: "game-server", sql: "UPDATE players SET money = 0; UPDATE nowhere SET x = 1" } },
      { ...context, confirmedActions: new Set(["change_database"]) }
    );
    assert.equal(failed.ok, false);
    assert.match(failed.content, /^Nothing was changed in game-server\/qbcore: no such table: nowhere$/);
    assert.equal(fake.sent.at(-1), "ROLLBACK");
    assert.deepEqual(fake.db.prepare("SELECT money FROM players ORDER BY citizenid").all().map((row) => row.money), [600, 1201]);
  } finally {
    servers.useServerConnectorForTests(null);
  }
});

test("a server that cannot be reached, or refuses the sign-in, says so plainly", async () => {
  connections.removeAllConnections();
  addServer();
  for (const [code, said] of [
    ["ECONNREFUSED", /Nothing answered at localhost:3306\. Is the database server running\?/],
    ["ER_ACCESS_DENIED_ERROR", /refused the user name or password saved for game-server\. Change them in Settings > Databases\./]
  ] as const) {
    servers.useServerConnectorForTests(async () => { throw Object.assign(new Error(`Access denied for user 'fivem' (using password: ${secret})`), { code }); });
    try {
      const result = await runTool({ name: "describe_database", arguments: { database: "game-server" } }, context);
      assert.equal(result.ok, false);
      assert.match(result.content, said);
      assert.equal(result.content.includes(secret), false);
    } finally {
      servers.useServerConnectorForTests(null);
    }
  }
  // And with no fake at all, a test never reaches a real server.
  await assert.rejects(servers.testServer(connections.readConnection("game-server")!), /Tests never connect to a real database server/);
});

test("a plain look at a saved server is answered without a model; an unsaved name is the model's", async () => {
  connections.removeAllConnections();
  addServer();
  const saved = (target: string) => connections.readConnection(servers.splitServerTarget(target).name) !== null;
  assert.deepEqual(parseDatabaseLookup("what's in game-server?", saved), { tool: "describe_database", args: { database: "game-server" } });
  assert.deepEqual(parseDatabaseLookup("query game-server/logs: SELECT 1", saved), { tool: "query_database", args: { database: "game-server/logs", sql: "SELECT 1" } });
  assert.equal(parseDatabaseLookup("what's in the garage?", saved), null);
  assert.equal(parseDatabaseLookup("what's in garage?", saved), null);

  const fake = fakeServer();
  servers.useServerConnectorForTests(fake.connector);
  try {
    const reply = await runAssistantOrchestrator({ mode: "general", sessionId: "db-server-lookup", userMessage: "what's in game-server?" });
    assert.equal(reply.strategy, "database");
    assert.match(reply.assistantMessage, /^game-server\/qbcore: 1 table/);
  } finally {
    servers.useServerConnectorForTests(null);
  }
});

test("a copy of the person's data lists the servers without passwords, and erasing the copy removes them", async () => {
  connections.removeAllConnections();
  addServer();
  const subject = { key: "db-privacy", account: null };
  const exported = buildExport(subject as never, { wholeCopy: true });
  assert.equal(exported.thisCopy?.databaseServers[0]?.name, "game-server");
  assert.equal(JSON.stringify(exported).includes(secret), false);
  assert.equal(heldBy(subject as never, { wholeCopy: true }).thisCopy?.databaseServers, 1);

  const app = (await import("../src/server.js")).createApp();
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const listedOverHttp = await (await fetch(`${base}/v1/databases`)).json() as { data: { servers: Array<{ name: string; hasPassword: boolean }> } };
    assert.deepEqual(listedOverHttp.data.servers.map((entry) => [entry.name, entry.hasPassword]), [["game-server", true]]);
    assert.equal(JSON.stringify(listedOverHttp).includes(secret), false);
    const removed = await (await fetch(`${base}/v1/databases/game-server`, { method: "DELETE" })).json() as { data: { servers: unknown[] } };
    assert.deepEqual(removed.data.servers, []);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
