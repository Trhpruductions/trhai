"use client";

import { useEffect, useState, type FormEvent } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../lib/api";
import {
  chatName, describeServer, emptyServerForm, formFor, serverBody, serverName, type DatabaseServerForm, type DatabaseServerView
} from "../lib/databases";
import "./personality.css";
import { Waiting } from "../os/ui/Waiting";

// Database servers, in settings: the MySQL and MariaDB servers the assistant may look at and, after
// a yes to the exact SQL, change. SQLite files need nothing here - the assistant finds them.
//
// The password is typed here by the person and goes to the local service, which keeps it encrypted
// and never sends it back: the form only learns that one is saved.

export function DatabasesPanel() {
  const [servers, setServers] = useState<DatabaseServerView[] | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [editing, setEditing] = useState<{ existing: boolean; form: DatabaseServerForm } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiGet<{ servers: DatabaseServerView[] }>("/v1/databases").then((result) => {
      if (cancelled) return;
      if (result.ok) setServers(result.data.servers);
      else setUnreachable(true);
    });
    return () => { cancelled = true; };
  }, []);

  const change = (patch: Partial<DatabaseServerForm>) => setEditing((prior) => (prior ? { ...prior, form: { ...prior.form, ...patch } } : prior));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    setNote(null);
    const name = serverName(editing.form.name);
    const result = await apiPut<{ server: DatabaseServerView; servers: DatabaseServerView[] }>(`/v1/databases/${encodeURIComponent(name)}`, serverBody(editing.form));
    setBusy(false);
    if (!result.ok) {
      setNote({ tone: "bad", text: result.reason });
      return;
    }
    setServers(result.data.servers);
    setEditing(null);
    setNote({ tone: "ok", text: `Saved ${result.data.server.name}. Test it to check the details work.` });
  };

  const test = async (server: DatabaseServerView) => {
    setBusy(true);
    setNote(null);
    const result = await apiPost<{ ok: boolean; message: string }>(`/v1/databases/${encodeURIComponent(server.name)}/test`, {});
    setBusy(false);
    setNote(result.ok ? { tone: result.data.ok ? "ok" : "bad", text: result.data.message } : { tone: "bad", text: result.reason });
  };

  const remove = async (server: DatabaseServerView) => {
    setBusy(true);
    const result = await apiDelete(`/v1/databases/${encodeURIComponent(server.name)}`);
    setBusy(false);
    if (!result.ok) {
      setNote({ tone: "bad", text: result.reason });
      return;
    }
    setServers((prior) => (prior ?? []).filter((other) => other.name !== server.name));
    setNote({ tone: "ok", text: `Removed ${server.name}, with its password. The server and its databases were not touched.` });
  };

  return (
    <section className="hud-panel persona-pick account-panel messaging-panel">
      <span className="hud-label">Databases</span>

      {unreachable ? (
        <p className="persona-summary">The local service did not answer, so this could not be checked.</p>
      ) : !servers ? (
        <Waiting className="persona-summary">Checking…</Waiting>
      ) : (
        <>
          <p className="persona-summary">
            SQLite files in your workspace need nothing here: ask about them in chat. Add a MySQL or MariaDB server and the
            assistant can look at its tables and answer questions from them.
          </p>

          {servers.length > 0 && !editing ? (
            <ul className="database-servers">
              {servers.map((server) => (
                <li key={server.name}>
                  <div className="messaging-row">
                    <span className={`messaging-dot ${server.hasPassword ? "ok" : "off"}`} aria-hidden="true" />
                    <p className="persona-summary">
                      <strong>{server.name}</strong>: {describeServer(server)}{server.hasPassword ? "" : ", no password saved"}.
                      {" "}In chat: &ldquo;what&rsquo;s in {chatName(server)}?&rdquo;
                    </p>
                  </div>
                  <div className="account-actions">
                    <button type="button" className="account-button primary" disabled={busy} onClick={() => void test(server)}>
                      {busy ? "Working…" : "Test"}
                    </button>
                    <button type="button" className="account-button" disabled={busy}
                      onClick={() => { setNote(null); setEditing({ existing: true, form: formFor(server) }); }}>
                      Change
                    </button>
                    <button type="button" className="account-button danger" disabled={busy} onClick={() => void remove(server)}>Remove</button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          {editing ? (
            <form className="account-form" onSubmit={(event) => void save(event)}>
              <label className="account-field">
                <span>Name, used in chat</span>
                <input type="text" value={editing.form.name} autoComplete="off" spellCheck={false} disabled={busy || editing.existing} maxLength={40}
                  placeholder="game-server" onChange={(event) => change({ name: event.target.value })} />
              </label>
              <div className="messaging-server">
                <label className="account-field">
                  <span>Server</span>
                  <input type="text" value={editing.form.host} autoComplete="off" spellCheck={false} disabled={busy}
                    placeholder="localhost" onChange={(event) => change({ host: event.target.value })} />
                </label>
                <label className="account-field">
                  <span>Port</span>
                  <input type="text" inputMode="numeric" value={editing.form.port} autoComplete="off" disabled={busy}
                    placeholder="3306" onChange={(event) => change({ port: event.target.value })} />
                </label>
              </div>
              <label className="account-field">
                <span>User name</span>
                <input type="text" value={editing.form.user} autoComplete="off" spellCheck={false} disabled={busy}
                  onChange={(event) => change({ user: event.target.value })} />
              </label>
              <label className="account-field">
                <span>Password{editing.existing ? " (leave empty to keep the saved one)" : ""}</span>
                <input type="password" value={editing.form.password} autoComplete="off" disabled={busy}
                  onChange={(event) => change({ password: event.target.value })} />
              </label>
              <label className="account-field">
                <span>Database (optional: the one used when a question names none)</span>
                <input type="text" value={editing.form.database} autoComplete="off" spellCheck={false} disabled={busy}
                  onChange={(event) => change({ database: event.target.value })} />
              </label>
              <label className="account-check">
                <input type="checkbox" checked={editing.form.tls} disabled={busy} onChange={(event) => change({ tls: event.target.checked })} />
                <span>Encrypt the connection (for a server on another network)</span>
              </label>
              <div className="account-actions">
                <button type="submit" className="account-button primary"
                  disabled={busy || !editing.form.name.trim() || !editing.form.host.trim() || !editing.form.user.trim()}>
                  {busy ? "Saving…" : "Save"}
                </button>
                <button type="button" className="account-button" disabled={busy} onClick={() => { setEditing(null); setNote(null); }}>
                  Cancel
                </button>
              </div>
              <p className="messaging-fine">Kept encrypted on this PC and only ever sent to that server. A read-only user is the safest choice.</p>
            </form>
          ) : (
            <div className="account-actions">
              <button type="button" className="account-button primary" onClick={() => { setNote(null); setEditing({ existing: false, form: emptyServerForm }); }}>
                Add a database server
              </button>
            </div>
          )}
          <p className="messaging-fine">
            Looking runs read-only. Any change is shown to you as the exact SQL and only runs when you say yes; on a server no copy is kept first.
          </p>
        </>
      )}

      {note ? <p className={`account-note ${note.tone}`} role={note.tone === "bad" ? "alert" : "status"}>{note.text}</p> : null}
    </section>
  );
}
