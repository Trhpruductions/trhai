import assert from "node:assert/strict";
import test from "node:test";
import { memoryBusinessAccess, money, readCents, runBusinessTool, totalCents, findInvoice, hoursText } from "../src/services/businessTools.js";

const day = (iso: string) => new Date(`${iso}T12:00:00`);
const run = (access: ReturnType<typeof memoryBusinessAccess>, name: Parameters<typeof runBusinessTool>[0], args: Record<string, unknown>, when = "2026-12-10") =>
  runBusinessTool(name, args, access, day(when));

test("money is read and shown to the cent, and never guessed", () => {
  assert.equal(readCents("$1,200.50"), 120050);
  assert.equal(readCents(49.99), 4999);
  assert.equal(readCents("12"), 1200);
  assert.equal(readCents(-5), null);
  assert.equal(readCents("12.345"), null);
  assert.equal(readCents("twelve"), null);
  assert.equal(readCents(0), null);
  assert.equal(money(120050), "$1,200.50");
  assert.equal(money(5), "$0.05");
});

test("contacts are added once, found by part of a name, and updated", () => {
  const access = memoryBusinessAccess();
  assert.match(run(access, "manage_contacts", { action: "list" }).content, /no contacts/i);
  assert.equal(run(access, "manage_contacts", { action: "add", name: "Dana Reyes", company: "Reyes Roofing", email: "dana@reyes.example" }).ok, true);
  assert.match(run(access, "manage_contacts", { action: "add", name: "dana reyes" }).content, /Already in your contacts/);
  assert.equal(access.book().contacts.length, 1);
  assert.match(run(access, "manage_contacts", { action: "find", name: "roofing" }).content, /Dana Reyes/);
  assert.match(run(access, "manage_contacts", { action: "update", name: "Dana", phone: "401-555-0100" }).content, /Updated Dana Reyes \(phone\)/);
  assert.equal(access.book().contacts[0].phone, "401-555-0100");
  run(access, "manage_contacts", { action: "add", name: "Dan Smith" });
  const ambiguous = run(access, "manage_contacts", { action: "update", name: "Dan", notes: "x" });
  assert.equal(ambiguous.ok, false);
  assert.match(ambiguous.content, /could mean any of these/);
});

test("an invoice adds up to the cent, is numbered, and a quote counts on its own", () => {
  const access = memoryBusinessAccess();
  const made = run(access, "manage_invoices", {
    action: "create", client: "Reyes Roofing", tax_percent: 7, due_days: 14,
    items: [{ description: "Logo design", quantity: 1, price: 450 }, { description: "Revisions", quantity: 3, price: "33.33" }]
  });
  assert.equal(made.ok, true);
  const invoice = access.book().invoices[0];
  assert.equal(invoice.number, "INV-0001");
  assert.equal(invoice.dueOn, "2026-12-24");
  // 450.00 + 3 x 33.33 = 549.99; 7% of that is 38.4993 -> 38.50; total 588.49
  assert.equal(totalCents(invoice), 58849);
  assert.match(made.content, /Total: \$588\.49/);
  const quote = run(access, "manage_invoices", { action: "create", kind: "quote", client: "Acme", items: [{ description: "Site", price: 1000 }] });
  assert.match(quote.content, /QUO-0001/);
  assert.equal(access.book().invoices.length, 2);
});

test("items can be written one per line as description | quantity | price", () => {
  const access = memoryBusinessAccess();
  const made = run(access, "manage_invoices", { action: "create", client: "Acme", items: "Logo design | 1 | 450\nRevisions | 3 | 33.33\n- Stickers | 12.50" });
  assert.equal(made.ok, true, made.content);
  assert.deepEqual(access.book().invoices[0].lines.map((l) => [l.description, l.quantity, l.unitCents]), [["Logo design", 1, 45000], ["Revisions", 3, 3333], ["Stickers", 1, 1250]]);
  assert.equal(run(access, "manage_invoices", { action: "create", client: "Acme", items: "Just words" }).ok, false);
});

test("a refused invoice saves nothing and says why", () => {
  const access = memoryBusinessAccess();
  for (const args of [
    { action: "create", items: [{ description: "x", price: 5 }] },
    { action: "create", client: "A", items: [] },
    { action: "create", client: "A", items: [{ description: "x" }] },
    { action: "create", client: "A", items: [{ description: "x", price: -5 }] },
    { action: "create", client: "A", items: [{ description: "x", price: 5, quantity: 0 }] },
    { action: "create", client: "A", tax_percent: 150, items: [{ description: "x", price: 5 }] },
    { action: "create", client: "A", date: "2026-02-31", items: [{ description: "x", price: 5 }] }
  ]) {
    const result = run(access, "manage_invoices", args);
    assert.equal(result.ok, false, JSON.stringify(args));
  }
  assert.equal(access.book().invoices.length, 0);
  assert.equal(access.book().nextInvoice, 1);
});

test("marking an invoice paid enters the income once", () => {
  const access = memoryBusinessAccess();
  run(access, "manage_invoices", { action: "create", client: "A", items: [{ description: "Work", price: 200 }] });
  const paid = run(access, "manage_invoices", { action: "mark", number: "inv 1", status: "paid" });
  assert.match(paid.content, /entered as income/);
  assert.equal(access.book().ledger.length, 1);
  run(access, "manage_invoices", { action: "mark", number: "INV-0001", status: "open" });
  run(access, "manage_invoices", { action: "mark", number: "INV-0001", status: "paid" });
  assert.equal(access.book().ledger.length, 1, "paid twice is still one payment");
  assert.equal(run(access, "manage_invoices", { action: "void", number: "INV-0001" }).ok, false, "a paid invoice is not voided");
});

test("a quote becomes an invoice with a fresh number; a voided number is not reused", () => {
  const access = memoryBusinessAccess();
  run(access, "manage_invoices", { action: "create", kind: "quote", client: "A", items: [{ description: "Job", price: 300 }] });
  const converted = run(access, "manage_invoices", { action: "convert", number: "QUO-0001" });
  assert.match(converted.content, /became invoice INV-0001/);
  assert.equal(findInvoice(access.book(), "QUO-1")?.status, "accepted");
  assert.equal(run(access, "manage_invoices", { action: "mark", number: "QUO-0001", status: "paid" }).ok, false);
  run(access, "manage_invoices", { action: "void", number: "INV-0001" });
  const next = run(access, "manage_invoices", { action: "create", client: "B", items: [{ description: "Job", price: 10 }] });
  assert.match(next.content, /INV-0002/);
});

test("overdue lists only open invoices past their due day", () => {
  const access = memoryBusinessAccess();
  run(access, "manage_invoices", { action: "create", client: "Late", due_on: "2026-11-01", items: [{ description: "x", price: 100 }] }, "2026-10-01");
  run(access, "manage_invoices", { action: "create", client: "Fine", due_on: "2027-01-01", items: [{ description: "x", price: 100 }] }, "2026-10-01");
  const overdue = run(access, "manage_invoices", { action: "list", which: "overdue" });
  assert.match(overdue.content, /Late/);
  assert.doesNotMatch(overdue.content, /Fine/);
});

test("the ledger adds, lists and reports by month with the right net", () => {
  const access = memoryBusinessAccess();
  run(access, "manage_ledger", { action: "add", kind: "income", amount: 1500, description: "Website job", client: "A", date: "2026-11-03" });
  run(access, "manage_ledger", { action: "add", kind: "expense", amount: "89.99", category: "Software", description: "Design tool", date: "2026-11-10" });
  run(access, "manage_ledger", { action: "add", kind: "expense", amount: 10, description: "December thing", date: "2026-12-01" });
  const report = run(access, "manage_ledger", { action: "report", period: "2026-11" });
  assert.match(report.content, /Income:   \$1,500\.00/);
  assert.match(report.content, /Expenses: \$89\.99/);
  assert.match(report.content, /Net:      \$1,410\.01/);
  assert.doesNotMatch(report.content, /December/);
  assert.match(run(access, "manage_ledger", { action: "report", period: "all" }).content, /Expenses: \$99\.99/);
  assert.equal(run(access, "manage_ledger", { action: "add", kind: "expense", amount: -4, description: "x" }).ok, false);
  assert.equal(run(access, "manage_ledger", { action: "add", kind: "gift", amount: 4, description: "x" }).ok, false);
  assert.equal(run(access, "manage_ledger", { action: "report", period: "last month" }).ok, false);
  assert.match(run(access, "manage_ledger", { action: "report", period: "2025" }).content, /Nothing was entered/);
});

test("a timer runs, stops into an entry, and hours report by client with an optional rate", () => {
  const access = memoryBusinessAccess();
  assert.equal(run(access, "track_time", { action: "stop" }).ok, false);
  runBusinessTool("track_time", { action: "start", client: "Acme", description: "Wireframes" }, access, new Date("2026-12-10T09:00:00.000Z"));
  assert.equal(run(access, "track_time", { action: "start", client: "Other" }).ok, false, "one timer at a time");
  const stopped = runBusinessTool("track_time", { action: "stop" }, access, new Date("2026-12-10T10:30:00.000Z"));
  assert.match(stopped.content, /1h 30m for Acme/);
  run(access, "track_time", { action: "add", client: "Acme", hours: 2, description: "Build" });
  run(access, "track_time", { action: "add", client: "Beta", minutes: 45 });
  const report = run(access, "track_time", { action: "report", rate: 80 });
  assert.match(report.content, /4h 15m in all, \$340\.00 at \$80\.00\/hour/);
  assert.match(report.content, /Acme: 3h 30m = \$280\.00/);
  assert.equal(run(access, "track_time", { action: "add", hours: 30 }).ok, false);
  assert.equal(hoursText(45), "45m");
});

test("removing is its own tool, takes the newest entry by number, and never deletes a quote", () => {
  const access = memoryBusinessAccess();
  run(access, "manage_ledger", { action: "add", kind: "income", amount: 10, description: "first" });
  run(access, "manage_ledger", { action: "add", kind: "income", amount: 20, description: "second" });
  assert.equal(run(access, "remove_business_record", { what: "ledger", reference: "last" }).ok, true);
  assert.deepEqual(access.book().ledger.map((e) => e.description), ["first"]);
  assert.equal(run(access, "remove_business_record", { what: "ledger", reference: "9" }).ok, false);
  assert.equal(run(access, "remove_business_record", { what: "invoice", reference: "1" }).ok, false);
  run(access, "manage_contacts", { action: "add", name: "Dana Reyes" });
  assert.equal(run(access, "remove_business_record", { what: "contact", reference: "Dana" }).ok, true);
  assert.equal(access.book().contacts.length, 0);
});

test("the business tools are offered for business requests and kept out of everything else", async () => {
  const { wantsBusiness } = await import("../src/services/actionIntent.js");
  for (const yes of [
    "Make an invoice for Dana Reyes: logo design 450 and 3 revisions at 33.33",
    "create a quote for Acme for a new website, $2,400",
    "send a quote to Brightside Dental",
    "what invoices are overdue?",
    "show my unpaid invoices",
    "mark invoice 3 as paid",
    "convert quote 2 into an invoice",
    "log an expense of $89.99 for design software",
    "record my income from the website job",
    "I spent $45 on gas for the delivery",
    "a client paid me $500 today",
    "how much did I make in November?",
    "what were my expenses this month",
    "start the timer for Acme",
    "log 2 hours for Beta on the build",
    "how many hours did I work this week",
    "add Dana Reyes to my contacts",
    "add a new client, Bright Smiles Dental, email info@bright.example",
    "who owes me money?"
  ]) assert.equal(wantsBusiness(yes), true, yes);
  for (const no of [
    "what is an invoice?",
    "explain how a quote differs from an estimate",
    "build me an invoicing app",
    "write an invoice template in Word",
    "give me a famous quote about courage",
    "quote of the day",
    "add 2 and 2",
    "what's the weather today",
    "write a cover letter for a marketing job",
    "remind me to call the bank",
    "what's on my calendar tomorrow",
    "tell me a joke",
    "my client is angry about the delay, how should I reply",
    "add a task to review the budget",
    "look up the latest news on the Rhode Island housing bill and give me sources",
    "pay the electric bill tomorrow",
    "who is Bill Gates"
  ]) assert.equal(wantsBusiness(no), false, no);
});
