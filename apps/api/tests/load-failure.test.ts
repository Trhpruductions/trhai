import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadFailureReason, logTail } from "../src/services/loadFailure.js";

const started = (name: string, then: string): string => `0.30.237 I srv          load: spawning server instance with name=${name} on port 53106\n${then}\n`;

test("the reason a model did not load is read from the engine's log", () => {
  const reason = (line: string): string => loadFailureReason(started("qwen3-8b", line), "qwen3-8b");
  assert.match(reason("[53106] CUDA error: no kernel image is available for execution on the device"), /too old for the engine/);
  assert.match(reason("[53106] llama_model_load: error loading model: tensor 'blk.0' data is not within the file bounds"), /download it again/);
  assert.match(reason("[53106] ggml_backend_cuda_buffer_type_alloc_buffer: cudaMalloc failed: out of memory"), /not enough memory/);
  assert.match(reason("0.46 I srv           run: instance name=qwen3-8b exited with status 3221225781"), /code 3221225781/);
  assert.equal(reason("0.46 I srv           run: instance name=qwen3-8b exited with status 0"), "");
});

test("another model's trouble, or an earlier start's, is not blamed", () => {
  const log = started("qwen3-8b", "cudaMalloc failed: out of memory") + started("qwen3-4b", "all well");
  assert.equal(loadFailureReason(log, "qwen3-4b"), "");
  assert.equal(loadFailureReason(log + started("qwen3-8b", "all well"), "qwen3-8b"), "");
  assert.equal(loadFailureReason(log, "coder"), "");
});

test("only the end of a long log is read, and a missing one says nothing", () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "trhai-log-")), "engine.log");
  writeFileSync(file, `${"x".repeat(5_000)}the end`);
  assert.equal(logTail(file, 7), "the end");
  assert.equal(logTail(`${file}.none`), "");
});
