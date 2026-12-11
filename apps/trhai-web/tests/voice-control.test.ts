import test from "node:test";
import assert from "node:assert/strict";
import { audioConstraint, choiceAvailable, describeDevices, systemDefault, type RawDevice } from "../src/lib/audioDevices.js";
import { defaultVoiceSetup, readVoiceSetup, writeVoiceSetup } from "../src/lib/voiceSetup.js";
import { defaultBargeIn, holdOutcome, initialBargeIn, minimumHoldMs, stepBargeIn, voiceCommand } from "../src/lib/voiceControl.js";

// What spoken words mean to the voice itself, when talking over the reply means "let me speak", and which
// microphones and speakers a person is offered. All pure: the real audio path cannot run in a test.

test("whole short phrases are commands to the voice, however whisper punctuates them", () => {
  for (const said of ["Stop.", "stop talking", "Be quiet!", "That's enough.", "never mind", "Hush"]) {
    assert.equal(voiceCommand(said), "stop", said);
  }
  for (const said of ["Pause.", "pause listening", "Stop listening.", "hold on", "Wait", "one moment", "Give me a minute."]) {
    assert.equal(voiceCommand(said), "pause", said);
  }
  for (const said of ["Resume.", "I'm back", "im back", "Wake up!", "start listening", "Listen."]) {
    assert.equal(voiceCommand(said), "resume", said);
  }
});

test("politeness and the assistant's name around a command do not change it", () => {
  assert.equal(voiceCommand("Hey AETHQORIN, stop"), "stop");
  assert.equal(voiceCommand("pause please"), "pause");
  assert.equal(voiceCommand("Okay, hold on for a moment"), "pause");
  assert.equal(voiceCommand("jarvis resume listening, thanks"), "resume");
  assert.equal(voiceCommand("stop talking now please"), "stop");
});

test("a request that merely starts with the same word is a request, not a command", () => {
  for (const said of [
    "stop the timer", "wait for the build to finish", "stop the server on port 4000", "pause the music video",
    "listen to what I wrote and fix it", "hold on to this note", "cancel my 3 pm meeting", "quiet hours start at ten",
    "wait for it", "resume my plan"
  ]) {
    assert.equal(voiceCommand(said), null, said);
  }
});

test("'continue' is never taken: it already resumes a plan that stopped part way", () => {
  assert.equal(voiceCommand("continue"), null);
  assert.equal(voiceCommand("continue listening"), null);
});

test("nothing said, or only filler, is no command", () => {
  assert.equal(voiceCommand(""), null);
  assert.equal(voiceCommand("   "), null);
  assert.equal(voiceCommand("..."), null);
  assert.equal(voiceCommand("hey"), null);
});

test("talking over the reply interrupts only when it is loud and stays loud", () => {
  const speakingAt = (script: Array<[number, number]>, speaking = true) => {
    let state = initialBargeIn;
    let now = 0;
    const interruptedAt: number[] = [];
    for (const [duration, level] of script) {
      const until = now + duration;
      while (now < until) {
        const step = stepBargeIn(state, level, speaking, now);
        state = step.state;
        if (step.interrupt) interruptedAt.push(now);
        now += 20;
      }
    }
    return interruptedAt;
  };
  // A person starting to talk: quiet, then sustained loud.
  const talking = speakingAt([[500, 0.05], [800, 0.7]]);
  assert.equal(talking.length >= 1, true);
  assert.equal(talking[0] >= 500 + defaultBargeIn.holdMs && talking[0] <= 500 + defaultBargeIn.holdMs + 40, true);
  // A cough or a clap: loud but brief.
  assert.deepEqual(speakingAt([[500, 0.05], [200, 0.9], [800, 0.05]]), []);
  // The reply's own sound leaking back at a moderate level never reaches the bar.
  assert.deepEqual(speakingAt([[3000, 0.35]]), []);
  // Loud while nothing is being said aloud is the ordinary listening path's business, not an interruption.
  assert.deepEqual(speakingAt([[2000, 0.9]], false), []);
});

test("a dip below the bar starts the clock again", () => {
  let state = initialBargeIn;
  let interrupted = false;
  const feed = (level: number, now: number) => {
    const step = stepBargeIn(state, level, true, now);
    state = step.state;
    interrupted = interrupted || step.interrupt;
  };
  for (let now = 0; now < 300; now += 20) feed(0.8, now);
  feed(0.1, 300);
  for (let now = 320; now < 600; now += 20) feed(0.8, now);
  assert.equal(interrupted, false);
});

test("push to talk: a press held for speech is sent, a tap is dropped", () => {
  assert.equal(holdOutcome(minimumHoldMs), "send");
  assert.equal(holdOutcome(2400), "send");
  assert.equal(holdOutcome(minimumHoldMs - 1), "cancel");
  assert.equal(holdOutcome(0), "cancel");
});

const devices: RawDevice[] = [
  { deviceId: "default", kind: "audioinput", label: "Default - Microphone (USB Mic)" },
  { deviceId: "communications", kind: "audioinput", label: "Communications - Microphone (USB Mic)" },
  { deviceId: "mic-usb", kind: "audioinput", label: "Microphone (USB Mic)" },
  { deviceId: "mic-headset", kind: "audioinput", label: "Headset (Bluetooth)" },
  { deviceId: "mic-headset", kind: "audioinput", label: "Headset (Bluetooth)" },
  { deviceId: "default", kind: "audiooutput", label: "Default - Speakers (Realtek)" },
  { deviceId: "spk-realtek", kind: "audiooutput", label: "Speakers (Realtek)" },
  { deviceId: "cam", kind: "videoinput", label: "Webcam" }
];

test("the list offers the system default first, each real device once, and only the kind asked for", () => {
  assert.deepEqual(describeDevices(devices, "audioinput"), [
    { id: systemDefault, label: "System default" },
    { id: "mic-usb", label: "Microphone (USB Mic)" },
    { id: "mic-headset", label: "Headset (Bluetooth)" }
  ]);
  assert.deepEqual(describeDevices(devices, "audiooutput"), [
    { id: systemDefault, label: "System default" },
    { id: "spk-realtek", label: "Speakers (Realtek)" }
  ]);
});

test("before access has been allowed the devices have no names, and still get distinct ones", () => {
  const blind: RawDevice[] = [
    { deviceId: "a1", kind: "audioinput", label: "" },
    { deviceId: "b2", kind: "audioinput", label: "" }
  ];
  assert.deepEqual(describeDevices(blind, "audioinput").map((item) => item.label), ["System default", "Microphone 1", "Microphone 2"]);
  assert.deepEqual(describeDevices(blind, "audiooutput").map((item) => item.label), ["System default"]);
});

test("a remembered device is used only while it is still plugged in", () => {
  const choices = describeDevices(devices, "audioinput");
  assert.equal(choiceAvailable(systemDefault, []), true);
  assert.equal(choiceAvailable("mic-usb", choices), true);
  assert.equal(choiceAvailable("mic-unplugged", choices), false);
});

test("the default asks the browser for any microphone, a chosen one for exactly that device, both with echo cancelled", () => {
  assert.deepEqual(audioConstraint(systemDefault), { echoCancellation: true, noiseSuppression: true });
  assert.deepEqual(audioConstraint("mic-usb"), { echoCancellation: true, noiseSuppression: true, deviceId: { exact: "mic-usb" } });
});

test("the saved voice setup reads back, and anything else falls back to the plain default", () => {
  const setup = { micId: "mic-usb", speakerId: "spk-realtek", pushToTalk: true, interrupt: true };
  assert.deepEqual(readVoiceSetup(writeVoiceSetup(setup)), setup);
  for (const bad of [null, undefined, "", "not json", "null", "42", "[]", '{"micId":7,"pushToTalk":"yes","interrupt":1}']) {
    assert.deepEqual(readVoiceSetup(bad as string | null | undefined), defaultVoiceSetup, String(bad));
  }
  // Only what is valid is kept; a missing part is the default for that part.
  assert.deepEqual(readVoiceSetup('{"micId":"a","speakerId":9}'), { ...defaultVoiceSetup, micId: "a" });
  assert.equal(readVoiceSetup(JSON.stringify({ micId: "x".repeat(301) })).micId, "");
  assert.deepEqual(defaultVoiceSetup, { micId: "", speakerId: "", pushToTalk: false, interrupt: false });
});
