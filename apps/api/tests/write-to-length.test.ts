import assert from "node:assert/strict";
import test from "node:test";
import {
  afterPart, closeEnough, endingNote, firstPartNote, isLastPart, joinParts, lengthAsked, maxParts, nextPartNote, partWords, shortestAsked,
  tooLittle, wantsAnotherPart, wordCount, writtenInParts
} from "../src/services/writeToLength.js";

// Seen on the card on 2026-12-08: "a 3000-word essay" came back as 891 words. A long piece is
// written in parts (writeToLength.ts).

test("the length a request asks for, in words, in the ways people write it", () => {
  const cases: Array<[string, number | null]> = [
    ["Write a 3000-word essay on the history of the printing press.", 3000],
    ["write a very long, detailed 3000-word history of the printing press, chapter by chapter", 3000],
    ["A story of 3,000 words about a lighthouse", 3000],
    ["an essay, 3 000 words", 3000],
    ["at least 2000 words long please", 2000],
    ["a 2.5k word story", 2500],
    ["a 2k-word report", 2000],
    ["two thousand words on rivers", 2000],
    ["five hundred words about tea", 500],
    ["300 words about my 2 cats", 300],
    ["a 1500–word essay", 1500], // an en dash
    // Not a length: no word count, or another unit.
    ["write about the 1440s", null],
    ["a 10-page report", null],
    ["3000 characters on the press", null],
    ["Explain how a refrigerator keeps food cold, in two short paragraphs.", null],
    // A limit, not a length to reach.
    ["keep it under 3000 words", null],
    ["no more than 500 words", null],
    ["a summary in less than 200 words", null],
    ["at most 1,000 words", null]
  ];
  for (const [request, expected] of cases) assert.equal(lengthAsked(request), expected, request);
});

test("words are counted as a person counts them", () => {
  assert.equal(wordCount("The press, invented c. 1440 - changed Europe."), 7);
  assert.equal(wordCount("  # Chapter 1\n\n**Bold** words — here  "), 5);
  assert.equal(wordCount(""), 0);
});

test("a long piece is planned in parts from the start; a short one is not", () => {
  assert.equal(writtenInParts(3000), true);
  assert.equal(writtenInParts(1200), false);
  assert.equal(writtenInParts(null), false);
  const note = firstPartNote(3000);
  assert.match(note, /about 3,000 words/);
  assert.match(note, new RegExp(`about ${partWords} words`));
  assert.match(note, /no conclusion/);
});

test("another part is asked for while the piece is short of the length, and never past the bounds", () => {
  // The card's case: 891 of 3000 after one reply.
  assert.equal(wantsAnotherPart(3000, 891, 891, 1), true);
  assert.equal(wantsAnotherPart(3000, Math.ceil(3000 * closeEnough), 700, 4), false); // long enough
  assert.equal(wantsAnotherPart(3000, 2000, tooLittle - 1, 3), false); // the last part added next to nothing
  assert.equal(wantsAnotherPart(3000, 891, 20, 1), true); // ...but a short first part is not "finished"
  assert.equal(wantsAnotherPart(50_000, 7000, 700, maxParts), false); // out of parts
  assert.equal(wantsAnotherPart(null, 100, 100, 1), false); // no length asked
  assert.equal(wantsAnotherPart(shortestAsked - 1, 50, 50, 1), false); // short: one reply
  assert.equal(wantsAnotherPart(600, 250, 250, 1), true); // asked 600, got 250
});

test("the next part carries on without repeating, and the last part ends the piece", () => {
  const middle = nextPartNote(3000, 891);
  assert.match(middle, /from exactly where you stopped/);
  assert.match(middle, /about 891 of the 3,000 words/);
  assert.match(middle, /without concluding/);
  const last = nextPartNote(3000, 2400);
  assert.match(last, /This is the last part: about 700 words, ending the piece properly/);
  assert.match(nextPartNote(3000, 2900), /about 700 words/); // never asks for a scrap
});

test("the parts become one piece: a repeated last sentence and a 'continuing' preface are taken off", () => {
  const first = "The press came to Mainz around 1440. It spread quickly across the cities of Europe.";
  assert.equal(
    joinParts([first, "It spread quickly across the cities of Europe. By 1500 there were presses in over two hundred towns."]),
    `${first}\n\nBy 1500 there were presses in over two hundred towns.`
  );
  assert.equal(joinParts([first, "Continuing from where I stopped:\nVenice became a centre of printing."]), `${first}\n\nVenice became a centre of printing.`);
  assert.equal(joinParts([first, "  ", "Part 3: The Reformation followed."]), `${first}\n\nThe Reformation followed.`);
  // Text that only resembles a preface stays.
  assert.equal(joinParts(["A.", "Continuity of the trade mattered most in the guild towns, and it shaped them."]), "A.\n\nContinuity of the trade mattered most in the guild towns, and it shaped them.");
});

test("a note about the parts where two parts meet is taken off; the piece's own words stay", () => {
  // The card's two notes (2026-12-08), at the end of part 1 and of part 2.
  const one = "Gutenberg cast type in Mainz.\n\nThis first section of the essay provides a comprehensive overview of the invention of the printing press.";
  const two = "Presses spread to Venice and Paris.\n\nThe next section will explore the broader intellectual movements the press shaped.";
  const ending = "The press made knowledge alive.";
  assert.equal(joinParts([one, two, ending]), "Gutenberg cast type in Mainz.\n\nPresses spread to Venice and Paris.\n\nThe press made knowledge alive.");
  // At the start of a later part too.
  assert.equal(joinParts(["A press in Mainz.", "In the next section, we turn to Venice.\n\nVenice printed Greek."]), "A press in Mainz.\n\nVenice printed Greek.");
  // Not a note: the piece talking about a part of a century, or of a book, or a note away from a join.
  const century = "The first part of the 16th century saw presses in every large town.";
  assert.equal(joinParts(["A press in Mainz.", century]), `A press in Mainz.\n\n${century}`);
  const book = "Presses spread.\n\nThe second part of the Bible took longer to set.";
  assert.equal(joinParts([book, "Venice printed Greek."]), `${book}\n\nVenice printed Greek.`);
  const signpost = "This section will explore the early years.\n\nGutenberg cast type in Mainz.";
  assert.equal(joinParts([signpost]), signpost);
  // A part that is nothing but a note is not dropped whole: it may be all the model wrote.
  assert.equal(joinParts(["The next section will explore Venice."]), "The next section will explore Venice.");
});

test("the part that reaches the length is told to end the piece; one that overshoots mid-flow gets a short ending", () => {
  // 3,000 asked: long enough at 2,550. After 900, two more parts are needed; after 1,800, one.
  assert.equal(isLastPart(3000, 900), false);
  assert.equal(isLastPart(3000, 1800), true);
  assert.match(nextPartNote(3000, 1800), /This is the last part/);
  assert.equal(afterPart(3000, 900, 900, 1, false), "next");
  assert.equal(afterPart(3000, 2700, 900, 3, true), "done"); // told to end, and did
  assert.equal(afterPart(3000, 3000, 1500, 2, false), "ending"); // long enough, but mid-flow
  assert.equal(afterPart(3000, 3000, 1500, maxParts, false), "done"); // no parts left for it
  assert.equal(afterPart(3000, 1000, 20, 3, false), "done"); // the model has finished on its own
  assert.equal(afterPart(800, 900, 900, 1, true), "done"); // a short piece is asked for whole
  assert.equal(afterPart(null, 50, 50, 1, true), "done");
  assert.match(endingNote, /bring it to a proper close/);
});
