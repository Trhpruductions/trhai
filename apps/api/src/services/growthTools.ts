import { emptyGrowth, readGrowth, writeGrowth, type Achievement, type Card, type Goal, type GrowthBook, type Skill } from "./growthStore.js";
import { addDays, dayOf, isRealDay, readPeriod, readText } from "./businessTools.js";

// The assistant's hands on the person's professional-development records (growthStore.ts). Four tools,
// each a few related actions, for the same reason the business tools are:
//   manage_goals          add / list / show / progress / complete / drop   (goals, milestones, check-ins)
//   study_cards           add / review / grade / decks                    (flashcards with spaced repetition)
//   career_log            achievement / skill / achievements / skills / profile   (what to draw on for a review or a resume)
//   remove_growth_record  (the one destructive one, kept apart)
//
// Nothing here talks to a school, an employer or a job site: it keeps the person's own records. The
// flashcard schedule is the Leitner system - a card you know moves to a box that is shown less often, one
// you miss goes back to the first - which is simple enough to be checked by hand.

export type GrowthAccess = {
  read: () => GrowthBook;
  write: (book: GrowthBook) => void;
};

export function growthAccessFor(sessionKey: string): GrowthAccess {
  return { read: () => readGrowth(sessionKey), write: (book) => writeGrowth(sessionKey, book) };
}

/** An in-memory book, for a test or a caller with nowhere to keep one. */
export function memoryGrowthAccess(initial: GrowthBook = emptyGrowth()): GrowthAccess & { book: () => GrowthBook } {
  let held = structuredClone(initial);
  return { read: () => structuredClone(held), write: (book) => { held = structuredClone(book); }, book: () => held };
}

export const growthToolNames = ["manage_goals", "study_cards", "career_log", "remove_growth_record"] as const;
export type GrowthToolName = (typeof growthToolNames)[number];
export type GrowthResult = { ok: boolean; content: string };

const maxNotes = 1000;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const flatten = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Lines of text from what the model wrote: a string with one per line (or ";"), or a list of strings. */
export function readLinesOf(value: unknown): string[] {
  const raw = typeof value === "string" ? value.split(/\r?\n|;/) : Array.isArray(value) ? value.map((entry) => (typeof entry === "string" ? entry : "")) : [];
  return raw.map((line) => line.trim().replace(/^\s*(?:[-*]|\d+[.)])\s+/, "")).filter(Boolean);
}

// ---- goals ---------------------------------------------------------------------------------

/** A goal by its number ("G3", "3"), or by its words: the one whose title is those words, else the one that contains them. */
export function findGoal(book: GrowthBook, reference: string): { kind: "one"; goal: Goal } | { kind: "several"; matches: Goal[] } | { kind: "none" } {
  const text = reference.trim();
  const numbered = /^g?\s*#?(\d{1,5})$/i.exec(text);
  if (numbered) {
    const goal = book.goals.find((g) => g.id === `G${Number(numbered[1])}`);
    return goal ? { kind: "one", goal } : { kind: "none" };
  }
  const wanted = flatten(text);
  if (!wanted) return { kind: "none" };
  const exact = book.goals.filter((g) => flatten(g.title) === wanted);
  if (exact.length === 1) return { kind: "one", goal: exact[0] };
  const partial = exact.length > 1 ? exact : book.goals.filter((g) => flatten(g.title).includes(wanted));
  if (partial.length === 1) return { kind: "one", goal: partial[0] };
  return partial.length > 1 ? { kind: "several", matches: partial } : { kind: "none" };
}

export function describeGoal(goal: Goal, detail = false): string {
  const head = `${goal.id} [${goal.status === "done" ? "done" : goal.status === "dropped" ? "dropped" : `${goal.progress}%`}] ${goal.title}${goal.targetOn ? ` (by ${goal.targetOn})` : ""}${goal.category ? ` - ${goal.category}` : ""}`;
  if (!detail) return head;
  const lines = [head];
  if (goal.why) lines.push(`Why: ${goal.why}`);
  if (goal.milestones.length) lines.push("Milestones:", ...goal.milestones.map((m, i) => `  ${i + 1}. [${m.done ? "x" : " "}] ${m.text}`));
  if (goal.checkins.length) lines.push("Check-ins:", ...goal.checkins.slice(-5).map((c) => `  ${c.on}: ${c.note}`));
  return lines.join("\n");
}

/** Progress follows the milestones when there are any: the share of them ticked. */
const milestoneProgress = (goal: Goal) => (goal.milestones.length ? Math.round((goal.milestones.filter((m) => m.done).length / goal.milestones.length) * 100) : goal.progress);

function pickGoal(book: GrowthBook, args: Record<string, unknown>, action: string): { goal: Goal } | { fail: GrowthResult } {
  const reference = readText(args.goal ?? args.title, 120);
  if (!reference) return { fail: { ok: false, content: `manage_goals ${action} needs which goal, as goal: its number (G1) or its words.` } };
  const found = findGoal(book, reference);
  if (found.kind === "none") return { fail: { ok: false, content: book.goals.length === 0 ? "There are no goals yet." : `No goal matches "${reference}". They are:\n${book.goals.map((g) => describeGoal(g)).join("\n")}` } };
  if (found.kind === "several") return { fail: { ok: false, content: `"${reference}" could mean any of these - ask which, and name it by its number:\n${found.matches.map((g) => describeGoal(g)).join("\n")}` } };
  return { goal: found.goal };
}

function runGoals(book: GrowthBook, args: Record<string, unknown>, today: string, save: () => void): GrowthResult {
  const action = readText(args.action, 20)?.toLowerCase() ?? "list";

  if (action === "add") {
    const title = readText(args.title);
    if (!title) return { ok: false, content: "manage_goals add needs the goal in words, as title. Nothing was added." };
    if (book.goals.some((g) => g.status === "active" && flatten(g.title) === flatten(title))) return { ok: true, content: `Already a goal: ${title}` };
    let targetOn: string | undefined;
    if (args.target_on !== undefined && args.target_on !== "") {
      const text = readText(args.target_on, 20) ?? "";
      if (!isRealDay(text)) return { ok: false, content: `"${text.slice(0, 30)}" is not a date this can read: give the target as YYYY-MM-DD, working it out from today (${today}). Nothing was added.` };
      targetOn = text;
    }
    const goal: Goal = {
      id: `G${book.nextGoal++}`,
      title,
      ...(readText(args.why, maxNotes) ? { why: readText(args.why, maxNotes) } : {}),
      ...(readText(args.category, 40) ? { category: readText(args.category, 40) } : {}),
      ...(targetOn ? { targetOn } : {}),
      createdOn: today,
      status: "active",
      progress: 0,
      milestones: readLinesOf(args.milestones).slice(0, 30).map((text) => ({ text: text.slice(0, 200), done: false })),
      checkins: []
    };
    book.goals.push(goal);
    save();
    return { ok: true, content: `Added goal ${describeGoal(goal, true)}` };
  }

  if (action === "list") {
    const which = readText(args.which, 12)?.toLowerCase() ?? "active";
    const shown = book.goals.filter((g) => which === "all" || (which === "done" ? g.status === "done" : which === "dropped" ? g.status === "dropped" : g.status === "active"));
    if (shown.length === 0) return { ok: true, content: book.goals.length === 0 ? "There are no goals yet." : `No ${which} goals.` };
    return { ok: true, content: [`${plural(shown.length, `${which === "all" ? "" : `${which} `}goal`).replace("  ", " ")}:`, ...shown.map((g) => describeGoal(g))].join("\n") };
  }

  const picked = pickGoal(book, args, action);
  if ("fail" in picked) return picked.fail;
  const goal = picked.goal;

  if (action === "show") return { ok: true, content: describeGoal(goal, true) };

  if (action === "progress") {
    const changes: string[] = [];
    const milestone = readText(args.milestone, 200);
    if (milestone) {
      const number = /^#?(\d{1,2})$/.exec(milestone);
      let target: Goal["milestones"][number] | undefined;
      if (number) target = goal.milestones[Number(number[1]) - 1];
      else {
        const wanted = flatten(milestone);
        const exact = goal.milestones.filter((m) => flatten(m.text) === wanted);
        const matches = exact.length ? exact : goal.milestones.filter((m) => flatten(m.text).includes(wanted));
        if (matches.length > 1) return { ok: false, content: `"${milestone}" could mean more than one milestone - ask which, and name it by its number:\n${describeGoal(goal, true)}` };
        target = matches[0];
      }
      if (!target) return { ok: false, content: `No milestone matches "${milestone}".\n${describeGoal(goal, true)}` };
      target.done = args.done === false || args.done === "false" ? false : true;
      changes.push(`${target.done ? "ticked" : "reopened"} "${target.text}"`);
    }
    const newMilestones = readLinesOf(args.add_milestones).slice(0, 30);
    for (const text of newMilestones) { goal.milestones.push({ text: text.slice(0, 200), done: false }); }
    if (newMilestones.length) changes.push(`added ${plural(newMilestones.length, "milestone")}`);
    if (args.percent !== undefined && args.percent !== "") {
      const percent = Number(args.percent);
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) return { ok: false, content: "percent is how far along it is, from 0 to 100. Nothing was changed." };
      if (goal.milestones.length === 0) { goal.progress = Math.round(percent); changes.push(`progress ${goal.progress}%`); }
      else return { ok: false, content: "This goal has milestones, so its progress follows them: tick a milestone instead of setting a percent. Nothing was changed." };
    }
    const note = readText(args.note, maxNotes);
    if (note) { goal.checkins.push({ on: today, note }); changes.push("noted the check-in"); }
    if (changes.length === 0) return { ok: true, content: `Nothing to change on ${goal.id}: give a milestone to tick, a percent, or a note.` };
    goal.progress = milestoneProgress(goal);
    if (goal.milestones.length > 0 && goal.progress === 100 && goal.status === "active") changes.push("every milestone is done - say complete to finish it");
    save();
    return { ok: true, content: `${goal.id}: ${changes.join(", ")}. Now ${goal.progress}%.\n${describeGoal(goal, true)}` };
  }

  if (action === "complete" || action === "drop") {
    const status = action === "complete" ? "done" : "dropped";
    if (goal.status === status) return { ok: true, content: `${goal.id} is already ${status}.` };
    goal.status = status;
    if (status === "done") goal.progress = 100;
    const note = readText(args.note, maxNotes);
    if (note) goal.checkins.push({ on: today, note });
    save();
    return { ok: true, content: `${goal.id} is ${status}: ${goal.title}. It is kept in the list.` };
  }

  return { ok: false, content: `manage_goals does not do "${action}": use add, list, show, progress, complete or drop.` };
}

// ---- flashcards ----------------------------------------------------------------------------

/** Days until a card in each box is shown again. A new or missed card is back the same day. */
export const boxDays = [0, 0, 1, 3, 7, 16, 35] as const;
export const lastBox = 6;

export type Grade = "again" | "hard" | "good" | "easy";

/** Where a card goes after an answer, and when it is next due: a miss goes back to the first box, "hard" stays, "good" moves up one, "easy" two. */
export function afterGrade(card: Pick<Card, "box">, grade: Grade, today: string): { box: number; dueOn: string } {
  const box = grade === "again" ? 1 : grade === "hard" ? Math.max(1, card.box) : Math.min(lastBox, card.box + (grade === "easy" ? 2 : 1));
  // A card just missed is asked again in the same sitting, not left a day.
  return { box, dueOn: addDays(today, grade === "again" ? 0 : Math.max(boxDays[box], grade === "hard" ? 1 : 0)) };
}

const gradeWords: Record<string, Grade> = {
  again: "again", wrong: "again", miss: "again", missed: "again", forgot: "again", incorrect: "again", no: "again", fail: "again", failed: "again",
  hard: "hard", difficult: "hard", unsure: "hard", partly: "hard",
  good: "good", right: "good", correct: "good", yes: "good", ok: "good", okay: "good", got: "good",
  easy: "easy", perfect: "easy", instant: "easy", knew: "easy"
};

const deckName = (value: unknown) => readText(value, 60) ?? "General";

export function dueCards(book: GrowthBook, deck: string | undefined, today: string): Card[] {
  return book.cards
    .filter((c) => c.dueOn <= today && (!deck || flatten(c.deck) === flatten(deck)))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.box - b.box || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

function runCards(book: GrowthBook, args: Record<string, unknown>, today: string, save: () => void): GrowthResult {
  const action = readText(args.action, 20)?.toLowerCase() ?? "decks";

  if (action === "add") {
    const deck = deckName(args.deck);
    const rows = readLinesOf(args.cards);
    if (rows.length === 0) return { ok: false, content: "study_cards add needs the cards, as cards: one per line, written question | answer (for example: Capital of France | Paris). Nothing was added." };
    if (rows.length > 100) return { ok: false, content: "Add at most 100 cards at a time. Nothing was added." };
    const added: Card[] = [];
    const skipped: string[] = [];
    for (const row of rows) {
      const [front, ...rest] = row.split("|");
      const back = rest.join("|").trim();
      if (!front.trim() || !back) { skipped.push(row.slice(0, 40)); continue; }
      if ([...book.cards, ...added].some((c) => flatten(c.deck) === flatten(deck) && flatten(c.front) === flatten(front))) { skipped.push(`${front.trim().slice(0, 40)} (already there)`); continue; }
      added.push({ id: `C${book.nextCard++}`, deck, front: front.trim().slice(0, 400), back: back.slice(0, 800), box: 1, dueOn: today, reps: 0, lapses: 0, createdOn: today });
    }
    if (added.length === 0) return { ok: false, content: `Nothing was added${skipped.length ? `: ${skipped.join("; ")}` : ""}. Each card is written question | answer.` };
    book.cards.push(...added);
    save();
    return { ok: true, content: `Added ${plural(added.length, "card")} to ${deck}, all due now.${skipped.length ? ` Skipped: ${skipped.join("; ")}.` : ""}` };
  }

  if (action === "decks") {
    if (book.cards.length === 0) return { ok: true, content: "There are no flashcards yet." };
    const decks = new Map<string, { total: number; due: number }>();
    for (const card of book.cards) {
      const row = decks.get(card.deck) ?? { total: 0, due: 0 };
      row.total += 1;
      if (card.dueOn <= today) row.due += 1;
      decks.set(card.deck, row);
    }
    return { ok: true, content: [`${plural(decks.size, "deck")}:`, ...[...decks.entries()].map(([name, row]) => `${name}: ${plural(row.total, "card")}, ${row.due} due today`)].join("\n") };
  }

  if (action === "review") {
    const deck = readText(args.deck, 60);
    const wanted = Math.min(20, Math.max(1, Math.round(Number(args.count ?? 5)) || 5));
    const due = dueCards(book, deck, today);
    if (due.length === 0) {
      const next = book.cards.filter((c) => !deck || flatten(c.deck) === flatten(deck)).map((c) => c.dueOn).sort()[0];
      return { ok: true, content: book.cards.length === 0 ? "There are no flashcards yet." : `Nothing is due${deck ? ` in ${deck}` : ""} today.${next ? ` The next is due ${next}.` : ""}` };
    }
    const shown = due.slice(0, wanted);
    return {
      ok: true,
      content: [`${plural(due.length, "card")} due${deck ? ` in ${deck}` : ""}; here ${shown.length === 1 ? "is" : "are"} ${shown.length}. Ask the user each question and wait for their answer - do not give the answer yet - then call study_cards grade with the card and how they did (again, hard, good or easy), which shows the answer:`,
        ...shown.map((c) => `${c.id} (${c.deck}): ${c.front}`)].join("\n")
    };
  }

  if (action === "grade") {
    const reference = readText(args.card, 20);
    const grade = gradeWords[(readText(args.grade, 20) ?? "").toLowerCase()];
    if (!reference) return { ok: false, content: "study_cards grade needs which card, as card: its id like C4." };
    if (!grade) return { ok: false, content: "study_cards grade needs how they did, as grade: again (missed it), hard, good or easy." };
    const card = book.cards.find((c) => c.id.toLowerCase() === reference.toLowerCase().replace(/^#/, "") || c.id.toLowerCase() === `c${reference.replace(/\D/g, "")}`);
    if (!card) return { ok: false, content: `No card is ${reference}. Review shows the cards and their ids.` };
    const next = afterGrade(card, grade, today);
    card.reps += 1;
    if (grade === "again") card.lapses += 1;
    card.box = next.box;
    card.dueOn = next.dueOn;
    save();
    const left = dueCards(book, undefined, today).length;
    return { ok: true, content: `${card.id}: ${card.front}\nAnswer: ${card.back}\nMarked ${grade}; ${next.dueOn === today ? "it comes back again today" : `next due ${next.dueOn}`} (box ${card.box} of ${lastBox}). ${left === 0 ? "Nothing else is due today." : `${plural(left, "card")} still due today.`}` };
  }

  return { ok: false, content: `study_cards does not do "${action}": use add, decks, review or grade.` };
}

// ---- career log ----------------------------------------------------------------------------

const levelWords = ["", "learning", "basic", "working", "strong", "expert"];

function runCareer(book: GrowthBook, args: Record<string, unknown>, today: string, save: () => void): GrowthResult {
  const action = readText(args.action, 20)?.toLowerCase() ?? "profile";

  if (action === "achievement") {
    const text = readText(args.text ?? args.title, 300);
    if (!text) return { ok: false, content: "career_log achievement needs what was achieved, as text. Nothing was saved." };
    let on = today;
    if (args.date !== undefined && args.date !== "") {
      const day = readText(args.date, 20) ?? "";
      if (!isRealDay(day)) return { ok: false, content: `"${day.slice(0, 30)}" is not a date this can read: give it as YYYY-MM-DD. Nothing was saved.` };
      on = day;
    }
    if (book.achievements.some((a) => a.on === on && flatten(a.text) === flatten(text))) return { ok: true, content: `Already logged: ${on} - ${text}` };
    const entry: Achievement = {
      id: `A${book.achievements.length + 1}-${Date.now().toString(36)}`,
      on,
      text,
      ...(readText(args.impact, 300) ? { impact: readText(args.impact, 300) } : {}),
      ...(readText(args.skill, 60) ? { skill: readText(args.skill, 60) } : {})
    };
    book.achievements.push(entry);
    save();
    return { ok: true, content: `Logged achievement (${on}): ${text}${entry.impact ? ` - impact: ${entry.impact}` : ""}${entry.skill ? ` [${entry.skill}]` : ""}` };
  }

  if (action === "skill") {
    const name = readText(args.skill ?? args.name, 60);
    if (!name) return { ok: false, content: "career_log skill needs the skill's name, as skill. Nothing was saved." };
    const level = Number(args.level);
    if (!Number.isInteger(level) || level < 1 || level > 5) return { ok: false, content: "level is how well they know it, 1 (learning) to 5 (expert). Nothing was saved." };
    const existing = book.skills.find((s) => flatten(s.name) === flatten(name));
    const notes = readText(args.notes, 300);
    if (existing) {
      const before = existing.level;
      existing.level = level;
      existing.updatedOn = today;
      if (notes) existing.notes = notes;
      save();
      return { ok: true, content: `${existing.name}: level ${before} -> ${level} (${levelWords[level]}).` };
    }
    const skill: Skill = { name, level, ...(notes ? { notes } : {}), updatedOn: today };
    book.skills.push(skill);
    save();
    return { ok: true, content: `Added skill ${name}: level ${level} (${levelWords[level]}).` };
  }

  const period = readPeriod(args.period);
  if (!period.ok) return { ok: false, content: period.reason };
  const achievements = book.achievements.filter((a) => period.prefix === "" || a.on.startsWith(period.prefix)).sort((a, b) => a.on.localeCompare(b.on));

  if (action === "achievements") {
    if (achievements.length === 0) return { ok: true, content: `No achievements logged for ${period.label}.` };
    return { ok: true, content: [`${plural(achievements.length, "achievement")} for ${period.label}:`, ...achievements.map((a) => `${a.on} - ${a.text}${a.impact ? ` (impact: ${a.impact})` : ""}${a.skill ? ` [${a.skill}]` : ""}`)].join("\n") };
  }

  if (action === "skills") {
    if (book.skills.length === 0) return { ok: true, content: "No skills are logged yet." };
    return { ok: true, content: [`${plural(book.skills.length, "skill")}:`, ...[...book.skills].sort((a, b) => b.level - a.level || a.name.localeCompare(b.name)).map((s) => `${s.name}: ${s.level}/5 (${levelWords[s.level]})${s.notes ? ` - ${s.notes}` : ""}`)].join("\n") };
  }

  if (action === "profile") {
    if (book.skills.length === 0 && book.achievements.length === 0) return { ok: true, content: "Nothing is logged yet: add skills and achievements and this becomes the material for a resume, a review or an interview." };
    const lines = [`Career profile (${period.label}):`];
    if (book.skills.length) lines.push("Skills:", ...[...book.skills].sort((a, b) => b.level - a.level).map((s) => `- ${s.name} (${levelWords[s.level]})`));
    if (achievements.length) lines.push("Achievements:", ...achievements.map((a) => `- ${a.on}: ${a.text}${a.impact ? ` - ${a.impact}` : ""}`));
    else lines.push(`No achievements logged for ${period.label}.`);
    const active = book.goals.filter((g) => g.status === "active");
    if (active.length) lines.push("Working toward:", ...active.map((g) => `- ${g.title} (${milestoneProgress(g)}%)`));
    lines.push("For a resume, review or interview, write from these and nothing else: do not add jobs, employers or numbers that are not logged.");
    return { ok: true, content: lines.join("\n") };
  }

  return { ok: false, content: `career_log does not do "${action}": use achievement, skill, achievements, skills or profile.` };
}

// ---- removing ------------------------------------------------------------------------------

function runRemove(book: GrowthBook, args: Record<string, unknown>, save: () => void): GrowthResult {
  const what = readText(args.what, 14)?.toLowerCase();
  const reference = readText(args.reference, 120);
  if (!what || !reference) return { ok: false, content: "remove_growth_record needs what (goal, card, deck, achievement or skill) and reference. Nothing was removed." };

  if (what === "goal") {
    const found = findGoal(book, reference);
    if (found.kind === "none") return { ok: false, content: `No goal matches "${reference}". Nothing was removed.` };
    if (found.kind === "several") return { ok: false, content: `"${reference}" could mean any of these - ask which, and name it by its number:\n${found.matches.map((g) => describeGoal(g)).join("\n")}` };
    book.goals = book.goals.filter((g) => g.id !== found.goal.id);
    save();
    return { ok: true, content: `Removed goal ${found.goal.id}: ${found.goal.title}` };
  }
  if (what === "card") {
    const card = book.cards.find((c) => c.id.toLowerCase() === reference.toLowerCase());
    if (!card) return { ok: false, content: `No card is ${reference}. Nothing was removed.` };
    book.cards = book.cards.filter((c) => c.id !== card.id);
    save();
    return { ok: true, content: `Removed card ${card.id}: ${card.front}` };
  }
  if (what === "deck") {
    const cards = book.cards.filter((c) => flatten(c.deck) === flatten(reference));
    if (cards.length === 0) return { ok: false, content: `No deck is called "${reference}". Nothing was removed.` };
    book.cards = book.cards.filter((c) => flatten(c.deck) !== flatten(reference));
    save();
    return { ok: true, content: `Removed the deck ${cards[0].deck} and its ${plural(cards.length, "card")}.` };
  }
  if (what === "achievement") {
    const fromEnd = /^(?:last|latest|newest)$/i.test(reference) ? 1 : Number(reference);
    if (!Number.isInteger(fromEnd) || fromEnd < 1 || fromEnd > book.achievements.length) return { ok: false, content: `Give "last", or a number from 1 (the newest) to ${book.achievements.length}. Nothing was removed.` };
    const target = book.achievements[book.achievements.length - fromEnd];
    book.achievements = book.achievements.filter((a) => a.id !== target.id);
    save();
    return { ok: true, content: `Removed the achievement: ${target.on} - ${target.text}` };
  }
  if (what === "skill") {
    const skill = book.skills.find((s) => flatten(s.name) === flatten(reference));
    if (!skill) return { ok: false, content: `No skill is called "${reference}". Nothing was removed.` };
    book.skills = book.skills.filter((s) => s !== skill);
    save();
    return { ok: true, content: `Removed the skill ${skill.name}.` };
  }
  return { ok: false, content: `remove_growth_record cannot remove "${what}": it is goal, card, deck, achievement or skill.` };
}

// ---- the one entry point -------------------------------------------------------------------

/** Runs one of the growth tools against the caller's book. A change that is refused saves nothing. */
export function runGrowthTool(name: GrowthToolName, args: Record<string, unknown>, access: GrowthAccess, now: Date): GrowthResult {
  const book = access.read();
  const today = dayOf(now);
  let dirty = false;
  const save = () => { dirty = true; };
  let result: GrowthResult;
  switch (name) {
    case "manage_goals": result = runGoals(book, args, today, save); break;
    case "study_cards": result = runCards(book, args, today, save); break;
    case "career_log": result = runCareer(book, args, today, save); break;
    case "remove_growth_record": result = runRemove(book, args, save); break;
  }
  if (dirty && result.ok) access.write(book);
  return result;
}
