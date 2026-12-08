import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { dataFile } from "./dataDirectory.js";
import { assertProtectedJsonWritable, readProtectedJsonFile, writeProtectedJsonFile } from "./protectedJson.js";

// The database servers the person has added in Settings > Databases: MySQL or MariaDB, each under a
// short name the assistant and the person both use ("shop", "game-server").
//
// The password is the person's own, typed by them into the form. It is kept in the protected store
// (encrypted with this machine's key, like the email account's) and is never returned by the API:
// the screen and the model are only told that one is saved. Nothing here reads a password from
// anywhere else - not a server's config file, not an environment variable.

export type DatabaseConnection = {
  name: string;
  host: string;
  port: number;
  user: string;
  password: string;
  /** The database used when a query names none. Optional: a server can be looked at as a whole. */
  database?: string;
  /** Encrypt the connection (TLS). Off by default: most servers this is for are on the same PC or network. */
  tls: boolean;
  savedAt: string;
};

/** What the screen and the model may see: everything but the password. */
export type DatabaseConnectionView = Omit<DatabaseConnection, "password"> & { hasPassword: boolean };

const filePath = () => process.env.ASSIST_DATABASE_CONNECTIONS_FILE ?? dataFile("database-connections.json");
const persistenceEnabled = () => process.env.ASSIST_DATABASE_CONNECTIONS_PERSIST !== "off";

/** Most connections kept: a person's own servers, not a directory. */
export const maxConnections = 20;
const namePattern = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const hostPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*|\[[0-9a-f:.]+\]|[0-9a-f:.]+)$/i;
const identifierPattern = /^[A-Za-z0-9_$-]{1,64}$/;

let connections: DatabaseConnection[] = [];
let loaded = false;

function isConnection(value: unknown): value is DatabaseConnection {
  const candidate = value as Partial<DatabaseConnection> | null;
  return Boolean(candidate) && typeof candidate?.name === "string" && namePattern.test(candidate.name)
    && typeof candidate.host === "string" && typeof candidate.port === "number" && typeof candidate.user === "string"
    && typeof candidate.password === "string" && typeof candidate.tls === "boolean";
}

function load(): void {
  if (loaded) return;
  loaded = true;
  if (!persistenceEnabled() || !existsSync(filePath())) return;
  try {
    const stored = readProtectedJsonFile(filePath()) as { connections?: unknown };
    connections = Array.isArray(stored.connections) ? stored.connections.filter(isConnection) : [];
  } catch {
    // An unreadable file must never take the API down; the list reads as empty.
    connections = [];
  }
}

function save(): void {
  if (!persistenceEnabled()) return;
  const file = filePath();
  const temp = `${file}.tmp`;
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    if (connections.length === 0) {
      rmSync(file, { force: true });
      return;
    }
    assertProtectedJsonWritable(file);
    writeProtectedJsonFile(temp, { version: 1, connections });
    renameSync(temp, file);
  } catch (error) {
    console.error(`database connections could not be saved: ${error instanceof Error ? error.message : String(error)}`);
    try { rmSync(temp, { force: true }); } catch { /* nothing more to do */ }
  }
}

function view(connection: DatabaseConnection): DatabaseConnectionView {
  const { password, ...rest } = connection;
  return { ...rest, hasPassword: password.length > 0 };
}

export function listConnections(): DatabaseConnectionView[] {
  load();
  return connections.map(view);
}

/** One saved connection, password included. For connecting only - never for a reply. */
export function readConnection(name: string): DatabaseConnection | null {
  load();
  const wanted = name.trim().toLowerCase();
  const found = connections.find((connection) => connection.name === wanted);
  return found ? { ...found } : null;
}

/**
 * Adds or changes a connection from what the form sent. The password may be left out when changing
 * one that exists, which keeps the saved one - so renaming the default database does not mean typing
 * the password again.
 */
export function saveConnection(input: unknown, now = new Date()): { ok: true; connection: DatabaseConnectionView } | { ok: false; message: string } {
  load();
  const body = (input ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string).trim() : "");

  const name = text("name").toLowerCase();
  if (!namePattern.test(name)) {
    return { ok: false, message: "Give it a short name: letters, numbers, - or _, up to 40 characters (for example game-server)." };
  }
  const host = text("host").toLowerCase();
  if (!host) return { ok: false, message: "Enter the server's address (for example localhost or 192.168.1.20)." };
  if (!hostPattern.test(host)) return { ok: false, message: `"${host}" is not a server address.` };
  const port = body.port === undefined || body.port === null || body.port === "" ? 3306 : Number(body.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, message: "The port must be a number from 1 to 65535." };
  const user = text("user");
  if (!user || user.length > 80) return { ok: false, message: "Enter the user name to sign in with." };
  const database = text("database");
  if (database && !identifierPattern.test(database)) return { ok: false, message: `"${database}" is not a database name.` };

  const existing = connections.find((connection) => connection.name === name);
  const typed = typeof body.password === "string" ? body.password : undefined;
  if (typed !== undefined && typed.length > 512) return { ok: false, message: "That password is too long." };
  const password = typed !== undefined && typed !== "" ? typed : existing?.password ?? "";
  if (!existing && connections.length >= maxConnections) return { ok: false, message: `There are already ${maxConnections} servers saved. Remove one first.` };

  const connection: DatabaseConnection = {
    name, host, port, user, password,
    ...(database ? { database } : {}),
    tls: body.tls === true,
    savedAt: now.toISOString()
  };
  connections = existing
    ? connections.map((other) => (other.name === name ? connection : other))
    : [...connections, connection];
  save();
  return { ok: true, connection: view(connection) };
}

export function removeConnection(name: string): boolean {
  load();
  const wanted = name.trim().toLowerCase();
  const before = connections.length;
  connections = connections.filter((connection) => connection.name !== wanted);
  if (connections.length === before) return false;
  save();
  return true;
}

/** Whether a request names a saved server ("how many players are in game-server?"), so the database tools are offered. */
export function mentionsSavedServer(message: string): boolean {
  load();
  const text = (message ?? "").toLowerCase();
  // A name is only letters, digits, - and _ (namePattern), none of them special outside a class.
  return connections.some((connection) => new RegExp(`(?:^|[^a-z0-9_-])${connection.name}(?:$|[^a-z0-9_-])`).test(text));
}

/** Every connection gone, for erasing a whole copy of the app's data. */
export function removeAllConnections(): number {
  load();
  const count = connections.length;
  connections = [];
  save();
  if (persistenceEnabled()) rmSync(filePath(), { force: true });
  return count;
}

/** Test seam: forget what was loaded, so the next read comes from disk again. */
export function resetConnectionsForTests(): void {
  connections = [];
  loaded = false;
}
