// What the Business and Growth screens show, and the small pure helpers they draw it with. The numbers are worked
// out by the service (dashboards.ts there) from the same records the assistant's tools keep; nothing here estimates
// or invents. Money is whole cents; days are "YYYY-MM-DD".

export type InvoiceStatus = "open" | "paid" | "accepted" | "declined" | "void";

export type InvoiceRow = {
  id: string; number: string; kind: "invoice" | "quote"; client: string; totalCents: number; issuedOn: string; dueOn?: string;
  status: InvoiceStatus; overdue: boolean;
};

export type BusinessDashboard = {
  month: string;
  incomeCents: number; expenseCents: number; netCents: number;
  outstandingCents: number; overdueCount: number; openInvoices: number; openQuotes: number;
  minutesThisMonth: number; running?: { client: string; description: string; startedAt: string };
  monthly: Array<{ month: string; incomeCents: number; expenseCents: number }>;
  topClients: Array<{ client: string; cents: number }>;
  invoices: InvoiceRow[];
  contacts: Array<{ id: string; name: string; company?: string; email?: string; phone?: string }>;
  counts: { contacts: number; invoices: number; ledger: number; time: number };
};

export type Milestone = { text: string; done: boolean };
export type Goal = {
  id: string; title: string; why?: string; category?: string; targetOn?: string; createdOn: string;
  status: "active" | "done" | "dropped"; progress: number; milestones: Milestone[]; checkins: Array<{ on: string; note: string }>;
};
export type Skill = { name: string; level: number; notes?: string; updatedOn: string };
export type Achievement = { id: string; on: string; text: string; impact?: string; skill?: string };

export type GrowthDashboard = {
  activeGoals: number; doneGoals: number; averageProgress: number;
  dueCards: number; totalCards: number; masteredCards: number; nextDueOn?: string;
  decks: Array<{ name: string; total: number; due: number; mastered: number }>;
  achievementsThisYear: number; skillCount: number;
  goals: Goal[]; skills: Skill[]; achievements: Achievement[];
  recentActivity: Array<{ day: string; count: number }>;
};

export type DueCard = { id: string; deck: string; front: string; box: number };
export type GradedCard = { id: string; front: string; back: string; box: number; dueOn: string };
export type Grade = "again" | "hard" | "good" | "easy";

/** "$1,234.50", "-$20.00": the same words the assistant uses in chat. */
export function money(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const whole = Math.floor(Math.abs(cents) / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}$${whole}.${String(Math.abs(cents) % 100).padStart(2, "0")}`;
}

/** A short figure for a chart axis or a tile: "$1.2k", "$450", "$2.5M". */
export function moneyShort(cents: number): string {
  const dollars = Math.abs(cents) / 100;
  const sign = cents < 0 ? "-" : "";
  if (dollars >= 1_000_000) return `${sign}$${(dollars / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (dollars >= 1000) return `${sign}$${(dollars / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${sign}$${Math.round(dollars)}`;
}

const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12" -> "Dec". */
export function monthShort(month: string): string {
  const n = Number(month.slice(5, 7));
  return monthNames[n - 1] ?? month;
}

/** Hours as people say them: 150 -> "2h 30m", 45 -> "45m", 0 -> "0m". */
export function hoursWords(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

/** Bar heights for a month chart as a share of the tallest bar, 0 to 1; an empty chart draws nothing, not a divide by zero. */
export function barShares(values: number[]): number[] {
  const top = Math.max(0, ...values);
  return values.map((value) => (top > 0 ? Math.max(0, value) / top : 0));
}

/** An invoice's status, in words and a tone for its chip. Overdue wins over open. */
export function invoiceBadge(row: Pick<InvoiceRow, "status" | "overdue" | "kind">): { label: string; tone: "ok" | "warn" | "danger" | "accent" | "muted" } {
  if (row.overdue) return { label: "Overdue", tone: "danger" };
  switch (row.status) {
    case "paid": return { label: "Paid", tone: "ok" };
    case "accepted": return { label: "Accepted", tone: "ok" };
    case "declined": return { label: "Declined", tone: "muted" };
    case "void": return { label: "Void", tone: "muted" };
    default: return { label: row.kind === "quote" ? "Quote sent" : "Open", tone: row.kind === "quote" ? "accent" : "warn" };
  }
}

/** Days from `today` to a "YYYY-MM-DD" day, whole days, negative when it has passed. */
export function daysUntil(day: string, today: string): number {
  const at = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((at(day) - at(today)) / 86_400_000);
}

/** "in 12 days", "tomorrow", "today", "3 days ago", for a goal's target or an invoice's due date. */
export function dueWords(day: string, today: string): string {
  const n = daysUntil(day, today);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/** The stroke-dasharray that draws a progress ring: the part drawn, then the rest of the circle. */
export function ringDash(percent: number, radius: number): string {
  const circumference = 2 * Math.PI * radius;
  const drawn = (Math.min(100, Math.max(0, percent)) / 100) * circumference;
  return `${drawn.toFixed(2)} ${(circumference - drawn).toFixed(2)}`;
}

/** What a card grade means on the buttons, in the order they are shown, with the key that picks each. */
export const gradeChoices: Array<{ grade: Grade; label: string; key: string; hint: string }> = [
  { grade: "again", label: "Missed", key: "1", hint: "back again today" },
  { grade: "hard", label: "Hard", key: "2", hint: "tomorrow" },
  { grade: "good", label: "Good", key: "3", hint: "a little later" },
  { grade: "easy", label: "Easy", key: "4", hint: "much later" }
];

export const skillLevelWords = ["", "Learning", "Basic", "Working", "Strong", "Expert"];
