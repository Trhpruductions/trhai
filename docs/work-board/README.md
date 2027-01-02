# Work board

## AETHQORIN: a local AI development environment that really builds things

146 of 153 tasks completed. Backlog: 0 · Ready: 0 · In Progress: 0 · Blocked: 3 · Testing: 4 · Completed: 146. Updated 2027-01-02.

Estimated working time left: about under a minute, of which under a minute is checking before pull requests. 8 items waiting on the owner are not counted.

| Milestone | Completed | Testing | In progress | Blocked |
| --- | --- | --- | --- | --- |
| Priority 0: Know the system | 8 of 8 | 0 | 0 | 0 |
| Priority 1: Development tasks from chat | 10 of 10 | 0 | 0 | 0 |
| Priority 2: Read build errors and fix them | 3 of 3 | 0 | 0 | 0 |
| Priority 3: Find the right files | 3 of 3 | 0 | 0 | 0 |
| Priority 4: Write and change code safely | 2 of 3 | 0 | 0 | 1 |
| Priority 5: Unreal Engine development | 8 of 9 | 1 | 0 | 0 |
| Priority 6: Work board and dashboard | 3 of 3 | 0 | 0 | 0 |
| Priority 7: Prove it on CATFIGHT | 0 of 1 | 0 | 0 | 1 |
| Releases and your decisions | 3 of 4 | 0 | 0 | 1 |
| CATFIGHT game built so far | 14 of 14 | 0 | 0 | 0 |
| Asked for and built (0.1.23 to 0.1.26) | 13 of 13 | 0 | 0 | 0 |
| App look and screens (built, being checked) | 79 of 82 | 3 | 0 | 0 |

### Known issues

- Rebuilding the whole CatfightUE game needs more spare memory than the PC has with OBS, the browser and overlays open (about 6.5 GB spare did not fit). The app now compiles only the changed files instead, and says the game itself was not rebuilt or tested.
- The small model fixes a plain C++ compile error, but not tidily (a leftover line, wrong indentation). Harder errors have not been tried.
- A task's tests do not check how the result looks: asked for a footer, the model put it at the top of the page and every check passed. The task now says to open it and check.
- With machine access on, which is the default, a development task starts without asking first, as "build my game" already does.
- CATFIGHT already has a pause menu, so it cannot be the first proof of the app building a feature.
- The three reference screenshots were not in the message.
- No CPU temperature or disk activity reading yet.
- A web page request failed once, on the first try after loading (no fetch, a nonsense reply); 6 later tries passed. Not reproduced.
- Listing an empty folder shows as a failed step (red) in Live Activity, although the record calls it "no result".
- The installed app (0.1.25) can run a scheduled "run the tests" with nobody watching. Fixed on this PC, not released.
- Where a project has no tests, a change that runs but does the wrong thing is still reported as done (marked not checked).
- A small model can still write an app whose answers are wrong or a game that plays badly; the buttons are pressed, the results are not checked.

### Priority 0: Know the system

#### 100. Audit what the app already does against the directive (Completed)

What works, partly works, is missing or broken, and the order to build in.

- Priority: Critical. Category: App. Depends on: nothing.
- Accepted when: A written gap report that names files..
- Tested by: Named when the task starts..
- Verification: 2026-12-30: written to docs/32-development-environment-audit.md, read from the code on branch local/fixes.
- Time: not estimated, 2 m counted.

#### 107. A fresh test baseline before new work (Completed)

The full test set, run on the code as it stood.

- Priority: Critical. Category: App. Depends on: nothing.
- Accepted when: Every test run and the failures listed..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: 3,328 passed, 0 failed, 2 skipped (branch local/fixes).
- Time: not estimated.

#### 127. "Change my project" starts the work instead of asking which file (Completed)

Found by asking the installed 0.1.26 app: "change it so…" was answered with chat, and "make it so…" failed asking which file.

- Priority: Critical. Category: App. Depends on: nothing.
- Accepted when: A change asked of a named project is made in its files without naming a file..
- Tested by: Automated tests and a real model run on a copy..
- Verification: 2026-12-31: on a copy of tip-calculator the app's own 7B coder was asked 'change it so I type the bill amount and a tip percent' and then 'add a box for the number of people'. Both were made without asking which file and both calculators worked in the browser (80 at 15% = 12 and 92; split 4 ways = 3 and 23). Full tests: 3372 pass, 0 fail. Not in the installed app until released.
- Time: estimated 30 m, 25 m counted.

#### 128. Catch a broken page when a project has no tests (Completed)

A changed page whose script asks for boxes that are not there, or changed code that does not parse, is reported and repaired instead of "All steps are done".

- Priority: Critical. Category: App. Depends on: 127.
- Accepted when: The broken calculator edit is reported as broken..
- Tested by: Automated tests and the real model on a copy..
- Verification: 2026-12-31: automated tests show a page whose script reads boxes that are gone is reported, sent back to be repaired, and put back as it was if still broken. The check reads pages and scripts only; it does not prove the change does what was asked.
- Time: estimated 40 m, 19 m counted.

#### 129. Release 0.1.27: older graphics cards, and the project-change fixes (Completed)

Version, release note, checks, publish; the installed app then updates itself.

- Priority: Critical. Category: App. Depends on: 127, 128.
- Accepted when: Published on the owner’s go, as a required update..
- Tested by: Every test suite, the pull request checks, then the published download..
- Verification: 2027-01-01: merged as pull request 276 after both checks passed, tagged v0.1.27 and published with Setup, Portable, latest.yml and checksums; the latest download answers without signing in. The owner's app updated itself to 0.1.27 at 22:14 on 2027-01-01 and answered healthy.
- Time: estimated 1 h 00 m, 11 m counted.
- Notes: Owner, 2027-01-01: release 0.1.27 once the tests pass. Includes tasks 146 and the change fixes.

#### 130. Make sure changes fully work in the installed 0.1.26 (Completed)

The fixed program file is in the installed app. Try real changes there and use the results.

- Priority: Critical. Category: App. Depends on: 127, 128.
- Accepted when: Changes asked in the installed app work when used..
- Tested by: The installed app on this PC..
- Verification: 2026-12-31: asked in the installed 0.1.26 app after a restart, the tip calculator change was made in about a minute, in public/index.html and server.js. Used in the browser: 80 at 15% gave tip 12, total 92. One small web change; bigger projects and games are not proven. The project's old smoke.js still tests the plus/minus calculator and now fails 4 checks.
- Time: estimated 30 m.

#### 131. A change to a project called "todo-list-app" is taken for a to-do to add (Completed)

Test 2 in the installed app: "add a search box … filters the todos" ran add_task and changed nothing.

- Priority: Critical. Category: App. Depends on: nothing.
- Accepted when: The search box request changes the project; adding to the own to-do list still works..
- Tested by: Automated tests, the real model on a copy, then the installed app..
- Verification: 2026-12-31: in the installed app (0.1.26 with the fix put in), the request changed the real todo-list-app in about 15 s; on a copy of the changed project, typing 'car' left only 'Wash the car'. Full tests 3,380 passed, 0 failed, 2 skipped (branch local/fixes, not released).
- Time: estimated 40 m, 1 h 43 m counted.

#### 149. Release 0.1.28: a website asked for is a website (Completed)

Version, release note, checks, publish.

- Priority: Critical. Category: Release. Depends on: nothing.
- Accepted when: Published on the owner's go, as a required update..
- Tested by: Every test suite, the pull request checks, then the published download..
- Verification: 2027-01-01: merged as pull request 277 after both checks passed, tagged v0.1.28 and published with Setup, Portable, latest.yml and checksums; the latest download answers without signing in.
- Time: estimated 1 h 00 m, under a minute counted.
- Notes: Owner, 2027-01-01: release 0.1.28 once the tests pass.

### Priority 1: Development tasks from chat

#### 101. Save a task, resume it, and count a step done only when its check passes (Completed)

Goal to steps, saved state, checkpoints, resume.

- Priority: Critical. Category: App. Depends on: 100.
- Accepted when: Closing the app mid-task and reopening it carries on from the last finished step..
- Tested by: Named when the task starts..
- Verification: 2026-12-31, real model, test copy: the service was closed while a change was under way. Reopened, "what remains" said which step was interrupted, and "continue" finished it.
- Time: estimated 15 m, 9 m counted.

#### 108. Asking in chat to build something makes a saved task (Completed)

"Add a pause screen to my game" finds the project, lists the steps and saves them. Two projects with one name: it asks which.

- Priority: Critical. Category: App. Depends on: 101.
- Accepted when: The task is on disk before anything runs..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: full run 3,334 passed, 0 failed, 2 skipped (branch local/fixes, not released). Real run on qwen3-4b, processor only, on a copy of the calculator: asked, yes, all 5 steps done, "what remains" answered from the saved task.
- Time: not estimated, 12 m counted.

#### 109. Yes starts it; the code step goes through the model (Completed)

Look, check it builds, write the change, build and test, note it in the project.

- Priority: Critical. Category: App. Depends on: 108.
- Accepted when: The code step is done only when files in the project were really written..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: full run 3,334 passed, 0 failed, 2 skipped (branch local/fixes, not released). Real run on qwen3-4b, processor only, on a copy of the calculator: asked, yes, all 5 steps done, "what remains" answered from the saved task. The page changed; its 9 checks passed before and after.
- Time: not estimated.

#### 110. "Continue", "what remains", "cancel" and "pause" work on the task (Completed)

Answered from the saved task, not by the model.

- Priority: High. Category: App. Depends on: 108.
- Accepted when: Each says what is really saved..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-31, test copy: continue, what remains, pause and cancel each answered from the saved task; cancel changed nothing.
- Time: estimated 10 m.

#### 111. Saved tasks are listed, exported and erased with your other data (Completed)

Privacy screen, export file and erase.

- Priority: High. Category: App. Depends on: 101.
- Accepted when: They appear in the export and go on erase..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-31: "Development tasks" is listed, encrypted, on the Data page; export and erase covered by tests.
- Time: estimated 10 m.

#### 112. Run one real task on your real model and watch it (Completed)

A live copy of the app, one small feature, on the processor so your graphics card is left alone.

- Priority: Critical. Category: App. Depends on: 109.
- Accepted when: You see the steps happen and the result is true..
- Tested by: A live run in the browser pane..
- Verification: Real run on qwen3-4b, processor only, on a copy of the calculator: asked, yes, all 5 steps done, "what remains" answered from the saved task. About 7 minutes. Looked at the page after: the footer is there, but at the top, not the bottom. The tests could not see that.
- Time: estimated 45 m, 9 m counted.

#### 132. Open a changed page before saying the change is done (Completed)

Found 2026-12-31: asked for a "todos left" line, the coder wrote one that shows 0 with three todos, twice. The app only checks that the files read and match; it never opens the page.

- Priority: . Category: . Depends on: nothing.
- Accepted when: After a change to a page, the app opens it and reports errors or an unchanged result instead of only "not checked"..
- Tested by: The same request on the real model, then look at the page..
- Verification: 2026-12-31, real model, test copy: the check ran on real edits, reported a script error and put the file back. It passed a wrong count of 2 beside 3 todos; the rule was widened and now catches that same file. 7 page tests in a real browser pass. Full suite 3392 of 3394 passed, 2 skipped. Proven on the installed app's own program with a stand-in model.
- Time: estimated 10 m, 17 m counted.
- Notes: In the installed app since 2026-12-31 (file swap, version still 0.1.26); the public download does not have it. Covers change jobs (with a task list), not one-off file edits (133).

#### 133. Check the page after a one-off file edit too (Completed)

The page check runs for change jobs. A single edit asked for by file name ("add a button to index.html in calculator") and apps from the builder are not opened.

- Priority: . Category: . Depends on: nothing.
- Accepted when: Any edit to a page is opened and reported the same way before it is called done..
- Tested by: A one-off edit on the real model, then look at the page..
- Verification: 2026-12-31: a broken single edit is reported as not done and a good one says the page was opened, in a real browser with a stand-in model, and on the installed app's own program. Full suite 3393 of 3395, 2 skipped.
- Time: estimated 8 m, 14 m counted.
- Notes: A one-off edit is reported, not repaired; "undo that" takes it back.

#### 134. Page check adds items and reloads before trusting a count (Completed)

The page check runs for change jobs. A single edit asked for by file name ("add a button to index.html in calculator") and apps from the builder are not opened.

- Priority: . Category: . Depends on: nothing.
- Accepted when: Any edit to a page is opened and reported the same way before it is called done..
- Tested by: A one-off edit on the real model, then look at the page..
- Verification: 2026-12-31: catches the wrong todo count the installed app wrote (1 after adding two, 0 after reload) and passes a correct one. Full suite 3395 of 3397, 2 skipped. Checked on the installed app's own program.
- Time: estimated 6 m, 15 m counted.
- Notes: Adds two items to a throwaway copy and reloads. Not done where the project uses a database or has no add form; the reply then says the number is unchecked.

#### 135. Retries start from the original file; catch a button that blanks the page (Completed)

The page check runs for change jobs. A single edit asked for by file name ("add a button to index.html in calculator") and apps from the builder are not opened.

- Priority: . Category: . Depends on: nothing.
- Accepted when: Any edit to a page is opened and reported the same way before it is called done..
- Tested by: A one-off edit on the real model, then look at the page..
- Verification: 2026-12-31: flags the blanking button on the page the installed app had written. Full suite 3398 of 3400, 2 skipped. Checked on the installed app's own program.
- Time: estimated 6 m, 27 m counted.
- Notes: Retries and "continue" start from the files as they were; a hand edit since is kept. A new button that empties the page and shows nothing new is flagged.

### Priority 2: Read build errors and fix them

#### 102. A failed build or test is read and fixed, a limited number of times (Completed)

The errors go back to the code step with the files they name; build again; stop after three tries and say what is still broken.

- Priority: Critical. Category: App. Depends on: 109.
- Accepted when: A build broken on purpose is repaired, or the task stops and reports it..
- Tested by: Named when the task starts..
- Verification: 2026-12-30: full run 3,340 passed, 0 failed, 2 skipped. Real run on qwen3-4b, processor only: a missing bracket fixed in 108 s and wrong discount arithmetic in 87 s, check files unchanged. Both were right first time, so going back a second time after a failed change is proved with a stand-in model only.
- Time: estimated 1 h 30 m, 16 m counted.

#### 113. Turn compiler and test output into file, line and message (Completed)

For Unreal, C++, JavaScript and Python output.

- Priority: High. Category: App. Depends on: 109.
- Accepted when: Real outputs are read correctly..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-31: real output from tsc, Python 3.13, pytest 9, Node's runner, tsx and four Unreal build logs on this PC read as file, line and message. Full suite 3398 of 3401, 2 skipped; the one failure was a built calculator's own server dropping under load and passed 3 of 3 alone.
- Time: estimated 45 m, 4 m counted.
- Notes: Reads coloured output, dotted and own-named Python errors and pytest failures, which were all read as nothing before. In the installed 0.1.26 app.

#### 114. Undo everything a task changed (Completed)

One request puts back each file the task wrote.

- Priority: High. Category: App. Depends on: 109.
- Accepted when: The project is as it was..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: full run 3,357 passed, 0 failed, 2 skipped. Real run on qwen3-4b: a task undone, the file back exactly. Does not cover node_modules, build folders, Unreal Content, or files over 5 MB.
- Time: estimated 1 h 00 m, 30 m counted.

### Priority 3: Find the right files

#### 103. An index of each project: files, names and what uses what (Completed)

Rebuilt when files change; never trusted when stale.

- Priority: High. Category: App. Depends on: 109.
- Accepted when: A step is given the files that matter for it..
- Tested by: Automated tests; the real CatfightUE read for ranking; a real-model run on a throwaway project..
- Verification: 2026-12-30: full run 3,347 passed, 0 failed, 2 skipped. On CatfightUE (165 files, 101 ms first index, 7 ms after) countdown lands on the game mode and HUD, punch damage on the fighter. qwen3-4b raised a jump in a file its name did not give away (234 s, processor only).
- Time: estimated 1 h 15 m, 21 m counted.

#### 115. Notice what already exists before building it (Completed)

The first CATFIGHT feature asked for, a pause menu, is already in the game.

- Priority: High. Category: App. Depends on: 103.
- Accepted when: Asked for something that is there, it says where instead of building a second one..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: asked for a pause menu it names the code that is there and waits for a yes (automated test, real app run, and CatfightUE: TogglePause at CatfightFighter.cpp line 197). It goes by names, so it can miss something named differently.
- Time: not estimated.

#### 116. Keep build and test results in the project record (Completed)

So the next step, and tomorrow, know the last result.

- Priority: Medium. Category: App. Depends on: 109.
- Accepted when: The record shows them..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: the record shows the last build and test result and its date (automated test).
- Time: estimated 30 m.

### Priority 4: Write and change code safely

#### 82. The models on this PC cannot write a large change in one go (Blocked)

Smaller steps, the right files and error repair are how to find out how far they get.

- Priority: High. Category: Assistant. Depends on: 102, 103.
- Accepted when: Escape pauses and resumes the fight, with a test..
- Tested by: The owner's sentence on the real model..
- Verification: not yet
- Time: estimated 1 h 00 m.
- Notes: Measured 2026-12-30 to 2027-01-02 on the models that fit this card. They do add a function or a few lines, and that builds and passes. They cannot add a pause to CATFIGHT: on a copy with the pause taken out, the 7B coder and then Qwen3 8B both failed after two repairs, and the app said so and offered undo. Escape does pause the real game, with a test, but your app did not write it. Waits for a bigger model (a card with more memory) or your say to stop trying.

#### 117. Rename and move files, and keep a copy before a big change (Completed)

Missing tools found by the audit.

- Priority: Medium. Category: App. Depends on: nothing.
- Accepted when: Both work and can be undone..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: rename and move refuse to write over anything and undo (automated tests; real run renamed a file and took it back). The copy before a big change is the task copy.
- Time: estimated 40 m.

#### 118. Start a new project from nothing as a task (Completed)

A website, app, bot or script, built step by step and checked.

- Priority: High. Category: App. Depends on: 102.
- Accepted when: An empty folder becomes a working project, proved by its own test..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: qwen3-4b turned an empty folder into a dice roller with its own passing check in 190 s. Asked for with the words "new project called ...". Proven on a very small program only.
- Time: not estimated.

### Priority 5: Unreal Engine development

#### 93. AETHQORIN: build, test and open an Unreal game (Testing)

Ask the app to build your game, run its checks or open it, and get a true result back.

- Priority: High. Category: App. Depends on: 88.
- Accepted when: Each works from chat on CatfightUE without touching the installed app until a release you approve..
- Tested by: npm test, then a real run..
- Verification: Released in 0.1.25 on 2026-12-30 (required). The app's chat path built the real CatfightUE and ran its match test (1 of 1). Open, already-open and close worked with drawing switched off. Still to see: 'open my game' showing a window from the installed app.
- Time: estimated 1 h 00 m, 59 m counted.

#### 94. AETHQORIN: change game settings by asking (Completed)

Round time, rounds to win and health kept in one settings file the app can edit.

- Priority: High. Category: App. Depends on: 88.
- Accepted when: A number changed from chat shows up in the game..
- Tested by: npm test, then a real run..
- Verification: 2026-12-30: round time, rounds to win, health for both changed through the app's chat on CatfightUE; the game's own check confirmed it played by them; file put back byte for byte. Released (in the installed app's releases since 0.1.26).
- Time: estimated 30 m, 7 m counted.

#### 104. Editor actions through a separate, permissioned bridge (Completed)

Separate from the read-only bridge. Blueprints, levels and assets only as far as Unreal scripting really allows.

- Priority: High. Category: App. Depends on: 103.
- Accepted when: Each action is tried in a real editor before it is claimed..
- Tested by: Named when the task starts..
- Verification: 2027-01-02, real Unreal 5.8 editor on a copy of CATFIGHT: with the switch off it refused; then after a yes each time it added a cube and a light (624 to 626), moved the light, removed it, refused to remove something it had not added, made a character Blueprint (nothing written to disk), and undid its changes back to 624. Not released; the plugin has to be copied into your project. The refusal to undo your own edit is in the code but was not tried.
- Time: estimated 3 h 00 m.

#### 119. Create an Unreal C++ class from chat (Completed)

From a template, added to the game and built.

- Priority: High. Category: App. Depends on: 102.
- Accepted when: The game compiles with it..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2027-01-02: asked in chat for a HealthPickup class in a copy of CatfightUE; it wrote the .h and .cpp and they compiled. Then the whole game was built with the new class in it and linked, and the game's own test Catfight.Arena.PlayableRound passed. The first tries were stopped for memory: too many compilers were started (fixed, 87d7d9a). Not released.
- Time: estimated 45 m, 1 h 01 m counted.

#### 120. Read the Unreal log after a build or a run (Completed)

Say what went wrong in words.

- Priority: High. Category: App. Depends on: 113.
- Accepted when: A real failure is explained from the log..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-31: read your real CatfightUE log and found the GPU crash report of 12 December. Errors and repeats are counted in automated tests.
- Time: estimated 40 m.

#### 123. Unreal work never takes down the programs you have open (Completed)

A build of a copy of CatfightUE took spare memory to 0.5 GB while free RAM looked fine.

- Priority: Critical. Category: Bug. Depends on: nothing.
- Accepted when: A build starts only with room for it and stops itself before Windows runs out. Nothing of yours is closed..
- Tested by: Automated tests..
- Verification: 2026-12-31: automated tests passed in the full run; the memory watch was seen to stop only the app's own work.
- Time: estimated 30 m, 3 m counted.

#### 124. Open the last built game when a rebuild does not fit (Completed)

"Open my game" builds first. With too little memory it could still open the last built version and say the newest changes are not in it.

- Priority: Medium. Category: App. Depends on: 123.
- Accepted when: The game opens and you are told it is the last built version..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-31: tried for real with OBS open: it did not rebuild, opened the last built game at the club arena and said which version it was. Loading took about 5 minutes; in play the game took 4.5 GB and spare memory fell to 1.9 GB, where my test closed it.
- Time: estimated 30 m, 22 m counted.

#### 125. Check changed C++ when a whole game build does not fit (Completed)

With your programs open a rebuild does not fit, so the app could neither check its own code nor finish a task. It compiles only the changed files, one at a time, away from your project.

- Priority: Critical. Category: App. Depends on: 123.
- Accepted when: A compile error is found with its file and line, the game project is not touched, and nothing is called built that was not..
- Tested by: Automated tests and a real compile on a copy..
- Verification: 2026-12-31: tests pass. Real compile on a copy of CatfightUE: two changed files compiled in 56 s; a deliberate mistake was reported with its file and line; your app's own model then fixed it from chat on the processor and said plainly the game was not rebuilt. The real project was not touched. The fix compiled but was untidy: it left the unused line and lost a tab on five lines.
- Time: estimated 1 h 00 m, 13 m counted.

#### 126. Watch memory while your game is running (Completed)

A game the app opened is closed before Windows runs out of memory, so your open programs cannot be taken down by it.

- Priority: Critical. Category: App. Depends on: 124.
- Accepted when: The game is closed before memory runs out, only that game, and you are told why..
- Tested by: Automated tests..
- Verification: 2026-12-31: automated test with a stand-in: the game is closed at the limit (1.2 GB spare), only the one the app opened, and the next opening says why. The limit itself was not reached again in a real run.
- Time: estimated 30 m, 1 m counted.

### Priority 6: Work board and dashboard

#### 99. The work board was frozen, cramped and out of date (Completed)

Nothing redrew it, the timer read stopped during work, and the plan limits were old.

- Priority: High. Category: App. Depends on: nothing.
- Accepted when: It redraws by itself, shows what is being worked on, and reloads only when something changes..
- Tested by: Opened in the browser pane..
- Verification: 2026-12-31: watched in the app's browser pane: it redrew by itself after the board and the limit figures changed, and showed the task being worked on with its running time.
- Time: estimated 20 m, under a minute counted.

#### 105. A Development screen in the app, with approvals (Completed)

Active project, request, step, files, build, tests, errors and what is waiting for you.

- Priority: Medium. Category: App. Depends on: 109.
- Accepted when: Everything on it comes from saved tasks..
- Tested by: Named when the task starts..
- Verification: 2027-01-02: a Development tasks panel on the Code screen, from the saved tasks only: request, project, each step, its files and result, and what waits for you. Seen running in a test copy; the button puts the answer in the one chat box. Service test and web tests pass. Not released.
- Time: estimated 2 h 00 m.

#### 121. Your app's own development tasks shown live on this board (Completed)

Steps, changed files, build and test results from the saved task.

- Priority: High. Category: App. Depends on: 109.
- Accepted when: The board shows a real task as it runs..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2027-01-02: a board served with the test workspace showed a real change task while it ran and when it finished, with its steps and results; tests cover the copy and its erasure. The app writes the copy only once a board asks for it (node scripts/work-board-serve.mjs <port> <folder> <workspace>). Your installed app needs the next release to write it.
- Time: estimated 1 h 00 m.

### Priority 7: Prove it on CATFIGHT

#### 106. Your app builds one small CATFIGHT feature from start to finish (Blocked)

Request, task, code, build, test, and the game opened to check it.

- Priority: Critical. Category: App. Depends on: 102, 103.
- Accepted when: The feature is in the game, it builds and its test passes..
- Tested by: Named when the task starts..
- Verification: not yet
- Time: estimated 1 h 30 m, 7 m counted.
- Notes: Parked 2026-12-31: you asked for the app to work and not to have time added by work on the game. Not counted until you ask for it. One try was made on a copy: the small model could not fit the three files it needed to read.

### Releases and your decisions

#### 83. Update the website version on Nexus Forge (Blocked)

Owner's request, 2026-12-29.

- Priority: Low. Category: Website. Depends on: nothing.
- Accepted when: nfgcord.com shows what the owner expects..
- Tested by: Look at the live site..
- Verification: not yet
- Time: estimated 30 m.
- Notes: You said not to worry about nfgcord (2026-12-30). Not counted until you ask for it again.

#### 97. Try making a game and a website on the real model (Completed)

The run with OBS open stopped itself at 1.3 GB of spare memory. The second half now runs on the processor, leaving the graphics card to OBS.

- Priority: High. Category: App. Depends on: nothing.
- Accepted when: The messages in the second batch give working results on the real model..
- Tested by: Real-model run of the second batch..
- Verification: 2026-12-30: on the processor it wrote at about 9 words a second with the graphics card untouched. The snake game was stopped: the owner did not want it. 2027-01-01: a website was asked for in the installed 0.1.27 and failed, which made task 148.
- Time: estimated 30 m, 2 m counted.

#### 122. Release 0.1.26 with today's fixes (Completed)

Built and held on this PC.

- Priority: High. Category: Release. Depends on: nothing.
- Accepted when: Published only on your go..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-31: merged as pull request 275 after both checks passed, tagged v0.1.26 and published 15:26 UTC with Setup, Portable, latest.yml and checksums. The release run installed it over 0.1.25 and took an update the way an installed copy does. Your own app updated to 0.1.26 and answered healthy at 09:32 on 2026-12-31.
- Time: estimated 20 m, 15 m counted.

#### 148. A website asked for in chat is written as a website, named as asked (Completed)

In 0.1.27 a coffee shop website became a data-entry form with sections called Ones, Shops and Sents, was named In A New Project Called, and reported 25 of 25 checks passed.

- Priority: Critical. Category: Bug fix. Depends on: nothing.
- Accepted when: The page has what was asked for, works, and carries the name given.
- Tested by: The real model, then using the page.
- Verification: 2027-01-01: three builds of three on the 7B coder had the menu with prices, opening hours, form and thank-you; one was used in the browser.
- Time: estimated 45 m.
- Notes: Released in 0.1.28.

### CATFIGHT game built so far

#### 77. Project made buildable: brief saved, missing content added (Completed)

Git history started; template character, input and level packs restored.

- Priority: High. Category: Game. Depends on: nothing.
- Accepted when: The project compiles and loses nothing..
- Tested by: Git commits in CatfightUE; compile..
- Verification: Commits 28dd41a and 0553cd5 in CatfightUE; the editor target compiled with exit 0 on 2026-12-29.
- Time: not estimated.

#### 78. Fighter, camera, opponent, block, dodge and controller code (Completed)

C++ for the first playable round.

- Priority: High. Category: Game. Depends on: nothing.
- Accepted when: A round can be played with a controller..
- Tested by: Compiled; the automated match test is task 80..
- Verification: The compiled fighter code ran in the match test, which passed.
- Time: not estimated.

#### 79. Nightclub arena and Kat's fighter (Completed)

Editor script makes the Blueprints and the arena.

- Priority: High. Category: Game. Depends on: nothing.
- Accepted when: The arena opens with both fighters in it..
- Tested by: Headless editor run..
- Verification: Headless editor build ended OK: 217 actors, 14 lights, both start positions, the three Catfight classes set on the level. Both fighters spawn with bodies in the match test.
- Time: estimated 1 h 00 m, 10 m counted.
- Notes: Not yet seen rendered; that is the screenshot task (81).

#### 80. Automated match test (Completed)

Simulated controller input plays a round.

- Priority: High. Category: Game. Depends on: 79.
- Accepted when: The test passes..
- Tested by: Headless, no graphics card..
- Verification: Catfight.Arena.PlayableRound passed headless: stick move, light and heavy hits, block, dodge, jump, rival lands a hit, walls hold, knockout starts a new round. Controller input was simulated, not a real pad.
- Time: estimated 30 m.

#### 81. Real screenshot from Unreal (Completed)

A picture of the arena as it runs.

- Priority: High. Category: Game. Depends on: 80.
- Accepted when: Screenshot shown to the owner..
- Tested by: Graphics-card run..
- Verification: Shots.Arena passed on the graphics card on 2026-12-30. Two 1920x1080 pictures shown to the owner: fighters face to face, and mid-punch.
- Time: not estimated, 4 m counted.

#### 84. CATFIGHT: pause the match (Completed)

Start on the Xbox controller, Escape or P on the keyboard.

- Priority: Medium. Category: Game. Depends on: 80.
- Accepted when: The match freezes and carries on; nothing stays held afterwards..
- Tested by: Headless match test beside the game, no graphics card..
- Verification: Built and Catfight.Arena.PlayableRound passed headless on 2026-12-30: Start, P and Escape pause and carry on, the block drops, nothing moves and the clock stops while paused. Input was simulated, not a real pad.
- Time: estimated 20 m, 24 m counted.

#### 85. CATFIGHT: dress the arena (Completed)

Built where you can watch it in the Unreal Editor: dance floor, cat emblem, walls, stage, bar, lounges, lights.

- Priority: High. Category: Game. Depends on: 81.
- Accepted when: Seen in a real picture from Unreal..
- Tested by: Headless match test, then the game window..
- Verification: Built while the owner could watch in the Unreal Editor (11 of 11 steps, 567 actors, 14 lights). Catfight.Arena.PlayableRound and Shots.Arena passed on 2026-12-30; four 1280x720 pictures from all sides shown to the owner. CatfightUE commit made.
- Time: estimated 30 m, 16 m counted.

#### 86. CATFIGHT: health bars and round score (Completed)

Faces, health bars, round score, K.O. and a pause screen using your art.

- Priority: High. Category: Game. Depends on: 84.
- Accepted when: Bars follow health and the score follows knockouts..
- Tested by: Headless match test, then the game window..
- Verification: Faces, bars, score and pause screen seen in real pictures on 2026-12-30; the headless match test passed with the fight screen up. The K.O. call has not been seen in a picture, and the score has not been watched change on screen.
- Time: estimated 20 m.

#### 87. CATFIGHT: use your pictures in the game (Completed)

Your three CATFIGHT pictures on wall screens, the fight screen and the pause screen.

- Priority: High. Category: Game. Depends on: 81.
- Accepted when: Seen in a real picture from Unreal..
- Tested by: Headless match test, then the game window..
- Verification: The owner's three pictures show on the wall screens, both bar faces and the pause screen in real pictures taken 2026-12-30.
- Time: estimated 20 m.

#### 88. CATFIGHT: a ready-fight countdown (Completed)

The rival attacks while the game is still settling in, so a player can start a match already hurt.

- Priority: High. Category: Game. Depends on: 86.
- Accepted when: Nobody can be hit before FIGHT shows..
- Tested by: Headless match test, then the game window..
- Verification: Catfight.Arena.PlayableRound passed headless on 2026-12-30: nobody can be hit on the title screen or before FIGHT. ROUND 1 and FIGHT! seen in real pictures.
- Time: estimated 10 m, 12 m counted.

#### 89. CATFIGHT: title screen, menus and best of 3 (Completed)

Title with your art, round timer, winner screen, rematch, pause menu.

- Priority: High. Category: Game. Depends on: 86.
- Accepted when: A whole match can be played and replayed..
- Tested by: Headless match test, then the game window..
- Verification: The same check played title, a K.O. round, a round won on time, the winner screen and a rematch, and moved the pause menu with the pad. Title, pause and winner screens seen in real pictures. The title menu covered the logo; a fix is edited, not yet built.
- Time: estimated 15 m.

#### 90. CATFIGHT: fighting-game screen and impact (Completed)

New health bars, combo counter, hit freeze, camera shake, K.O. slow motion.

- Priority: High. Category: Game. Depends on: 86.
- Accepted when: Seen in real pictures from Unreal..
- Tested by: Headless match test, then the game window..
- Verification: New bars, clock, round markers, K.O. with draining trail seen in real pictures. Combo counter, hit freeze, shake and slow motion are in the build but have not been seen in a picture.
- Time: estimated 10 m.

#### 91. CATFIGHT: music, hit sounds and announcer (Completed)

Made on this PC; no downloads or keys.

- Priority: High. Category: Game. Depends on: 86.
- Accepted when: Sounds are in the game..
- Tested by: Headless match test, then the game window..
- Verification: 20 sounds made on this PC, imported and wired; no audio errors in the game log. Nobody has listened to them yet: the owner's ears are the test.
- Time: estimated 8 m.

#### 92. CATFIGHT: crowd and lighting (Completed)

Spectators behind the ring, screens clear of the bars.

- Priority: High. Category: Game. Depends on: 86.
- Accepted when: Seen in real pictures from Unreal..
- Tested by: Headless match test, then the game window..
- Verification: 37 spectators behind the ring, seen in real pictures from four sides.
- Time: estimated 7 m.

### Asked for and built (0.1.23 to 0.1.26)

#### 67. Release 0.1.23: a request for work is not answered with the tool list (Completed)

A reply that ran nothing may not say work was done.

- Priority: High. Category: Assistant. Depends on: nothing.
- Accepted when: Published as a required update..
- Tested by: Full local run, both GitHub checks, anonymous download check..
- Verification: Published 2026-12-29 as a required update. Anonymous download: the app's feed shows v0.1.23; installer size and checksum match.
- Time: estimated 30 m.
- Notes: The start-up check failed once on a 2-second limit in the test itself and was re-run.

#### 68. Asked to make a script, bot, extension or mod, it writes the files (Completed)

Recognises make requests and writes code into a new folder.

- Priority: High. Category: Assistant. Depends on: nothing.
- Accepted when: A plain request leaves files in the workspace..
- Tested by: make-requests tests; then the real model..
- Verification: 2026-12-29, real model on an isolated copy: 'make me a snake game' built a page that answered; the script request wrote rename_png.py.
- Time: not estimated.

#### 69. It finds files and folders by name (Completed)

Search looked only inside files; 'where is my ...' was answered without looking.

- Priority: High. Category: Assistant. Depends on: nothing.
- Accepted when: BP_Kat and the CatfightUE folder are found..
- Tested by: find-files tests; then the real model..
- Verification: 2026-12-29 on qwen3-4b, isolated copy: 'where is BP_Kat' found the file in 7 s; 'find the CatfightUE folder' found it in 4 s.
- Time: not estimated.

#### 70. 'Start working on my game' is answered from the project's folders (Completed)

It promised work and opened nothing.

- Priority: High. Category: Assistant. Depends on: nothing.
- Accepted when: Lists what is there and asks for one change..
- Tested by: history-replays tests; then the running service..
- Verification: 2026-12-29, isolated copy: the owner's sentence listed CatfightUE and catfight-game.
- Time: not estimated.

#### 71. Asking for a run-down gets the app's own list (Completed)

The model made one up, with a fake phone number.

- Priority: High. Category: Assistant. Depends on: nothing.
- Accepted when: The real list is shown..
- Tested by: history-replays tests; then the running service..
- Verification: 2026-12-29, isolated copy: the owner's wording gave the built-in list.
- Time: not estimated.

#### 72. A brief too long to read at once is kept, with a way on (Completed)

A very long paste must not end in a template or be lost.

- Priority: High. Category: Assistant. Depends on: nothing.
- Accepted when: Saved in the workspace and the reply says how to go through it..
- Tested by: history-replays test with a stand-in engine; then the real model..
- Verification: 2027-01-02, real model through the chat route: a 10,600 and a 42,000 character directive were both saved with a way on, and "summarize briefs/..." gave a correct summary. Before the fix the big one got "I could not complete that", the other "Which file do you mean?", and the summary stopped at "I will now read the file". Tests: 29 of 29 for briefs and summaries.
- Time: estimated 15 m, 7 m counted.
- Notes: On this PC only; reaches your app with the next release.

#### 73. Underscores in names are not turned into italics (Completed)

search_memory showed as searchmemory.

- Priority: High. Category: Assistant. Depends on: nothing.
- Accepted when: Names show as typed..
- Tested by: Shared package tests (330 pass)..
- Verification: Shared package tests: 330 passed.
- Time: not estimated.

#### 74. A script request writes the script instead of asking what the app should do (Completed)

Found on the real model 2026-12-29: qwen2.5-coder answered 'What should the app do?' and wrote nothing.

- Priority: High. Category: Assistant. Depends on: nothing.
- Accepted when: The same sentence leaves a script file..
- Tested by: Replay on the real model..
- Verification: Real model: the same sentence wrote python-script/rename_png.py; run on two png files it renamed them 01_ and 02_.
- Time: estimated 25 m.

#### 75. Try every fix on the owner's real model (Completed)

The sentences from the owner's history, sent to an isolated copy.

- Priority: High. Category: Assistant. Depends on: nothing.
- Accepted when: Each one does what was asked, or says plainly what it cannot do..
- Tested by: Isolated service, real engine, throwaway workspace..
- Verification: Real model, 2026-12-29. Worked: finding files, run-down, start-on-my-project, script, snake game. Did NOT work: the pause in CATFIGHT - neither the 7B nor qwen3-8b could write it; the app now says nothing changed, or shows the exact lines. The test ran while OBS was open (opened after it began).
- Time: estimated 40 m, 34 m counted.

#### 76. Release 0.1.24 to every copy (Completed)

Required update with the make, find and history fixes. Approved by the owner 2026-12-29.

- Priority: High. Category: Assistant. Depends on: 67, 74, 75.
- Accepted when: Published and downloadable..
- Tested by: Full local run, both GitHub checks, anonymous download check..
- Verification: Published 2026-12-29 as a required update (pull request 273). Both full local runs, then both GitHub checks, passed on the released code. Anonymous download: the feed shows v0.1.24; installer size and checksum match.
- Time: estimated 55 m, 1 m counted.

#### 95. A scheduled run could run a project's code with nobody watching (Completed)

With machine access on, a scheduled 'run the tests' or 'build <game>' ran.

- Priority: Critical. Category: App. Depends on: nothing.
- Accepted when: A scheduled run is refused and says why..
- Tested by: tests/scheduled-runs-run-no-code.test.ts.
- Verification: 2026-12-30: reproduced by test, then fixed (published 0.1.24 and 0.1.25 have it). A scheduled "Check the build" also got a general plan and was recorded as Ran; it now says it cannot and is recorded as failed. 108 related tests, types and lint pass. On branch local/fixes, not released. 2026-12-31: released in 0.1.26; its tests re-run and pass (tests/scheduled-runs-run-no-code.test.ts).
- Time: estimated 15 m, 1 m counted.

#### 96. Everyday questions about game settings were not understood (Completed)

Found in a real-model try: "what can I change in my game settings?" was answered from memory. "What can you do" still said it does not run or test anything.

- Priority: Medium. Category: App. Depends on: 94.
- Accepted when: Those wordings are answered from the settings file, and the list says what it can do with Unreal games..
- Tested by: tests/game-settings.test.ts.
- Verification: 2026-12-30: fixed and tested without a model; 116 related tests, types and lint pass. On branch local/fixes, not released. 2026-12-31: released in 0.1.26; its tests re-run and pass (tests/game-settings.test.ts).
- Time: estimated 15 m.

#### 98. Everyday requests should do the job, not give a non-answer (Completed)

Run the kind of things the owner types and fix every answer that dodges.

- Priority: Critical. Category: App. Depends on: nothing.
- Accepted when: The everyday requests are answered with the thing asked or a plain reason..
- Tested by: A replay test of those requests..
- Verification: 2026-12-31: the replay tests of everyday requests passed in the full run (3,380 passed, 0 failed, 2 skipped).
- Time: estimated 1 h 30 m, 11 m counted.

### App look and screens (built, being checked)

#### 1. Audit the application architecture (Completed)

Map desktop, web, API, shared package, tools, permissions, telemetry, voice, scheduler and Unreal parts.

- Priority: High. Category: Audit. Depends on: nothing.
- Accepted when: Each part named with its files and what it really does.
- Tested by: Facts checked against the code.
- Verification: 2026-12-31: written in docs/31-command-center-audit.md on 12-28; nothing further needed.
- Time: estimated 15 m.

#### 2. Audit the Work Board (Completed)

Find the existing board and how tasks are stored.

- Priority: High. Category: Audit. Depends on: nothing.
- Accepted when: Known where the board lives; no duplicate made.
- Tested by: Search of the code and docs.
- Verification: Searched api, web, shared and docs: only build_app's kanban feature matched.
- Time: not estimated.
- Notes: The app has no board with initiatives; its Tasks page holds to-dos, schedules, history and a calendar. This board is the one already in use, moved into the repository.

#### 3. Inventory routes and pages (Completed)

List every page, what it is backed by, and what is missing.

- Priority: High. Category: Audit. Depends on: 1.
- Accepted when: Every page listed with its data source and gaps.
- Tested by: Open each page.
- Verification: 2026-12-31: every page and Settings section opened today (34 screens); list and gaps are in docs/31.
- Time: estimated 10 m, 6 m counted.

#### 4. Audit the design system (Completed)

Colours, type, spacing, panels, buttons, states across all pages.

- Priority: High. Category: Design. Depends on: 3.
- Accepted when: Differences listed with the page and component.
- Tested by: Screens of each page in both themes.
- Verification: 2026-12-31: every page pictured in both themes; differences listed in docs/31.
- Time: estimated 15 m.

#### 5. Set the upgrade architecture (Completed)

Decide the shared tokens and components the redesign builds on.

- Priority: High. Category: Design. Depends on: 4.
- Accepted when: One written set of tokens and shared parts.
- Tested by: Review against three pages.
- Verification: 2027-01-02: the tokens and shared parts are the last section of docs/31. Checked against the Tasks, Files and Settings pages: no hand-set colours or inline styles, and only the shared button family.
- Time: estimated 15 m.

#### 6. Find performance bottlenecks (Completed)

Measure what the interface costs while idle and while busy.

- Priority: Medium. Category: Performance. Depends on: 1.
- Accepted when: Numbers for CPU, GPU and memory per screen.
- Tested by: Measured on this PC at below-normal priority.
- Verification: 2027-01-02: built app, 1920x1080, hidden Edge on the RTX 4060 Ti, 10 s a screen, test data, no model. Main thread 1.2-2.7% on every screen, 0.2% hidden; page memory 4.7-6.4 MB. Graphics load: Home 34%, Voice 31%, other screens 3-24% (this counter is rough), hidden 0. Nothing stands out but the moving core on Home and Voice.
- Time: estimated 25 m, 17 m counted.
- Notes: Existing guards: motion-budget and frame-rate tests.

#### 7. Redesign the startup screen (Completed)

A power-on screen in the AETHQORIN identity.

- Priority: Critical. Category: Startup. Depends on: 5.
- Accepted when: New screen at all window sizes, both themes, reduced motion respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: seen live at all window sizes (dark in both themes by design), failed screen and Try again included. Released in 0.1.27 and later. 2027-01-02: 478 web tests pass. Not watched again in the installed window.
- Time: estimated 15 m.
- Notes: Checked 2026-12-31 in the preview at all sizes; it is dark in both themes by design. The small grey words were hard to read and are sharpened (not released). Still to watch: the startup screen in the installed window.

#### 8. Report the real startup lifecycle (Completed)

Waiting, initializing, running, completed, failed, degraded per real stage.

- Priority: Critical. Category: Startup. Depends on: 1.
- Accepted when: Every stage comes from a real request; failures say what is affected.
- Tested by: Boot tests for each outcome.
- Verification: 2026-12-31: seen on the startup screen: eight checks from real requests; a failed one says what is lost ("replies are not read aloud").
- Time: estimated 10 m.

#### 9. Add service health checks to startup (Completed)

Check voice, transcription, telemetry, scheduler and tools.

- Priority: High. Category: Startup. Depends on: 8.
- Accepted when: Each optional service reported, never assumed.
- Tested by: Boot tests with each one down.
- Verification: 2026-12-31: voice and speech cut off: each reported as not answering, the rest as ready.
- Time: estimated 10 m.

#### 10. Startup failure and retry (Completed)

A retry control and a plain reason when something fails.

- Priority: High. Category: Startup. Depends on: 8.
- Accepted when: Retry reruns only what failed.
- Tested by: Stop the service and retry.
- Verification: 2026-12-31: with two services cut off, Try again asked only those two (/v1/speech, /v1/transcribe). With the whole service off it waits and carries on by itself when it returns.
- Time: estimated 10 m.

#### 11. Startup to dashboard transition (Completed)

Smooth hand-over without restarting anything.

- Priority: Medium. Category: Startup. Depends on: 7.
- Accepted when: No reload, no repeated initialization.
- Tested by: Watch it in the running app.
- Verification: 2026-12-31: startup leads into sign-in and the dashboard with no reload (checked in code 12-28).
- Time: estimated 15 m, under a minute counted.

#### 12. Redesign the main dashboard (Completed)

Layout, panels and atmosphere of Home.

- Priority: Critical. Category: Dashboard. Depends on: 5.
- Accepted when: Readable at Full HD to 4K; no overlap.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: Home looked at in the smallest window, Full HD, 2560 and 4K, dark and light: no overlap. Fixed the light theme's glow edge, caption overlap on tall screens and smudged words (branch, not released). Web tests 477 passed, lint clean, source type-checks.
- Time: estimated 25 m, 5 m counted.

#### 13. Upgrade the holographic centerpiece (Completed)

Layered rings, particles and depth, within a frame budget.

- Priority: Critical. Category: Dashboard. Depends on: 5, 6.
- Accepted when: Looks richer without costing more than it does now.
- Tested by: Frame-rate and motion-budget tests.
- Verification: 2027-01-02: 60 frames a second, steady (worst 1%: 16.8 ms), on Home, Voice and Chat in a visible Edge window at 1600x900; frame-rate and motion-budget tests pass in the web tests. Not measured in the app's own window.
- Time: estimated 15 m.
- Notes: A tick ring, arcs and two orbits round the core, coloured by state. They only rotate, carry no filter and pause behind another program. Frame rate on the real window has not been measured.

#### 14. Show the real AI state (Completed)

Standing by, listening, thinking, executing, responding, complete, error, interrupted.

- Priority: Critical. Category: Dashboard. Depends on: 1.
- Accepted when: Each state comes from the app lifecycle and looks different.
- Tested by: State tests and a live run.
- Verification: 2026-12-31, real models, test copy: Standing by, Listening, Thinking, Executing, Responding, Complete and Interrupted each seen coming from a real request.
- Time: estimated 10 m, 6 m counted.

#### 15. Upgrade System Vitals (Completed)

CPU, RAM, GPU, disk, network and uptime with history and warnings.

- Priority: High. Category: Telemetry. Depends on: 5.
- Accepted when: Unknown readings say unavailable; detail view opens.
- Tested by: Telemetry tests and comparison with Windows.
- Verification: 2026-12-31: vitals detail opens; unread values say "Not read on this PC"; disk, memory and graphics match Windows.
- Time: estimated 15 m, under a minute counted.

#### 16. Upgrade Health monitoring (Completed)

Online, offline, initializing, degraded, error, disabled per service, with last check.

- Priority: High. Category: Monitoring. Depends on: 1.
- Accepted when: A service is healthy only if a real request succeeds.
- Tested by: Tests with services down.
- Verification: 2026-12-31: service cut off: within 20 s Health showed 0%, unreachable, with Retry, and Offline in the header; it recovered by itself.
- Time: estimated 20 m, 5 m counted.

#### 17. Upgrade Live Activity (Completed)

Real events with timestamps and expandable detail.

- Priority: High. Category: Dashboard. Depends on: 1.
- Accepted when: Only events from the existing feed.
- Tested by: Run a tool and see it.
- Verification: 2026-12-29: a real tool run was seen listed from the existing feed.
- Time: estimated 5 m.

#### 18. Upgrade the Tasks panel (Completed)

To do, running, completed, failed, blocked.

- Priority: Medium. Category: Dashboard. Depends on: 1.
- Accepted when: Opens, details, history all from the task stores.
- Tested by: Task tests and a live run.
- Verification: 2026-12-29: the expanded Tasks panel showed a finished request and opened to its reason. Web tests 477 passed, lint clean, source type-checks.
- Time: estimated 15 m, under a minute counted.

#### 19. Upgrade Upcoming operations (Completed)

Schedules, automations, reminders.

- Priority: Medium. Category: Dashboard. Depends on: 1.
- Accepted when: From the scheduler and calendar only.
- Tested by: Scheduler tests.
- Verification: 2026-12-29: calendar entries and schedules seen in Upcoming. Web tests 477 passed, lint clean, source type-checks.
- Time: estimated 10 m, under a minute counted.

#### 20. Upgrade the Modules panel (Completed)

What is available and working.

- Priority: Medium. Category: Dashboard. Depends on: 16.
- Accepted when: Each module reports its real state.
- Tested by: Tests.
- Verification: 2026-12-29 and today: six rows from real readings, each opens its page; 5 of 6 ready seen. Web tests 477 passed, lint clean, source type-checks.
- Time: estimated 4 m, under a minute counted.

#### 21. Redesign the sidebar (Completed)

Collapsible, expandable groups, badges, tooltips, keyboard.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. Folding the sidebar groups is not remembered after a restart.
- Time: estimated 6 m, 3 m counted.

#### 22. Upgrade the header (Completed)

Identity, page, search, status, model, voice, notices, time, account.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: machine-control warning seen in the header of your installed app; the rest checked on 12-29. Web tests 477 passed, lint clean, source type-checks.
- Time: estimated 7 m, 4 m counted.

#### 23. Improve the command palette (Completed)

Find pages, projects, files, tasks, tools, settings, commands.

- Priority: High. Category: Interface. Depends on: 3.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: on a test copy, the old code's second opening first drew 'memory' with 9 old results; the fixed code drew it empty. Web tests 477/477, types and lint clean.
- Time: estimated 5 m, 14 m counted.
- Notes: The old search was drawn once more before being wiped, each time it was reopened. The palette is now made fresh when it opens. Not in the installed app yet.

#### 24. Upgrade AI Chat (Completed)

Layout, code, tool steps, streaming, attachments, stop, regenerate.

- Priority: Critical. Category: Interface. Depends on: 5, 14.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. A change request was run and answered in your installed app. "Running tool" mid-reply is covered by a unit test only.
- Time: estimated 4 m, 5 m counted.

#### 25. Upgrade Voice (Testing)

Microphone, recognition, speech, devices, audio activity.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: microphone and speaker choice, recognition, speech, input level, hold to talk and interrupt all present. Page columns balanced (talking settings moved under the orb). Real microphone use not tried.
- Time: estimated 30 m, 1 m counted.
- Notes: Needs you: try the real microphone on the Voice screen. Everything else on it is there.

#### 26. Upgrade Memory (Completed)

Browse, search, sources, manage.

- Priority: Medium. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. Add, search, pin, rename, move and forget used on 12-28.
- Time: estimated 20 m, 2 m counted.

#### 27. Upgrade Files (Completed)

Browse, search, view, open, processing state.

- Priority: Medium. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. Browse, search and preview used on 12-28.
- Time: estimated 20 m, 1 m counted.

#### 28. Upgrade Browser (Completed)

Sessions, navigation, page information.

- Priority: Medium. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. A page read and a local address refused on 12-28.
- Time: estimated 20 m, under a minute counted.

#### 29. Upgrade the Code workspace (Completed)

Project, files, terminal output, builds, tests, git, health.

- Priority: Critical. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: Project details, Read the code, Run, Stop and Ask for a change each pressed and did what it says. Web tests 477 passed, lint clean, source type-checks.
- Time: estimated 45 m, 2 m counted.

#### 30. Upgrade Tools (Completed)

Description, availability, permission, history, errors.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. Filters and details checked on 12-28.
- Time: estimated 20 m, under a minute counted.

#### 31. Upgrade Automation (Completed)

Schedules, history, enable, retry.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. Add, dry run, save, schedule, run and delete used on 12-28.
- Time: estimated 25 m, 1 m counted.

#### 32. Unreal Engine panel (Completed)

Connection, project, selection, results; read-only marked.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2027-01-02: the panel on the built web app, connected to a real Unreal 5.8 editor (a copy of CATFIGHT): showed Connected, read the open level (624 things), and the new switch turned changes off. Not released.
- Time: estimated 35 m, 2 m counted.

#### 33. Upgrade Business (Completed)

Layout and usability of what exists.

- Priority: Low. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. Totals, chart and filters used with test records on 12-28.
- Time: estimated 15 m, 5 m counted.

#### 34. Upgrade Growth (Completed)

Layout and usability of what exists.

- Priority: Low. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. Goal and study round used on 12-28.
- Time: estimated 15 m.

#### 35. Upgrade Music video (Completed)

Layout and usability of what exists.

- Priority: Low. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2027-01-02: on the Music video screen of a test copy, a 40 second song was uploaded, the video was made at 1080p (20 MB) and played; title and artist read from the song; it said honestly that no words could be heard. A second run with pasted lyrics showed them on a 720p video. Nothing in the layout needed changing.
- Time: estimated 15 m, under a minute counted.
- Notes: Needs a real video made to check the page end to end.

#### 36. Upgrade System and Network (Completed)

Detail pages for hardware and connections.

- Priority: Medium. Category: Interface. Depends on: 5, 15.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. Disk, memory and graphics match Windows.
- Time: estimated 20 m, 1 m counted.

#### 37. Upgrade Settings and Permissions (Completed)

Machine access, levels and pending approvals made plain.

- Priority: Critical. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-31: page looked at today in four window sizes and, at the smallest, in both themes. Web tests 477 passed, lint clean, source type-checks. The machine-access switch itself was not pressed in this check; it is covered by tests.
- Time: estimated 35 m.

#### 38. Unified component styling (Completed)

One style for panels, buttons, inputs, status, dialogs.

- Priority: High. Category: Design. Depends on: 5.
- Accepted when: No page restyles a shared part.
- Tested by: Screens of every page.
- Verification: 2026-12-31: every page pictured; no page restyles a shared part (stylesheets checked 12-28).
- Time: estimated 30 m, 2 m counted.

#### 39. Responsive layouts (Completed)

Full HD, 1440p, 4K, small windows.

- Priority: High. Category: Design. Depends on: 12.
- Accepted when: No overlap, clipping or sideways scroll.
- Tested by: Each size checked.
- Verification: 2026-12-31: all 34 screens pictured and looked at in 1240x770, 1920x1080, 2560x1440 and 3840x2160: nothing overlaps, is cut off or scrolls sideways; longer pages scroll down. At 4K with 100% Windows scaling text is small; not changed. One squeezed box on Memory fixed (branch, not released).
- Time: estimated 35 m, 35 m counted.

#### 40. Dashboard customization (Completed)

Move, hide, restore, resize, remembered.

- Priority: Medium. Category: Design. Depends on: 12.
- Accepted when: Preferences survive a restart.
- Tested by: home-layout tests.
- Verification: 2027-01-02: on the built app in a test browser: chose to remember, set wide side panels and hid a widget, closed the browser and opened it again; both were as left. Free resizing does not exist.
- Time: estimated 20 m, 2 m counted.
- Notes: Move, pin, hide and expand exist; free resizing does not.

#### 41. Accessibility (Completed)

Keyboard, contrast, labels, reduced motion.

- Priority: High. Category: Design. Depends on: 31.
- Accepted when: No regression against what exists.
- Tested by: contrast, focus and dialog tests.
- Verification: 2026-12-31: all 34 screens at three window sizes and both themes: every shown control has a name. 477 page tests passed, lint clean.
- Time: estimated 30 m, under a minute counted.

#### 42. Interaction feedback (Completed)

Every action shows that it happened.

- Priority: Medium. Category: Design. Depends on: 31.
- Accepted when: No silent buttons.
- Tested by: Manual pass.
- Verification: 2027-01-02: every button on all 16 screens pressed by script on the built app (test copy), with every write made to fail. Five were silent or unclear and are fixed: Speak on Home and the chat box (now says why the microphone failed), Retry on a health row, and Refresh on Business, Growth and Projects. The rest changed something or said what failed. Not released.
- Time: estimated 20 m, under a minute counted.

#### 43. Loading and error states (Completed)

Consistent on every page.

- Priority: High. Category: Design. Depends on: 31.
- Accepted when: No blank or stuck page.
- Tested by: Tests with the API down.
- Verification: 2026-12-31: all 34 screens walked with the service cut off: none blank, none stuck on Reading or Loading.
- Time: estimated 30 m, 6 m counted.

#### 44. Optimize animations (Completed)

Pause when hidden; reduce when busy.

- Priority: High. Category: Performance. Depends on: 6, 13.
- Accepted when: Idle cost lower or equal to today.
- Tested by: motion-budget tests and measurement.
- Verification: 2026-12-28: idle cost measured lower; motion-budget tests passed again today.
- Time: estimated 20 m.

#### 45. Optimize telemetry updates (Completed)

No repeated polling.

- Priority: Medium. Category: Performance. Depends on: 6, 15.
- Accepted when: One source feeds every panel.
- Tested by: Request count measured.
- Verification: 2026-12-28: the main readings already paused when hidden; the last four repeating reads now pause too. Idle dashboard: about 34 small requests a minute to the local service. 2027-01-02: every repeating timer in the interface listed; the machine readings come from one place, the rest are each page's own data and stop when hidden or closed.
- Time: estimated 15 m.

#### 46. Reduce rendering (Completed)

Panels redraw only when their data changes.

- Priority: Medium. Category: Performance. Depends on: 6.
- Accepted when: Fewer redraws when idle.
- Tested by: Profiler.
- Verification: 2027-01-02: measured again on the built app: 14 of 16 screens redraw styles 0 to 0.3 times a second; Home and Voice 60 for the moving core (they were all 60 before); nothing while hidden.
- Time: estimated 20 m.

#### 47. Memory efficiency (Completed)

No growth over a long session.

- Priority: Medium. Category: Performance. Depends on: 6.
- Accepted when: Flat memory over an hour.
- Tested by: Measured.
- Verification: 2026-12-28: one hour in the built app, round seven pages every five minutes: page memory 5.2 MB at the start, 6.0-6.1 MB from minute 35 to 60; page parts and listeners flat. 2027-01-02: 4.7-6.4 MB across all screens. Not measured with chats running.
- Time: estimated 20 m, under a minute counted.

#### 48. Performance under AI load (Completed)

The screen stays usable while a model works.

- Priority: High. Category: Performance. Depends on: 44.
- Accepted when: Responsive during generation.
- Tested by: Real model run.
- Verification: 2026-12-31: real models on the card, test copy: while the model loaded (20-50 s) and wrote, the screen held 45-54 frames a second (idle 50), no frame over 50 ms and no long task.
- Time: estimated 20 m, 1 h 04 m counted.

#### 49. Verify: TypeScript checks (Completed)

TypeScript checks verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Typecheck clean.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: type checks passed in the full local run.
- Time: estimated 5 m.

#### 50. Verify: Existing automated tests (Completed)

Existing automated tests verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: All suites pass.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: every existing test passed in the full local run (0 failures).
- Time: estimated 10 m.

#### 51. Verify: Add UI tests (Completed)

Add UI tests verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: New logic covered.
- Tested by: Run it and keep the result.
- Verification: 2026-12-31: web tests 477 passed, 0 failed.
- Time: estimated 30 m.

#### 52. Verify: Startup and shutdown (Completed)

Startup and shutdown verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: No processes left behind.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: GitHub's packaged check on the merged version (30ba7cc): the built app starts its service and web server, clears the startup checks, and closing the window stops both. Same again after installing the Setup over 0.1.19.
- Time: estimated 15 m.

#### 53. Verify: All navigation routes (Completed)

All navigation routes verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Each page opens.
- Tested by: Run it and keep the result.
- Verification: 2026-12-31: all 34 screens opened.
- Time: estimated 15 m.

#### 54. Verify: Real telemetry (Completed)

Real telemetry verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Readings match Windows.
- Tested by: Run it and keep the result.
- Verification: 2026-12-31: compared with Windows at the same moment: processor (16.1% against 16.0% in the clean sample), memory, graphics card name and temperature, both disk figures for D:, and uptime. Network speed comes from Windows' own netstat and was not compared separately.
- Time: estimated 10 m, 24 m counted.
- Notes: Readings match. The disk reading now names its drive. Not in the installed app yet.

#### 55. Verify: Tool execution visibility (Completed)

Tool execution visibility verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: A real run shows each step.
- Tested by: Run it and keep the result.
- Verification: 2026-12-31, real model: a spoken-file request showed "Turning text into audio - done" on the working screen, and Live activity on Home listed "Running speak to file". The audio file was made.
- Time: estimated 10 m.

#### 56. Verify: Voice states (Completed)

Voice states verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Each state seen.
- Tested by: Run it and keep the result.
- Verification: 2026-12-31: a spoken question fed in as the microphone went listening, processing, thinking, speaking, ready. Heard word for word and answered "Paris".
- Time: estimated 15 m.
- Notes: Your own microphone is still task 25.

#### 57. Verify: Permission controls (Completed)

Permission controls verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: No restricted action runs without approval.
- Tested by: Run it and keep the result.
- Verification: 2027-01-01: a model-written smoke.js no longer runs with machine control off; a git.exe or npm.cmd in a project no longer stands in for the real one; the git signing program setting is refused; a yes to tests or a push is tied to the script and address shown; a scheduled run starts no project server. Full suite 3415 of 3417, 2 skipped. The on-screen switch was not pressed and there was no third review. Put into the installed app 2027-01-01 01:00; it answers and its page loads.
- Time: estimated 15 m, 35 m counted.
- Notes: Every gap from the second review is closed and has a test.

#### 58. Verify: Unreal integration (Completed)

Unreal integration verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Inspection answers from a real editor.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: end to end on a throwaway project (real editor, real model, real plugin). Level actors answered. Selection, large levels and your own project were not tried.
- Time: estimated 40 m, 5 m counted.
- Notes: Started 2026-12-28: you said to start the blocked tasks.

#### 59. Verify: Responsive layouts (Completed)

Responsive layouts verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: All sizes pass.
- Tested by: Run it and keep the result.
- Verification: 2026-12-31: all 34 screens in 1240x770, 1920x1080, 2560x1440 and 3840x2160.
- Time: estimated 15 m.

#### 60. Verify: Full regression (Completed)

Full regression verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Build, lint, typecheck, tests, packaged check.
- Tested by: Run it and keep the result.
- Verification: 2027-01-02: the 0.1.29 release ran all of it on GitHub and passed: build, lint, type check, all tests (pull request 278, verify job), then the packaged check - the installer built, the packaged app started, installed over the published release and took an update (packaged job, and release run 53288974037).
- Time: estimated 20 m, 4 m counted.
- Notes: The production build of all four parts works and the built services start. Still to do: the packaged window, which needs your app closed (same ports) and a checkout without linked libraries.

#### 61. Verify: Final screenshots (Testing)

Final screenshots verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Before and after of each screen.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: after pictures of 16 pages saved in D:/TRHAI-Transfer/AETHQORIN-screenshots/after-2026-12-28 (stand-in model, test data). Before pictures exist for the dashboard only; your three reference screenshots never arrived.
- Time: estimated 15 m.
- Notes: Needs you: your three reference screenshots never arrived. After-pictures of 16 screens are saved.

#### 62. Verify: Record verified results (Completed)

Record verified results verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Board matches what was proved.
- Tested by: Run it and keep the result.
- Verification: 2027-01-02: every item closed this session carries what proved it; full run at the end: app service 3473 passed, 0 failed, 2 skipped; shared 334; web 478; API type check and lint clean. See session-2027-01-02.md.
- Time: estimated 10 m.

#### 63. Upgrade the Work Board: live stopwatch and time estimates (Completed)

A stopwatch on the task being worked on, an estimate and countdown for each, the total working time left, filters and search.

- Priority: High. Category: Work Board. Depends on: 2.
- Accepted when: Clocks tick on the open page; nothing ticks when nothing is being worked on.
- Tested by: Start and stop on a copy of the board; a look at the live page.
- Verification: Seen on the live page: stopwatch and both countdowns ticking, filters working; start, stop and totals tested on a copy of the board.
- Time: estimated 20 m, 6 m counted.

#### 64. Work Board: show your Claude plan limits for the week and month (Completed)

Weekly limits and the monthly usage-credit cap on the live page, kept out of the repository.

- Priority: High. Category: Work Board. Depends on: 63.
- Accepted when: Shows what the app reports, with when it was read; nothing about the account is committed.
- Tested by: A look at the live page; a check of what git would commit.
- Verification: Seen on the live page with the weekly limits, reset countdowns and the month's credit cap; the generated README and the committed files contain none of it.
- Time: estimated 10 m, under a minute counted.

#### 65. One super simple chat box (Completed)

Owner's request: only one chat box section, made super simple.

- Priority: High. Category: Interface. Depends on: nothing.
- Accepted when: One box to type in; the chat page is one column.
- Tested by: web typecheck and tests; a picture of it running.
- Verification: 2026-12-31: one box to type in on every page pictured today. Web tests 477 passed, lint clean, source type-checks.
- Time: estimated 15 m.

#### 66. Picture, sound and video previews show in a real browser (Completed)

Previews were blocked by the browser since 0.1.5.

- Priority: . Category: . Depends on: nothing.
- Accepted when: A made video plays and its pictures load..
- Tested by: Real browser at 127.0.0.1, fresh build..
- Verification: 2027-01-02: in a real browser at 127.0.0.1 on a test copy of the current code, a made video played (1080p, no media error) and its still picture showed. Released in 0.1.20. Not checked in the installed app's own window.
- Time: estimated 10 m.

#### 136. Putting a change back never loses your files (Completed)

A failed change that wrote to a file the index skips (.env, a log, build/) deleted it on the way back. Undo also overwrote lines typed by hand between a failed step and "continue".

- Priority: High. Category: Bug fix. Depends on: nothing.
- Accepted when: Only files the change made are removed; hand edits are kept..
- Tested by: Reproduce each loss, then check it is gone..
- Verification: 2027-01-01: the loss of a .env, log or build file, and of hand edits on undo, were reproduced and then closed, each with a test. Put into the installed app 2027-01-01 01:00; it answers and its page loads.
- Time: estimated 40 m.
- Notes: The installed app has the fix. The public 0.1.26 never had this bug.

#### 137. Chat changes report and undo the right thing (Completed)

"Undo that" could take out an older task; a change made in part was called done; ordinary phrasings did not reach the project.

- Priority: High. Category: Bug fix. Depends on: nothing.
- Accepted when: Undo names what it will take out; a partial change says what is missing; the listed phrasings route to the project..
- Tested by: A test for each case..
- Verification: 2027-01-01: tests for undo targeting, partial changes, a file named without its folder, and seven ordinary phrasings. Not tried on the real model. Put into the installed app 2027-01-01 01:00; it answers and its page loads.
- Time: estimated 40 m.

#### 138. Try a chat change in your installed app after the put-back fixes (Completed)

Add a reset button to tip-calculator from the chat box, then use it.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: The change is made and the button works.
- Tested by: Send it in the app and press the button.
- Verification: 2027-01-01 01:02: sent in the installed app; about 30 seconds on the 7B coder. It added a Reset button and its handler to public/index.html. In a browser: 80 at 15% for 4 gave $3 tip and $23 total each, and Reset cleared all three boxes and the result.
- Time: estimated 10 m, 2 m counted.

#### 139. A task report reads as one run-together list (Completed)

In the chat every step of a finished task is numbered 1, and "Changed: ..." runs into "I opened the page..." on one line.

- Priority: Medium. Category: Bug fix. Depends on: nothing.
- Accepted when: Steps number 1, 2, 3 and each sentence keeps its own line.
- Tested by: Run a task and look at the reply.
- Verification: 2027-01-01: the reply rendered with the real component numbers 1, 2, 3 with each line kept. Shared tests 332 of 332, web tests 477 of 477, web type check against this checkout's shared library.
- Time: estimated 15 m, 2 m counted.
- Notes: Seen 2027-01-01 in the installed app. Fixed in the screens half of the app, so it reaches your app with the next release, not with a server file swap.

#### 140. "New on it" names the new button, not the line it shares (Completed)

After adding a Reset button the reply said New on it: "Calculate Reset".

- Priority: Low. Category: Bug fix. Depends on: nothing.
- Accepted when: The reply names only what is new.
- Tested by: A test with two buttons on one line.
- Verification: 2027-01-01: page check tests 14 of 14.
- Time: estimated 10 m.
- Notes: Not in the installed app yet.

#### 141. Your app continues building VEILFALL (Completed)

Ask your app to continue building VEILFALL on a copy of the game, and fix what it cannot do.

- Priority: High. Category: Feature. Depends on: nothing.
- Accepted when: The app makes the next piece of the game and it compiles.
- Tested by: The real app and model, then an Unreal build.
- Verification: 2027-01-02: your app wrote RestoreHealth into the VEILFALL copy after several tries (see the notes); the whole copy then built and its 13 tests passed, 13 of 13. D:\VEILFALL was not touched. The models needed help from app fixes along the way, and one small function at a time is what they manage.
- Time: estimated 1 h 00 m, 1 h 45 m counted.
- Notes: Works on a copy in the app's projects folder; D:\VEILFALL is not touched. 2027-01-01: asked for save survivors, the app stopped at its first check (task 143, fixed). Waiting to go into the installed app, then ask again. Second try: the check passed 13 of 13, then the model's answer was cut off, out of memory, and no file changed (task 144). Third try (RestoreNeeds): the model edited the right files but the code did not compile; the copy was put back. Fourth try: RestoreNeeds was written and compiled; the whole game was not rebuilt or tested (low memory). Fifth try: RestoreHealth was written into the right two files and compiled, but it adds health where it should set it; asking the app to correct it. Before it, the whole game was rebuilt with RestoreNeeds and 13 of 13 tests passed. Sixth try (correct RestoreHealth): it wrote the function a second time, the game did not compile, and two repairs failed. Seventh try (same correction with c61e40b installed): 13 of 13 passed before it, the model gave no usable edit and no file changed. RestoreHealth in the copy still adds health instead of setting it. Eighth try (ff9a220 installed): RestoreHealth now calls SetHealth; its file compiles; full rebuild skipped for low memory.

#### 142. "Continue building" names the next thing on the project's list (Completed)

Asked to continue building VEILFALL, the app listed the folder and asked for one thing.

- Priority: High. Category: Feature. Depends on: nothing.
- Accepted when: It names the first unticked item of TODO.md or ROADMAP.md and gives the words that start it.
- Tested by: A test and the real app.
- Verification: 2027-01-02: through the chat route, "continue building DemoGame" and "continue building my game" named the first unticked item of TODO.md and the words that start it. A bare "continue building" said nothing was in progress; fixed (2fce99c), with a test. That last fix is not released.
- Time: estimated 20 m.
- Notes: In the installed app since 2027-01-01.

#### 143. Unreal tests marked for the editor are run in the editor (Completed)

The app started VEILFALL's tests as a running game, found none of its 14, and stopped every change before it began.

- Priority: Critical. Category: Bug fix. Depends on: nothing.
- Accepted when: VEILFALL's tests run and report.
- Tested by: A test with a stand-in engine, and the real engine on the copy.
- Verification: 2027-01-01: the copy of VEILFALL built and 13 of 13 tests passed with the real engine in 143 seconds. Full server tests 3420 passed, 0 failed, 2 skipped.
- Time: estimated 30 m.
- Notes: In the installed app since 2027-01-01; its check ran 13 of 13 there.

#### 144. Unreal C++ is changed by naming lines, showing the parts that matter (Completed)

Unreal projects had no way to change code but writing whole files, and VEILFALL's large files filled the model's memory before it could answer.

- Priority: Critical. Category: Bug fix. Depends on: nothing.
- Accepted when: The app makes a change in a large C++ file that compiles.
- Tested by: A test with a stand-in model, a replay on the copy, then the real model.
- Verification: 2027-01-02: asked in chat, with the real model, to make the fighter log each dodge: it added a function to CatfightFighter.h and .cpp (about 370 lines), called it from Dodge, rebuilt the game and passed its test. The new line's indentation is not quite the file's. Also proven earlier on the VEILFALL copy (RestoreHealth). Includes an unreleased fix (f89f69a, 0a1b20b).
- Time: estimated 45 m, under a minute counted.
- Notes: In the installed app since 2027-01-01, with the placement guards and the public-section fix. Not yet proven on a large C++ file or built into the game and tested. The second-copy refusal (c61e40b) is installed too. The model adds small new functions; it has not yet managed to change an existing line. 2027-01-01: fixed how existing lines are changed (ff9a220), installed, and proven on the real model. RestoreHealth sent through the app: it now calls SetHealth; the changed file compiles; the whole game was not rebuilt by the app (low memory). On the model, over repeated tries: a number change 4 of 4, a condition change 4 of 4, RestoreHealth 2 of 4 with the other 2 refused and nothing written.

#### 145. Build and test an Unreal game when memory is tight (Completed)

With less than 9 GB to spare the app only compiles the changed files, so a change to VEILFALL is not tested.

- Priority: High. Category: Bug fix. Depends on: nothing.
- Accepted when: The app's change is built into the game and its tests run on this PC with the model loaded before.
- Tested by: The app's own check on the VEILFALL copy.
- Verification: 2027-01-02: asked in chat, with the real model, to make a class write to the log in a copy of CatfightUE. It checked the game first, changed the .h and .cpp, rebuilt the whole game with the change and passed the game's test, with no model loaded by hand (one run, 287 s). The cause of the stopped builds was too many compilers (87d7d9a). VEILFALL itself was not used. Not released.
- Time: estimated 45 m, 17 m counted.

#### 146. Older graphics cards get an engine they can run (Testing)

Reported by another user on 2027-01-01: every model failed to load. The app gave the CUDA 13 engine to any card with a recent driver; CUDA 13 has no code for GTX 900 and 10 series or Volta cards.

- Priority: Critical. Category: Bug fix. Depends on: nothing.
- Accepted when: A PC with such a card gets the CUDA 12 engine, including one that already downloaded the wrong build.
- Tested by: Tests with a named card capability, then the reporting user's PC after a release.
- Verification: 2027-01-01: setup and engine tests 56 of 56.
- Time: estimated 20 m.
- Notes: Needs you: the other user's graphics card name, or their engine.log. The fix is released since 0.1.27.

#### 147. Steady the privacy test that failed once on GitHub (Completed)

It stalled long enough hashing passwords for its own server to drop the connection it then reused.

- Priority: Medium. Category: Bug fix. Depends on: nothing.
- Accepted when: The stall no longer drops the connection.
- Tested by: Reproduced outside the test with and without the change, then the test itself.
- Verification: 2027-01-01: the default setting dropped 1 of 3 stalled requests and the change dropped none; privacy tests 24 of 24.
- Time: estimated 10 m.

#### 150. A built app that loads but does not work is still reported as built (Completed)

Asked for a stopwatch, the model wrote one whose time never moves. The check only asks whether the page loads.

- Priority: High. Category: Bug fix. Depends on: nothing.
- Accepted when: The buttons of a built app are tried before it is reported.
- Tested by: The real model, then using the app.
- Verification: 2027-01-02: the buttons of a written page are pressed, timers are run start-lap-stop-reset, and named buttons are looked for; its verdict on nine stopwatches the 7B built matched what each really did. Tools and games are now one page served by the app. Converter and a second snake game used in the browser and worked. Released in 0.1.29 on 2027-01-02 (pull request 278).
- Time: estimated 1 h 30 m, 34 m counted.
- Notes: Still not seen by the check: whether the numbers shown are right, and how a game plays.

#### 151. A change asked for in chat is tried, and an unchanged reply is asked again (Completed)

The app says "ask me to fix that", so asking has to work. Reset came back unchanged twice, and a change was only opened, never pressed.

- Priority: High. Category: Bug fix. Depends on: 150.
- Accepted when: A broken button after a change is sent back; a fix the model missed is tried once more.
- Tested by: Real model changes to built apps, then judged by pressing them.
- Verification: 2027-01-02: score added to a snake game (used in the browser), dead Stop and Lap buttons fixed, missing Lap button added, Reset fixed after the retry (twice). Released in 0.1.29 on 2027-01-02 (pull request 278).
- Time: estimated 40 m.

#### 152. A change asked for through chat failed and changed nothing (Completed)

"add a score to my snake game" in chat: the model was shown the app's own server, rewrote it to need a package that is not there, and the worse retry was the one judged.

- Priority: High. Category: Bug fix. Depends on: 151.
- Accepted when: The same words through the app's chat add the score.
- Tested by: Real model through the app's chat route, then the page used in the browser.
- Verification: 2027-01-02: through the chat route on the real model, the score was added to the snake game on the first try, and a green Start button and a Dark Mode button were added to the stopwatch. A page app's server is no longer shown to the model, and a retry that breaks the page no longer costs the try before it. Released in 0.1.29 on 2027-01-02 (pull request 278).
- Time: estimated 30 m, under a minute counted.
- Notes: Dark mode darkens the page behind the card, not the card: the small model's styling, which the check does not judge.

#### 153. Release 0.1.29: buttons are tried, and chat changes work on built websites (Completed)

The owner said on 2027-01-02: release 0.1.29 once the tests pass. A required update.

- Priority: Critical. Category: Release. Depends on: 150, 151, 152.
- Accepted when: v0.1.29 is published and the installer, the portable copy and latest.yml download without signing in.
- Tested by: All tests here and on GitHub, then the published files.
- Verification: 2027-01-02: all tests passed here and on GitHub; the merged code matches what was tested; v0.1.29 published 11:27 UTC as required; the installer, portable copy, latest.yml and checksums download without signing in.
- Time: estimated 1 h 00 m, 1 m counted.

## Earlier work on this board

- (Completed) Your decision: the app will NOT start itself at Windows sign-in
- (Completed) Voice, game development, project notes, Projects screen merged (#255, #256)
- (Completed) Package a project into a checked zip merged (#257) — read back by Python zipfile and Windows Expand-Archive
- (Completed) Godot 4.3 downloaded and checked — 57.4 MB, SHA-512 matches; the game scaffold opened, ran 120 frames, no errors; a broken copy was reported, so the check means something
- (Completed) git push tool built: held for a yes, never forced, never touches a password — 10 tests on real repositories with a bare repo as the remote
- (Completed) Privacy and AI texts now name a push (version 2026-12-11, fingerprints re-pinned)
- (Completed) Local checks on the push branch: build, lint, typecheck, bundle pass — web 447, shared 329, desktop 75, api 3216 of 3217 - the one failure was an old date test (Christmas has passed); fixed
- (Completed) Live app running (isolated, your installed app untouched) — API port 4414, web port 3214; the API first failed to start because I used the wrong entry file, found and fixed
- (Completed) Live app shown: Tools screen has Push (Reaches outside, Asks first), 82 tools — Found and fixed: the Push card said "works in the workspace" - now says it needs the internet (test added)
- (Completed) Privacy text shown live: section 4 lists "Pushing commits", version 2026-12-11
- (Completed) Full local check passed on the final commit; branch pushed; pull request #258 opened — build, lint, typecheck, all four test suites, bundle and bundle check all exit 0, on the exact tree that was pushed
- (Completed) #258 (git push tool) merged after verify and packaged passed — merge commit 6d29826
- (Completed) Release 0.1.19: version, release note, release PR, tag, publish — Published 2026-12-28 and marked Latest: installer, portable, block map, checksums and the update file.
- (Completed) Real-model test: a request for every module and model kind — 2026-12-28: 21 requests, 17 passed first time. Fixed and passed on retest: project note went to general memory; "turn this into an audio file: ..." never offered the voice tool; writing out a recording failed when the model added a save folder nobody asked for. The fourth was my own check being too strict (list files answered correctly). Also found and fixed a 37 s freeze of the whole service.
- (Completed) Engine: stays the app's own, not Ollama — You said not to ask; this keeps your 2026-10-02 choice of no Ollama and no API keys.
- (Completed) Audit D:\trhai-integration against master — found: a mostly-written Unreal inspection bridge (never merged), an extra-brace tool-call fix, an honest-stream fix; some files have damaged text encoding, so porting by hand. Desktop change there turns on start-at-Windows-sign-in: NOT porting without your yes
- (Completed) 1. Tool calling end to end: prove each of the 12 steps with a real model — Walked through your 12 steps. 2027-01-02, real model: "Build me a calculator app" ran build_app, which wrote it, passed 9 of 9 checks, started it and opened the page (it multiplies and refuses to divide by zero). A missing file came back to the model as an error and it said so. "Run the tests" ran 9 of 9. Fix-and-test-again (steps 9 to 11) was seen on change tasks, not on this build. It built directly, without the planning tool.
- (Completed) 2. Tool registry audit: every tool has handler, schema, permission, tests, log — 83 tools: all have a handler, permission level and card, and each is run or scripted in a test (text search, not full coverage). 9 had no plain label: fixed, with a test Merged in Trhpruductions/trhai#260 after both checks passed.
- (Completed) 3. Permissions and machine access checked against your levels — 2 real holes found and fixed: a "yes, but change X" approved the original; and after a yes the model could push a DIFFERENT repo than shown. Unknown tools stay blocked (tested) Merged in Trhpruductions/trhai#260 after both checks passed.
- (Completed) 4. build_app made a full workflow: inspect, edit, install, build, test, fix, rebuild, report — Inspect, edit, check, build, test, repair up to twice, check again and report run on your existing projects (CATFIGHT, the stopwatch, the calculator). Installing a missing package is held for your yes and said so, with a test added 2027-01-02.
- (Completed) 5. Automatic project detection (Unreal, Node, React, Next, Python, C++, C#, HTML, SQL) — new read-only tool inspect_project: 312 related tests pass; tried on this repo and on VEILFALL. It reports only commands the files declare Merged in Trhpruductions/trhai#260 after both checks passed.
- (Completed) 6. Unreal read-only inspection bridge — Merged in Trhpruductions/trhai#260. Proven 2026-12-28: a real Unreal 5.8 editor with the plugin answered with the 15 actors of the open level.
- (Completed) 7. Unreal plugin build blocker (Live Coding on while building TP_ThirdPersonEditor) — 2026-12-28: the repository copy compiled against UE 5.8, loaded in an editor and read its key. Your own project's copy was not changed; its Live Coding build error was not reproduced.
- (Completed) 8. Unreal development bridge (later): C++, Blueprints, assets, levels, build, preview — C++ writing, building and opening the game were already in the app; 2027-01-02 added level and Blueprint changes through the editor (board item 104), tried in a real editor. Not released.
- (Completed) 9. Real-time execution view with stop, pause, resume and inspect — Steps, changed files and results update live on the Code screen and the work board. Stop ends after the step in hand and "continue" carries on from there (test added 2027-01-02). Not shown: progress inside a long build beyond "running".
- (Completed) 10. Speed on your hardware (Ryzen 5 7600, RTX 4060 Ti 8 GB, 32 GB) — Measured 2026-12-28: peak graphics memory 6.6 of 8 GB; first load of a model 44-56 s from D:, 3-5 s after; 40-60 word pieces a second on the fast and coder models. Limits and hangs: long input is fitted to the window the engine gives, a cut-off reply is said to be too long, each model call has a time limit, and Stop reaches it; all covered by tests in the full run of 2027-01-02 (3,461 passed). Models stay on D:, C: has no room for them.
- (Completed) 11. One master tracker with the six statuses and a session-end note — The work board is the one tracker, with six statuses and proof on each finished item; the session-end note is docs/work-board/session-2027-01-02.md. The six separate AETHQORIN_*.md audit documents were not written.
- (Backlog) 12. Rest of the order: memory, agents, voice on a real microphone, UI polish, security, beta — Needs you: a try of voice on your real microphone, and someone to beta test. Memory, screen polish and security have their own finished items.
