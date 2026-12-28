"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiGet, sessionId } from "../../lib/api";
import {
  barShares, dueWords, hoursWords, invoiceBadge, money, moneyShort, monthShort,
  type BusinessDashboard, type InvoiceRow
} from "../../lib/dashboards";
import { Icon } from "../ui/Icon";
import { ViewFrame } from "../ui/ViewFrame";
import { useAssistantState } from "../state/assistant";
import { useNav } from "../state/nav";
import { AskChips, EmptyNote, Tile } from "./dashboardParts";
import "./views.css";
import "./dashboards.css";
import { Waiting, useWhenBack } from "../ui/Waiting";

// The small business's books, drawn from what AETHQORIN keeps for the person: the month so far, what is owed, the
// last six months, every invoice and quote, the best clients and the people they deal with. It reads; the changes
// are made by saying them to AETHQORIN in chat (the prompts along the top), so the books and the screen can never
// disagree about a total.

const sid = () => encodeURIComponent(sessionId());
const todayText = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

type Filter = "all" | "open" | "paid" | "quotes";
const filters: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All" }, { id: "open", label: "Owed" }, { id: "paid", label: "Paid" }, { id: "quotes", label: "Quotes" }
];

function inFilter(row: InvoiceRow, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "quotes") return row.kind === "quote";
  if (filter === "open") return row.kind === "invoice" && row.status === "open";
  return row.status === "paid";
}

/** Income and expenses for the last months, as paired bars drawn in SVG, with the figures in a table for a screen reader. */
function MonthChart({ data }: { data: BusinessDashboard["monthly"] }) {
  // One scale for both series, so a month's income and expenses are comparable: income, expense, income, expense...
  const shares = barShares(data.flatMap((d) => [d.incomeCents, d.expenseCents]));
  const top = Math.max(0, ...data.flatMap((d) => [d.incomeCents, d.expenseCents]));
  const height = 150;
  const slot = 100 / data.length;
  return (
    <figure className="os-dash-chart">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Income and expenses for the last six months" className="os-dash-chart-svg" style={{ height }}>
        {[0.25, 0.5, 0.75, 1].map((line) => <line key={line} x1="0" x2="100" y1={100 - line * 96} y2={100 - line * 96} className="os-dash-grid" vectorEffect="non-scaling-stroke" />)}
        {data.map((d, index) => {
          const x = index * slot;
          const incomeHeight = shares[index * 2] * 96;
          const expenseHeight = shares[index * 2 + 1] * 96;
          return (
            <g key={d.month}>
              <rect x={x + slot * 0.14} width={slot * 0.34} y={100 - incomeHeight} height={incomeHeight} className="os-dash-bar income" rx="0.8"><title>{`${monthShort(d.month)} income ${money(d.incomeCents)}`}</title></rect>
              <rect x={x + slot * 0.52} width={slot * 0.34} y={100 - expenseHeight} height={expenseHeight} className="os-dash-bar expense" rx="0.8"><title>{`${monthShort(d.month)} expenses ${money(d.expenseCents)}`}</title></rect>
            </g>
          );
        })}
      </svg>
      <div className="os-dash-chart-axis" aria-hidden="true">
        {data.map((d) => <span key={d.month}>{monthShort(d.month)}</span>)}
      </div>
      <div className="os-dash-legend">
        <span><i className="income" />Income</span><span><i className="expense" />Expenses</span>
        {top > 0 ? <span className="os-faint os-small">tallest bar {moneyShort(top)}</span> : null}
      </div>
      <table className="os-sr">
        <caption>Income and expenses by month</caption>
        <thead><tr><th>Month</th><th>Income</th><th>Expenses</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.month}><td>{d.month}</td><td>{money(d.incomeCents)}</td><td>{money(d.expenseCents)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

export function BusinessView() {
  const { send } = useAssistantState();
  const { go } = useNav();
  const [dashboard, setDashboard] = useState<BusinessDashboard | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const today = todayText();

  const load = useCallback(async () => {
    const result = await apiGet<{ dashboard: BusinessDashboard }>(`/v1/business?sessionId=${sid()}`);
    if (!result.ok) { setProblem("Your books could not be read just now."); return; }
    setProblem(null);
    setDashboard(result.data.dashboard);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its request returns
    void load();
    // The assistant changes the books in chat; read them again when the person comes back to the screen.
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);
  useWhenBack(load);

  const ask = (text: string) => { void send(text); go("chat"); };
  const shown = useMemo(() => dashboard?.invoices.filter((row) => inFilter(row, filter)) ?? [], [dashboard, filter]);
  const topClient = dashboard?.topClients[0]?.cents ?? 0;
  const empty = dashboard !== null && dashboard.counts.invoices + dashboard.counts.ledger + dashboard.counts.contacts + dashboard.counts.time === 0;

  return (
    <ViewFrame id="business" actions={<button type="button" className="os-btn os-btn-sm" onClick={() => void load()}><Icon name="refresh" size={14} />Refresh</button>}>
      <AskChips onAsk={ask} prompts={[
        { label: "Make an invoice", text: "Make an invoice. Ask me who it is for and what for." },
        { label: "Log an expense", text: "Log an expense in my books. Ask me what it was and how much." },
        { label: "Log income", text: "Log some income in my books. Ask me what it was and how much." },
        { label: "Start the timer", text: "Start my work timer. Ask me which client it is for." },
        { label: "Monthly report", text: "Give me my income and expenses report for this month." }
      ]} />
      {problem ? <p className="os-mv-problem" role="alert">{problem}</p> : null}
      {!dashboard ? <Waiting className="os-small">Reading your books…</Waiting> : empty ? (
        <section className="os-panel"><div className="os-panel-body">
          <EmptyNote title="Your books are empty">
            Tell AETHQORIN about a customer, an invoice, a sale or an expense, or the hours you worked, and this fills in: the month so far, what you are owed, the last six months and every invoice.
          </EmptyNote>
        </div></section>
      ) : (
        <>
          <div className="os-dash-tiles">
            <Tile label="Income this month" value={money(dashboard.incomeCents)} tone="ok" />
            <Tile label="Expenses this month" value={money(dashboard.expenseCents)} tone="warn" />
            <Tile label="Profit this month" value={money(dashboard.netCents)} tone={dashboard.netCents < 0 ? "danger" : "accent"} sub={dashboard.netCents < 0 ? "spent more than came in" : undefined} />
            <Tile label="Owed to you" value={money(dashboard.outstandingCents)} tone={dashboard.overdueCount ? "danger" : undefined}
              sub={dashboard.openInvoices ? `${dashboard.openInvoices} open ${dashboard.openInvoices === 1 ? "invoice" : "invoices"}${dashboard.overdueCount ? `, ${dashboard.overdueCount} overdue` : ""}` : "nothing outstanding"} />
            <Tile label="Hours this month" value={hoursWords(dashboard.minutesThisMonth)}
              sub={dashboard.running ? `timer running for ${dashboard.running.client}` : "no timer running"}>
              {dashboard.running ? <span className="os-chip ok os-dash-live"><span className="os-dot accent live" />Timing</span> : null}
            </Tile>
          </div>

          <div className="os-dash-cols">
            <section className="os-panel">
              <div className="os-panel-head">
                <h2 className="os-panel-title"><Icon name="up" size={14} />Last six months</h2>
                <span className="os-faint os-small">from your ledger</span>
              </div>
              <div className="os-panel-body"><MonthChart data={dashboard.monthly} /></div>
            </section>

            <section className="os-panel">
              <div className="os-panel-head">
                <h2 className="os-panel-title"><Icon name="user" size={14} />Best clients</h2>
                <span className="os-faint os-small">income, last 12 months</span>
              </div>
              <div className="os-panel-body">
                {dashboard.topClients.length === 0 ? <p className="os-faint os-small">Income entered against a client shows here.</p> : (
                  <ul className="os-dash-clients">
                    {dashboard.topClients.map((client) => (
                      <li key={client.client}>
                        <span className="os-dash-client-name">{client.client}</span>
                        <span className="os-dash-client-bar" aria-hidden="true"><span style={{ width: `${topClient ? Math.max(4, Math.round((client.cents / topClient) * 100)) : 0}%` }} /></span>
                        <span className="os-mono">{money(client.cents)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>

          <section className="os-panel">
            <div className="os-panel-head os-dash-wrap">
              <h2 className="os-panel-title"><Icon name="copy" size={14} />Invoices and quotes</h2>
              <div className="os-mv-seg" role="group" aria-label="Show">
                {filters.map((entry) => (
                  <button key={entry.id} type="button" className={filter === entry.id ? "on" : ""} aria-pressed={filter === entry.id} onClick={() => setFilter(entry.id)}>{entry.label}</button>
                ))}
              </div>
            </div>
            <div className="os-panel-body">
              {shown.length === 0 ? <p className="os-faint os-small">{dashboard.invoices.length === 0 ? "No invoices or quotes yet. Ask AETHQORIN to make one." : "None in this view."}</p> : (
                <div className="os-dash-table-wrap">
                  <table className="os-dash-table">
                    <thead><tr><th>No.</th><th>Client</th><th className="num">Total</th><th>Issued</th><th>Due</th><th>Status</th></tr></thead>
                    <tbody>
                      {shown.map((row) => {
                        const badge = invoiceBadge(row);
                        return (
                          <tr key={row.id} className={row.status === "void" ? "void" : ""}>
                            <td className="os-mono">{row.number}</td>
                            <td>{row.client}</td>
                            <td className="num os-mono">{money(row.totalCents)}</td>
                            <td className="os-faint">{row.issuedOn}</td>
                            <td className={row.overdue ? "late" : "os-faint"}>{row.dueOn && row.status === "open" ? `${row.dueOn} · ${dueWords(row.dueOn, today)}` : row.dueOn ?? "-"}</td>
                            <td><span className={`os-chip ${badge.tone === "muted" ? "" : badge.tone}`}>{badge.label}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <section className="os-panel">
            <div className="os-panel-head">
              <h2 className="os-panel-title"><Icon name="user" size={14} />People you deal with</h2>
              <span className="os-faint os-small">{dashboard.counts.contacts} {dashboard.counts.contacts === 1 ? "contact" : "contacts"}</span>
            </div>
            <div className="os-panel-body">
              {dashboard.contacts.length === 0 ? <p className="os-faint os-small">No customers or contacts yet. Tell AETHQORIN who they are.</p> : (
                <ul className="os-dash-contacts">
                  {dashboard.contacts.map((contact) => (
                    <li key={contact.id}>
                      <strong>{contact.name}</strong>
                      {contact.company ? <span className="os-dim">{contact.company}</span> : null}
                      <span className="os-faint os-small">{[contact.email, contact.phone].filter(Boolean).join(" · ") || "no details yet"}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </ViewFrame>
  );
}
