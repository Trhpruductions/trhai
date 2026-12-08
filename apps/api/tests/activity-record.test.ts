import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

// The record of what AETHQORIN did (TASKS P6-3): every tool that ran, every action
// held for a yes and the answer - kept per person, without a tool's arguments or
// results, readable at /v1/activity and removed with the person's data.

delete process.env.TRHAI_AUTHORITY;

const activity = await import("../src/services/activityRecord.js");
const { runTool } = await import("../src/services/agentTools.js");
const { runAssistantOrchestrator } = await import("../src/services/orchestrator.js");
const { resetPendingConfirmations } = await import("../src/services/pendingConfirmation.js");
const { eraseSubject, buildExport, heldBy } = await import("../src/services/privacy.js");
const { createApp } = await import("../src/server.js");

test.beforeEach(() => {
  activity.resetActivity();
  resetPendingConfirmations();
});

test("an entry keeps the tool, the outcome and the time - nothing a tool was given", () => {
  activity.recordActivity("person-a", {
    tool: "send_email",
    outcome: "held",
    action: "Send this email",
    // Not part of the type, and exactly what must never be kept.
    ...({ arguments: { to: "someone", body: "private words" }, result: "sent" } as object)
  } as Parameters<typeof activity.recordActivity>[1], new Date("2026-12-03T10:00:00Z"));
  const [entry] = activity.listActivity("person-a");
  assert.deepEqual(entry, { at: "2026-12-03T10:00:00.000Z", tool: "send_email", outcome: "held", action: "Send this email" });
  assert.equal(JSON.stringify(entry).includes("private words"), false);
});

test("each person sees their own record, newest first; past the record's size nothing is dropped", () => {
  const total = activity.maxEntriesPerPerson + activity.archiveBatch + 5;
  for (let index = 0; index < total; index += 1) {
    activity.recordActivity("person-a", { tool: `tool_${index}`, outcome: "ran" }, new Date(Date.UTC(2026, 11, 3, 0, 0, index)));
  }
  activity.recordActivity("person-b", { tool: "read_file", outcome: "ran" });
  const mine = activity.listActivity("person-a");
  assert.equal(mine.length, activity.maxEntriesPerPerson, "a screenful at a time");
  assert.equal(mine[0].tool, `tool_${total - 1}`, "newest first");
  assert.equal(mine.some((entry) => entry.tool === "read_file"), false, "never another person's");
  assert.equal(activity.listActivity("person-a", { limit: 3 }).length, 3);

  // The owner, 2026-12-08: "remember everything". The oldest are archived, not gone.
  const everything = activity.listActivity("person-a", { everything: true });
  assert.equal(everything.length, total);
  assert.equal(everything.at(-1)?.tool, "tool_0");
  assert.equal(activity.countActivity("person-a"), total);

  // Paging back from the oldest shown reaches into the archive, in order, with nothing repeated.
  const older = activity.listActivity("person-a", { before: mine.at(-1)?.at, shownAtBefore: 1 });
  assert.equal(older.length, total - activity.maxEntriesPerPerson);
  assert.equal(older[0].tool, `tool_${total - activity.maxEntriesPerPerson - 1}`);
  assert.equal(older.at(-1)?.tool, "tool_0");
  assert.deepEqual([...mine, ...older].map((entry) => entry.tool), everything.map((entry) => entry.tool));
});

test("paging never skips or repeats entries made in the same millisecond", () => {
  const at = new Date("2026-12-04T12:00:00Z");
  for (let index = 0; index < 7; index += 1) activity.recordActivity("person-t", { tool: `same_${index}`, outcome: "ran" }, at);
  activity.recordActivity("person-t", { tool: "earlier", outcome: "ran" }, new Date("2026-12-04T11:00:00Z"));
  // As the screen does it: `before` the oldest shown, and how many at that time are on screen.
  const shown: Array<{ at: string; tool: string }> = [];
  let page = activity.listActivity("person-t", { limit: 3 });
  while (page.length) {
    shown.push(...page);
    const oldest = page.at(-1)!.at;
    page = activity.listActivity("person-t", { limit: 3, before: oldest, shownAtBefore: shown.filter((entry) => entry.at === oldest).length });
  }
  const tools = shown.map((entry) => entry.tool);
  assert.deepEqual(tools, activity.listActivity("person-t", { everything: true }).map((entry) => entry.tool));
  assert.equal(new Set(tools).size, 8);
});

test("the archive spans months, is encrypted on disk, and is read back across them", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { looksEncrypted } = await import("../src/services/dataInventory.js");
  const { dataFile } = await import("../src/services/dataDirectory.js");
  const path = (await import("node:path")).default;
  const total = activity.maxEntriesPerPerson + activity.archiveBatch;
  // Two a day from 1 October: the archived oldest hundred fall in October and November.
  for (let index = 0; index < total; index += 1) {
    activity.recordActivity("person-m", { tool: "read_file", outcome: "ran" }, new Date(Date.UTC(2026, 9, 1) + index * 12 * 3600_000));
  }
  const root = path.join(path.dirname(process.env.ASSIST_ACTIVITY_FILE ?? dataFile("activity-record.json")), "activity-archive");
  const folders = readdirSync(root);
  assert.ok(folders.every((name) => /^[0-9a-f]{24}$/.test(name)), "folders are named by a hash, never by the session id");
  const files = folders.flatMap((folder) => readdirSync(path.join(root, folder)).map((name) => path.join(root, folder, name)));
  assert.deepEqual(files.map((file) => path.basename(file)).sort(), ["2026-10.json", "2026-11.json"]);
  for (const file of files) {
    assert.equal(looksEncrypted(file), true);
    assert.equal(readFileSync(file, "utf8").includes("read_file"), false);
  }
  const everything = activity.listActivity("person-m", { everything: true });
  assert.equal(everything.length, total);
  assert.equal(everything.at(-1)?.at, new Date(Date.UTC(2026, 9, 1)).toISOString());
  for (let index = 1; index < everything.length; index += 1) assert.ok(everything[index - 1].at >= everything[index].at, "newest first throughout");
});

test("a schedule's runs are the PC's, marked unwatched, and reached only by asking for them", () => {
  activity.recordActivity("schedule:abc", { tool: "web_search", outcome: "ran" });
  activity.recordActivity(undefined, { tool: "make_picture", outcome: "ran" });
  activity.recordActivity("person-a", { tool: "read_file", outcome: "ran" });

  assert.deepEqual(activity.listActivity("person-a").map((entry) => entry.tool), ["read_file"]);
  const all = activity.listActivity("person-a", { includeMachine: true });
  assert.equal(all.length, 3);
  assert.equal(all.find((entry) => entry.tool === "web_search")?.unattended, true);

  // A session id is whatever a client sends: naming the PC's key reads and erases nothing.
  assert.deepEqual(activity.listActivity(activity.machineKey), []);
  assert.deepEqual(activity.listActivity("schedule:abc"), []);
  assert.equal(activity.eraseActivity(activity.machineKey), 0);
  assert.equal(activity.listActivity(undefined, { includeMachine: true }).length, 2, "still there");
  assert.equal(activity.eraseMachineActivity(), 2);
});

test("a tool run through runTool is recorded under the session, with how long it took", async () => {
  const ran = await runTool({ name: "calculate", arguments: { expression: "2 + 2" } }, { memories: [], knowledge: [], sessionId: "person-c" });
  assert.equal(ran.ok, true, ran.content);
  const [entry] = activity.listActivity("person-c");
  assert.equal(entry.tool, "calculate");
  assert.equal(entry.outcome, "ran");
  assert.equal(typeof entry.durationMs, "number");
  assert.equal(entry.action, undefined);
});

test("a held action, then the answer, are recorded in the words the person was asked", async () => {
  let memories = [{ id: "m1", body: "my printer is on the second floor" }];
  const ask = (userMessage: string) => runAssistantOrchestrator({
    mode: "general",
    userMessage,
    sessionId: "person-d",
    memoryContext: memories.map((memory) => ({ id: memory.id, title: memory.body, body: memory.body })),
    listMemories: () => memories,
    forgetMemory: (id: string) => {
      memories = memories.filter((memory) => memory.id !== id);
      return true;
    },
    forgetAllMemories: () => 0
  });

  await ask("forget that my printer is on the second floor");
  await ask("yes");
  await ask("forget my printer");
  memories = [{ id: "m2", body: "my printer is on the third floor" }];
  await ask("forget that my printer is on the third floor");
  await ask("no, keep it");

  const answers = activity.listActivity("person-d").reverse().filter((entry) => entry.tool === "forget");
  assert.deepEqual(answers.map((entry) => entry.outcome), ["held", "approved", "held", "declined"]);
  for (const entry of answers) assert.equal(entry.action, "Forget this saved memory");
  assert.equal(JSON.stringify(answers).includes("printer"), false, "the memory itself is not in the record");
});

test("an erasure of the person's data removes their record; the whole copy's removes the schedules'", () => {
  activity.recordActivity("person-e", { tool: "read_file", outcome: "ran" });
  activity.recordActivity("schedule:x", { tool: "web_search", outcome: "ran" });
  const subject = { key: "person-e", account: null };

  assert.equal(heldBy(subject, { wholeCopy: true }).activity, 1);
  const copy = buildExport(subject, { wholeCopy: true });
  assert.deepEqual(copy.activity.map((entry) => entry.tool).sort(), ["read_file", "web_search"]);
  assert.deepEqual(buildExport(subject, { wholeCopy: false }).activity.map((entry) => entry.tool), ["read_file"]);

  const own = eraseSubject(subject, { ownData: true, wholeCopy: false, license: false, account: false });
  assert.equal(own.removed.activity, 1);
  assert.deepEqual(activity.listActivity("person-e"), []);
  assert.equal(activity.listActivity(undefined, { includeMachine: true }).length, 1, "the schedules' runs were not the person's to erase");

  const whole = eraseSubject(subject, { ownData: false, wholeCopy: true, license: false, account: false });
  assert.equal(whole.removed.scheduleActivity, 1);
  assert.deepEqual(activity.listActivity(undefined, { includeMachine: true }), []);
});

test("a person moved out of the record to make room is archived, not erased; erasing them removes the archive", () => {
  activity.recordActivity("person-old", { tool: "read_file", outcome: "ran" }, new Date("2026-01-05T09:00:00Z"));
  // Two hundred more people, so the least recently seen is moved out of the record.
  for (let index = 0; index < 200; index += 1) activity.recordActivity(`person-${index}`, { tool: "web_search", outcome: "ran" });
  assert.deepEqual(activity.listActivity("person-old").map((entry) => entry.tool), ["read_file"], "still there, from the archive");
  assert.equal(activity.countActivity("person-old"), 1);

  const copy = buildExport({ key: "person-old", account: null }, { wholeCopy: false });
  assert.deepEqual(copy.activity.map((entry) => entry.tool), ["read_file"], "a copy of their data includes it");

  assert.equal(activity.eraseActivity("person-old"), 1);
  assert.deepEqual(activity.listActivity("person-old", { everything: true }), [], "erased means gone, archive too");
});

test("an erasure removes the archived entries with the record", () => {
  const total = activity.maxEntriesPerPerson + activity.archiveBatch;
  for (let index = 0; index < total; index += 1) activity.recordActivity("person-z", { tool: "read_file", outcome: "ran" });
  for (let index = 0; index < total; index += 1) activity.recordActivity("schedule:z", { tool: "web_search", outcome: "ran" });
  const subject = { key: "person-z", account: null };
  assert.equal(heldBy(subject, { wholeCopy: false }).activity, total);
  assert.equal(buildExport(subject, { wholeCopy: true }).activity.length, total * 2);

  assert.equal(eraseSubject(subject, { ownData: true, wholeCopy: false, license: false, account: false }).removed.activity, total);
  assert.deepEqual(activity.listActivity("person-z", { everything: true }), []);
  assert.equal(eraseSubject(subject, { ownData: false, wholeCopy: true, license: false, account: false }).removed.scheduleActivity, total);
  assert.deepEqual(activity.listActivity(undefined, { includeMachine: true, everything: true }), []);
});

test("GET /v1/activity gives the session its own record, with the schedules' on a copy that is theirs", async () => {
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  type Reply = { data: { includesSchedules: boolean; more: boolean; entries: Array<{ tool: string; at: string }> } };
  const read = async (route: string) => (await (await fetch(`${base}${route}`)).json()) as Reply;
  try {
    activity.recordActivity("person-f", { tool: "read_file", outcome: "ran" });
    activity.recordActivity("person-g", { tool: "delete_file", outcome: "held", action: "Delete this file" });
    activity.recordActivity("schedule:y", { tool: "web_search", outcome: "ran" });

    const mine = await read("/v1/activity?sessionId=person-f");
    assert.equal(mine.data.includesSchedules, true);
    assert.deepEqual(mine.data.entries.map((entry) => entry.tool).sort(), ["read_file", "web_search"]);

    const limited = await read("/v1/activity?sessionId=person-f&limit=1");
    assert.equal(limited.data.entries.length, 1);
    assert.equal(limited.data.more, true, "there is more to show");

    // Showing older: `before` the oldest shown, until nothing is left.
    // The two were made in the same millisecond or nearly: shownAtBefore keeps a page from skipping either.
    const oldest = limited.data.entries[0].at;
    const older = await read(`/v1/activity?sessionId=person-f&limit=1&before=${encodeURIComponent(oldest)}&shownAtBefore=1`);
    assert.equal(older.data.entries.length, 1);
    assert.notDeepEqual(older.data.entries, limited.data.entries);
    assert.equal(older.data.more, false);
    assert.equal((await read("/v1/activity?sessionId=person-f&before=not-a-time")).data.entries.length, 2, "a nonsense time is ignored");

    // A fact saved from the person's own words in chat is listed too, though no tool call made it.
    const said = await fetch(`${base}/v1/assist`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "person-i", message: "remember that my bike is green" })
    });
    assert.equal(said.status, 200, await said.text());
    assert.ok((await read("/v1/activity?sessionId=person-i")).data.entries.some((entry) => entry.tool === "remember"));

    const nobody = await read("/v1/activity");
    assert.deepEqual(nobody.data.entries.filter((entry) => entry.tool === "delete_file"), [], "no session sees no one else's");
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("the record is kept encrypted on disk; a burst is written once, an erasure at once", async () => {
  const { dataFile } = await import("../src/services/dataDirectory.js");
  const { readProtectedJsonFile } = await import("../src/services/protectedJson.js");
  const { looksEncrypted } = await import("../src/services/dataInventory.js");
  const file = process.env.ASSIST_ACTIVITY_FILE ?? dataFile("activity-record.json");
  const people = () => (readProtectedJsonFile(file) as { people: Array<{ key: string; entries: unknown[] }> }).people;

  activity.recordActivity("person-h", { tool: "read_file", outcome: "ran" });
  activity.recordActivity("person-h", { tool: "write_file", outcome: "ran" });
  activity.flushActivity();
  assert.equal(looksEncrypted(file), true);
  assert.equal(people().find((person) => person.key === "person-h")?.entries.length, 2);

  activity.eraseActivity("person-h");
  assert.equal(people().some((person) => person.key === "person-h"), false, "gone from the file without waiting");
});
