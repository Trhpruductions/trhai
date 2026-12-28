import test from "node:test";
import assert from "node:assert/strict";
import {
  changesAskedFor, classifyIntent, clarificationFor, isExplanatoryQuestion, looksArithmetic, mentionsScheduling, mentionsVideo, wantsUnrealRead
} from "../src/services/actionIntent.js";

test("a unit conversion gets the calculator", () => {
  // Without it the model invented a convert_units tool instead.
  assert.equal(looksArithmetic("convert 5 miles to kilometers"), true);
  assert.equal(looksArithmetic("how much is 70 fahrenheit in celsius"), true);
  assert.equal(looksArithmetic("convert this file to markdown"), false, "no number, nothing to calculate");
});

test("a request about a video is recognised, and nothing else is", () => {
  for (const request of ["make a short video about our launch", "render an explainer clip", "animate the logo", "a motion graphics intro"]) {
    assert.equal(mentionsVideo(request), true, request);
  }
  for (const request of ["give me a name for my cat", "build me a todo app", "what time is it"]) {
    assert.equal(mentionsVideo(request), false, request);
  }
});

test("a request about something recurring is recognised wherever it says so", () => {
  for (const request of [
    "set up a daily reminder at 8am to drink water",
    "every weekday at 9am ask me whether CI passed",
    "schedule a build check",
    "remind me to stretch every hour",
    "run the backup at 2am",
    "check the build every 30 minutes",
    "on Mondays, ask me what I shipped last week"
  ]) {
    assert.equal(mentionsScheduling(request), true, request);
  }
});

test("a request with nothing recurring in it does not get the scheduler", () => {
  // Live: this one reached the model with add_schedule in reach, and a daily
  // 9am reminder was saved.
  for (const request of [
    "give me a name for my cat",
    "what time is it",
    "build me a todo app",
    "append a line to notes.txt",
    "Give me three tips for writing readable error messages."
  ]) {
    assert.equal(mentionsScheduling(request), false, request);
  }
});

// The classifier that decides whether prose alone would be a failure.
//
// Every case here is one of two mistakes: treating a question as an order, or
// treating an order as a question. The second is the bug this exists for - it
// is how "edit greet.js" got answered with "Got it, I'll keep that in mind".

test("reading a named file is an action", () => {
  const verdict = classifyIntent("Read D:\\example\\notes.txt");
  assert.equal(verdict.action, true);
  assert.equal(verdict.kind, "read");
  assert.equal(verdict.hasTarget, true);
  assert.ok(verdict.expects.includes("read_file"));
});

test("listing a named folder is an action", () => {
  const verdict = classifyIntent("List files in D:\\example");
  assert.equal(verdict.action, true);
  assert.equal(verdict.kind, "read");
});

test("editing a named file is a write action", () => {
  const verdict = classifyIntent("Edit D:\\example\\notes.txt and change hello to hi");
  assert.equal(verdict.action, true);
  assert.equal(verdict.kind, "write");
  assert.ok(verdict.expects.includes("edit_file"));
});

test("running the project's tests is a check", () => {
  const verdict = classifyIntent("Run npm test in this project");
  assert.equal(verdict.action, true);
  assert.equal(verdict.kind, "check");
});

test("asking for an app to be built is a generate action", () => {
  const verdict = classifyIntent("Build a simple task app");
  assert.equal(verdict.action, true);
  assert.equal(verdict.kind, "generate");
  assert.ok(verdict.expects.includes("build_app"));
});

test("running an arbitrary command is an execute action", () => {
  const verdict = classifyIntent("Run node --version");
  assert.equal(verdict.action, true);
  assert.equal(verdict.kind, "execute");
});

test("a question about a file stays a question", () => {
  // Contains "file". Must not become a read action.
  assert.equal(classifyIntent("What does this file do?").action, false);
});

test("a request to explain something stays a question", () => {
  assert.equal(classifyIntent("Explain TypeScript generics").action, false);
});

test("an explanatory opener wins over a verb later in the sentence", () => {
  // The case that makes opener-checking worth doing first: this contains
  // "build a", which is otherwise a generate action.
  assert.equal(classifyIntent("Explain how to build a task app").action, false);
  assert.equal(classifyIntent("How do I edit package.json?").action, false);
  assert.equal(classifyIntent("Why did the build fail?").action, false);
});

test("an action verb with nothing to act on is still an action, without a target", () => {
  // "edit the file" is an order. It just cannot be carried out yet, which is a
  // reason to ask one question rather than to retry.
  const verdict = classifyIntent("Edit the file and fix the bug");
  assert.equal(verdict.action, true);
  assert.equal(verdict.hasTarget, false);
});

test("conversational uses of action verbs are not orders", () => {
  // "add" and "change" are ordinary English. Without a file to act on, these
  // are talk, and forcing a tool call on them would break normal conversation.
  assert.equal(classifyIntent("add that to the plan we discussed").action, false);
  assert.equal(classifyIntent("I want to change my approach").action, false);
});

test("a bare filename counts as a target", () => {
  const verdict = classifyIntent("read server.js");
  assert.equal(verdict.action, true);
  assert.equal(verdict.hasTarget, true);
});

test("an empty message is not an action", () => {
  assert.equal(classifyIntent("").action, false);
  assert.equal(classifyIntent("   ").action, false);
});

test("classification does not depend on capitalisation", () => {
  assert.equal(classifyIntent("READ D:\\example\\notes.txt").action, true);
  assert.equal(classifyIntent("WHAT DOES THIS FILE DO?").action, false);
});

test("ordinary English uses of 'run' are not commands", () => {
  // execute names its own target, so it cannot demand a file the way edit does.
  // That leaves the everyday senses of the word to exclude by hand.
  assert.equal(classifyIntent("run me through what you did").action, false);
  assert.equal(classifyIntent("that will pay off in the long run").action, false);
});

// Phrasing that reads like an action but is conversation.

test("action words in conversation do not become orders", () => {
  // Each of these contains a verb from the action list. None is an instruction.
  assert.equal(classifyIntent("Can you run me through this code?").action, false);
  assert.equal(classifyIntent("What command should I run?").action, false);
  assert.equal(classifyIntent("Explain how a build works").action, false);
  assert.equal(classifyIntent("What does this file do?").action, false);
});

// Genuine instructions that must still be caught.

test("genuine instructions classify correctly", () => {
  const run = classifyIntent("Run node --version");
  assert.equal(run.action, true);
  assert.equal(run.kind, "execute");
  assert.equal(run.hasTarget, true, "the command is its own target");

  const test1 = classifyIntent("Run npm test");
  assert.equal(test1.action, true);
  assert.equal(test1.kind, "check");
  assert.equal(test1.hasTarget, true, "a named script says where by saying what");

  const edit = classifyIntent("Open and edit D:\example\file.txt");
  assert.equal(edit.action, true);
  assert.equal(edit.hasTarget, true);

  const list = classifyIntent("List the files in this project");
  assert.equal(list.action, true);
  assert.equal(list.kind, "read");
});

// Per-kind targeting: what counts as "named it" differs by the work.

test("a command without a command asks for one, not for a file", () => {
  const verdict = classifyIntent("Run the script for me");
  assert.equal(verdict.action, true);
  assert.equal(verdict.kind, "execute");
  assert.equal(verdict.hasTarget, false);
  assert.match(clarificationFor("execute"), /which command/i);
});

test("a check without a project asks which project", () => {
  const verdict = classifyIntent("Run the tests");
  assert.equal(verdict.action, true);
  assert.equal(verdict.kind, "check");
  assert.equal(verdict.hasTarget, false);
  assert.match(clarificationFor("check"), /which project/i);
});

test("a described app is complete enough to build", () => {
  // Interrogating someone who has already said what they want is its own
  // failure, so generate is deliberately the loosest.
  assert.equal(classifyIntent("Build me a task app").hasTarget, true);
  assert.equal(classifyIntent("Build me an app").hasTarget, false);
});

test("each kind asks a question suited to its work", () => {
  assert.match(clarificationFor("read"), /file or folder/i);
  assert.match(clarificationFor("write"), /what should it say/i);
  assert.match(clarificationFor("generate"), /what should the app do/i);
});

// Questions that cannot be answered without opening the file they name.

test("asking what a named file contains is a read, not a question", () => {
  // Found by sweeping realistic phrasings: this opens with "what", so the
  // explanatory rule called it a question and let the model answer about a
  // real file it had never read - the exact failure this classifier exists
  // to prevent.
  for (const message of [
    "what does D:/trhai/package.json contain",
    "what's in D:/trhai/package.json",
    "what is inside server.js"
  ]) {
    const verdict = classifyIntent(message);
    assert.equal(verdict.action, true, `should be an action: ${message}`);
    assert.equal(verdict.kind, "read");
    assert.equal(verdict.hasTarget, true);
  }
});

test("a how-to question that names a file stays a question", () => {
  // The narrow part. This names package.json too, but answering it does not
  // require reading one - it asks about procedure.
  assert.equal(classifyIntent("How do I edit package.json?").action, false);
  assert.equal(classifyIntent("why does server.js need that import").action, false);
});

test("an order with a described but unnamed file earns one question", () => {
  // "the old log file" - two words between the determiner and the noun. Read
  // as conversation before, so nothing was asked and nothing was done.
  const verdict = classifyIntent("delete the old log file");
  assert.equal(verdict.action, true);
  assert.equal(verdict.kind, "write");
  assert.equal(verdict.hasTarget, false);
});

// What the model is allowed to reach for, decided from the request.

test("an abstract question is recognised as explanatory", () => {
  // The live failure: this exact message reached build_app and scaffolded a
  // five-file "Javascript App" into the workspace. The user asked for an
  // explanation and got a directory.
  for (const question of [
    "explain how promises work in javascript",
    "how do i add a guard to a function",
    "what is a closure",
    "why does async/await need a try block",
    "compare rest and graphql"
  ]) {
    assert.equal(isExplanatoryQuestion(question), true, `should restrain: ${question}`);
  }
});

test("a question about a real file is not restrained", () => {
  // It names something concrete and may well need to open it.
  assert.equal(isExplanatoryQuestion("what is in D:/trhai/package.json"), false);
  assert.equal(isExplanatoryQuestion("explain what app.ts does"), false);
});

test("a request to build something is not a question", () => {
  // The case that must keep working. These name no verb the classifier tracks
  // in one instance and are plainly orders in the others.
  for (const request of [
    "build me a task tracker",
    "I need a pomodoro timer app",
    "make a snake game"
  ]) {
    assert.equal(isExplanatoryQuestion(request), false, `must stay buildable: ${request}`);
  }
});


// Whether there is actually something to calculate.

test("a real sum looks arithmetic", () => {
  for (const sum of ["what is 2+2", "12.5 * 3 + 7", "what is 15 percent of 80", "add 12 and 30", "how much is 400 divided by 8"]) {
    assert.equal(looksArithmetic(sum), true, `should offer the calculator for: ${sum}`);
  }
});

test("a pattern or a syllogism does not", () => {
  // Both were answered by the calculator when it was offered unconditionally:
  // the sequence got 80 and the syllogism got 20. Neither is a sum.
  for (const notASum of [
    "What comes next: 2, 6, 12, 20, 30, ?",
    "If all bloops are razzies and all razzies are lazzies, are all bloops lazzies?",
    "what's today's date?",
    "read the file at C:/work/notes.txt"
  ]) {
    assert.equal(looksArithmetic(notASum), false, `should not offer the calculator for: ${notASum}`);
  }
});

test("a negated verb does not hide the order the sentence opens with", () => {
  // "change" sits earlier in the word list than "append", was found first, was
  // negated - and the whole group was skipped, so this was not a write at all.
  const verdict = classifyIntent("append hello to notes.txt, don't change anything else");
  assert.equal(verdict.action, true);
  assert.equal(verdict.kind, "write");
  // The negation itself still holds.
  assert.equal(classifyIntent("Do not create or edit any files. Just tell me what a package.json is for").action, false);
});

// ---- How many changes an order asks for ----------------------------------------
//
// Too low is the costly mistake - it cuts off a real second step - so every
// case that is not plainly one change has to come back null, not 1.

test("the live request, and the usual ways of asking for one change, count as one", () => {
  for (const request of [
    "Append this exact line to the end of post-edit-check-tmp/server.js: // second harmless comment",
    "create notes.txt saying hello",
    "Edit server.js to add a /health route",
    "please change the port in server.js to 3001",
    "In server.js, change the port to 3001",
    "append hello to notes.txt, don't change anything else",
    "append a line to the build script in package.json",
    "read notes.txt and add a line saying omega",
    "I need you to add a line saying hi to notes.txt",
    "add 'hello, world' to notes.txt",
    // A folder's name is a place, not a word of the order.
    "append beta to bug-fixes/notes.txt",
    "add a line to all-tests/notes.txt",
    // However many lines an append carries, it is one call. Live, left
    // uncounted, this one wandered on for four rounds of invented lines.
    "Append these lines to the end of post-edit-check-tmp/server.js: // alpha and // beta",
    // The comma after a path still ends its clause. Live, it was swallowed
    // with the path, this went uncounted, and the file was overwritten.
    "in battery-tmp/notes.txt, replace 'first note' with 'first note (edited)'"
  ]) {
    assert.equal(changesAskedFor(request), 1, request);
  }
});

test("what to write is not counted as what to do", () => {
  // After a colon, and inside quotes, the words are the content.
  assert.equal(changesAskedFor("append this line to notes.txt: remember to fix the car and buy milk"), 1);
  assert.equal(changesAskedFor('write "a and b, then c" into notes.txt'), 1);
  // A further order after the content is still an order.
  assert.equal(changesAskedFor("append this to notes.txt: hello, then restart the app"), null);
});

test("two orders in one sentence count as two", () => {
  assert.equal(changesAskedFor("add a route to server.js and restart the app"), 2);
  assert.equal(changesAskedFor("add a route to server.js, then run the app"), 2);
  assert.equal(changesAskedFor("append beta to two-changes/notes.txt, then append gamma to two-changes/notes.txt"), 2);
});

test("anything that might be more than one change is left uncounted", () => {
  for (const request of [
    "create a.txt and b.txt",
    "update a.js and b.js",
    "add a comment and a blank line to x.js",
    "add salt and pepper to notes.txt",
    "rename a.js to b.js",
    "copy a.js to b.js",
    "fix the typos in readme.md",
    "remove all the console.log calls from server.js",
    "remove the debug lines from server.js",
    "add these lines to notes.txt\nalpha\nbeta",
    "the title in index.html should say hello",
    ""
  ]) {
    assert.equal(changesAskedFor(request), null, JSON.stringify(request));
  }
});

test("read-only Unreal Editor requests are recognized", () => {
  for (const request of [
    "check the Unreal Editor connection",
    "show Unreal Editor status",
    "list Unreal assets",
    "search Unreal for BP_Kat",
    "describe this Blueprint in Unreal Engine",
    "inspect UE5 project assets"
  ]) {
    assert.equal(wantsUnrealRead(request), true, request);
  }
});

test("Unreal modification requests are not read-only requests", () => {
  for (const request of [
    "create a Blueprint in Unreal",
    "modify BP_Kat in Unreal",
    "save the Unreal project",
    "compile the Unreal project",
    "fix the Unreal character"
  ]) {
    assert.equal(wantsUnrealRead(request), false, request);
  }
});

test("selection requests are read-only Unreal inspections, with or without naming Unreal", () => {
  for (const request of [
    "Inspect the selected actor.",
    "Show me the selected actor",
    "Describe the selected actors",
    "What is selected in the Unreal editor?",
    "Which actor is selected in Unreal?"
  ]) {
    assert.equal(wantsUnrealRead(request), true, request);
  }
  assert.equal(classifyIntent("Inspect the selected actor.").expects.includes("unreal_inspect"), true);
  for (const request of [
    "How do I inspect the selected actor in Unreal?",
    "Explain the selected actor",
    "Delete the selected actor in Unreal",
    "Move the selected actor",
    "What is an actor in Unreal?",
    "Inspect the selected row in the spreadsheet"
  ]) {
    assert.equal(wantsUnrealRead(request), false, request);
  }
});

test("questions about the Unreal editor as it is now are read-only inspections", () => {
  for (const request of [
    "Which map is loaded in Unreal?",
    "What map is open in Unreal?",
    "Which world is loaded in the Unreal editor?",
    "What is the current Unreal level?",
    "Which Unreal level is loaded?",
    "Is the Unreal editor in play mode?",
    "Is a play session active in Unreal?",
    "Is Unreal running?",
    "Is the Unreal editor open?",
    "What actors are in the Unreal level?",
    "How many actors are in the Unreal world?",
    "Summarize the current Unreal world",
    "Tell me about the selected actor in Unreal",
    "Give me a blueprint summary of the selected Unreal blueprint"
  ]) {
    assert.equal(wantsUnrealRead(request), true, request);
  }
  assert.equal(classifyIntent("Which map is loaded in Unreal?").expects.includes("unreal_inspect"), true);
  for (const request of [
    "What is a map in Unreal?",
    "What is a level in Unreal Engine?",
    "How do I see which map is loaded in Unreal?",
    "Which map should I use for my Unreal game?",
    "What maps come with Unreal Engine?",
    "What is play mode in Unreal?",
    "Explain Unreal play mode",
    "Is Unreal Engine free?",
    "Is Unreal good for beginners?",
    "What is the current version of Unreal?",
    "Load a different map in Unreal",
    "Open the ThirdPerson map in Unreal"
  ]) {
    assert.equal(wantsUnrealRead(request), false, request);
  }
});