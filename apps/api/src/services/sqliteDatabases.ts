import { spawn } from "node:child_process";
import { closeSync, openSync, readSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// SQLite databases, for the database tools (TASKS P4-4): find them, read what is in them, query
// them, and - only after the person's yes - change them.
//
// Node's SQLite is synchronous: a query runs to its end on the thread that asked. Run in the API,
// one slow query over a big table would hold every request the way the git commands in
// buildInfo.ts did (#229). So each piece of work runs in a small child process of its own, at
// below-normal priority, and one that runs past its time is ended - the API never waits on it.
// A read opens the file read-only, so nothing a query says can change it; extensions can never
// be loaded.

export type DatabaseFile = { path: string; bytes: number; modifiedAt: string };

export type ColumnInfo = { name: string; type: string; notNull: boolean; primaryKey: boolean };
export type TableInfo = { name: string; kind: "table" | "view"; columns: ColumnInfo[]; rows: number | null };
export type DatabaseDescription = { tables: TableInfo[]; countsSkipped: boolean };

export type QueryResult = { columns: string[]; rows: Array<Array<string | number | null>>; truncated: boolean };
export type ChangeResult = { changes: number; lastInsertRowid: number | null };

export class DatabaseWorkError extends Error {}

/** The most rows a query hands back; the model and the person both read every one. */
export const maxQueryRows = 200;
/** A cell's text past this is cut, so one huge value cannot fill the answer. */
export const maxCellLength = 500;
/** How long one piece of work may take before it is ended. */
export const databaseTimeoutMs = 15_000;
const maxTables = 200;
const maxFound = 100;
const sqliteHeader = "SQLite format 3\0";
const databaseExtensions = new Set([".db", ".sqlite", ".sqlite3", ".db3"]);
const skippedFolders = new Set(["node_modules", ".git", ".next", "dist", "build", "out", ".cache", "__pycache__"]);

/** Whether a file is an SQLite database, from its own first sixteen bytes, not its name. */
export function isSqliteFile(file: string): boolean {
  let handle: number | null = null;
  try {
    handle = openSync(file, "r");
    const buffer = Buffer.alloc(16);
    return readSync(handle, buffer, 0, 16, 0) === 16 && buffer.toString("latin1") === sqliteHeader;
  } catch {
    return false;
  } finally {
    if (handle !== null) closeSync(handle);
  }
}

/**
 * The SQLite databases under a folder, newest first: by name first (.db, .sqlite...), then checked
 * by header. Read with the promise API, so a big folder never holds the requests behind it.
 */
export async function findDatabases(root: string, options: { maxDepth?: number } = {}): Promise<DatabaseFile[]> {
  const found: DatabaseFile[] = [];
  const maxDepth = options.maxDepth ?? 6;
  const walk = async (folder: string, depth: number): Promise<void> => {
    if (found.length >= maxFound || depth > maxDepth) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= maxFound) return;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!skippedFolders.has(entry.name) && !entry.name.startsWith(".")) await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || !databaseExtensions.has(path.extname(entry.name).toLowerCase()) || !isSqliteFile(full)) continue;
      try {
        const info = await stat(full);
        found.push({ path: full, bytes: info.size, modifiedAt: info.mtime.toISOString() });
      } catch {
        continue;
      }
    }
  };
  await walk(root, 0);
  return found.sort((left, right) => right.modifiedAt.localeCompare(left.modifiedAt));
}

/**
 * SQL text as its statements, each without its closing semicolon. Quotes ('..', "..", `..`, [..])
 * and comments (-- and /* *\/) are kept whole, so a semicolon inside them does not end anything.
 * Needed because SQLite's prepare quietly runs only the first statement of several.
 */
export function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let index = 0;
  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];
    if (char === "-" && next === "-") {
      const end = sql.indexOf("\n", index);
      const stop = end === -1 ? sql.length : end;
      current += sql.slice(index, stop);
      index = stop;
      continue;
    }
    if (char === "/" && next === "*") {
      const end = sql.indexOf("*/", index + 2);
      const stop = end === -1 ? sql.length : end + 2;
      current += sql.slice(index, stop);
      index = stop;
      continue;
    }
    if (char === "'" || char === "\"" || char === "`" || char === "[") {
      const close = char === "[" ? "]" : char;
      let stop = index + 1;
      while (stop < sql.length) {
        if (sql[stop] === close) {
          // A doubled quote inside a quoted string is the quote itself.
          if (close !== "]" && sql[stop + 1] === close) {
            stop += 2;
            continue;
          }
          break;
        }
        stop += 1;
      }
      current += sql.slice(index, stop + 1);
      index = stop + 1;
      continue;
    }
    if (char === ";") {
      if (hasCode(current)) statements.push(current.trim());
      current = "";
      index += 1;
      continue;
    }
    current += char;
    index += 1;
  }
  if (hasCode(current)) statements.push(current.trim());
  return statements;
}

/** Whether text holds anything but blanks and comments. */
function hasCode(text: string): boolean {
  return text.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "").trim().length > 0;
}

/** The statement's first word, upper case: SELECT, INSERT, CREATE... For the confirmation and the read/write check. */
export function statementKind(statement: string): string {
  const code = statement.replace(/--[^\n]*/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ").trim();
  return (/^[A-Za-z]+/.exec(code)?.[0] ?? "").toUpperCase();
}

/** Whether a file name is one a new SQLite database may be given. */
export function isDatabaseName(file: string): boolean {
  return databaseExtensions.has(path.extname(file).toLowerCase());
}

// --- when to offer them -------------------------------------------------------

/**
 * Whether a request is about a database at all. The four tools are offered only then, as the git
 * tools are: more tools in front of a small model is more wrong choices it can make.
 */
export function asksAboutDatabases(message: string): boolean {
  const text = message ?? "";
  return /\b(?:databases?|sqlite3?|sql|db|dbs|schema)\b/i.test(text)
    || /\w\.(?:db|sqlite3?|db3)\b/i.test(text)
    || /\btables?\b[\s\S]*\b(?:rows?|columns?|records?)\b/i.test(text)
    || /\b(?:rows?|columns?|records?)\b[\s\S]*\btables?\b/i.test(text);
}

/** "add a row to the orders table in shop.db", "delete the test users from the database": a change is the thing asked for. */
export function asksToChangeADatabase(message: string): boolean {
  const text = (message ?? "").trim();
  if (!asksAboutDatabases(text)) return false;
  return /^(?:(?:please|ok(?:ay)?|now|and|then)[\s,]+)*(?:(?:can|could|would|will) you\s+)?(?:please\s+)?(?:insert|add|update|delete|remove|drop|alter|rename|change|set|create|fix|clear|empty|put)\b/i.test(text);
}

// --- plain lookups, answered without a model -----------------------------------

export type DatabaseLookup =
  | { tool: "list_databases"; args: Record<string, never> }
  | { tool: "describe_database"; args: { database: string } }
  | { tool: "query_database"; args: { database: string; sql: string } };

// A database file ("shop.db"), or a name that may be a saved server ("game-server", "game-server/qbcore");
// a name counts only when the caller says it is saved (parseDatabaseLookup's isSavedServer).
const databaseFileName = String.raw`["']?([^\s"']+\.(?:db|sqlite3?|db3)|[a-z0-9][a-z0-9_-]{0,39}(?:/[A-Za-z0-9_$-]{1,64})?)["']?`;
const listingAsk = /^(?:(?:please|ok(?:ay)?)[\s,]+)?(?:(?:can|could|would) you\s+)?(?:list|find|show(?:\s+me)?|what are)\s+(?:all\s+)?(?:my\s+|the\s+)?(?:sqlite\s+)?databases(?:\s+(?:are\s+)?(?:there|here|in\s+(?:my|the)\s+workspace))?[\s?.!]*$/i;
const listingQuestion = /^(?:what|which)\s+(?:sqlite\s+)?databases\s+(?:are\s+there|do\s+(?:i|we)\s+have|are\s+in\s+(?:my|the)\s+workspace)[\s?.!]*$/i;
const describingAsk = new RegExp(String.raw`^(?:(?:please|ok(?:ay)?)[\s,]+)?(?:(?:can|could|would) you\s+)?(?:describe|(?:show|list)(?:\s+me)?(?:\s+the)?\s+(?:tables|schema)\s+(?:in|of)|what(?:'s| is)\s+in|what\s+tables\s+(?:are|does)\s+(?:in\s+)?)\s*` + databaseFileName + String.raw`(?:\s+have)?[\s?.!]*$`, "i");
const queryingAsk = new RegExp(String.raw`^(?:query|run\s+(?:this\s+)?(?:query\s+)?(?:on|in|against))\s+` + databaseFileName + String.raw`\s*[:,]?\s*((?:select|with|pragma|explain)\b[\s\S]+)$`, "i");

/**
 * A message that is nothing but a look at databases: "list databases", "what's in shop.db",
 * "show the tables in data/app.sqlite", "query shop.db: select * from customers". Anything worded
 * beyond the lookup is the model's.
 */
export function parseDatabaseLookup(message: string, isSavedServer: (name: string) => boolean = () => false): DatabaseLookup | null {
  const text = (message ?? "").trim();
  if (listingAsk.test(text) || listingQuestion.test(text)) return { tool: "list_databases", args: {} };
  // "what's in the garage" is not a database: a bare name is one only when it is a saved server.
  const known = (target: string) => /\.(?:db|sqlite3?|db3)$/i.test(target) || isSavedServer(target);
  const querying = queryingAsk.exec(text);
  if (querying && known(querying[1])) return { tool: "query_database", args: { database: querying[1], sql: querying[2].trim() } };
  const describing = describingAsk.exec(text);
  if (describing && known(describing[1])) return { tool: "describe_database", args: { database: describing[1] } };
  return null;
}

/** Kinds of statement that only read. Anything else is a change, and goes through change_database. */
const readingKinds = new Set(["SELECT", "WITH", "EXPLAIN", "VALUES", "PRAGMA"]);

export function isReadingStatement(statement: string): boolean {
  return readingKinds.has(statementKind(statement));
}

// The child's whole program: read one request from stdin, answer on stdout. `-e`, so it needs no
// file of its own beside a bundled API.
const childProgram = String.raw`
const { DatabaseSync } = require("node:sqlite");
let input = "";
process.stdin.on("data", (chunk) => { input += chunk; });
process.stdin.on("end", () => {
  let answer;
  try { answer = { ok: true, value: work(JSON.parse(input)) }; }
  catch (error) { answer = { ok: false, error: String((error && error.message) || error) }; }
  process.stdout.write(JSON.stringify(answer));
});
const quote = (name) => '"' + String(name).replace(/"/g, '""') + '"';
function cell(value, max) {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
  if (value instanceof Uint8Array) return "<" + value.length + " bytes>";
  if (typeof value === "string") return value.length > max ? value.slice(0, max - 1) + "…" : value;
  return value;
}
function work(request) {
  const db = new DatabaseSync(request.file, { readOnly: request.mode !== "change", timeout: 3000, allowExtension: false });
  try {
    if (request.mode === "describe") {
      const listed = db.prepare("SELECT name, type FROM sqlite_schema WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
      const tables = listed.slice(0, request.maxTables).map((entry) => {
        const columns = db.prepare("PRAGMA table_info(" + quote(entry.name) + ")").all().map((column) => ({
          name: column.name, type: column.type || "", notNull: Boolean(column.notnull), primaryKey: Number(column.pk) > 0
        }));
        let rows = null;
        if (request.counts && entry.type === "table") rows = Number(db.prepare("SELECT count(*) AS n FROM " + quote(entry.name)).get().n);
        return { name: entry.name, kind: entry.type, columns, rows };
      });
      return { tables, countsSkipped: !request.counts, more: Math.max(0, listed.length - request.maxTables) };
    }
    if (request.mode === "query") {
      const statement = db.prepare(request.sql);
      const columns = statement.columns().map((column) => column.name);
      const rows = [];
      let truncated = false;
      for (const row of statement.iterate()) {
        if (rows.length >= request.maxRows) { truncated = true; break; }
        rows.push(columns.map((name) => cell(row[name], request.maxCell)));
      }
      return { columns, rows, truncated };
    }
    if (request.mode === "change") {
      let changes = 0;
      let lastInsertRowid = null;
      // The copy first, made by SQLite itself so it is whole even while another program has the
      // database open. No copy, no change.
      if (request.backup) db.exec("VACUUM INTO '" + String(request.backup).replace(/'/g, "''") + "'");
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const sql of request.statements) {
          const result = db.prepare(sql).run();
          changes += Number(result.changes);
          if (Number(result.lastInsertRowid) > 0) lastInsertRowid = Number(result.lastInsertRowid);
        }
        db.exec("COMMIT");
      } catch (error) {
        try { db.exec("ROLLBACK"); } catch {}
        throw error;
      }
      return { changes, lastInsertRowid };
    }
    throw new Error("unknown request");
  } finally {
    db.close();
  }
}
`;

type ChildRequest =
  | { mode: "describe"; file: string; counts: boolean; maxTables: number }
  | { mode: "query"; file: string; sql: string; maxRows: number; maxCell: number }
  | { mode: "change"; file: string; statements: string[]; backup?: string };

export type DatabaseRunner = (request: ChildRequest, timeoutMs: number) => Promise<unknown>;

/** Runs one request in a child process of its own, ended if it runs past its time. */
export const runInChild: DatabaseRunner = (request, timeoutMs) => new Promise((resolve, reject) => {
  // The packaged app's API runs inside Electron acting as Node; its children must too.
  const child = spawn(process.execPath, ["-e", childProgram], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_NO_WARNINGS: "1" },
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"]
  });
  try {
    if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // Still runs, at normal priority.
  }
  let output = "";
  let settled = false;
  const finish = (error: Error | null, value?: unknown) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (error) reject(error);
    else resolve(value);
  };
  const timer = setTimeout(() => {
    child.kill();
    finish(new DatabaseWorkError(`It took longer than ${Math.round(timeoutMs / 1000)} seconds and was stopped. Nothing was changed.`));
  }, timeoutMs);
  child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
  child.on("error", (error) => finish(new DatabaseWorkError(`The database could not be opened: ${error.message}`)));
  child.on("close", () => {
    try {
      const answer = JSON.parse(output) as { ok: boolean; value?: unknown; error?: string };
      if (answer.ok) finish(null, answer.value);
      else finish(new DatabaseWorkError(answer.error ?? "The database said no."));
    } catch {
      finish(new DatabaseWorkError("The database gave no answer."));
    }
  });
  child.stdin.end(JSON.stringify(request));
});

/** The tables and views of a database, with their columns and, where it is quick enough, how many rows. */
export async function describeDatabase(file: string, run: DatabaseRunner = runInChild): Promise<DatabaseDescription & { more: number }> {
  try {
    return await run({ mode: "describe", file, counts: true, maxTables }, databaseTimeoutMs) as DatabaseDescription & { more: number };
  } catch (error) {
    // Counting rows reads every row; on a very big database that alone can run out the time.
    if (!(error instanceof DatabaseWorkError) || !/longer than/.test(error.message)) throw error;
    return await run({ mode: "describe", file, counts: false, maxTables }, databaseTimeoutMs) as DatabaseDescription & { more: number };
  }
}

/** One reading statement, on the database opened read-only. */
export async function queryDatabase(file: string, sql: string, run: DatabaseRunner = runInChild): Promise<QueryResult> {
  const statements = splitStatements(sql);
  if (statements.length === 0) throw new DatabaseWorkError("There is no query to run.");
  if (statements.length > 1) throw new DatabaseWorkError("Run one query at a time.");
  if (!isReadingStatement(statements[0])) {
    throw new DatabaseWorkError(`${statementKind(statements[0]) || "That"} changes the database; it goes through change_database, which asks first.`);
  }
  return await run({ mode: "query", file, sql: statements[0], maxRows: maxQueryRows, maxCell: maxCellLength }, databaseTimeoutMs) as QueryResult;
}

/**
 * Kinds a change may not hold. The transaction is the app's: a statement that ends it would leave
 * the rest outside it. ATTACH would reach a second file nobody approved, and VACUUM cannot run
 * inside a transaction.
 */
const refusedInChange = new Set(["BEGIN", "COMMIT", "END", "ROLLBACK", "SAVEPOINT", "RELEASE", "ATTACH", "DETACH", "VACUUM"]);

/** Why these statements cannot be run as a change, or null when they can. */
export function changeRefusal(sql: string): string | null {
  const statements = splitStatements(sql);
  if (statements.length === 0) return "There is nothing to run.";
  for (const statement of statements) {
    const kind = statementKind(statement);
    if (refusedInChange.has(kind)) {
      return `${kind} cannot be part of a change: every change runs in one transaction of its own, on this one database.`;
    }
    if (kind === "SELECT" || kind === "EXPLAIN") return "That only reads; query_database runs it without asking.";
  }
  return null;
}

/**
 * Statements that change a database, all in one transaction: all of them happen, or none. With
 * `backup`, SQLite first copies the whole database there.
 */
export async function changeDatabase(file: string, sql: string, options: { backup?: string } = {}, run: DatabaseRunner = runInChild): Promise<ChangeResult> {
  const refusal = changeRefusal(sql);
  if (refusal) throw new DatabaseWorkError(refusal);
  return await run({ mode: "change", file, statements: splitStatements(sql), backup: options.backup }, databaseTimeoutMs) as ChangeResult;
}

/** A query's answer as text for the model and the chat: a table, at most maxQueryRows rows. */
export function formatQueryResult(result: QueryResult): string {
  if (result.columns.length === 0) return "The query ran and returns no columns.";
  if (result.rows.length === 0) return `No rows. Columns: ${result.columns.join(", ")}.`;
  const show = (value: string | number | null) => (value === null ? "NULL" : String(value).replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|"));
  const lines = [
    `| ${result.columns.map(show).join(" | ")} |`,
    `| ${result.columns.map(() => "---").join(" | ")} |`,
    ...result.rows.map((row) => `| ${row.map(show).join(" | ")} |`)
  ];
  const count = `${result.rows.length} row${result.rows.length === 1 ? "" : "s"}${result.truncated ? ` shown; there are more (only the first ${maxQueryRows} are given - narrow the query or count with COUNT(*))` : ""}.`;
  // A blank line between: in Markdown a line straight under a table can be read as one more row.
  return `${lines.join("\n")}\n\n${count}`;
}

/** A description as text: each table, its columns, how many rows. */
export function formatDescription(name: string, description: DatabaseDescription & { more: number }): string {
  if (description.tables.length === 0) return `${name} has no tables.`;
  const lines = description.tables.map((table) => {
    const rows = table.kind === "view" ? "view" : table.rows === null ? "rows not counted" : `${table.rows} row${table.rows === 1 ? "" : "s"}`;
    const columns = table.columns.map((column) => `${column.name}${column.type ? ` ${column.type}` : ""}${column.primaryKey ? " (key)" : ""}`).join(", ");
    return `- ${table.name} (${rows}): ${columns}`;
  });
  const more = description.more > 0 ? `\n...and ${description.more} more table${description.more === 1 ? "" : "s"}.` : "";
  const skipped = description.countsSkipped ? "\nRows were not counted: counting took too long on a database this size." : "";
  return `${name}: ${description.tables.length} table${description.tables.length === 1 ? "" : "s"}\n${lines.join("\n")}${more}${skipped}`;
}
