# Work board

## AETHQORIN: a local AI development environment that really builds things

53 of 131 tasks completed. Backlog: 4 · Ready: 1 · In Progress: 1 · Blocked: 3 · Testing: 69 · Completed: 53. Updated 2026-12-31.

Estimated working time left: about 42 h 20 m, of which 5 h 40 m is checking before pull requests. 3 items waiting on the owner are not counted.

| Milestone | Completed | Testing | In progress | Blocked |
| --- | --- | --- | --- | --- |
| Priority 0: Know the system | 5 of 7 | 0 | 1 | 1 |
| Priority 1: Development tasks from chat | 3 of 6 | 3 | 0 | 0 |
| Priority 2: Read build errors and fix them | 2 of 3 | 1 | 0 | 0 |
| Priority 3: Find the right files | 3 of 3 | 0 | 0 | 0 |
| Priority 4: Write and change code safely | 2 of 3 | 0 | 0 | 0 |
| Priority 5: Unreal Engine development | 4 of 9 | 4 | 0 | 0 |
| Priority 6: Work board and dashboard | 1 of 3 | 0 | 0 | 0 |
| Priority 7: Prove it on CATFIGHT | 0 of 1 | 0 | 0 | 1 |
| Releases and your decisions | 1 of 3 | 0 | 0 | 1 |
| CATFIGHT game built so far | 14 of 14 | 0 | 0 | 0 |
| Asked for and built (0.1.23 to 0.1.26) | 11 of 13 | 2 | 0 | 0 |
| App look and screens (built, being checked) | 7 of 66 | 59 | 0 | 0 |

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

#### 129. Put the working changes into the installed app (release 0.1.27) (Blocked)

Version, release note, checks, publish; the installed app then updates itself.

- Priority: Critical. Category: App. Depends on: 127, 128.
- Accepted when: The installed app makes the tip calculator change asked in chat..
- Tested by: Release checks, then the same request in the installed app..
- Verification: not yet
- Time: estimated 1 h 00 m.
- Notes: Owner, 2026-12-31: no new version until the fix is proven to fully work. It was put into the installed 0.1.26 instead (task 130).

#### 130. Make sure changes fully work in the installed 0.1.26 (Completed)

The fixed program file is in the installed app. Try real changes there and use the results.

- Priority: Critical. Category: App. Depends on: 127, 128.
- Accepted when: Changes asked in the installed app work when used..
- Tested by: The installed app on this PC..
- Verification: 2026-12-31: asked in the installed 0.1.26 app after a restart, the tip calculator change was made in about a minute, in public/index.html and server.js. Used in the browser: 80 at 15% gave tip 12, total 92. One small web change; bigger projects and games are not proven. The project's old smoke.js still tests the plus/minus calculator and now fails 4 checks.
- Time: estimated 30 m.

#### 131. A change to a project called "todo-list-app" is taken for a to-do to add (In Progress)

Test 2 in the installed app: "add a search box … filters the todos" ran add_task and changed nothing.

- Priority: Critical. Category: App. Depends on: nothing.
- Accepted when: The search box request changes the project; adding to the own to-do list still works..
- Tested by: Automated tests, the real model on a copy, then the installed app..
- Verification: 2026-12-31: fixed in code with automated tests (not yet the full suite). On a copy the 7B added a search box with no script behind it; the app now finds that, but the run that would show the model then writing the script was stopped by low memory. Not in the installed app.
- Time: estimated 40 m, 1 h 33 m counted.
- Notes: Works on a copy with the real model: search box added in 98 s and used in the browser (typing 'bank' left only 'Call the bank'). Now: full tests, then your app.

### Priority 1: Development tasks from chat

#### 101. Save a task, resume it, and count a step done only when its check passes (Testing)

Goal to steps, saved state, checkpoints, resume.

- Priority: Critical. Category: App. Depends on: 100.
- Accepted when: Closing the app mid-task and reopening it carries on from the last finished step..
- Tested by: Named when the task starts..
- Verification: 2026-12-30: full run 3,334 passed, 0 failed, 2 skipped (branch local/fixes, not released). Restart and resume are proved by tests; not yet by closing the real app mid-task.
- Time: estimated 15 m, 3 m counted.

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

#### 110. "Continue", "what remains", "cancel" and "pause" work on the task (Testing)

Answered from the saved task, not by the model.

- Priority: High. Category: App. Depends on: 108.
- Accepted when: Each says what is really saved..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: full run 3,334 passed, 0 failed, 2 skipped (branch local/fixes, not released). Proved with a stand-in model; "what remains" also in the real run.
- Time: estimated 10 m.

#### 111. Saved tasks are listed, exported and erased with your other data (Testing)

Privacy screen, export file and erase.

- Priority: High. Category: App. Depends on: 101.
- Accepted when: They appear in the export and go on erase..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: full run 3,334 passed, 0 failed, 2 skipped (branch local/fixes, not released). Covered by the existing privacy and data tests; the new list entry not yet seen on screen.
- Time: estimated 10 m.

#### 112. Run one real task on your real model and watch it (Completed)

A live copy of the app, one small feature, on the processor so your graphics card is left alone.

- Priority: Critical. Category: App. Depends on: 109.
- Accepted when: You see the steps happen and the result is true..
- Tested by: A live run in the browser pane..
- Verification: Real run on qwen3-4b, processor only, on a copy of the calculator: asked, yes, all 5 steps done, "what remains" answered from the saved task. About 7 minutes. Looked at the page after: the footer is there, but at the top, not the bottom. The tests could not see that.
- Time: estimated 45 m, 9 m counted.

### Priority 2: Read build errors and fix them

#### 102. A failed build or test is read and fixed, a limited number of times (Completed)

The errors go back to the code step with the files they name; build again; stop after three tries and say what is still broken.

- Priority: Critical. Category: App. Depends on: 109.
- Accepted when: A build broken on purpose is repaired, or the task stops and reports it..
- Tested by: Named when the task starts..
- Verification: 2026-12-30: full run 3,340 passed, 0 failed, 2 skipped. Real run on qwen3-4b, processor only: a missing bracket fixed in 108 s and wrong discount arithmetic in 87 s, check files unchanged. Both were right first time, so going back a second time after a failed change is proved with a stand-in model only.
- Time: estimated 1 h 30 m, 16 m counted.

#### 113. Turn compiler and test output into file, line and message (Testing)

For Unreal, C++, JavaScript and Python output.

- Priority: High. Category: App. Depends on: 109.
- Accepted when: Real outputs are read correctly..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-30: JavaScript errors read in real runs; Unreal C++, TypeScript and Python lines from sample output only, not yet from a real Unreal build.
- Time: estimated 45 m.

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

#### 82. The models on this PC cannot write a large change in one go (Backlog)

Smaller steps, the right files and error repair are how to find out how far they get.

- Priority: High. Category: Assistant. Depends on: 102, 103.
- Accepted when: Escape pauses and resumes the fight, with a test..
- Tested by: The owner's sentence on the real model..
- Verification: not yet
- Time: estimated 1 h 00 m.
- Notes: Partly addressed 2026-12-30: tasks find the right files, may change several, repair failures and can be undone. How large a change the small model manages is still unmeasured.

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

#### 94. AETHQORIN: change game settings by asking (Testing)

Round time, rounds to win and health kept in one settings file the app can edit.

- Priority: High. Category: App. Depends on: 88.
- Accepted when: A number changed from chat shows up in the game..
- Tested by: npm test, then a real run..
- Verification: 2026-12-30: round time, rounds to win, health for both changed through the app's chat on CatfightUE; the game's own check confirmed it played by them; file put back byte for byte. On branch feature/game-settings, not released.
- Time: estimated 30 m, 7 m counted.

#### 104. Editor actions through a separate, permissioned bridge (Backlog)

Separate from the read-only bridge. Blueprints, levels and assets only as far as Unreal scripting really allows.

- Priority: High. Category: App. Depends on: 103.
- Accepted when: Each action is tried in a real editor before it is claimed..
- Tested by: Named when the task starts..
- Verification: not yet
- Time: estimated 3 h 00 m.

#### 119. Create an Unreal C++ class from chat (Testing)

From a template, added to the game and built.

- Priority: High. Category: App. Depends on: 102.
- Accepted when: The game compiles with it..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-31: automated tests pass (request, build before and after, undo). All 13 class shapes compiled with no warnings of their own, one file at a time in a copy of CatfightUE. Not yet done: a whole game build and link with a new class in it, which did not fit in memory.
- Time: estimated 45 m, 18 m counted.

#### 120. Read the Unreal log after a build or a run (Completed)

Say what went wrong in words.

- Priority: High. Category: App. Depends on: 113.
- Accepted when: A real failure is explained from the log..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-31: read your real CatfightUE log and found the GPU crash report of 12 December. Errors and repeats are counted in automated tests.
- Time: estimated 40 m.

#### 123. Unreal work never takes down the programs you have open (Testing)

A build of a copy of CatfightUE took spare memory to 0.5 GB while free RAM looked fine.

- Priority: Critical. Category: Bug. Depends on: nothing.
- Accepted when: A build starts only with room for it and stops itself before Windows runs out. Nothing of yours is closed..
- Tested by: Automated tests..
- Verification: 2026-12-31: fewer compilers when memory is tight, 10 GB asked for before a first-ever build, and a one-second watch that stops only the app's own work at 3 GB. The watch was seen to fire in a real run. The tighter limits are covered by tests only. The stop fired twice on your real project (about 2 GB spare) and nothing closed; the minimum to start a rebuild is now 9 GB, 12 for a first build.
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

#### 105. A Development screen in the app, with approvals (Backlog)

Active project, request, step, files, build, tests, errors and what is waiting for you.

- Priority: Medium. Category: App. Depends on: 109.
- Accepted when: Everything on it comes from saved tasks..
- Tested by: Named when the task starts..
- Verification: not yet
- Time: estimated 2 h 00 m.

#### 121. Your app's own development tasks shown live on this board (Backlog)

Steps, changed files, build and test results from the saved task.

- Priority: High. Category: App. Depends on: 109.
- Accepted when: The board shows a real task as it runs..
- Tested by: Automated tests, then a run you can watch..
- Verification: not yet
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

#### 97. Try making a game and a website on the real model (Ready)

The run with OBS open stopped itself at 1.3 GB of spare memory. The second half now runs on the processor, leaving the graphics card to OBS.

- Priority: High. Category: App. Depends on: nothing.
- Accepted when: The messages in the second batch give working results on the real model..
- Tested by: Real-model run of the second batch..
- Verification: 2026-12-30: on the processor it wrote at about 9 words a second with the graphics card untouched. The snake game was stopped: the owner did not want it.
- Time: estimated 30 m, 2 m counted.

#### 122. Release 0.1.26 with today's fixes (Completed)

Built and held on this PC.

- Priority: High. Category: Release. Depends on: nothing.
- Accepted when: Published only on your go..
- Tested by: Automated tests, then a run you can watch..
- Verification: 2026-12-31: merged as pull request 275 after both checks passed, tagged v0.1.26 and published 15:26 UTC with Setup, Portable, latest.yml and checksums. The release run installed it over 0.1.25 and took an update the way an installed copy does. Your own app updated to 0.1.26 and answered healthy at 09:32 on 2026-12-31.
- Time: estimated 20 m, 15 m counted.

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

#### 72. A brief too long to read at once is kept, with a way on (Testing)

A very long paste must not end in a template or be lost.

- Priority: High. Category: Assistant. Depends on: nothing.
- Accepted when: Saved in the workspace and the reply says how to go through it..
- Tested by: history-replays test with a stand-in engine; then the real model..
- Verification: Tests with a stand-in model, both ways a brief can fail (refused as too long; answer past the limit). On the real model the last try was before the second fix.
- Time: estimated 15 m.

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

#### 98. Everyday requests should do the job, not give a non-answer (Testing)

Run the kind of things the owner types and fix every answer that dodges.

- Priority: Critical. Category: App. Depends on: nothing.
- Accepted when: The everyday requests are answered with the thing asked or a plain reason..
- Tested by: A replay test of those requests..
- Verification: 2026-12-30: 3318 of 3321 API tests passed in the full run, the one failure was fixed and the affected tests pass (47). On branch local/fixes, not released.
- Time: estimated 1 h 30 m, 11 m counted.

### App look and screens (built, being checked)

#### 1. Audit the application architecture (Testing)

Map desktop, web, API, shared package, tools, permissions, telemetry, voice, scheduler and Unreal parts.

- Priority: High. Category: Audit. Depends on: nothing.
- Accepted when: Each part named with its files and what it really does.
- Tested by: Facts checked against the code.
- Verification: 2026-12-28: written in docs/31-command-center-audit.md (parts, files, what each does).
- Time: estimated 15 m.
- Notes: Monorepo: apps/api, apps/trhai-web, apps/desktop, packages/shared.

#### 2. Audit the Work Board (Completed)

Find the existing board and how tasks are stored.

- Priority: High. Category: Audit. Depends on: nothing.
- Accepted when: Known where the board lives; no duplicate made.
- Tested by: Search of the code and docs.
- Verification: Searched api, web, shared and docs: only build_app's kanban feature matched.
- Time: not estimated.
- Notes: The app has no board with initiatives; its Tasks page holds to-dos, schedules, history and a calendar. This board is the one already in use, moved into the repository.

#### 3. Inventory routes and pages (Testing)

List every page, what it is backed by, and what is missing.

- Priority: High. Category: Audit. Depends on: 1.
- Accepted when: Every page listed with its data source and gaps.
- Tested by: Open each page.
- Verification: 2026-12-28: every page, its data and its gaps in docs/31.
- Time: estimated 10 m, 6 m counted.
- Notes: 18 pages: Home, AI Chat, Voice, Memory, Files, Browser, Code, Tasks, Automation, Tools, Music video, Business, Growth, Projects, System, Network, Settings. Projects exists although the directive does not list it.

#### 4. Audit the design system (Testing)

Colours, type, spacing, panels, buttons, states across all pages.

- Priority: High. Category: Design. Depends on: 3.
- Accepted when: Differences listed with the page and component.
- Tested by: Screens of each page in both themes.
- Verification: 2026-12-28: docs/31. Found and fixed: 2,233 lines of stylesheets nothing loaded, and a second button style in four Settings panels. Left: hand-set sizes and corners, listed by file.
- Time: estimated 15 m.
- Notes: Styles are in os.css, views.css, light.css and legacy.css.

#### 5. Set the upgrade architecture (Testing)

Decide the shared tokens and components the redesign builds on.

- Priority: High. Category: Design. Depends on: 4.
- Accepted when: One written set of tokens and shared parts.
- Tested by: Review against three pages.
- Verification: 2026-12-28: the shared tokens and parts, and the order of what is left, are the last section of docs/31.
- Time: estimated 15 m.

#### 6. Find performance bottlenecks (Testing)

Measure what the interface costs while idle and while busy.

- Priority: Medium. Category: Performance. Depends on: 1.
- Accepted when: Numbers for CPU, GPU and memory per screen.
- Tested by: Measured on this PC at below-normal priority.
- Verification: 2026-12-28, built app, 1920x1080, hidden Edge, RTX 4060 Ti: idle drawing process 6-7% of one core on most screens before, about 4% after; Home 10.7% to 9.1%, Voice 8.1% to 6.9%; hidden 0.3%; page memory 4.7 to 6.4 MB. Graphics load 2-15%, too noisy to compare.
- Time: estimated 25 m, 17 m counted.
- Notes: Existing guards: motion-budget and frame-rate tests.

#### 7. Redesign the startup screen (Testing)

A power-on screen in the AETHQORIN identity.

- Priority: Critical. Category: Startup. Depends on: 5.
- Accepted when: New screen at all window sizes, both themes, reduced motion respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: Seen live at 1920x1080 with two checks cut off: failed screen, Try again, then on to sign-in. 455 web tests passed.
- Time: estimated 15 m.
- Notes: Rings round the core in its state colour, a segment for each check, glass rows, failed checks first. Still to check: the light theme, small screens, and the desktop app itself.

#### 8. Report the real startup lifecycle (Testing)

Waiting, initializing, running, completed, failed, degraded per real stage.

- Priority: Critical. Category: Startup. Depends on: 1.
- Accepted when: Every stage comes from a real request; failures say what is affected.
- Tested by: Boot tests for each outcome.
- Verification: 2026-12-29: merged and released since (the earlier note said it was on a branch).
- Time: estimated 10 m.
- Notes: Eight checks on a branch: service, model, account, tools, voice, speech recognition, hardware, scheduler. Not merged yet.

#### 9. Add service health checks to startup (Testing)

Check voice, transcription, telemetry, scheduler and tools.

- Priority: High. Category: Startup. Depends on: 8.
- Accepted when: Each optional service reported, never assumed.
- Tested by: Boot tests with each one down.
- Verification: 2026-12-29: merged and released since.
- Time: estimated 10 m.
- Notes: Voice, speech recognition, hardware and scheduler checks added on the branch.

#### 10. Startup failure and retry (Testing)

A retry control and a plain reason when something fails.

- Priority: High. Category: Startup. Depends on: 8.
- Accepted when: Retry reruns only what failed.
- Tested by: Stop the service and retry.
- Verification: 2026-12-29: Try again and Continue without it are merged and released.
- Time: estimated 10 m.
- Notes: Try again and Continue without it, on the branch.

#### 11. Startup to dashboard transition (Testing)

Smooth hand-over without restarting anything.

- Priority: Medium. Category: Startup. Depends on: 7.
- Accepted when: No reload, no repeated initialization.
- Tested by: Watch it in the running app.
- Verification: 2026-12-28: already in place, checked in the code and by reloading the preview: the startup screen fades out, the dashboard fades in, same window, no reload. No change made.
- Time: estimated 15 m, under a minute counted.
- Notes: Today: a 1.5 s minimum intro and a 0.48 s exit.

#### 12. Redesign the main dashboard (Testing)

Layout, panels and atmosphere of Home.

- Priority: Critical. Category: Dashboard. Depends on: 5.
- Accepted when: Readable at Full HD to 4K; no overlap.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-29: in a test copy the dashboard read cleanly in the light theme at 1240x770, no sideways scroll.
- Time: estimated 25 m, 5 m counted.
- Notes: Glass panels with a lit edge, vitals warnings, disk, graphics temperature and uptime are done. Still to check: 4K, small screens, the light theme. Before and after pictures are in D:\TRHAI-Transfer\AETHQORIN-screenshots.

#### 13. Upgrade the holographic centerpiece (Testing)

Layered rings, particles and depth, within a frame budget.

- Priority: Critical. Category: Dashboard. Depends on: 5, 6.
- Accepted when: Looks richer without costing more than it does now.
- Tested by: Frame-rate and motion-budget tests.
- Verification: Seen live standing by, responding and interrupted; motion-budget and background-pause tests passed.
- Time: estimated 15 m.
- Notes: A tick ring, arcs and two orbits round the core, coloured by state. They only rotate, carry no filter and pause behind another program. Frame rate on the real window has not been measured.

#### 14. Show the real AI state (Testing)

Standing by, listening, thinking, executing, responding, complete, error, interrupted.

- Priority: Critical. Category: Dashboard. Depends on: 1.
- Accepted when: Each state comes from the app lifecycle and looks different.
- Tested by: State tests and a live run.
- Verification: Seen live with a stand-in engine: Responding while words arrived, Interrupted after Stop. 453 web tests passed.
- Time: estimated 10 m.
- Notes: Interrupted and Responding added on the branch. Listening and Executing were not watched in this round.

#### 15. Upgrade System Vitals (Testing)

CPU, RAM, GPU, disk, network and uptime with history and warnings.

- Priority: High. Category: Telemetry. Depends on: 5.
- Accepted when: Unknown readings say unavailable; detail view opens.
- Tested by: Telemetry tests and comparison with Windows.
- Verification: 2026-12-28: processor, memory, graphics, network, disk and temperature all reading live on the dashboard.
- Time: estimated 15 m, under a minute counted.
- Notes: Warnings in words and colour; disk space, graphics temperature and uptime always shown. Still no processor temperature or disk activity reading, and no detail history for disk.

#### 16. Upgrade Health monitoring (Testing)

Online, offline, initializing, degraded, error, disabled per service, with last check.

- Priority: High. Category: Monitoring. Depends on: 1.
- Accepted when: A service is healthy only if a real request succeeds.
- Tested by: Tests with services down.
- Verification: Seen 2026-12-29 in a test copy at 1920x1080 (branch board/finish-gaps, not released). The failing Model row showed Retry.
- Time: estimated 20 m, 5 m counted.
- Notes: Health shows when the service last answered and has Check again. Still to do: checks with services stopped, and a retry per service.

#### 17. Upgrade Live Activity (Testing)

Real events with timestamps and expandable detail.

- Priority: High. Category: Dashboard. Depends on: 1.
- Accepted when: Only events from the existing feed.
- Tested by: Run a tool and see it.
- Verification: Seen live: a real read-only tool run listed under Earlier after a reload, and Responding shown while the reply that followed it was written.
- Time: estimated 5 m.
- Notes: Home lists what ran before this launch under "Earlier", from the service record. A finished tool is no longer shown as still running while the reply is written.

#### 18. Upgrade the Tasks panel (Testing)

To do, running, completed, failed, blocked.

- Priority: Medium. Category: Dashboard. Depends on: 1.
- Accepted when: Opens, details, history all from the task stores.
- Tested by: Task tests and a live run.
- Verification: Seen 2026-12-29 in a test copy at 1920x1080 (branch board/finish-gaps, not released). The expanded Tasks panel showed a finished (blocked) request and opened to its reason.
- Time: estimated 15 m, under a minute counted.
- Notes: Blocked is now counted apart from Failed on the dashboard. Task details and history from the panel are still to do.

#### 19. Upgrade Upcoming operations (Testing)

Schedules, automations, reminders.

- Priority: Medium. Category: Dashboard. Depends on: 1.
- Accepted when: From the scheduler and calendar only.
- Tested by: Scheduler tests.
- Verification: Seen 2026-12-29 in a test copy at 1920x1080 (branch board/finish-gaps, not released). Calendar entries show in Upcoming with how soon.
- Time: estimated 10 m, under a minute counted.
- Notes: Soonest first, says when one is running or its last run went wrong, counts paused ones, and opens the schedules. Calendar entries are not included yet.

#### 20. Upgrade the Modules panel (Testing)

What is available and working.

- Priority: Medium. Category: Dashboard. Depends on: 16.
- Accepted when: Each module reports its real state.
- Tested by: Tests.
- Verification: Six rows from real readings, "checking" until asked, the reason shown when off, each row opens its page. 3 tests; seen in the preview (5 of 6 ready).
- Time: estimated 4 m, under a minute counted.

#### 21. Redesign the sidebar (Testing)

Collapsible, expandable groups, badges, tooltips, keyboard.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: Folding groups, arrow keys, icon rail keeps every page. 3 tests; seen in the preview at wide and 1000 px. Folding is not saved across restarts: that needs a line in the storage notice.
- Time: estimated 6 m, 3 m counted.
- Notes: Has groups, collapse (Ctrl+B), badges and tooltips.

#### 22. Upgrade the header (Testing)

Identity, page, search, status, model, voice, notices, time, account.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: Status and model open Network and System (seen), date on the clock, account role from the service (unit test), machine-control warning when on (not seen: it is off in the preview). 468 web tests.
- Time: estimated 7 m, 4 m counted.
- Notes: Has all but the identity mark and fuller voice controls.

#### 23. Improve the command palette (Testing)

Find pages, projects, files, tasks, tools, settings, commands.

- Priority: High. Category: Interface. Depends on: 3.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: Projects and games found, words in any order, loading and unread lists said. Seen in the preview. Once, after opening a result, the palette showed the earlier search again; not reproduced in three tries.
- Time: estimated 5 m, 2 m counted.
- Notes: CommandPalette.tsx exists.

#### 24. Upgrade AI Chat (Testing)

Layout, code, tool steps, streaming, attachments, stop, regenerate.

- Priority: Critical. Category: Interface. Depends on: 5, 14.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: Tool steps in words (seen: "Looking through your files"), the Latest button (seen), running tool said mid-reply (unit test only). 471 web tests.
- Time: estimated 4 m, 5 m counted.
- Notes: Show understood, tool, permission, result, verification.

#### 25. Upgrade Voice (Testing)

Microphone, recognition, speech, devices, audio activity.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: microphone and speaker choice, recognition, speech, input level, hold to talk and interrupt all present. Page columns balanced (talking settings moved under the orb). Real microphone use not tried.
- Time: estimated 30 m, 1 m counted.
- Notes: Input and output stay separate states.

#### 26. Upgrade Memory (Testing)

Browse, search, sources, manage.

- Priority: Medium. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: in the preview a memory was added, found by search, pinned, renamed, moved to a category and forgotten after its confirmation; history lists each. Documents box moved up beside the side column, closing a large gap.
- Time: estimated 20 m, 2 m counted.

#### 27. Upgrade Files (Testing)

Browse, search, view, open, processing state.

- Priority: Medium. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: browsed folders, searched inside files, previewed text, code and markdown in the preview. Panels now reach the command bar; list bullets and numbers restored everywhere markdown is shown.
- Time: estimated 20 m, 1 m counted.

#### 28. Upgrade Browser (Testing)

Sessions, navigation, page information.

- Priority: Medium. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: in the preview a public page was read with its title, address and actions, listed under this session, and an address on this PC was refused with the reason. Security limits unchanged.
- Time: estimated 20 m, under a minute counted.
- Notes: Security limits unchanged.

#### 29. Upgrade the Code workspace (Testing)

Project, files, terminal output, builds, tests, git, health.

- Priority: Critical. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-29: inspect_project is merged and released and feeds the project panel.
- Time: estimated 45 m, 2 m counted.
- Notes: inspect_project (on a branch) feeds the project panel.

#### 30. Upgrade Tools (Testing)

Description, availability, permission, history, errors.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: checked in the preview: description, availability with what is missing, permission level, use count and last use, filters (all, used, asks first, not ready). No change needed beyond the loading and offline states.
- Time: estimated 20 m, under a minute counted.

#### 31. Upgrade Automation (Testing)

Schedules, history, enable, retry.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: in the preview: added a step, dry run, saved, scheduled, ran it now with its log, switched it off, asked a failed item again and deleted with confirmation. Schedule it in Tasks now opens the form set to the saved flow.
- Time: estimated 25 m, 1 m counted.

#### 32. Unreal Engine panel (Testing)

Connection, project, selection, results; read-only marked.

- Priority: High. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-29: the panel and the app side of the bridge are merged; see item 58 for the editor proof.
- Time: estimated 35 m, 2 m counted.
- Notes: Bridge app side is on a branch; never run in an editor.

#### 33. Upgrade Business (Testing)

Layout and usability of what exists.

- Priority: Low. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: checked with test records at 1920x1080 and 1240x770: totals, chart, invoice table and filters work and nothing is clipped. Found and fixed: the Make an invoice button's sentence was cut into two steps.
- Time: estimated 15 m, 5 m counted.

#### 34. Upgrade Growth (Testing)

Layout and usability of what exists.

- Priority: Low. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: checked with a test goal and card: milestone updates the percentage, a study round shows the answer and grades, nothing clipped at 1240x770. No layout change needed.
- Time: estimated 15 m.

#### 35. Upgrade Music video (Testing)

Layout and usability of what exists.

- Priority: Low. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: Make the video and Try 20 seconds now stay in reach at small window sizes; title and artist hints no longer cut off. A real video was not made in this check.
- Time: estimated 15 m, under a minute counted.

#### 36. Upgrade System and Network (Testing)

Detail pages for hardware and connections.

- Priority: Medium. Category: Interface. Depends on: 5, 15.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: System and Network already show the hardware and connection detail; read through with live values, nothing clipped at 1240x770. No change made.
- Time: estimated 20 m, 1 m counted.

#### 37. Upgrade Settings and Permissions (Testing)

Machine access, levels and pending approvals made plain.

- Priority: Critical. Category: Interface. Depends on: 5.
- Accepted when: Every control does something real; loading and error states; permissions respected.
- Tested by: web lint, typecheck and web tests; a picture of it running.
- Verification: 2026-12-28: new Permissions page in Settings: the machine-access switch, the 11 actions that ask first, and what the four levels mean. Same switch and same rules as before; the switch was not pressed in this check.
- Time: estimated 35 m.
- Notes: No rule is loosened.

#### 38. Unified component styling (Testing)

One style for panels, buttons, inputs, status, dialogs.

- Priority: High. Category: Design. Depends on: 5.
- Accepted when: No page restyles a shared part.
- Tested by: Screens of every page.
- Verification: 2026-12-28: shared parts are not restyled by pages (checked every stylesheet). The five older controls (account, assistant, voice, machine access) now have the shell's height, corners and field edge, measured in the preview.
- Time: estimated 30 m, 2 m counted.

#### 39. Responsive layouts (Testing)

Full HD, 1440p, 4K, small windows.

- Priority: High. Category: Design. Depends on: 12.
- Accepted when: No overlap, clipping or sideways scroll.
- Tested by: Each size checked.
- Verification: 2026-12-28: all 17 pages measured at 1240x770 (the smallest desktop window), 1920x1080 and 2560x1440: nothing clipped, no sideways scroll. Settings list now scrolls on its own. At 4K with 100% Windows scaling text is small; not changed.
- Time: estimated 35 m, 4 m counted.
- Notes: Being re-checked 2026-12-31: every screen, three window sizes, both themes, on the 0.1.26 pages.

#### 40. Dashboard customization (Testing)

Move, hide, restore, resize, remembered.

- Priority: Medium. Category: Design. Depends on: 12.
- Accepted when: Preferences survive a restart.
- Tested by: home-layout tests.
- Verification: 2026-12-28: move, pin, hide, restore and show more/less already existed; side panel width (narrow, normal, wide) added, 330 to 422 px seen at 1920. Saved with the layout when remembering is allowed (round trip unit-tested; the preview had it off, and Customize now says so).
- Time: estimated 20 m, 2 m counted.
- Notes: Move, pin, hide and expand exist; free resizing does not.

#### 41. Accessibility (Testing)

Keyboard, contrast, labels, reduced motion.

- Priority: High. Category: Design. Depends on: 31.
- Accepted when: No regression against what exists.
- Tested by: contrast, focus and dialog tests.
- Verification: 2026-12-28: all 17 pages and 14 settings sections checked: every button named, every field labelled, one heading each. Keyboard, contrast and reduced motion from the earlier pass still tested (473 web tests).
- Time: estimated 30 m, under a minute counted.
- Notes: Being re-checked 2026-12-31: every screen, three window sizes, both themes, on the 0.1.26 pages.

#### 42. Interaction feedback (Testing)

Every action shows that it happened.

- Priority: Medium. Category: Design. Depends on: 31.
- Accepted when: No silent buttons.
- Tested by: Manual pass.
- Verification: 2026-12-28: every write action checked. Four failed silently (to-do tick and delete, calendar delete, the machine-access switch) and a network check that could not run read as no internet; all say so now. No button without an action found. Old name TRHAI removed from screen text. Failure paths are not all exercised in the preview.
- Time: estimated 20 m, under a minute counted.

#### 43. Loading and error states (Testing)

Consistent on every page.

- Priority: High. Category: Design. Depends on: 31.
- Accepted when: No blank or stuck page.
- Tested by: Tests with the API down.
- Verification: 2026-12-28: every page walked with the service stopped. Six pages sat on Reading and the dashboard still called parts ready; both fixed, seen in the preview, pages read again by themselves. 472 web tests. Not yet in a release.
- Time: estimated 30 m, 6 m counted.
- Notes: Being re-checked 2026-12-31: every screen, three window sizes, both themes, on the 0.1.26 pages.

#### 44. Optimize animations (Testing)

Pause when hidden; reduce when busy.

- Priority: High. Category: Performance. Depends on: 6, 13.
- Accepted when: Idle cost lower or equal to today.
- Tested by: motion-budget tests and measurement.
- Verification: 2026-12-28: decoration already stops when hidden (measured: no restyling, no graphics load). The sidebar dot is now still while standing by: the drawing process fell from about 7% of one core to about 4% on every screen but Home and Voice, which keep their centrepiece moving.
- Time: estimated 20 m.

#### 45. Optimize telemetry updates (Testing)

No repeated polling.

- Priority: Medium. Category: Performance. Depends on: 6, 15.
- Accepted when: One source feeds every panel.
- Tested by: Request count measured.
- Verification: 2026-12-28: the main readings already paused when hidden; the last four repeating reads now pause too. Idle dashboard: about 34 small requests a minute to the local service.
- Time: estimated 15 m.

#### 46. Reduce rendering (Testing)

Panels redraw only when their data changes.

- Priority: Medium. Category: Performance. Depends on: 6.
- Accepted when: Fewer redraws when idle.
- Tested by: Profiler.
- Verification: 2026-12-28: measured idle: 15 of 16 screens except Home and Voice restyle 0 to 0.3 times a second (was 60). Panels change only when their readings do.
- Time: estimated 20 m.

#### 47. Memory efficiency (Testing)

No growth over a long session.

- Priority: Medium. Category: Performance. Depends on: 6.
- Accepted when: Flat memory over an hour.
- Tested by: Measured.
- Verification: 2026-12-28: one hour in the built app with a hidden browser, going round seven pages every five minutes: page memory 5.2 MB at the start, 6.0-6.1 MB from minute 35 to 60; page parts 865 to 886, listeners 417 to 421. No chats or voice during the hour (stand-in model).
- Time: estimated 20 m, under a minute counted.

#### 48. Performance under AI load (Testing)

The screen stays usable while a model works.

- Priority: High. Category: Performance. Depends on: 44.
- Accepted when: Responsive during generation.
- Tested by: Real model run.
- Verification: 2026-12-28: during three model loads the service had stopped for 37 s (folder listing on a busy disk). Fixed; slowest reply then 105-116 ms. The screen's own smoothness under load was not measured.
- Time: estimated 20 m, 56 m counted.
- Notes: Started 2026-12-28: you said to start the blocked tasks.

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

#### 51. Verify: Add UI tests (Testing)

Add UI tests verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: New logic covered.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: added checks for the still dot, the one button family, the Unreal panel's routes and the empty-folder answer. Web 475 pass.
- Time: estimated 30 m.

#### 52. Verify: Startup and shutdown (Completed)

Startup and shutdown verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: No processes left behind.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: GitHub's packaged check on the merged version (30ba7cc): the built app starts its service and web server, clears the startup checks, and closing the window stops both. Same again after installing the Setup over 0.1.19.
- Time: estimated 15 m.

#### 53. Verify: All navigation routes (Testing)

All navigation routes verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Each page opens.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: all 18 pages opened and walked in the preview.
- Time: estimated 15 m.

#### 54. Verify: Real telemetry (Testing)

Real telemetry verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Readings match Windows.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: live processor, memory, graphics, disk and network values seen on the dashboard and System page.
- Time: estimated 10 m.

#### 55. Verify: Tool execution visibility (Testing)

Tool execution visibility verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: A real run shows each step.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: tool runs seen in Live activity with their outcome.
- Time: estimated 10 m.

#### 56. Verify: Voice states (Testing)

Voice states verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Each state seen.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: with a fake microphone (test tone): ready, paused, listening, processing and 'no speech recognised' all seen on the Voice page. Not seen: thinking and speaking a real reply, which need real words - your real-microphone test.
- Time: estimated 15 m.
- Notes: The real-microphone part needs your OK.

#### 57. Verify: Permission controls (Testing)

Permission controls verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: No restricted action runs without approval.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: Permissions page shows the switch, what asks first and the levels; the switch was not pressed in this check.
- Time: estimated 15 m.

#### 58. Verify: Unreal integration (Completed)

Unreal integration verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Inspection answers from a real editor.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: end to end on a throwaway project (real editor, real model, real plugin). Level actors answered. Selection, large levels and your own project were not tried.
- Time: estimated 40 m, 5 m counted.
- Notes: Started 2026-12-28: you said to start the blocked tasks.

#### 59. Verify: Responsive layouts (Testing)

Responsive layouts verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: All sizes pass.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: pages checked for clipping at 1240x770, 1920x1080 and 2560x1440.
- Time: estimated 15 m.

#### 60. Verify: Full regression (Testing)

Full regression verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Build, lint, typecheck, tests, packaged check.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: build, lint, tests, type checks and bundle checks passed locally; CI on the pull request is the gate.
- Time: estimated 20 m.

#### 61. Verify: Final screenshots (Testing)

Final screenshots verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Before and after of each screen.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: after pictures of 16 pages saved in D:/TRHAI-Transfer/AETHQORIN-screenshots/after-2026-12-28 (stand-in model, test data). Before pictures exist for the dashboard only; your three reference screenshots never arrived.
- Time: estimated 15 m.
- Notes: Your three reference screenshots did not arrive.

#### 62. Verify: Record verified results (Testing)

Record verified results verified on the finished overhaul.

- Priority: High. Category: Verification. Depends on: nothing.
- Accepted when: Board matches what was proved.
- Tested by: Run it and keep the result.
- Verification: 2026-12-28: board notes say what was checked and what was not; PR 265 merged after both GitHub checks passed.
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

#### 65. One super simple chat box (Testing)

Owner's request: only one chat box section, made super simple.

- Priority: High. Category: Interface. Depends on: nothing.
- Accepted when: One box to type in; the chat page is one column.
- Tested by: web typecheck and tests; a picture of it running.
- Verification: 2026-12-28: the box is plus, words, microphone, send (key hints and the second attach button removed); AI Chat is one column with other conversations behind History (delete is on each row); model picker only when there is more than one model, context meter only when nearly full; top search is a small icon.
- Time: estimated 15 m.

#### 66. Picture, sound and video previews show in a real browser (Testing)

Previews were blocked by the browser since 0.1.5.

- Priority: . Category: . Depends on: nothing.
- Accepted when: A made video plays and its pictures load..
- Tested by: Real browser at 127.0.0.1, fresh build..
- Verification: Released in 0.1.20 on 2026-12-28 (pull requests 267 and 268). Public download checked against its fingerprints. Waiting on the owner to play a video in the updated app.
- Time: estimated 10 m.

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
- (Testing) 1. Tool calling end to end: prove each of the 12 steps with a real model — 2026-12-28 on real models: calculate, days, write file, add task, inspect project, project note, package, fetch web page, speak to file and transcribe each ran and were checked against what happened; a blocked command and Unreal with nothing connected did not claim success. Not walked through step by step against your 12-step list.
- (Completed) 2. Tool registry audit: every tool has handler, schema, permission, tests, log — 83 tools: all have a handler, permission level and card, and each is run or scripted in a test (text search, not full coverage). 9 had no plain label: fixed, with a test Merged in Trhpruductions/trhai#260 after both checks passed.
- (Completed) 3. Permissions and machine access checked against your levels — 2 real holes found and fixed: a "yes, but change X" approved the original; and after a yes the model could push a DIFFERENT repo than shown. Unknown tools stay blocked (tested) Merged in Trhpruductions/trhai#260 after both checks passed.
- (Backlog) 4. build_app made a full workflow: inspect, edit, install, build, test, fix, rebuild, report — next: use the detector to build and test YOUR existing projects
- (Completed) 5. Automatic project detection (Unreal, Node, React, Next, Python, C++, C#, HTML, SQL) — new read-only tool inspect_project: 312 related tests pass; tried on this repo and on VEILFALL. It reports only commands the files declare Merged in Trhpruductions/trhai#260 after both checks passed.
- (Completed) 6. Unreal read-only inspection bridge — Merged in Trhpruductions/trhai#260. Proven 2026-12-28: a real Unreal 5.8 editor with the plugin answered with the 15 actors of the open level.
- (Completed) 7. Unreal plugin build blocker (Live Coding on while building TP_ThirdPersonEditor) — 2026-12-28: the repository copy compiled against UE 5.8, loaded in an editor and read its key. Your own project's copy was not changed; its Live Coding build error was not reproduced.
- (Backlog) 8. Unreal development bridge (later): C++, Blueprints, assets, levels, build, preview — Separate permission from inspection. Only after 6 and 7 are verified.
- (Backlog) 9. Real-time execution view with stop, pause, resume and inspect — Today: live step words and activity from real events. To check: pause/resume, files being changed, command and build progress. No invented percentages.
- (In Progress) 10. Speed on your hardware (Ryzen 5 7600, RTX 4060 Ti 8 GB, 32 GB) — Measured 2026-12-28: peak graphics memory 6.6 of 8 GB. First load of a model 44-56 s because models are on D: (a spinning disk); 3-5 s when loaded again. Writing speed: fast model about 46-60 words/s pieces, coder 40, Qwen3 8B 16, and it thinks 36-90 s before the first word. C: (SSD) has 32 GB free against about 25 GB of models, so nothing was moved. Still to do: context limits and hang handling.
- (Backlog) 11. One master tracker with the six statuses and a session-end note — NOT STARTED, IN PROGRESS, BLOCKED, IMPLEMENTED, TESTING, VERIFIED, with evidence per track. docs/30 is the start; the six AETHQORIN_*.md audit documents from the first directive are not written yet and I will confirm before creating them.
- (Backlog) 12. Rest of the order: memory, agents, voice on a real microphone, UI polish, security, beta — Voice has never been tried on a real microphone (needs your OK).
