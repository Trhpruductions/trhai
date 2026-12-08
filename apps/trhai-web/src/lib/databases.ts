// The database servers the assistant may reach, as the Settings screen sees them. See the API's
// databaseConnections.ts: the password goes to the local service, which keeps it encrypted, and is
// never sent back - the screen only learns that one is saved.

export type DatabaseServerView = {
  name: string;
  host: string;
  port: number;
  user: string;
  database?: string;
  tls: boolean;
  savedAt: string;
  hasPassword: boolean;
};

export type DatabaseServerForm = {
  name: string;
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
  tls: boolean;
};

export const emptyServerForm: DatabaseServerForm = { name: "", host: "localhost", port: "3306", user: "", password: "", database: "", tls: false };

/** The form filled in from a saved server, for changing it. The password is never there to fill in. */
export function formFor(server: DatabaseServerView): DatabaseServerForm {
  return { name: server.name, host: server.host, port: String(server.port), user: server.user, password: "", database: server.database ?? "", tls: server.tls };
}

/** What the form sends: a password only when one was typed, so an empty box keeps the saved one. */
export function serverBody(form: DatabaseServerForm): Record<string, unknown> {
  return {
    host: form.host.trim(),
    port: form.port.trim(),
    user: form.user.trim(),
    database: form.database.trim(),
    tls: form.tls,
    ...(form.password ? { password: form.password } : {})
  };
}

/** A saved name as the API keeps it: lower case, so "Game-Server" and "game-server" are one. */
export function serverName(name: string): string {
  return name.trim().toLowerCase();
}

/** One line for a saved server: who signs in where, and which database is used by default. */
export function describeServer(server: DatabaseServerView): string {
  return `${server.user}@${server.host}:${server.port}${server.database ? `, database ${server.database}` : ""}${server.tls ? ", encrypted" : ""}`;
}

/** How the assistant names it in chat: "game-server", or "game-server/qbcore" for one database on it. */
export function chatName(server: DatabaseServerView): string {
  return server.database ? `${server.name}/${server.database}` : server.name;
}
