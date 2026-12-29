import test from "node:test";
import assert from "node:assert/strict";
import { moduleRows, type ModuleReadings } from "../src/lib/modules.js";

const nothingAsked: ModuleReadings = {
  online: null, model: null, voice: { engine: "browser", neuralAsked: false }, micSupported: true,
  transcription: null, memories: null, capabilities: null
};

test("before anything has answered, nothing is called offline", () => {
  assert.deepEqual([...new Set(moduleRows(nothingAsked).map((row) => row.state))], ["checking"]);
});

test("each row says what was found, and why when it is off", () => {
  const rows = moduleRows({
    online: true, model: { available: false, reason: "No model file" }, voice: { engine: "neural", neuralAsked: true },
    micSupported: false, transcription: { available: true, model: "base.en" }, memories: { total: 3, pinned: 1 },
    capabilities: { web: true, codeExecution: false }
  });
  assert.deepEqual(rows.map((row) => [row.name, row.state, row.detail]), [
    ["Neural processor", "offline", "No model file"],
    ["Voice engine", "online", "Neural voice (Piper)"],
    ["Speech recognition", "offline", "This window cannot use a microphone"],
    ["Memory core", "online", "3 remembered, saved on this PC"],
    ["Web access", "standby", "Reads pages and searches when asked"],
    ["Code executor", "offline", "Machine control is off"]
  ]);
});

test("a service that stops answering takes the memory core offline", () => {
  const memory = moduleRows({ ...nothingAsked, online: false, memories: { total: 3, pinned: 0 } }).find((row) => row.name === "Memory core");
  assert.deepEqual([memory?.state, memory?.detail], ["offline", "The service is not answering"]);
});

test("nothing stays ready once the service stops answering", () => {
  const rows = moduleRows({
    online: false, model: { available: true, model: "local/some-model" }, voice: { engine: "neural", neuralAsked: true },
    micSupported: true, transcription: { available: true, model: "base.en" }, memories: { total: 3, pinned: 0 },
    capabilities: { web: true, codeExecution: true }
  });
  assert.deepEqual([...new Set(rows.map((row) => `${row.state}: ${row.detail}`))], ["offline: The service is not answering"]);
});
