# AETHQORIN master directive: what exists, what is missing, what to build first

Written 2026-12-10 against master 266af9d (0.1.16 released, 0.1.17 in preparation). Milestone 1 of the
directive ("review the existing codebase, preserve what works, identify missing systems, set a roadmap").
Statuses come from PROJECT_STATUS.md and from reading the voice code. Nothing here was run on a real
microphone or card.

## Where each part of the directive stands

| Directive item | Status | Evidence / gap |
|---|---|---|
| Local speech to text | Built | whisper.cpp, installed by the app (docs/14) |
| Local text to speech | Built | Piper neural voice, installed by the app, browser voice as fallback (docs/13) |
| Voice view with live state | Built | VoiceView: orb, listening and speaking states, mic level |
| Hands-free loop, voice activity detection | Built, **never tested on a real microphone** | useMicrophone.ts, voiceActivity.ts (157 lines, unit-tested) |
| Mute voice from any screen | Built | |
| Interrupt the AI while it speaks (barge-in) | Built 2026-12-10, **never tried on a real microphone** | `voiceControl.stepBargeIn` (loud and held, tested); off until the person turns on "Let me interrupt"; Escape, the Stop talking button and saying "stop" always work |
| Push-to-talk mode | Built 2026-12-10, never tried on a real microphone | hold Alt+M or the Voice button; a tap under 350 ms sends nothing |
| Pause and resume a conversation | Built 2026-12-10 | Pause button, or say "pause" / "resume"; paused it ignores all but resume and does not read replies aloud |
| Microphone and speaker device selection | Built 2026-12-10 | `audioDevices.ts`, `useAudioDevices`; a missing microphone falls back to the system's and says so; the speaker can be moved for the neural voice where the browser has setSinkId |
| Voice transcripts and live transcription on screen | Built 2026-12-10 | a Conversation panel (the last eight turns, the reply as it is written) and a "just heard" line; whisper returns whole sentences, so there is no word-by-word text while speaking |
| Voice settings (voice, speed) | Partly | five voices for audio files; check what the voice screen exposes |
| Project awareness | Built 2026-12-10 (`project_notes`), no model has driven it yet | 0.1.16 recalls memories for the project in hand; the record (what it is, stack, to do, known issues, done, decisions) lives in the project's own folder, comes back with a request about that project, and is shown on the Projects screen |
| File read, create, edit | Built | tools, with a 30-day copy before a file outside the workspace changes |
| Commands, tests, git (status, log, diff, commit, branch, push) | Built; `git_push` 2026-12-11, never driven by a real model or a real GitHub account | run_command needs machine access (on by default); run_tests; audit_dependencies (0.1.17) |
| Permission levels, confirmations, activity log | Built | four levels; Settings, Activity |
| GitHub, deployment, project-management tools | Partly | `git_push` (held for a yes), `package_project` (a checked zip to upload), `project_notes` (the project's record). **Not built:** GitHub pull requests and issues and hosted deploy: they need a token or an account the owner sets up |
| Build an app from a description | Built, for zero-dependency Node apps | appAuthor.ts |
| **Guided game development (concept, GDD, engine setup, system by system, testing, release)** | First slice built 2026-12-10 (`game_project`), **no model has driven it yet** | a record in the game's folder (`aethqorin-game.json`), 7 phases and 21 steps each with why and how to test, a design document written from the record (`GAME_DESIGN.md`, never over one the person wrote), a Godot 4 project that is checked against itself (never opened in real Godot: none is installed here), steps done only when their file or written answer is there, the person's own steps (run it, playtest) done only on what they saw. Not built: Unity and Unreal projects, a screen for it, recall without being asked |
| Explain, step, check, next (teaching loop) | Partly | multi-step work exists (workPlan); no teaching mode that pauses for the user |
| Everyday assistant (writing, research, plans, maths) | Built | tools, documents, spreadsheets, presentations, memory, web search |
| Local-first, no API keys, no cloud | Built | |
| Switch between local models | Built | model record, routing |
| CPU fallback, performance settings | Partly | engine is sized to the PC; no settings screen for quantisation |
| Model preference "Qwen 2.5 Coder 7B" | **Conflicts with current evidence** | the 7B coder answers in words instead of calling a tool in about a third of action requests; the 4B picture model is the default for that reason |
| Branding, black and silver interface | Not checked | the shell has dark and light themes |

## Recommended order

1. **Prove and finish voice (Milestone 2 is mostly built).** Test hands-free on a real microphone (needs the
   owner's PC and microphone; ask first), then add barge-in, a push-to-talk mode, a device picker, pause and
   resume, and a live transcript. Each is small; the real-microphone test is the unknown.
2. **Guided game development (Milestone 5, the missing core).** Build it on what exists, one slice at a time,
   each proven by creating real files:
   - a game project record (title, genre, engine, phase, decisions) kept in the project workspace;
   - a tool that writes the Game Design Document from the answers so far (Markdown in the project folder);
   - a Godot project scaffold first (free, text-based scenes and scripts, so the app can read and edit them and
     run its own checks); Unity and Unreal afterwards, which need their own heavy installs;
   - the teaching loop: explain, build, say how to test, check, wait for the user.
   - **Status 2026-12-10:** the record, the design-document tool, the Godot scaffold and the step loop are built and tested
     with real files (`apps/api/src/services/gameDev.ts`, `gameDevTools.ts`; `tests/game-dev.test.ts`, `game-loop.test.ts`).
     Not yet shown to a real model, and the Godot project has not been opened in Godot.
3. **Project workspace record (Milestone 3).** Name, stack, folder, done, open, known issues, decisions, shown on
   a screen and recalled automatically.
4. **GitHub, deploy and project-management tools (Milestone 4 remainder).**
5. Interface polish and release preparation (Milestone 6).

## Things the directive asks that I will not claim without proof

- Voice "works" only after it has been used on a real microphone; today it is unit-tested only.
- A game step is "done" only when the files exist on disk and the project's own check ran.
- Nothing here needs a cloud service or an API key.
