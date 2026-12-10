import assert from "node:assert/strict";
import test from "node:test";
import { afterGrade, boxDays, dueCards, memoryGrowthAccess, runGrowthTool } from "../src/services/growthTools.js";

const day = (iso: string) => new Date(`${iso}T12:00:00`);
const run = (access: ReturnType<typeof memoryGrowthAccess>, name: Parameters<typeof runGrowthTool>[0], args: Record<string, unknown>, when = "2026-12-10") =>
  runGrowthTool(name, args, access, day(when));

test("a goal is added with milestones, and its progress follows the milestones ticked", () => {
  const access = memoryGrowthAccess();
  const added = run(access, "manage_goals", { action: "add", title: "Get AWS certified", why: "Move into cloud work", category: "Career", target_on: "2027-03-01", milestones: "Finish the course\nTake two practice exams\n- Book the exam" });
  assert.equal(added.ok, true, added.content);
  assert.match(added.content, /G1 \[0%\] Get AWS certified \(by 2027-03-01\)/);
  assert.equal(access.book().goals[0].milestones.length, 3);
  assert.match(run(access, "manage_goals", { action: "progress", goal: "G1", milestone: "1" }).content, /Now 33%/);
  assert.match(run(access, "manage_goals", { action: "progress", goal: "aws", milestone: "practice exams", note: "Scored 71%" }).content, /Now 67%/);
  assert.equal(access.book().goals[0].checkins.length, 1);
  const unclear = run(access, "manage_goals", { action: "progress", goal: "1", milestone: "exam" });
  assert.equal(unclear.ok, false, "a word that fits two milestones is asked about, not guessed");
  assert.match(unclear.content, /could mean more than one milestone/);
  const finished = run(access, "manage_goals", { action: "progress", goal: "1", milestone: "3" });
  assert.match(finished.content, /Now 100%/);
  assert.match(finished.content, /say complete/);
  assert.equal(run(access, "manage_goals", { action: "progress", goal: "G1", percent: 50 }).ok, false, "a goal with milestones is not given a percent by hand");
  assert.match(run(access, "manage_goals", { action: "complete", goal: "G1" }).content, /G1 is done/);
  assert.match(run(access, "manage_goals", { action: "list" }).content, /No active goals/);
  assert.match(run(access, "manage_goals", { action: "list", which: "done" }).content, /G1 \[done\]/);
});

test("goals are found by number or words, refuse what they cannot read, and ask which when it is unclear", () => {
  const access = memoryGrowthAccess();
  run(access, "manage_goals", { action: "add", title: "Learn Spanish" });
  run(access, "manage_goals", { action: "add", title: "Learn Spanish cooking vocabulary" });
  run(access, "manage_goals", { action: "add", title: "Run a half marathon", target_on: "2027-04-18" });
  assert.match(run(access, "manage_goals", { action: "add", title: "learn spanish" }).content, /Already a goal/);
  assert.equal(run(access, "manage_goals", { action: "add", title: "Bad date", target_on: "next spring" }).ok, false);
  assert.equal(run(access, "manage_goals", { action: "add", title: "Bad date", target_on: "2027-02-30" }).ok, false);
  assert.equal(run(access, "manage_goals", { action: "add" }).ok, false);
  assert.match(run(access, "manage_goals", { action: "show", goal: "marathon" }).content, /G3 \[0%\] Run a half marathon/);
  assert.match(run(access, "manage_goals", { action: "show", goal: "learn" }).content, /could mean any of these/);
  assert.equal(run(access, "manage_goals", { action: "show", goal: "G9" }).ok, false);
  assert.equal(run(access, "manage_goals", { action: "progress", goal: "G3" }).content.startsWith("Nothing to change"), true);
  assert.match(run(access, "manage_goals", { action: "progress", goal: "G3", percent: 40 }).content, /Now 40%/);
  assert.equal(run(access, "manage_goals", { action: "progress", goal: "G3", percent: 140 }).ok, false);
  assert.match(run(access, "manage_goals", { action: "drop", goal: "G2" }).content, /G2 is dropped/);
  assert.equal(access.book().goals.length, 3, "a dropped goal is kept");
});

test("the card schedule: a miss goes back to the first box today, good moves up one, easy two, and the days grow", () => {
  assert.deepEqual([...boxDays], [0, 0, 1, 3, 7, 16, 35]);
  assert.deepEqual(afterGrade({ box: 3 }, "again", "2026-12-10"), { box: 1, dueOn: "2026-12-10" });
  assert.deepEqual(afterGrade({ box: 1 }, "good", "2026-12-10"), { box: 2, dueOn: "2026-12-11" });
  assert.deepEqual(afterGrade({ box: 2 }, "good", "2026-12-10"), { box: 3, dueOn: "2026-12-13" });
  assert.deepEqual(afterGrade({ box: 2 }, "easy", "2026-12-10"), { box: 4, dueOn: "2026-12-17" });
  assert.deepEqual(afterGrade({ box: 4 }, "hard", "2026-12-10"), { box: 4, dueOn: "2026-12-17" });
  assert.deepEqual(afterGrade({ box: 1 }, "hard", "2026-12-10"), { box: 1, dueOn: "2026-12-11" });
  assert.deepEqual(afterGrade({ box: 6 }, "easy", "2026-12-10"), { box: 6, dueOn: "2027-01-14" }, "the last box stays the last");
});

test("cards are added one per line, once, reviewed when due, and the answer is only shown on grading", () => {
  const access = memoryGrowthAccess();
  const added = run(access, "study_cards", { action: "add", deck: "Spanish", cards: "hola | hello\ngracias | thank you\n- adiós | goodbye\nbroken line" });
  assert.match(added.content, /Added 3 cards to Spanish/);
  assert.match(added.content, /Skipped: broken line/);
  assert.match(run(access, "study_cards", { action: "add", deck: "spanish", cards: "HOLA | hello again" }).content, /Nothing was added: HOLA \(already there\)/);
  assert.match(run(access, "study_cards", { action: "decks" }).content, /Spanish: 3 cards, 3 due today/);
  const review = run(access, "study_cards", { action: "review", deck: "Spanish", count: 2 });
  assert.match(review.content, /3 cards due in Spanish; here are 2/);
  assert.match(review.content, /C1 \(Spanish\): hola/);
  assert.doesNotMatch(review.content, /hello/, "the answer is not shown before the user has answered");
  const graded = run(access, "study_cards", { action: "grade", card: "C1", grade: "good" });
  assert.match(graded.content, /Answer: hello/);
  assert.match(graded.content, /next due 2026-12-11 \(box 2 of 6\)/);
  assert.match(graded.content, /2 cards still due today/);
  const missed = run(access, "study_cards", { action: "grade", card: "c2", grade: "wrong" });
  assert.match(missed.content, /comes back again today/);
  assert.equal(access.book().cards[1].lapses, 1);
  assert.deepEqual(dueCards(access.book(), "Spanish", "2026-12-10").map((c) => c.id), ["C2", "C3"]);
  assert.match(run(access, "study_cards", { action: "review", deck: "Spanish" }, "2026-12-10").content, /2 cards due/);
  assert.equal(run(access, "study_cards", { action: "grade", card: "C99", grade: "good" }).ok, false);
  assert.equal(run(access, "study_cards", { action: "grade", card: "C1", grade: "maybe" }).ok, false);
  run(access, "study_cards", { action: "grade", card: "C2", grade: "easy" });
  run(access, "study_cards", { action: "grade", card: "C3", grade: "easy" });
  assert.match(run(access, "study_cards", { action: "review", deck: "Spanish" }).content, /Nothing is due in Spanish today\. The next is due/);
  assert.match(run(access, "study_cards", { action: "review", deck: "Spanish" }, "2026-12-11").content, /1 card due/);
});

test("the career log keeps achievements and skills, and the profile says to write only from them", () => {
  const access = memoryGrowthAccess();
  assert.match(run(access, "career_log", { action: "profile" }).content, /Nothing is logged yet/);
  assert.match(run(access, "career_log", { action: "achievement", text: "Cut page load time by 40%", impact: "Fewer drop-offs at checkout", skill: "Performance", date: "2026-11-14" }).content, /Logged achievement \(2026-11-14\)/);
  assert.match(run(access, "career_log", { action: "achievement", text: "Cut page load time by 40%", date: "2026-11-14" }).content, /Already logged/);
  run(access, "career_log", { action: "achievement", text: "Mentored two new hires", date: "2026-10-02" });
  assert.equal(run(access, "career_log", { action: "achievement", text: "x", date: "last week" }).ok, false);
  assert.equal(run(access, "career_log", { action: "achievement" }).ok, false);
  assert.match(run(access, "career_log", { action: "skill", name: "TypeScript", level: 4, notes: "5 years" }).content, /Added skill TypeScript: level 4 \(strong\)/);
  assert.match(run(access, "career_log", { action: "skill", name: "typescript", level: 5 }).content, /level 4 -> 5/);
  assert.equal(run(access, "career_log", { action: "skill", name: "Go", level: 9 }).ok, false);
  assert.match(run(access, "career_log", { action: "achievements", period: "2026-11" }).content, /1 achievement for November 2026/);
  assert.doesNotMatch(run(access, "career_log", { action: "achievements", period: "2026-11" }).content, /Mentored/);
  assert.equal(run(access, "career_log", { action: "achievements", period: "last quarter" }).ok, false);
  run(access, "manage_goals", { action: "add", title: "Lead a project" });
  const profile = run(access, "career_log", { action: "profile", period: "2026" });
  assert.match(profile.content, /TypeScript \(expert\)/);
  assert.match(profile.content, /Cut page load time by 40% - Fewer drop-offs/);
  assert.match(profile.content, /do not add jobs, employers or numbers that are not logged/);
});

test("removing is its own tool, and what is removed is only what was named", () => {
  const access = memoryGrowthAccess();
  run(access, "manage_goals", { action: "add", title: "Learn Rust" });
  run(access, "study_cards", { action: "add", deck: "Rust", cards: "ownership | one owner at a time\nborrow | a reference" });
  run(access, "career_log", { action: "skill", name: "Rust", level: 1 });
  run(access, "career_log", { action: "achievement", text: "Shipped a CLI" });
  assert.equal(run(access, "remove_growth_record", { what: "card", reference: "C1" }).ok, true);
  assert.deepEqual(access.book().cards.map((c) => c.id), ["C2"]);
  assert.match(run(access, "remove_growth_record", { what: "deck", reference: "rust" }).content, /Removed the deck Rust and its 1 card/);
  assert.equal(run(access, "remove_growth_record", { what: "goal", reference: "Rust" }).ok, true);
  assert.equal(run(access, "remove_growth_record", { what: "skill", reference: "Rust" }).ok, true);
  assert.equal(run(access, "remove_growth_record", { what: "achievement", reference: "last" }).ok, true);
  assert.equal(run(access, "remove_growth_record", { what: "achievement", reference: "5" }).ok, false);
  assert.equal(run(access, "remove_growth_record", { what: "career", reference: "x" }).ok, false);
  assert.deepEqual([access.book().goals.length, access.book().cards.length, access.book().skills.length, access.book().achievements.length], [0, 0, 0, 0]);
});

test("a refused change saves nothing and the numbering is not spent", () => {
  const access = memoryGrowthAccess();
  run(access, "manage_goals", { action: "add", title: "Bad", target_on: "soon" });
  run(access, "study_cards", { action: "add", cards: "no answer here" });
  assert.equal(access.book().nextGoal, 1);
  assert.equal(access.book().nextCard, 1);
  assert.equal(access.book().goals.length + access.book().cards.length, 0);
});
