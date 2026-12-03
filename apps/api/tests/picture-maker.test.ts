import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { describeMadePicture, lookAtPng, makePicture, pictureSide, type PictureEngine, type RunPicture } from "../src/services/pictureMaker.js";

/** A PNG of `width` by `height`, RGB: a gradient, or one flat colour. The checksums are not checked, so they are left at zero. */
function png(width: number, height: number, flat = false): Buffer {
  const chunk = (type: string, body: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length);
    return Buffer.concat([length, Buffer.from(type, "latin1"), body, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    // Filter 1 (Sub) on odd rows, so the reader's unfiltering is exercised.
    row[0] = y % 2;
    let last = [0, 0, 0];
    for (let x = 0; x < width; x += 1) {
      const pixel = flat ? [0, 0, 0] : [(x * 7) % 256, (y * 5) % 256, ((x + y) * 3) % 256];
      for (let c = 0; c < 3; c += 1) row[1 + x * 3 + c] = y % 2 ? (pixel[c] - last[c] + 256) % 256 : pixel[c];
      last = pixel;
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

const engine = (): PictureEngine => ({ available: true, program: "sd-cli.exe", model: "z.gguf", decoder: "ae.safetensors", reader: "qwen3-4b.gguf" });
const valueAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

/** A stand-in for sd-cli: writes `make(width, height)` where -o says, and remembers what it was asked. */
function fakeEngine(make: (width: number, height: number) => Buffer | null, code = 0) {
  const calls: string[][] = [];
  const run: RunPicture = async (_program, args) => {
    calls.push(args);
    const made = make(Number(valueAfter(args, "-W")), Number(valueAfter(args, "-H")));
    if (made) writeFileSync(valueAfter(args, "-o"), made);
    return { code, output: code ? "[ERROR] ggml_cuda: out of memory\n" : "", timedOut: false, stopped: false };
  };
  return { run, calls };
}

test("a PNG is read back: its size, and whether it is a picture or one flat colour", () => {
  const picture = lookAtPng(png(64, 32));
  assert.ok(picture.ok);
  assert.equal(picture.width, 64);
  assert.equal(picture.height, 32);
  assert.ok(picture.spread > 10, `spread ${picture.spread}`);
  const flat = lookAtPng(png(64, 64, true));
  assert.ok(flat.ok && flat.spread < 1);
  assert.equal(lookAtPng(Buffer.from("not a picture")).ok, false);
  assert.equal(lookAtPng(png(64, 64).subarray(0, 60)).ok, false, "cut short");
});

test("sides are what the model can make, rounded to 64", () => {
  assert.deepEqual(pictureSide(undefined), { ok: true, pixels: 1024 });
  assert.deepEqual(pictureSide(700), { ok: true, pixels: 704 });
  assert.equal(pictureSide(100).ok, false);
  assert.equal(pictureSide(4096).ok, false);
});

test("a picture is made, read back, named for what it shows, and the card is freed first", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "pictures-"));
  try {
    const fake = fakeEngine((width, height) => png(width, height));
    let freed = 0;
    const made = await makePicture({ prompt: "A lighthouse on a cliff at sunset, oil painting", width: 512, height: 384 }, folder,
      { engine, run: fake.run, freeCard: async () => { freed += 1; }, randomSeed: () => 42 });
    assert.ok(made.ok, made.ok ? "" : made.reason);
    assert.equal(freed, 1);
    assert.equal(made.file.name, "A lighthouse on a cliff at.png");
    assert.equal(made.file.width, 512);
    assert.equal(made.file.height, 384);
    assert.equal(made.file.seed, 42);
    const args = fake.calls[0];
    assert.equal(valueAfter(args, "-p"), "A lighthouse on a cliff at sunset, oil painting");
    assert.equal(valueAfter(args, "--steps"), "8");
    assert.equal(valueAfter(args, "--cfg-scale"), "1.0");
    assert.equal(valueAfter(args, "--llm"), "qwen3-4b.gguf");
    assert.match(describeMadePicture(made), /Made a 512 by 384 picture .* read back and checked .*seed 42/);

    // Never over another: a second one gets a number.
    const again = await makePicture({ prompt: "A lighthouse on a cliff at sunset, oil painting", width: 512, height: 384 }, folder, { engine, run: fake.run, freeCard: async () => {} });
    assert.ok(again.ok);
    assert.equal(again.file.name, "A lighthouse on a cliff at (2).png");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("a black picture, a wrong size, no file, or an engine error are said, and nothing is left behind", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "pictures-"));
  try {
    const cases: Array<[ReturnType<typeof fakeEngine>, RegExp]> = [
      [fakeEngine((width, height) => png(width, height, true)), /one flat colour/],
      [fakeEngine(() => png(256, 256)), /came out 256 by 256, not the 1024 by 1024/],
      [fakeEngine(() => null), /no picture was written/],
      [fakeEngine(() => Buffer.from("garbage")), /it is not a PNG/],
      [fakeEngine(() => null, 1), /stopped with an error: \[ERROR\] ggml_cuda: out of memory/]
    ];
    for (const [fake, reason] of cases) {
      const made = await makePicture({ prompt: "a cat" }, folder, { engine, run: fake.run, freeCard: async () => {} });
      assert.equal(made.ok, false);
      assert.match(made.ok ? "" : made.reason, reason);
    }
    assert.deepEqual(readdirSync(folder), [], "every claimed file was removed");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("not installed, no words, too many words, a bad size: said before anything runs", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "pictures-"));
  try {
    const fake = fakeEngine((width, height) => png(width, height));
    const missing = await makePicture({ prompt: "a cat" }, folder, { engine: () => ({ available: false, reason: "Picture making is not installed." }), run: fake.run });
    assert.match(missing.ok ? "" : missing.reason, /not installed/);
    assert.match((await makePicture({ prompt: "  " }, folder, { engine, run: fake.run })).ok ? "" : "no words", /no words/);
    const long = await makePicture({ prompt: "x".repeat(2500) }, folder, { engine, run: fake.run });
    assert.match(long.ok ? "" : long.reason, /2,500 letters/);
    const big = await makePicture({ prompt: "a cat", width: 5000 }, folder, { engine, run: fake.run });
    assert.match(big.ok ? "" : big.reason, /256 to 1536/);
    assert.equal(fake.calls.length, 0);
    assert.equal(existsSync(path.join(folder, "a cat.png")), false);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("stopped: the run is ended and nothing is kept", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "pictures-"));
  try {
    const stop = new AbortController();
    const run: RunPicture = async (_program, args, options) => {
      writeFileSync(valueAfter(args, "-o"), png(64, 64));
      stop.abort();
      return { code: null, output: "", timedOut: false, stopped: options.cancel?.aborted === true };
    };
    const made = await makePicture({ prompt: "a cat" }, folder, { engine, run, freeCard: async () => {}, cancel: stop.signal });
    assert.match(made.ok ? "" : made.reason, /Stopped before the picture was finished/);
    assert.deepEqual(readdirSync(folder), []);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
