import type { DatabaseConnection } from "./databaseConnections.js";
import { maxCellLength, maxQueryRows, splitStatements, statementKind, type QueryResult } from "./sqliteDatabases.js";

// MySQL and MariaDB servers, for the database tools (TASKS P4-4). The person adds a server in
// Settings > Databases, with their own password; the tools then look at it, query it and - after a
// yes to the exact SQL - change it, the same as an SQLite file.
//
// A read runs inside START TRANSACTION READ ONLY, so whatever it says it cannot change a row, and
// at most maxQueryRows rows are read off the wire before the connection is let go. Every connection
// has a time limit, on the server where it allows one and on this side always. Loading a client
// file (LOAD DATA LOCAL) is switched off in the driver itself, and several statements in one call
// are refused by it as well as here.
//
// The driver is loaded only when a server is used, so a copy with no server saved never loads it.

export class ServerDatabaseError extends Error {}

export type ServerQueryResult = QueryResult & { affectedRows?: number };

/** One open connection, as the tools need it. Tests give a fake one. */
export type ServerClient = {
  run(sql: string, options: { maxRows: number; timeoutMs: number }): Promise<ServerQueryResult>;
  close(): Promise<void>;
};

export type ServerConnector = (connection: DatabaseConnection, database: string | undefined, timeoutMs: number) => Promise<ServerClient>;

export const serverTimeoutMs = 15_000;
const connectTimeoutMs = 10_000;
const maxTables = 200;
/** A database (schema) name as it may be named in a tool call: "game-server/qbcore". */
const schemaPattern = /^[A-Za-z0-9_$-]{1,64}$/;

/** "game-server/qbcore" as the saved connection's name and the database on it. */
export function splitServerTarget(target: string): { name: string; database?: string } {
  const [name, database] = target.trim().split("/", 2);
  return { name: (name ?? "").trim().toLowerCase(), ...(database?.trim() ? { database: database.trim() } : {}) };
}

export function isSchemaName(name: string): boolean {
  return schemaPattern.test(name);
}

const quoteString = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;

function cell(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return value.toString();
  if (Buffer.isBuffer(value)) return `<${value.length} bytes>`;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > maxCellLength ? `${text.slice(0, maxCellLength - 1)}…` : text;
}

/** A driver error as one sentence the person can act on. Never holds the password. */
export function explainServerError(error: unknown, connection: DatabaseConnection): string {
  const code = (error as { code?: string })?.code ?? "";
  const where = `${connection.host}:${connection.port}`;
  switch (code) {
    case "ECONNREFUSED": return `Nothing answered at ${where}. Is the database server running?`;
    case "ENOTFOUND": case "EAI_AGAIN": return `There is no server called ${connection.host}.`;
    case "ETIMEDOUT": case "PROTOCOL_SEQUENCE_TIMEOUT": return `${where} did not answer in time.`;
    case "ER_ACCESS_DENIED_ERROR": case "ER_DBACCESS_DENIED_ERROR":
      return `The server refused the user name or password saved for ${connection.name}. Change them in Settings > Databases.`;
    case "ER_BAD_DB_ERROR": return `${connection.name} has no database by that name.`;
    case "HANDSHAKE_SSL_ERROR": case "HANDSHAKE_NO_SSL_SUPPORT":
      return `${connection.name} could not set up an encrypted connection. Try with encryption off in Settings > Databases.`;
    default: {
      const message = error instanceof Error ? error.message : String(error);
      return message.split(connection.password || "\u0000").join("***");
    }
  }
}

/** The real connector: mysql2, loaded when first needed. */
export const connectWithDriver: ServerConnector = async (connection, database, timeoutMs) => {
  // Under the test runner nothing reaches a real server: a test that forgot its fake would
  // otherwise sign in to whatever MySQL runs on this PC.
  if (process.env.NODE_TEST_CONTEXT) throw Object.assign(new Error("Tests never connect to a real database server."), { code: "TEST_NO_REAL_SERVER" });
  const mysql = await import("mysql2");
  const client = mysql.createConnection({
    host: connection.host,
    port: connection.port,
    user: connection.user,
    password: connection.password,
    ...(database ?? connection.database ? { database: database ?? connection.database } : {}),
    connectTimeout: connectTimeoutMs,
    multipleStatements: false,
    supportBigNumbers: true,
    bigNumberStrings: true,
    dateStrings: true,
    // No LOAD DATA LOCAL: a statement must never be able to read a file off this PC.
    flags: ["-LOCAL_FILES"],
    ...(connection.tls ? { ssl: {} } : {})
  });
  let gone = false;
  client.on("error", () => { gone = true; });
  await new Promise<void>((resolve, reject) => client.connect((error) => (error ? reject(error) : resolve())));
  // A limit the server keeps too, so a query stopped here is not left running there. MariaDB and
  // MySQL each know one of these, in different units; the other is refused and ignored.
  for (const limit of [`SET SESSION max_statement_time = ${Math.ceil(timeoutMs / 1000)}`, `SET SESSION MAX_EXECUTION_TIME = ${timeoutMs}`]) {
    await new Promise<void>((resolve) => client.query(limit, () => resolve()));
  }

  return {
    run(sql, options) {
      return new Promise((resolve, reject) => {
        let columns: string[] = [];
        const rows: Array<Array<string | number | null>> = [];
        let truncated = false;
        let affectedRows: number | undefined;
        let settled = false;
        const finish = (error: unknown, value?: ServerQueryResult) => {
          if (settled) return;
          settled = true;
          if (error) reject(error);
          else resolve(value!);
        };
        const query = client.query({ sql, rowsAsArray: true, timeout: options.timeoutMs });
        query.on("fields", (fields: Array<{ name: string }> | undefined) => {
          columns = (fields ?? []).map((field) => field.name);
        });
        query.on("result", (row: unknown) => {
          if (!Array.isArray(row)) {
            affectedRows = Number((row as { affectedRows?: number }).affectedRows ?? 0);
            return;
          }
          if (rows.length >= options.maxRows) {
            // Enough: the rest are never read. The connection goes with them.
            truncated = true;
            gone = true;
            client.destroy();
            finish(null, { columns, rows, truncated, affectedRows });
            return;
          }
          rows.push(row.map(cell));
        });
        query.on("error", (error: unknown) => finish(error));
        query.on("end", () => finish(null, { columns, rows, truncated, ...(affectedRows !== undefined ? { affectedRows } : {}) }));
      });
    },
    async close() {
      if (gone) return;
      gone = true;
      await new Promise<void>((resolve) => client.end(() => resolve()));
    }
  };
};

let activeConnector: ServerConnector = connectWithDriver;

/** Test seam: a fake server in place of the driver, so no test ever reaches a real one. Null puts the driver back. */
export function useServerConnectorForTests(connector: ServerConnector | null): void {
  activeConnector = connector ?? connectWithDriver;
}

/** Opens a connection, does the work, and always lets it go. */
async function withClient<T>(
  connection: DatabaseConnection,
  database: string | undefined,
  connect: ServerConnector,
  work: (client: ServerClient) => Promise<T>
): Promise<T> {
  if (database !== undefined && !isSchemaName(database)) throw new ServerDatabaseError(`"${database}" is not a database name.`);
  let client: ServerClient;
  try {
    client = await connect(connection, database, serverTimeoutMs);
  } catch (error) {
    throw new ServerDatabaseError(explainServerError(error, connection));
  }
  try {
    return await work(client);
  } catch (error) {
    throw error instanceof ServerDatabaseError ? error : new ServerDatabaseError(explainServerError(error, connection));
  } finally {
    await client.close().catch(() => undefined);
  }
}

const run = (client: ServerClient, sql: string, maxRows = maxQueryRows) => client.run(sql, { maxRows, timeoutMs: serverTimeoutMs });

/** Which server it is and its version, for the Settings test button. */
export async function testServer(connection: DatabaseConnection, connect: ServerConnector = activeConnector): Promise<string> {
  return withClient(connection, undefined, connect, async (client) => {
    const answer = await run(client, "SELECT VERSION()", 1);
    const version = String(answer.rows[0]?.[0] ?? "");
    const kind = /mariadb/i.test(version) ? "MariaDB" : "MySQL";
    return `Connected to ${connection.name}: ${kind} ${version.replace(/-MariaDB.*$/i, "")}.`;
  });
}

/**
 * A server described: with a database chosen, its tables and views with their columns and about how
 * many rows (the server's own estimate, so it is quick on any size); with none, the databases on it.
 */
export async function describeServer(
  connection: DatabaseConnection,
  database: string | undefined,
  connect: ServerConnector = activeConnector,
  /** The databases on the server, even when one is saved as the default. */
  options: { listDatabases?: boolean } = {}
): Promise<string> {
  const schema = options.listDatabases ? undefined : database ?? connection.database;
  const label = schema ? `${connection.name}/${schema}` : connection.name;
  return withClient(connection, schema, connect, async (client) => {
    if (!schema) {
      const listed = await run(client, "SHOW DATABASES", 500);
      const names = listed.rows.map((row) => String(row[0])).filter((name) => !["information_schema", "performance_schema", "mysql", "sys"].includes(name));
      if (names.length === 0) return `${label} has no databases of its own (only the server's system ones).`;
      return `${label} holds ${names.length} database${names.length === 1 ? "" : "s"}: ${names.join(", ")}.\n`
        + `Name one as ${connection.name}/<database> to see its tables.`;
    }
    const tables = await run(client,
      `SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS FROM information_schema.TABLES WHERE TABLE_SCHEMA = ${quoteString(schema)} ORDER BY TABLE_NAME`, maxTables + 1);
    if (tables.rows.length === 0) return `${label} has no tables.`;
    const columns = await run(client,
      `SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, COLUMN_KEY FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ${quoteString(schema)} ORDER BY TABLE_NAME, ORDINAL_POSITION`, 5000);
    const byTable = new Map<string, string[]>();
    for (const [table, column, type, key] of columns.rows) {
      const list = byTable.get(String(table)) ?? [];
      list.push(`${String(column)} ${String(type)}${key === "PRI" ? " (key)" : ""}`);
      byTable.set(String(table), list);
    }
    const shown = tables.rows.slice(0, maxTables);
    const lines = shown.map(([table, type, rows]) => {
      const size = /view/i.test(String(type)) ? "view" : rows === null ? "rows not counted" : `about ${Number(rows)} row${Number(rows) === 1 ? "" : "s"}`;
      return `- ${String(table)} (${size}): ${(byTable.get(String(table)) ?? []).join(", ")}`;
    });
    const more = tables.rows.length > maxTables ? `\n...and more tables.` : "";
    return `${label}: ${shown.length} table${shown.length === 1 ? "" : "s"}\n${lines.join("\n")}${more}`;
  });
}

const readingKinds = new Set(["SELECT", "WITH", "SHOW", "DESCRIBE", "DESC", "EXPLAIN", "VALUES", "TABLE"]);
/** Writes a file on the server, or holds rows locked for as long as the transaction lasts. */
const notAReadPattern = /\binto\s+(?:outfile|dumpfile)\b|\bfor\s+update\b|\block\s+in\s+share\s+mode\b|\bfor\s+share\b/i;

/** One reading statement, inside a read-only transaction. */
export async function queryServer(connection: DatabaseConnection, database: string | undefined, sql: string, connect: ServerConnector = activeConnector): Promise<ServerQueryResult> {
  const statements = splitStatements(sql);
  if (statements.length === 0) throw new ServerDatabaseError("There is no query to run.");
  if (statements.length > 1) throw new ServerDatabaseError("Run one query at a time.");
  const kind = statementKind(statements[0]);
  if (!readingKinds.has(kind) || notAReadPattern.test(statements[0])) {
    throw new ServerDatabaseError(`${kind || "That"} changes the database or the server; it goes through change_database, which asks first.`);
  }
  return withClient(connection, database, connect, async (client) => {
    await run(client, "START TRANSACTION READ ONLY");
    const result = await run(client, statements[0]);
    await run(client, "ROLLBACK").catch(() => undefined);
    return result;
  });
}

/**
 * Kinds a change on a server may not hold: anything that ends the app's transaction, reaches past
 * this database, reads or writes files, or changes who may sign in. Those are the server's own
 * administration, done in its own tools.
 */
const refusedOnServer = new Set([
  "BEGIN", "START", "COMMIT", "ROLLBACK", "SAVEPOINT", "RELEASE", "LOCK", "UNLOCK", "USE", "SET", "LOAD", "GRANT", "REVOKE",
  "FLUSH", "SHUTDOWN", "KILL", "INSTALL", "UNINSTALL", "CALL", "HANDLER", "XA", "PURGE", "RESET", "CHANGE", "SOURCE"
]);
/** Statements MySQL commits on its own: they cannot be rolled back. */
const committingKinds = new Set(["CREATE", "ALTER", "DROP", "RENAME", "TRUNCATE"]);

/** Why these statements cannot be run as a change on a server, or null when they can. */
export function serverChangeRefusal(sql: string): string | null {
  const statements = splitStatements(sql);
  if (statements.length === 0) return "There is nothing to run.";
  for (const statement of statements) {
    const kind = statementKind(statement);
    if (refusedOnServer.has(kind)) return `${kind} cannot be part of a change here: every change runs in one transaction of its own, on this one database.`;
    if (/^(?:create|alter|drop|rename)\s+(?:user|role)\b/i.test(statement.trim())) return "Who may sign in to the server is changed in the server's own tools, not here.";
    if (/\binto\s+(?:outfile|dumpfile)\b/i.test(statement)) return "A change cannot write files on the server.";
    if (readingKinds.has(kind)) return "That only reads; query_database runs it without asking.";
  }
  return null;
}

/** Whether a change holds a statement MySQL commits on its own (CREATE, ALTER, DROP...). */
export function commitsOnItsOwn(sql: string): boolean {
  return splitStatements(sql).some((statement) => committingKinds.has(statementKind(statement)));
}

/** Statements that change a server's database, in one transaction: all of them happen, or none. */
export async function changeServer(connection: DatabaseConnection, database: string | undefined, sql: string, connect: ServerConnector = activeConnector): Promise<{ changes: number }> {
  const refusal = serverChangeRefusal(sql);
  if (refusal) throw new ServerDatabaseError(refusal);
  const statements = splitStatements(sql);
  return withClient(connection, database, connect, async (client) => {
    await run(client, "START TRANSACTION");
    let changes = 0;
    try {
      for (const statement of statements) changes += (await run(client, statement)).affectedRows ?? 0;
      await run(client, "COMMIT");
    } catch (error) {
      await run(client, "ROLLBACK").catch(() => undefined);
      throw error;
    }
    return { changes };
  });
}
