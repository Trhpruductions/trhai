import { emptyBook, readBook, writeBook, type BusinessBook, type Contact, type Invoice, type InvoiceLine, type LedgerEntry } from "./businessStore.js";

// The assistant's hands on the business books (businessStore.ts): the people a person deals with,
// the quotes and invoices they send, what came in and went out, and the hours they have worked.
// Five tools, each a few related actions, because a small model picks between five clear tools
// better than between thirty one-line ones:
//   manage_contacts   add / find / list / update          (the customer list)
//   manage_invoices   create / list / show / mark / convert / void   (quotes and invoices)
//   manage_ledger     add / list / report                 (income and expenses)
//   track_time        start / stop / add / list / report  (hours)
//   remove_business_record                                (the one destructive one, kept apart)
//
// Nothing here talks to a bank, a tax office or a payment service: it keeps the owner's own
// records and does the sums. It is not tax or legal advice, and says nothing about either.

/** What the tools are given: the one caller's book, the key kept out of here. */
export type BusinessAccess = {
  read: () => BusinessBook;
  write: (book: BusinessBook) => void;
};

export function businessAccessFor(sessionKey: string): BusinessAccess {
  return { read: () => readBook(sessionKey), write: (book) => writeBook(sessionKey, book) };
}

/** An in-memory book, for a test or a caller with nowhere to keep one. */
export function memoryBusinessAccess(initial: BusinessBook = emptyBook()): BusinessAccess & { book: () => BusinessBook } {
  let held = structuredClone(initial);
  return { read: () => structuredClone(held), write: (book) => { held = structuredClone(book); }, book: () => held };
}

export const businessToolNames = ["manage_contacts", "manage_invoices", "manage_ledger", "track_time", "remove_business_record"] as const;
export type BusinessToolName = (typeof businessToolNames)[number];

export type BusinessResult = { ok: boolean; content: string };

const maxText = 200;
const maxNotes = 1000;

// ---- reading what the model wrote ---------------------------------------------------------

export function readText(value: unknown, max = maxText): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim().replace(/\s+/g, " ");
  return text ? text.slice(0, max) : undefined;
}

/** Money as whole cents: 12, "12.5", "$1,200.50", "1 200,50" is not guessed at. Negative and absurd amounts are refused. */
export function readCents(value: unknown): number | null {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value : "";
  const cleaned = text.replace(/[\s$£€,]/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return cents > 0 && cents <= 100_000_000_00 ? cents : null;
}

export function money(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const whole = Math.floor(Math.abs(cents) / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}$${whole}.${String(Math.abs(cents) % 100).padStart(2, "0")}`;
}

const plainDay = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isRealDay(text: string): boolean {
  const match = plainDay.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function dayOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const moved = new Date(Date.UTC(year, month - 1, date + days));
  return `${moved.getUTCFullYear()}-${String(moved.getUTCMonth() + 1).padStart(2, "0")}-${String(moved.getUTCDate()).padStart(2, "0")}`;
}

/** A day the model gave, or today when it gave none; a day that is not a real one is refused, not changed. */
function readDay(value: unknown, today: string): { ok: true; day: string } | { ok: false; reason: string } {
  const text = readText(value);
  if (!text) return { ok: true, day: today };
  if (!isRealDay(text)) return { ok: false, reason: `"${text.slice(0, 30)}" is not a date this can read: give it as YYYY-MM-DD, working "last Friday" out from today (${today}).` };
  return { ok: true, day: text };
}

/** "2026-12" for a month, "2026" for a year, nothing for everything. */
export function readPeriod(value: unknown): { ok: true; prefix: string; label: string } | { ok: false; reason: string } {
  const text = readText(value, 20)?.toLowerCase();
  if (!text || text === "all") return { ok: true, prefix: "", label: "all time" };
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) return { ok: true, prefix: text, label: monthName(text) };
  if (/^\d{4}$/.test(text)) return { ok: true, prefix: text, label: text };
  return { ok: false, reason: `"${text}" is not a period: give a month as YYYY-MM, a year as YYYY, or all.` };
}

const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (yearMonth: string) => `${months[Number(yearMonth.slice(5, 7)) - 1]} ${yearMonth.slice(0, 4)}`;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const flatten = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const newId = (kind: string) => `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// ---- invoice arithmetic --------------------------------------------------------------------

export function subtotalCents(lines: InvoiceLine[]): number {
  return lines.reduce((sum, line) => sum + Math.round(line.quantity * line.unitCents), 0);
}
export const taxCents = (invoice: Pick<Invoice, "lines" | "taxPercent">) => Math.round((subtotalCents(invoice.lines) * invoice.taxPercent) / 100);
export const totalCents = (invoice: Pick<Invoice, "lines" | "taxPercent">) => subtotalCents(invoice.lines) + taxCents(invoice);

/** A quote or invoice as the paper a client would be sent. Plain text, so make_document can lay it out. */
export function renderInvoice(invoice: Invoice): string {
  const title = invoice.kind === "quote" ? "QUOTE" : "INVOICE";
  const rows = invoice.lines.map((line) => {
    const amount = Math.round(line.quantity * line.unitCents);
    const qty = Number.isInteger(line.quantity) ? String(line.quantity) : String(line.quantity);
    return `- ${line.description}: ${qty} x ${money(line.unitCents)} = ${money(amount)}`;
  });
  return [
    `${title} ${invoice.number}`,
    `For: ${invoice.client}`,
    `Date: ${invoice.issuedOn}${invoice.dueOn ? `   ${invoice.kind === "quote" ? "Valid until" : "Due"}: ${invoice.dueOn}` : ""}`,
    "",
    ...rows,
    "",
    `Subtotal: ${money(subtotalCents(invoice.lines))}`,
    ...(invoice.taxPercent > 0 ? [`Tax (${invoice.taxPercent}%): ${money(taxCents(invoice))}`] : []),
    `Total: ${money(totalCents(invoice))}`,
    ...(invoice.notes ? ["", invoice.notes] : []),
    `Status: ${invoice.status}`
  ].join("\n");
}

/**
 * The lines of an invoice, from what the model wrote: one line of text per item - "Logo design | 1 | 450",
 * or "Logo design | 450" for a quantity of one - or a list of {description, quantity, price}.
 */
function readLines(value: unknown): { ok: true; lines: InvoiceLine[] } | { ok: false; reason: string } {
  const rows: Array<Record<string, unknown>> = [];
  if (typeof value === "string") {
    for (const line of value.split(/\r?\n|;/).map((entry) => entry.trim().replace(/^\s*(?:[-*]|\d+[.)])\s+/, "")).filter(Boolean)) {
      const parts = line.split("|").map((part) => part.trim());
      if (parts.length === 2) rows.push({ description: parts[0], price: parts[1] });
      else if (parts.length === 3) rows.push({ description: parts[0], quantity: parts[1], price: parts[2] });
      else rows.push({ description: line });
    }
  } else if (Array.isArray(value)) {
    for (const raw of value) rows.push(raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {});
  }
  if (rows.length === 0) return { ok: false, reason: "An invoice or quote needs its lines, as items: one per line, written description | quantity | price (for example: Logo design | 1 | 450). Nothing was made." };
  if (rows.length > 50) return { ok: false, reason: "An invoice has at most 50 lines." };
  const lines: InvoiceLine[] = [];
  for (const [index, item] of rows.entries()) {
    const description = readText(item.description);
    const cents = readCents(item.price ?? item.unit_price ?? item.amount);
    const quantity = item.quantity === undefined || item.quantity === "" ? 1 : Number(item.quantity);
    if (!description) return { ok: false, reason: `Line ${index + 1} has no description. Nothing was made.` };
    if (cents === null) return { ok: false, reason: `Line ${index + 1} ("${description}") has no usable price - a positive amount like 120 or 49.99, written description | quantity | price. Nothing was made.` };
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) return { ok: false, reason: `Line ${index + 1} ("${description}") has a quantity that is not a positive number. Nothing was made.` };
    lines.push({ description, quantity: Math.round(quantity * 100) / 100, unitCents: cents });
  }
  return { ok: true, lines };
}

/** An invoice or quote by its number ("INV-0003", "inv 3", "QUO-2"), or a bare number for an invoice. */
export function findInvoice(book: BusinessBook, reference: string): Invoice | null {
  const text = reference.trim().toUpperCase();
  const match = /^(INV|QUO|QUOTE|INVOICE)?[\s#-]*0*(\d{1,6})$/.exec(text);
  if (!match) return null;
  const kind = match[1] && match[1].startsWith("Q") ? "quote" : "invoice";
  const number = `${kind === "quote" ? "QUO" : "INV"}-${match[2].padStart(4, "0")}`;
  return book.invoices.find((invoice) => invoice.number === number) ?? null;
}

// ---- contacts ------------------------------------------------------------------------------

type ContactLookup = { kind: "one"; contact: Contact } | { kind: "several"; matches: Contact[] } | { kind: "none" };

export function findContact(book: BusinessBook, reference: string): ContactLookup {
  const wanted = flatten(reference);
  if (!wanted) return { kind: "none" };
  const named = (contact: Contact) => [contact.name, contact.company ?? ""].map(flatten);
  const exact = book.contacts.filter((contact) => named(contact).includes(wanted));
  if (exact.length === 1) return { kind: "one", contact: exact[0] };
  if (exact.length > 1) return { kind: "several", matches: exact };
  const partial = book.contacts.filter((contact) => named(contact).some((name) => name.includes(wanted)));
  if (partial.length === 1) return { kind: "one", contact: partial[0] };
  if (partial.length > 1) return { kind: "several", matches: partial };
  return { kind: "none" };
}

const describeContact = (contact: Contact) =>
  [contact.name, contact.company, contact.email, contact.phone].filter(Boolean).join(" | ") + (contact.notes ? ` - ${contact.notes}` : "");

function runContacts(book: BusinessBook, args: Record<string, unknown>, today: string, save: () => void): BusinessResult {
  const action = readText(args.action, 20)?.toLowerCase() ?? "list";
  if (action === "list") {
    if (book.contacts.length === 0) return { ok: true, content: "There are no contacts yet." };
    return { ok: true, content: [`${plural(book.contacts.length, "contact")}:`, ...book.contacts.map((c, i) => `${i + 1}. ${describeContact(c)}`)].join("\n") };
  }
  if (action === "find") {
    const query = readText(args.person ?? args.name ?? args.query);
    if (!query) return { ok: false, content: "manage_contacts find needs who to look for, as person." };
    const found = findContact(book, query);
    if (found.kind === "none") return { ok: true, content: `No contact matches "${query}".` };
    const list = found.kind === "one" ? [found.contact] : found.matches;
    return { ok: true, content: list.map(describeContact).join("\n") };
  }
  if (action === "add") {
    const name = readText(args.person ?? args.name);
    if (!name) return { ok: false, content: "manage_contacts add needs the person's name, as person. Nothing was added." };
    const existing = book.contacts.find((c) => flatten(c.name) === flatten(name));
    if (existing) return { ok: true, content: `Already in your contacts: ${describeContact(existing)}` };
    const contact: Contact = {
      id: newId("contact"),
      name,
      ...(readText(args.company) ? { company: readText(args.company) } : {}),
      ...(readText(args.email) ? { email: readText(args.email) } : {}),
      ...(readText(args.phone, 40) ? { phone: readText(args.phone, 40) } : {}),
      ...(readText(args.notes, maxNotes) ? { notes: readText(args.notes, maxNotes) } : {}),
      createdAt: today
    };
    book.contacts.push(contact);
    save();
    return { ok: true, content: `Added to your contacts: ${describeContact(contact)}` };
  }
  if (action === "update") {
    const reference = readText(args.person ?? args.name ?? args.contact);
    if (!reference) return { ok: false, content: "manage_contacts update needs which contact, as person." };
    const found = findContact(book, reference);
    if (found.kind === "none") return { ok: false, content: `No contact matches "${reference}". Nothing was changed.` };
    if (found.kind === "several") return { ok: false, content: `"${reference}" could mean any of these - ask which:\n${found.matches.map((c, i) => `${i + 1}. ${describeContact(c)}`).join("\n")}` };
    const contact = found.contact;
    const changed: string[] = [];
    for (const field of ["company", "email", "phone", "notes"] as const) {
      const next = readText(args[field], field === "notes" ? maxNotes : maxText);
      if (next && next !== contact[field]) { contact[field] = next; changed.push(field); }
    }
    const renamed = readText(args.new_name);
    if (renamed && renamed !== contact.name) { contact.name = renamed; changed.push("name"); }
    if (changed.length === 0) return { ok: true, content: `Nothing to change on ${contact.name}: give the new company, email, phone, notes or new_name.` };
    save();
    return { ok: true, content: `Updated ${contact.name} (${changed.join(", ")}): ${describeContact(contact)}` };
  }
  return { ok: false, content: `manage_contacts does not do "${action}": use add, find, list or update.` };
}

// ---- quotes and invoices -------------------------------------------------------------------

const statusWords: Record<string, Invoice["status"]> = { paid: "paid", open: "open", accepted: "accepted", declined: "declined", void: "void" };

function describeInvoiceRow(invoice: Invoice): string {
  return `${invoice.number} | ${invoice.client} | ${money(totalCents(invoice))} | ${invoice.issuedOn} | ${invoice.status}`;
}

function runInvoices(book: BusinessBook, args: Record<string, unknown>, today: string, save: () => void): BusinessResult {
  const action = readText(args.action, 20)?.toLowerCase() ?? "list";

  if (action === "create") {
    const client = readText(args.client);
    if (!client) return { ok: false, content: "manage_invoices create needs who it is for, as client. Nothing was made." };
    const lines = readLines(args.items);
    if (!lines.ok) return { ok: false, content: lines.reason };
    const kind = readText(args.kind, 10)?.toLowerCase() === "quote" ? "quote" : "invoice";
    const taxPercent = args.tax_percent === undefined ? 0 : Number(args.tax_percent);
    if (!Number.isFinite(taxPercent) || taxPercent < 0 || taxPercent > 100) return { ok: false, content: "tax_percent is a percentage from 0 to 100. Nothing was made." };
    const issued = readDay(args.date, today);
    if (!issued.ok) return { ok: false, content: issued.reason };
    let dueOn: string | undefined;
    if (args.due_on !== undefined) {
      const due = readDay(args.due_on, today);
      if (!due.ok) return { ok: false, content: due.reason };
      dueOn = due.day;
    } else if (args.due_days !== undefined) {
      const days = Number(args.due_days);
      if (!Number.isInteger(days) || days < 0 || days > 365) return { ok: false, content: "due_days is a whole number of days from 0 to 365. Nothing was made." };
      dueOn = addDays(issued.day, days);
    }
    const counter = kind === "quote" ? book.nextQuote++ : book.nextInvoice++;
    const invoice: Invoice = {
      id: newId(kind),
      number: `${kind === "quote" ? "QUO" : "INV"}-${String(counter).padStart(4, "0")}`,
      kind,
      client,
      lines: lines.lines,
      taxPercent: Math.round(taxPercent * 100) / 100,
      issuedOn: issued.day,
      ...(dueOn ? { dueOn } : {}),
      ...(readText(args.notes, maxNotes) ? { notes: readText(args.notes, maxNotes) } : {}),
      status: "open"
    };
    book.invoices.push(invoice);
    save();
    return { ok: true, content: `Made ${kind} ${invoice.number}:\n${renderInvoice(invoice)}` };
  }

  if (action === "list") {
    const which = readText(args.which, 12)?.toLowerCase() ?? "all";
    const kind = readText(args.kind, 10)?.toLowerCase();
    let shown = book.invoices.filter((i) => (kind === "quote" ? i.kind === "quote" : kind === "invoice" ? i.kind === "invoice" : true));
    if (which === "open" || which === "unpaid") shown = shown.filter((i) => i.status === "open");
    else if (which === "paid") shown = shown.filter((i) => i.status === "paid");
    else if (which === "overdue") shown = shown.filter((i) => i.kind === "invoice" && i.status === "open" && i.dueOn !== undefined && i.dueOn < today);
    if (shown.length === 0) return { ok: true, content: book.invoices.length === 0 ? "There are no quotes or invoices yet." : `Nothing matches (${which}).` };
    const owed = shown.filter((i) => i.kind === "invoice" && i.status === "open").reduce((sum, i) => sum + totalCents(i), 0);
    return { ok: true, content: [`${plural(shown.length, "quote/invoice")}${owed > 0 ? `, ${money(owed)} still owed` : ""}:`, ...shown.map(describeInvoiceRow)].join("\n") };
  }

  const reference = readText(args.number, 30);
  if (!reference) return { ok: false, content: `manage_invoices ${action} needs the number, as number: INV-0001 or QUO-0001.` };
  const invoice = findInvoice(book, reference);
  if (!invoice) return { ok: false, content: `No quote or invoice is numbered "${reference}".${book.invoices.length ? ` They are: ${book.invoices.map((i) => i.number).join(", ")}.` : ""}` };

  if (action === "show") return { ok: true, content: renderInvoice(invoice) };

  if (action === "mark") {
    const status = statusWords[readText(args.status, 12)?.toLowerCase() ?? ""];
    if (!status) return { ok: false, content: "manage_invoices mark needs status: paid, open, accepted, declined or void." };
    if (invoice.kind === "invoice" && (status === "accepted" || status === "declined")) return { ok: false, content: `${invoice.number} is an invoice: it is paid, open or void. Accepted and declined are for quotes.` };
    if (invoice.kind === "quote" && status === "paid") return { ok: false, content: `${invoice.number} is a quote: it is accepted or declined. To bill it, convert it to an invoice.` };
    if (invoice.status === status) return { ok: true, content: `${invoice.number} is already ${status}.` };
    invoice.status = status;
    // A paid invoice is income; it is entered once, so marking it paid twice does not count it twice.
    let recorded = "";
    if (status === "paid" && !book.ledger.some((e) => e.id === `paid-${invoice.id}`)) {
      book.ledger.push({ id: `paid-${invoice.id}`, on: today, kind: "income", cents: totalCents(invoice), category: "Sales", description: `Payment of ${invoice.number}`, client: invoice.client });
      recorded = ` ${money(totalCents(invoice))} was entered as income in the ledger.`;
    }
    save();
    return { ok: true, content: `${invoice.number} is now ${status}.${recorded}` };
  }

  if (action === "convert") {
    if (invoice.kind !== "quote") return { ok: false, content: `${invoice.number} is already an invoice.` };
    if (invoice.status === "declined" || invoice.status === "void") return { ok: false, content: `${invoice.number} was ${invoice.status}, so it is not turned into an invoice.` };
    const days = args.due_days === undefined ? 30 : Number(args.due_days);
    if (!Number.isInteger(days) || days < 0 || days > 365) return { ok: false, content: "due_days is a whole number of days from 0 to 365. Nothing was made." };
    const converted: Invoice = {
      ...invoice,
      id: newId("invoice"),
      number: `INV-${String(book.nextInvoice++).padStart(4, "0")}`,
      kind: "invoice",
      issuedOn: today,
      dueOn: addDays(today, days),
      status: "open"
    };
    invoice.status = "accepted";
    book.invoices.push(converted);
    save();
    return { ok: true, content: `Quote ${invoice.number} became invoice ${converted.number}:\n${renderInvoice(converted)}` };
  }

  if (action === "void") {
    if (invoice.status === "void") return { ok: true, content: `${invoice.number} is already void.` };
    if (invoice.status === "paid") return { ok: false, content: `${invoice.number} is paid, so it is not voided: its payment is in the ledger.` };
    invoice.status = "void";
    save();
    return { ok: true, content: `${invoice.number} is void. It is kept in the list, and its number is not used again.` };
  }

  return { ok: false, content: `manage_invoices does not do "${action}": use create, list, show, mark, convert or void.` };
}

// ---- income and expenses -------------------------------------------------------------------

function inPeriod(on: string, prefix: string): boolean {
  return prefix === "" || on.startsWith(prefix);
}

export function summarizeLedger(entries: LedgerEntry[]): { income: number; expense: number; net: number; byCategory: Array<{ kind: "income" | "expense"; category: string; cents: number }> } {
  let income = 0;
  let expense = 0;
  const totals = new Map<string, { kind: "income" | "expense"; category: string; cents: number }>();
  for (const entry of entries) {
    if (entry.kind === "income") income += entry.cents;
    else expense += entry.cents;
    const key = `${entry.kind}:${flatten(entry.category)}`;
    const row = totals.get(key) ?? { kind: entry.kind, category: entry.category, cents: 0 };
    row.cents += entry.cents;
    totals.set(key, row);
  }
  const byCategory = [...totals.values()].sort((a, b) => (a.kind === b.kind ? b.cents - a.cents : a.kind === "income" ? -1 : 1));
  return { income, expense, net: income - expense, byCategory };
}

function runLedger(book: BusinessBook, args: Record<string, unknown>, today: string, save: () => void): BusinessResult {
  const action = readText(args.action, 20)?.toLowerCase() ?? "list";

  if (action === "add") {
    const kind = readText(args.kind, 10)?.toLowerCase();
    if (kind !== "income" && kind !== "expense") return { ok: false, content: "manage_ledger add needs kind: income (money in) or expense (money out). Nothing was entered." };
    const cents = readCents(args.amount);
    if (cents === null) return { ok: false, content: "manage_ledger add needs the amount as a positive number like 250 or 49.99 (money out is kind expense, never a negative). Nothing was entered." };
    const description = readText(args.description);
    if (!description) return { ok: false, content: "manage_ledger add needs a description of what it was. Nothing was entered." };
    const day = readDay(args.date, today);
    if (!day.ok) return { ok: false, content: day.reason };
    const entry: LedgerEntry = {
      id: newId("entry"),
      on: day.day,
      kind,
      cents,
      category: readText(args.category, 60) ?? (kind === "income" ? "Sales" : "General"),
      description,
      ...(readText(args.client) ? { client: readText(args.client) } : {})
    };
    book.ledger.push(entry);
    save();
    return { ok: true, content: `Entered ${kind}: ${money(cents)} - ${entry.category} - ${description} (${entry.on}).` };
  }

  const period = readPeriod(args.period ?? args.month);
  if (!period.ok) return { ok: false, content: period.reason };
  const entries = book.ledger.filter((e) => inPeriod(e.on, period.prefix)).sort((a, b) => a.on.localeCompare(b.on));

  if (action === "list") {
    if (entries.length === 0) return { ok: true, content: `No income or expenses for ${period.label}.` };
    const shown = entries.slice(-40);
    return { ok: true, content: [`${plural(entries.length, "entry")} for ${period.label}${entries.length > shown.length ? ` (the latest ${shown.length})` : ""}:`, ...shown.map((e) => `${e.on} | ${e.kind === "income" ? "+" : "-"}${money(e.cents)} | ${e.category} | ${e.description}`)].join("\n") };
  }

  if (action === "report") {
    const sums = summarizeLedger(entries);
    if (entries.length === 0) return { ok: true, content: `Nothing was entered for ${period.label}, so there is nothing to total.` };
    const lines = [
      `Report for ${period.label} (${plural(entries.length, "entry")}):`,
      `Income:   ${money(sums.income)}`,
      `Expenses: ${money(sums.expense)}`,
      `Net:      ${money(sums.net)}${sums.net < 0 ? " (a loss)" : ""}`,
      "",
      ...sums.byCategory.map((row) => `${row.kind === "income" ? "In " : "Out"} ${row.category}: ${money(row.cents)}`)
    ];
    const owed = book.invoices.filter((i) => i.kind === "invoice" && i.status === "open").reduce((sum, i) => sum + totalCents(i), 0);
    if (owed > 0) lines.push("", `Invoiced and not yet paid (all time): ${money(owed)}`);
    return { ok: true, content: lines.join("\n") };
  }

  return { ok: false, content: `manage_ledger does not do "${action}": use add, list or report.` };
}

// ---- hours ---------------------------------------------------------------------------------

export function hoursText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours > 0 ? `${hours}h${rest ? ` ${rest}m` : ""}` : `${rest}m`;
}

function readMinutes(args: Record<string, unknown>): number | null {
  if (args.minutes !== undefined) {
    const minutes = Number(args.minutes);
    return Number.isFinite(minutes) && minutes > 0 && minutes <= 24 * 60 ? Math.round(minutes) : null;
  }
  const hours = Number(args.hours);
  return Number.isFinite(hours) && hours > 0 && hours <= 24 ? Math.round(hours * 60) : null;
}

function runTime(book: BusinessBook, args: Record<string, unknown>, today: string, nowIso: string, save: () => void): BusinessResult {
  const action = readText(args.action, 20)?.toLowerCase() ?? "list";

  if (action === "start") {
    const client = readText(args.client) ?? "General";
    if (book.running) return { ok: false, content: `A timer is already running for ${book.running.client}${book.running.description ? ` (${book.running.description})` : ""}, started ${book.running.startedAt}. Stop it first.` };
    book.running = { client, description: readText(args.description) ?? "", startedAt: nowIso };
    save();
    return { ok: true, content: `Timer started for ${client}${book.running.description ? `: ${book.running.description}` : ""}.` };
  }

  if (action === "stop") {
    if (!book.running) return { ok: false, content: "No timer is running." };
    const started = new Date(book.running.startedAt).getTime();
    const minutes = Math.max(1, Math.round((new Date(nowIso).getTime() - started) / 60000));
    const entry = { id: newId("time"), on: today, minutes: Math.min(minutes, 24 * 60), client: book.running.client, description: book.running.description || "Work" };
    book.time.push(entry);
    book.running = undefined;
    save();
    return { ok: true, content: `Timer stopped: ${hoursText(entry.minutes)} for ${entry.client} (${entry.description}).` };
  }

  if (action === "add") {
    const minutes = readMinutes(args);
    if (minutes === null) return { ok: false, content: "track_time add needs the time as hours (1.5) or minutes (90), up to 24 hours. Nothing was logged." };
    const day = readDay(args.date, today);
    if (!day.ok) return { ok: false, content: day.reason };
    const entry = { id: newId("time"), on: day.day, minutes, client: readText(args.client) ?? "General", description: readText(args.description) ?? "Work" };
    book.time.push(entry);
    save();
    return { ok: true, content: `Logged ${hoursText(minutes)} for ${entry.client} on ${entry.on}: ${entry.description}.` };
  }

  const period = readPeriod(args.period ?? args.month);
  if (!period.ok) return { ok: false, content: period.reason };
  const clientFilter = readText(args.client);
  const entries = book.time
    .filter((t) => inPeriod(t.on, period.prefix) && (!clientFilter || flatten(t.client).includes(flatten(clientFilter))))
    .sort((a, b) => a.on.localeCompare(b.on));

  if (action === "list") {
    const running = book.running ? [`Running now: ${book.running.client}${book.running.description ? ` - ${book.running.description}` : ""} since ${book.running.startedAt}`] : [];
    if (entries.length === 0) return { ok: true, content: [`No time logged for ${period.label}${clientFilter ? ` and ${clientFilter}` : ""}.`, ...running].join("\n") };
    return { ok: true, content: [`${plural(entries.length, "entry")} for ${period.label}:`, ...entries.slice(-40).map((t) => `${t.on} | ${hoursText(t.minutes)} | ${t.client} | ${t.description}`), ...running].join("\n") };
  }

  if (action === "report") {
    if (entries.length === 0) return { ok: true, content: `No time logged for ${period.label}, so there is nothing to total.` };
    const byClient = new Map<string, number>();
    for (const entry of entries) byClient.set(entry.client, (byClient.get(entry.client) ?? 0) + entry.minutes);
    const rate = args.rate === undefined ? null : readCents(args.rate);
    if (args.rate !== undefined && rate === null) return { ok: false, content: "rate is the price of one hour, a positive amount like 85." };
    const total = entries.reduce((sum, t) => sum + t.minutes, 0);
    const rows = [...byClient.entries()].sort((a, b) => b[1] - a[1]).map(([client, minutes]) => `${client}: ${hoursText(minutes)}${rate ? ` = ${money(Math.round((minutes * rate) / 60))}` : ""}`);
    return { ok: true, content: [`Time for ${period.label}: ${hoursText(total)} in all${rate ? `, ${money(Math.round((total * rate) / 60))} at ${money(rate)}/hour` : ""}.`, ...rows].join("\n") };
  }

  return { ok: false, content: `track_time does not do "${action}": use start, stop, add, list or report.` };
}

// ---- removing ------------------------------------------------------------------------------

function runRemove(book: BusinessBook, args: Record<string, unknown>, save: () => void): BusinessResult {
  const what = readText(args.what, 12)?.toLowerCase();
  const reference = readText(args.reference, 80);
  if (!what || !reference) return { ok: false, content: "remove_business_record needs what (contact, ledger or time) and reference (the contact's name, or the entry's line number from its list). Nothing was removed." };

  if (what === "contact") {
    const found = findContact(book, reference);
    if (found.kind === "none") return { ok: false, content: `No contact matches "${reference}". Nothing was removed.` };
    if (found.kind === "several") return { ok: false, content: `"${reference}" could mean any of these - ask which, and give the full name:\n${found.matches.map((c) => c.name).join("\n")}` };
    book.contacts = book.contacts.filter((c) => c.id !== found.contact.id);
    save();
    return { ok: true, content: `Removed from your contacts: ${found.contact.name}` };
  }

  if (what === "ledger" || what === "time") {
    const list = what === "ledger" ? book.ledger : book.time;
    // By the entry's position, counted from the newest: "1" is the last one entered, which is what "undo that" means.
    const fromEnd = /^(?:last|latest|newest)$/i.test(reference) ? 1 : Number(reference);
    if (!Number.isInteger(fromEnd) || fromEnd < 1 || fromEnd > list.length) return { ok: false, content: `Give "last", or a number from 1 (the newest entry) to ${list.length || 0}. Nothing was removed.` };
    const target = list[list.length - fromEnd];
    if (what === "ledger") book.ledger = book.ledger.filter((e) => e.id !== target.id);
    else book.time = book.time.filter((t) => t.id !== target.id);
    save();
    const entry = target as LedgerEntry & { minutes?: number };
    return { ok: true, content: `Removed from the ${what === "ledger" ? "ledger" : "time log"}: ${entry.on} - ${what === "ledger" ? `${money(entry.cents)} ${entry.description}` : `${hoursText(entry.minutes ?? 0)} ${(target as { client: string }).client}`}` };
  }

  return { ok: false, content: `remove_business_record cannot remove "${what}": it is contact, ledger or time. A quote or invoice is voided with manage_invoices, never deleted.` };
}

// ---- the one entry point -------------------------------------------------------------------

/** Runs one of the business tools against the caller's book. A change that is refused saves nothing. */
export function runBusinessTool(name: BusinessToolName, args: Record<string, unknown>, access: BusinessAccess, now: Date): BusinessResult {
  const book = access.read();
  const today = dayOf(now);
  let dirty = false;
  const save = () => { dirty = true; };
  let result: BusinessResult;
  switch (name) {
    case "manage_contacts": result = runContacts(book, args, today, save); break;
    case "manage_invoices": result = runInvoices(book, args, today, save); break;
    case "manage_ledger": result = runLedger(book, args, today, save); break;
    case "track_time": result = runTime(book, args, today, now.toISOString(), save); break;
    case "remove_business_record": result = runRemove(book, args, save); break;
  }
  if (dirty && result.ok) access.write(book);
  return result;
}
