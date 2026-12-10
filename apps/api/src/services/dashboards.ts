import type { BusinessBook, Invoice } from "./businessStore.js";
import type { GrowthBook } from "./growthStore.js";
import { addDays, totalCents } from "./businessTools.js";

// What the Business and Growth screens draw, worked out from the stored records and nothing else: a total here is
// the same sum the tools report in chat, so the screen and the assistant never disagree. Pure functions, so each is
// checked by hand in the tests. Money is whole cents; days are "YYYY-MM-DD".

const monthOf = (day: string) => day.slice(0, 7);

/** The months ending at `today`'s, oldest first: ["2026-07", ... "2026-12"]. */
export function lastMonths(today: string, count: number): string[] {
  const [year, month] = today.split("-").map(Number);
  const out: string[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const at = new Date(Date.UTC(year, month - 1 - back, 1));
    out.push(`${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export type InvoiceRow = {
  id: string; number: string; kind: Invoice["kind"]; client: string; totalCents: number; issuedOn: string; dueOn?: string;
  status: Invoice["status"]; overdue: boolean;
};

export type BusinessDashboard = {
  month: string;
  incomeCents: number; expenseCents: number; netCents: number;
  /** Open invoices, not quotes: what is owed to the person. */
  outstandingCents: number; overdueCount: number; openInvoices: number; openQuotes: number;
  minutesThisMonth: number; running?: { client: string; description: string; startedAt: string };
  monthly: Array<{ month: string; incomeCents: number; expenseCents: number }>;
  topClients: Array<{ client: string; cents: number }>;
  invoices: InvoiceRow[];
  contacts: Array<{ id: string; name: string; company?: string; email?: string; phone?: string }>;
  counts: { contacts: number; invoices: number; ledger: number; time: number };
};

export function businessDashboard(book: BusinessBook, today: string): BusinessDashboard {
  const month = monthOf(today);
  const thisMonth = book.ledger.filter((entry) => monthOf(entry.on) === month);
  const incomeCents = thisMonth.filter((e) => e.kind === "income").reduce((sum, e) => sum + e.cents, 0);
  const expenseCents = thisMonth.filter((e) => e.kind === "expense").reduce((sum, e) => sum + e.cents, 0);

  const isOverdue = (invoice: Invoice) => invoice.kind === "invoice" && invoice.status === "open" && Boolean(invoice.dueOn) && (invoice.dueOn as string) < today;
  const openInvoices = book.invoices.filter((i) => i.kind === "invoice" && i.status === "open");

  const byClient = new Map<string, number>();
  for (const entry of book.ledger) if (entry.kind === "income" && entry.client && monthOf(entry.on) >= lastMonths(today, 12)[0]) byClient.set(entry.client, (byClient.get(entry.client) ?? 0) + entry.cents);

  return {
    month,
    incomeCents, expenseCents, netCents: incomeCents - expenseCents,
    outstandingCents: openInvoices.reduce((sum, i) => sum + totalCents(i), 0),
    overdueCount: book.invoices.filter(isOverdue).length,
    openInvoices: openInvoices.length,
    openQuotes: book.invoices.filter((i) => i.kind === "quote" && i.status === "open").length,
    minutesThisMonth: book.time.filter((t) => monthOf(t.on) === month).reduce((sum, t) => sum + t.minutes, 0),
    ...(book.running ? { running: book.running } : {}),
    monthly: lastMonths(today, 6).map((m) => ({
      month: m,
      incomeCents: book.ledger.filter((e) => e.kind === "income" && monthOf(e.on) === m).reduce((s, e) => s + e.cents, 0),
      expenseCents: book.ledger.filter((e) => e.kind === "expense" && monthOf(e.on) === m).reduce((s, e) => s + e.cents, 0)
    })),
    topClients: [...byClient.entries()].map(([client, cents]) => ({ client, cents })).sort((a, b) => b.cents - a.cents).slice(0, 5),
    invoices: [...book.invoices]
      .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn) || b.number.localeCompare(a.number))
      .slice(0, 100)
      .map((i) => ({ id: i.id, number: i.number, kind: i.kind, client: i.client, totalCents: totalCents(i), issuedOn: i.issuedOn, ...(i.dueOn ? { dueOn: i.dueOn } : {}), status: i.status, overdue: isOverdue(i) })),
    contacts: [...book.contacts].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 100).map((c) => ({ id: c.id, name: c.name, ...(c.company ? { company: c.company } : {}), ...(c.email ? { email: c.email } : {}), ...(c.phone ? { phone: c.phone } : {}) })),
    counts: { contacts: book.contacts.length, invoices: book.invoices.length, ledger: book.ledger.length, time: book.time.length }
  };
}

export type GrowthDashboard = {
  activeGoals: number; doneGoals: number; averageProgress: number;
  dueCards: number; totalCards: number; decks: Array<{ name: string; total: number; due: number; mastered: number }>;
  /** Cards in the last box: what the person knows well. */
  masteredCards: number;
  /** The next day a card is due, when none is due now. */
  nextDueOn?: string;
  achievementsThisYear: number; skillCount: number;
  goals: GrowthBook["goals"];
  skills: GrowthBook["skills"];
  achievements: GrowthBook["achievements"];
  /** Days with something done in the last 14, oldest first: a check-in, a milestone is not dated, so check-ins and achievements. */
  recentActivity: Array<{ day: string; count: number }>;
};

export function growthDashboard(book: GrowthBook, today: string): GrowthDashboard {
  const active = book.goals.filter((g) => g.status === "active");
  const due = book.cards.filter((c) => c.dueOn <= today);
  const decks = new Map<string, { total: number; due: number; mastered: number }>();
  for (const card of book.cards) {
    const row = decks.get(card.deck) ?? { total: 0, due: 0, mastered: 0 };
    row.total += 1;
    if (card.dueOn <= today) row.due += 1;
    if (card.box >= 5) row.mastered += 1;
    decks.set(card.deck, row);
  }
  const upcoming = book.cards.filter((c) => c.dueOn > today).map((c) => c.dueOn).sort()[0];
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  const activity = new Map<string, number>();
  for (const goal of book.goals) for (const checkin of goal.checkins) activity.set(checkin.on, (activity.get(checkin.on) ?? 0) + 1);
  for (const achievement of book.achievements) activity.set(achievement.on, (activity.get(achievement.on) ?? 0) + 1);
  return {
    activeGoals: active.length,
    doneGoals: book.goals.filter((g) => g.status === "done").length,
    averageProgress: active.length ? Math.round(active.reduce((sum, g) => sum + g.progress, 0) / active.length) : 0,
    dueCards: due.length,
    totalCards: book.cards.length,
    decks: [...decks.entries()].map(([name, row]) => ({ name, ...row })).sort((a, b) => b.due - a.due || a.name.localeCompare(b.name)),
    masteredCards: book.cards.filter((c) => c.box >= 5).length,
    ...(due.length === 0 && upcoming ? { nextDueOn: upcoming } : {}),
    achievementsThisYear: book.achievements.filter((a) => a.on.startsWith(today.slice(0, 4))).length,
    skillCount: book.skills.length,
    goals: [...book.goals].sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active") || a.id.localeCompare(b.id, undefined, { numeric: true })),
    skills: [...book.skills].sort((a, b) => b.level - a.level || a.name.localeCompare(b.name)),
    achievements: [...book.achievements].sort((a, b) => b.on.localeCompare(a.on)).slice(0, 50),
    recentActivity: days.map((day) => ({ day, count: activity.get(day) ?? 0 }))
  };
}
