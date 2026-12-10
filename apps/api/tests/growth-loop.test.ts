import test from "node:test";
import assert from "node:assert/strict";
import { fakeEngine, type ScriptedReply } from "./helpers/fakeEngine.js";

// The growth tools through the real agent loop: offered for a goals / flashcards / career request and withheld from
// everything else, run when the model asks, their own lines forced into the answer, and the one destructive tool
// refused without a yes. The model here is scripted; the loop, the registry, the gating and the records are real.

process.env.ASSIST_GROWTH_PERSIST = "off";

const { availableTools, runTool } = await import("../src/services/agentTools.js");
const { runAgent } = await import("../src/services/agentLoop.js");
const { memoryGrowthAccess } = await import("../src/services/growthTools.js");
const { permissionLevelOf } = await import("../src/services/toolPermissions.js");
const { wantsGrowth, wantsBusiness } = await import("../src/services/actionIntent.js");
const { actionAskedFor } = await import("../src/services/requiredAction.js");

const names = (tools: Array<{ function: { name: string } }>) => tools.map((entry) => entry.function.name);
const growthNames = ["manage_goals", "study_cards", "career_log", "remove_growth_record"];

async function run(question: string, replies: ScriptedReply[], growth = memoryGrowthAccess()) {
  const engine = await fakeEngine({ models: ["llama3.1-8b"], reply: replies });
  const config = { baseUrl: engine.baseUrl, model: "llama3.1:8b", modelFromEnv: true, timeoutMs: 5000 };
  try {
    return { result: await runAgent(config, question, { memories: [], knowledge: [], growth, now: () => new Date(2026, 11, 10, 12, 0) } as never), engine, growth };
  } finally {
    engine.server.close();
  }
}

test("offered for goals, flashcards and the career log, and for nothing else", () => {
  for (const yes of [
    "set a goal to learn Spanish by June", "add a goal: run a half marathon", "what are my goals?", "mark my goal of getting certified as done",
    "tick off the first milestone on my AWS goal", "how am I doing on my goals", "track my progress on the portfolio goal",
    "make flashcards for the Spanish verbs", "quiz me on my flashcards", "review my cards", "test me on the capitals", "add cards about photosynthesis",
    "log an achievement: shipped the checkout redesign", "add that to my brag doc", "what are my achievements this year", "update my TypeScript skill level to 4",
    "prepare for my performance review"
  ]) assert.equal(wantsGrowth(yes), true, yes);
  for (const no of [
    "what is a SMART goal?", "explain spaced repetition", "build me a flashcard app", "he scored two goals in the match", "the goalkeeper saved it",
    "write a cover letter for a marketing job", "add 2 and 2", "make an invoice for Dana", "what's on my calendar", "remind me to call the bank",
    "tell me a joke", "give me ideas for career goals", "what should my goals be this year", "look up the latest news on the housing bill"
  ]) assert.equal(wantsGrowth(no), false, no);
  // The two families do not claim each other's requests.
  assert.equal(wantsBusiness("set a goal to learn Spanish by June"), false);
  assert.equal(wantsGrowth("make an invoice for Dana Reyes: logo design 450"), false);
  assert.deepEqual(actionAskedFor("quiz me on my flashcards")?.tools, ["manage_goals", "study_cards", "career_log"]);
});

test("the tools are offered to the model for a growth request and withheld otherwise; a question may not change them", async () => {
  const asked = await run("make flashcards for the Spanish verbs", [{ message: { content: "Sure." } }]);
  for (const name of ["manage_goals", "study_cards", "career_log"]) assert.ok(names(asked.engine.chats[0]?.tools ?? []).includes(name), name);
  const other = await run("list three facts about the moon", [{ message: { content: "It has no air." } }]);
  for (const name of growthNames) assert.equal(names(other.engine.chats[0]?.tools ?? []).includes(name), false, name);
  assert.ok(names(availableTools(true)).includes("study_cards"));
  const withheld = names(availableTools(true, { growth: false }));
  for (const name of growthNames) assert.equal(withheld.includes(name), false, name);
  const onlyAsking = names(availableTools(false, { writes: false, growth: true }));
  for (const name of growthNames) assert.equal(onlyAsking.includes(name), false, name);
});

test("cards the model adds are really there, and the answer names them", async () => {
  const { result, growth } = await run("make flashcards for the Spanish verbs: hablar means to speak, comer means to eat", [
    { message: { content: "", tool_calls: [{ function: { name: "study_cards", arguments: { action: "add", deck: "Spanish verbs", cards: "hablar | to speak\ncomer | to eat" } } }] } },
    { message: { content: "Made you some cards!" } }
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.toolsUsed.map((used) => used.name), ["study_cards"]);
  assert.match(result.text, /Added 2 cards to Spanish verbs/);
  assert.equal(growth.book().cards.length, 2);
});

test("a goal set, then a milestone ticked, in one request", async () => {
  const { result, growth } = await run("set a goal to get AWS certified with three milestones and tick the first", [
    { message: { content: "", tool_calls: [{ function: { name: "manage_goals", arguments: { action: "add", title: "Get AWS certified", milestones: "Finish the course\nPractice exams\nBook the exam" } } }] } },
    { message: { content: "", tool_calls: [{ function: { name: "manage_goals", arguments: { action: "progress", goal: "G1", milestone: "1" } } }] } },
    { message: { content: "Done." } }
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(growth.book().goals[0].progress, 33);
  assert.match(result.text, /Now 33%/);
});

test("deleting a record is level 3 and is refused without a yes", async () => {
  assert.equal(permissionLevelOf("remove_growth_record"), 3);
  for (const name of ["manage_goals", "study_cards", "career_log"]) assert.equal(permissionLevelOf(name), 2, name);
  const growth = memoryGrowthAccess();
  await runTool({ name: "manage_goals", arguments: { action: "add", title: "Learn Rust" } }, { memories: [], knowledge: [], growth } as never);
  const refused = await runTool({ name: "remove_growth_record", arguments: { what: "goal", reference: "Rust" } }, { memories: [], knowledge: [], growth, confirmedActions: new Set() } as never);
  assert.equal(growth.book().goals.length, 1, `it was not removed without asking: ${refused.content}`);
  const allowed = await runTool({ name: "remove_growth_record", arguments: { what: "goal", reference: "Rust" } }, { memories: [], knowledge: [], growth, confirmedActions: new Set(["remove_growth_record"]) } as never);
  assert.equal(allowed.ok, true, allowed.content);
  assert.equal(growth.book().goals.length, 0);
});

test("with no records to reach, the tool says so rather than pretend", async () => {
  const result = await runTool({ name: "study_cards", arguments: { action: "decks" } }, { memories: [], knowledge: [] } as never);
  assert.equal(result.ok, false);
  assert.match(result.content, /no professional-development records/i);
});

test("the business tools and the growth tools each reach only their own records", async () => {
  // A stacked list of cases once sent the business tools to the growth handler. Each family is run with only its own access.
  const growthOnly = await runTool({ name: "manage_invoices", arguments: { action: "list" } }, { memories: [], knowledge: [], growth: memoryGrowthAccess() } as never);
  assert.match(growthOnly.content, /no business books/i);
  const { memoryBusinessAccess } = await import("../src/services/businessTools.js");
  const businessOnly = await runTool({ name: "manage_goals", arguments: { action: "list" } }, { memories: [], knowledge: [], business: memoryBusinessAccess() } as never);
  assert.match(businessOnly.content, /no professional-development records/i);
  const both = { memories: [], knowledge: [], business: memoryBusinessAccess(), growth: memoryGrowthAccess() } as never;
  assert.match((await runTool({ name: "manage_invoices", arguments: { action: "list" } }, both)).content, /invoice/i);
  assert.match((await runTool({ name: "manage_goals", arguments: { action: "list" } }, both)).content, /goals/i);
});
