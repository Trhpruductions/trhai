import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  betterDrive, driveKindOf, drivesReadEveryMs, roomySsdBytes, driveLetterOf, fixedDrives, fixedDrivesNow, forgetDrivesForTests, parseDrives, placeNewRuntime, placeNewWorkspace, resetStorageMoveForTests, startStorageMove,
  storageFolderOn, storageMoveJob, storageStatus, type Drive, type MoveDeps
} from "../src/services/storagePlacement.js";
import { listWorkspace, readWorkspaceFile, resolveInWorkspace, writeWorkspaceFile } from "../src/services/workspace.js";

// Everything here happens in this run's own temp folder. The "other drive" is a folder there too:
// rootOf points a drive letter at it, so nothing is read from or written to the PC's real drives.

const GB = 1024 ** 3;
const home = driveLetterOf(tmpdir()) ?? "C";
const other = home === "Q" ? "R" : "Q";

function scene(homeFree = 2 * GB, otherFree = 900 * GB) {
  const root = mkdtempSync(path.join(tmpdir(), "placement-"));
  const runtime = path.join(root, "local", "TRHAI", "runtime");
  const otherRoot = path.join(root, `drive-${other.toLowerCase()}`);
  const homeRoot = path.join(root, `drive-${home.toLowerCase()}`);
  mkdirSync(otherRoot, { recursive: true });
  mkdirSync(homeRoot, { recursive: true });
  const drives: Drive[] = [
    { letter: home, freeBytes: homeFree, totalBytes: 1000 * GB },
    { letter: other, freeBytes: otherFree, totalBytes: 4000 * GB }
  ];
  const rootOf = (letter: string) => (letter === other ? otherRoot : homeRoot);
  return { root, runtime, otherRoot, homeRoot, drives, rootOf };
}

const windows = { platform: "win32", env: {} as NodeJS.ProcessEnv };

function installSome(runtime: string): void {
  mkdirSync(path.join(runtime, "models", "vision"), { recursive: true });
  mkdirSync(path.join(runtime, "engine", "b1"), { recursive: true });
  writeFileSync(path.join(runtime, "models", "small.gguf"), Buffer.alloc(2 * 1024 * 1024, 7));
  writeFileSync(path.join(runtime, "models", "vision", "seeing.gguf"), Buffer.alloc(3 * 1024 * 1024, 9));
  writeFileSync(path.join(runtime, "engine", "b1", "llama-server.exe"), "program");
  writeFileSync(path.join(runtime, "presets.ini"), "[small]\n");
}

async function finished(): Promise<NonNullable<ReturnType<typeof storageMoveJob>>> {
  for (let tries = 0; tries < 400; tries += 1) {
    const job = storageMoveJob();
    if (job && job.state !== "running") return job;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error("the move did not finish");
}

const stopped: MoveDeps["withEngineStopped"] = async (between) => { between(); };

test.beforeEach(() => resetStorageMoveForTests());

test("the drives come from PowerShell's JSON, one drive or several, and anything else is left out", () => {
  assert.deepEqual(parseDrives('{"DeviceID":"C:","FreeSpace":2000,"Size":9000}'), [{ letter: "C", freeBytes: 2000, totalBytes: 9000 }]);
  assert.deepEqual(
    parseDrives('[{"DeviceID":"c:","FreeSpace":1,"Size":2},{"DeviceID":"D:","FreeSpace":"5","Size":"8"},{"DeviceID":"\\\\\\\\server","FreeSpace":1,"Size":1},{"DeviceID":"E:","FreeSpace":null,"Size":0}]'),
    [{ letter: "C", freeBytes: 1, totalBytes: 2 }, { letter: "D", freeBytes: 5, totalBytes: 8 }]
  );
  assert.deepEqual(parseDrives("not json"), []);
  assert.deepEqual(parseDrives(""), []);
});

test("only fixed drives are asked for, on Windows only, and a named list stands in for them", () => {
  let asked: string[] = [];
  const run = (_command: string, args: string[]) => { asked = args; return { status: 0, stdout: '{"DeviceID":"D:","FreeSpace":10,"Size":20}' }; };
  assert.deepEqual(fixedDrives(run, "win32", {}), [{ letter: "D", freeBytes: 10, totalBytes: 20 }]);
  assert.match(asked.join(" "), /DriveType=3/);
  assert.match(asked.join(" "), /Get-PhysicalDisk/);
  assert.deepEqual(fixedDrives(run, "linux", {}), []);
  assert.deepEqual(fixedDrives(() => { throw new Error("not called"); }, "win32", { TRHAI_FIXED_DRIVES: "[]" }), []);
  assert.deepEqual(fixedDrives(run, "win32", { TRHAI_FIXED_DRIVES: '[{"DeviceID":"Z:","FreeSpace":3,"Size":4}]' }), [{ letter: "Z", freeBytes: 3, totalBytes: 4 }]);
});

test("each drive says whether it is a solid-state drive or a hard disk, when Windows says, and the status names the models' drive", () => {
  assert.equal(driveKindOf("SSD"), "ssd");
  assert.equal(driveKindOf(" hdd "), "hdd");
  assert.equal(driveKindOf("SCM"), "ssd");
  for (const unknown of ["Unspecified", "", null, undefined, 4]) assert.equal(driveKindOf(unknown), undefined);
  assert.deepEqual(
    parseDrives('[{"DeviceID":"C:","FreeSpace":1,"Size":2,"MediaType":"SSD"},{"DeviceID":"D:","FreeSpace":5,"Size":8,"MediaType":"HDD"},{"DeviceID":"E:","FreeSpace":3,"Size":4,"MediaType":"Unspecified"},{"DeviceID":"F:","FreeSpace":3,"Size":4,"MediaType":null}]'),
    [
      { letter: "C", freeBytes: 1, totalBytes: 2, kind: "ssd" },
      { letter: "D", freeBytes: 5, totalBytes: 8, kind: "hdd" },
      { letter: "E", freeBytes: 3, totalBytes: 4 },
      { letter: "F", freeBytes: 3, totalBytes: 4 }
    ]
  );
  // A solid-state drive without 100 GB free does not win over a roomier hard disk.
  const drives: Drive[] = [{ letter: "C", freeBytes: 2 * GB, totalBytes: 1000 * GB, kind: "ssd" }, { letter: "D", freeBytes: 1300 * GB, totalBytes: 4000 * GB, kind: "hdd" }];
  assert.equal(betterDrive("C", drives)?.letter, "D");
  const here = mkdtempSync(path.join(tmpdir(), "trhai-kind-"));
  try {
    const letter = driveLetterOf(here);
    if (letter) {
      assert.equal(storageStatus(here, [{ letter, freeBytes: 1, totalBytes: 2, kind: "hdd" }], {}).driveKind, "hdd");
      assert.equal(storageStatus(here, [{ letter, freeBytes: 1, totalBytes: 2 }], {}).driveKind, null);
    }
    assert.equal(storageStatus(here, [], {}).driveKind, null);
  } finally {
    rmSync(here, { recursive: true, force: true });
  }
});

test("the roomiest drive is better only by 10 GB or more", () => {
  const drives = (c: number, d: number): Drive[] => [{ letter: "C", freeBytes: c * GB, totalBytes: 1000 * GB }, { letter: "D", freeBytes: d * GB, totalBytes: 4000 * GB }];
  assert.equal(betterDrive("C", drives(2, 1317))?.letter, "D");
  assert.equal(betterDrive("C", drives(50, 55)), null);
  assert.equal(betterDrive("D", drives(2, 1317)), null);
  assert.equal(betterDrive("C", drives(900, 100)), null);
  assert.equal(betterDrive(null, drives(2, 1317))?.letter, "D");
  assert.equal(betterDrive("C", []), null);
});

test("a solid-state drive with 100 GB free is preferred over a roomier hard disk; without one, the roomiest drive", () => {
  // The owner chose "Prefer SSD if roomy": a model loads far faster from a solid-state drive.
  const pc = (c: number, cKind: Drive["kind"], d: number, dKind: Drive["kind"]): Drive[] => [
    { letter: "C", freeBytes: c * GB, totalBytes: 1000 * GB, kind: cKind },
    { letter: "D", freeBytes: d * GB, totalBytes: 4000 * GB, kind: dKind }
  ];
  assert.equal(roomySsdBytes, 100 * GB);
  // This PC: C: a solid-state drive with 37 GB free, D: a hard disk with 1,300. Not roomy: D: as before.
  assert.equal(betterDrive("C", pc(37, "ssd", 1300, "hdd"))?.letter, "D");
  assert.equal(betterDrive("D", pc(37, "ssd", 1300, "hdd")), null);
  // C: with room: a new copy goes there, and a copy on the hard disk is offered a move to it.
  assert.equal(betterDrive("C", pc(150, "ssd", 1300, "hdd")), null);
  assert.equal(betterDrive("D", pc(150, "ssd", 1300, "hdd"))?.letter, "C");
  assert.equal(betterDrive(null, pc(100, "ssd", 1300, "hdd"))?.letter, "C");
  assert.equal(betterDrive("D", pc(99, "ssd", 1300, "hdd")), null);
  // On a roomy solid-state drive, nothing is offered: not even a roomier solid-state one.
  assert.equal(betterDrive("C", pc(150, "ssd", 1300, "ssd")), null);
  // Two roomy solid-state drives, from a hard disk: the roomier of them.
  const three: Drive[] = [...pc(150, "ssd", 400, "ssd"), { letter: "E", freeBytes: 3000 * GB, totalBytes: 4000 * GB, kind: "hdd" }];
  assert.equal(betterDrive("E", three)?.letter, "D");
  // A drive whose kind is not known is never taken for a solid-state one.
  assert.equal(betterDrive("D", pc(150, undefined, 1300, "hdd")), null);
  assert.equal(betterDrive("C", pc(150, undefined, 1300, "hdd"))?.letter, "D");
});

test("a new copy's runtime is put on the roomiest drive, and the usual path leads there", () => {
  const { runtime, otherRoot, drives, rootOf } = scene();
  // What a new copy may have written before its first download goes along.
  mkdirSync(runtime, { recursive: true });
  writeFileSync(path.join(runtime, "required-setup.json"), "{}");

  const placed = placeNewRuntime(runtime, { ...windows, drives, rootOf });

  assert.equal(placed, path.join(otherRoot, "TRHAI-Storage", "runtime"));
  assert.equal(lstatSync(runtime).isSymbolicLink(), true);
  assert.equal(realpathSync.native(runtime), realpathSync.native(placed!));
  assert.equal(readFileSync(path.join(runtime, "required-setup.json"), "utf8"), "{}");
  // A download lands on the other drive through the usual path.
  writeFileSync(path.join(runtime, "downloaded.gguf"), "model");
  assert.equal(readFileSync(path.join(placed!, "downloaded.gguf"), "utf8"), "model");
});

test("a runtime is left where it is: with models in it, named on purpose, placed already, on the roomiest drive, or not on Windows", () => {
  const withModels = scene();
  installSome(withModels.runtime);
  assert.equal(placeNewRuntime(withModels.runtime, { ...windows, drives: withModels.drives, rootOf: withModels.rootOf }), null);
  assert.equal(lstatSync(withModels.runtime).isSymbolicLink(), false);

  const named = scene();
  assert.equal(placeNewRuntime(named.runtime, { platform: "win32", env: { TRHAI_RUNTIME_DIR: named.runtime }, drives: named.drives, rootOf: named.rootOf }), null);

  const twice = scene();
  assert.notEqual(placeNewRuntime(twice.runtime, { ...windows, drives: twice.drives, rootOf: twice.rootOf }), null);
  assert.equal(placeNewRuntime(twice.runtime, { ...windows, drives: twice.drives, rootOf: twice.rootOf }), null);

  const roomy = scene(900 * GB, 905 * GB);
  assert.equal(placeNewRuntime(roomy.runtime, { ...windows, drives: roomy.drives, rootOf: roomy.rootOf }), null);
  assert.equal(existsSync(roomy.runtime), false);

  const linux = scene();
  assert.equal(placeNewRuntime(linux.runtime, { platform: "linux", env: {}, drives: linux.drives, rootOf: linux.rootOf }), null);
});

test("a storage folder that already holds something is never used: the next name is", () => {
  const { otherRoot } = scene();
  const first = storageFolderOn(other, otherRoot);
  mkdirSync(first, { recursive: true });
  assert.equal(storageFolderOn(other, otherRoot), first);
  writeFileSync(path.join(first, "someone-elses.txt"), "x");
  assert.equal(storageFolderOn(other, otherRoot), path.join(otherRoot, "TRHAI-Storage-2", "runtime"));
});

test("a new copy's workspace is put on the roomiest drive, beside the models' folder, and the usual path leads there", () => {
  const { root, otherRoot, drives, rootOf } = scene();
  const workspace = path.join(root, "home", "Vexora", "workspace");
  // The models went first and took TRHAI-Storage\runtime; the workspace has a name of its own there.
  mkdirSync(path.join(otherRoot, "TRHAI-Storage", "runtime"), { recursive: true });
  writeFileSync(path.join(otherRoot, "TRHAI-Storage", "runtime", "model.gguf"), "model");

  const placed = placeNewWorkspace(workspace, { ...windows, drives, rootOf });

  assert.equal(placed, path.join(otherRoot, "TRHAI-Storage", "workspace"));
  assert.equal(lstatSync(workspace).isSymbolicLink(), true);
  assert.equal(realpathSync.native(workspace), realpathSync.native(placed!));
  assert.deepEqual(readdirSync(workspace), []);
  writeFileSync(path.join(workspace, "song.mp4"), "video");
  assert.equal(readFileSync(path.join(placed!, "song.mp4"), "utf8"), "video");
});

test("a workspace is left where it is: one that exists (it holds someone's files), named on purpose, on the roomiest drive, or not on Windows", () => {
  const existing = scene();
  const kept = path.join(existing.root, "home", "Vexora", "workspace");
  mkdirSync(kept, { recursive: true });
  writeFileSync(path.join(kept, "notes.txt"), "mine");
  assert.equal(placeNewWorkspace(kept, { ...windows, drives: existing.drives, rootOf: existing.rootOf }), null);
  assert.equal(lstatSync(kept).isSymbolicLink(), false);
  // Empty is not the same as new: an empty folder someone made is theirs too.
  const empty = scene();
  const emptyFolder = path.join(empty.root, "home", "Vexora", "workspace");
  mkdirSync(emptyFolder, { recursive: true });
  assert.equal(placeNewWorkspace(emptyFolder, { ...windows, drives: empty.drives, rootOf: empty.rootOf }), null);

  const named = scene();
  const namedFolder = path.join(named.root, "ws");
  assert.equal(placeNewWorkspace(namedFolder, { platform: "win32", env: { ASCEND_WORKSPACE: namedFolder }, drives: named.drives, rootOf: named.rootOf }), null);
  assert.equal(existsSync(namedFolder), false);

  const twice = scene();
  const twiceFolder = path.join(twice.root, "home", "Vexora", "workspace");
  assert.notEqual(placeNewWorkspace(twiceFolder, { ...windows, drives: twice.drives, rootOf: twice.rootOf }), null);
  assert.equal(placeNewWorkspace(twiceFolder, { ...windows, drives: twice.drives, rootOf: twice.rootOf }), null);

  const roomy = scene(900 * GB, 905 * GB);
  const roomyFolder = path.join(roomy.root, "home", "Vexora", "workspace");
  assert.equal(placeNewWorkspace(roomyFolder, { ...windows, drives: roomy.drives, rootOf: roomy.rootOf }), null);
  assert.equal(existsSync(roomyFolder), false);

  const linux = scene();
  assert.equal(placeNewWorkspace(path.join(linux.root, "w"), { platform: "linux", env: {}, drives: linux.drives, rootOf: linux.rootOf }), null);
});

test("the workspace's own reading, writing and listing work through the junction, and still keep a path from leaving it", () => {
  const { root, drives, rootOf } = scene();
  const workspace = path.join(root, "home", "Vexora", "workspace");
  const placed = placeNewWorkspace(workspace, { ...windows, drives, rootOf })!;
  const before = process.env.ASCEND_WORKSPACE;
  process.env.ASCEND_WORKSPACE = workspace;
  try {
    assert.equal(writeWorkspaceFile("site/index.html", "<h1>hi</h1>").ok, true);
    assert.equal(readFileSync(path.join(placed, "site", "index.html"), "utf8"), "<h1>hi</h1>");
    const read = readWorkspaceFile("site/index.html");
    assert.equal(read.ok && read.content, "<h1>hi</h1>");
    assert.deepEqual(listWorkspace("site")?.map((entry) => entry.path), ["site/index.html"]);
    assert.equal(resolveInWorkspace("../outside.txt"), null);
    assert.equal(resolveInWorkspace(path.join(root, "outside.txt")), null);
  } finally {
    if (before === undefined) delete process.env.ASCEND_WORKSPACE;
    else process.env.ASCEND_WORKSPACE = before;
  }
});

test("moving a copy's models: a whole copy, checked, switched over with the engine stopped, the old one removed", async () => {
  const { runtime, otherRoot, homeRoot, drives, rootOf } = scene();
  installSome(runtime);
  let engineStops = 0;
  const started = startStorageMove(runtime, `${other}:`, {
    ...windows, drives, rootOf, engineIsOthers: () => false,
    withEngineStopped: async (between) => { engineStops += 1; between(); }
  });
  assert.equal(started.ok, true);
  const job = await finished();

  assert.equal(job.state, "done", job.error ?? "");
  assert.equal(engineStops, 1);
  assert.equal(job.doneBytes, job.totalBytes);
  const target = path.join(otherRoot, "TRHAI-Storage", "runtime");
  assert.equal(lstatSync(runtime).isSymbolicLink(), true);
  assert.equal(realpathSync.native(runtime), realpathSync.native(target));
  assert.equal(readFileSync(path.join(runtime, "models", "vision", "seeing.gguf")).length, 3 * 1024 * 1024);
  assert.equal(readFileSync(path.join(runtime, "engine", "b1", "llama-server.exe"), "utf8"), "program");
  assert.equal(existsSync(`${runtime}.moving-out`), false, "the old copy is still there");

  // And on again, to a third drive: the old link is replaced, and the old target (a real folder) is
  // what is removed. (Every stand-in drive here is a folder on the run's own drive, so a move "back"
  // would be refused as a move onto the drive the files are on.)
  resetStorageMoveForTests();
  const third = home === "R" || other === "R" ? "S" : "R";
  const back = startStorageMove(runtime, third, {
    ...windows, drives: [...drives, { letter: third, freeBytes: 900 * GB, totalBytes: 1000 * GB }],
    rootOf: (letter) => (letter === third ? homeRoot : rootOf(letter)), engineIsOthers: () => false, withEngineStopped: stopped
  });
  assert.equal(back.ok, true, (back as { error?: string }).error);
  assert.equal((await finished()).state, "done");
  const homeTarget = path.join(homeRoot, "TRHAI-Storage", "runtime");
  assert.equal(realpathSync.native(runtime), realpathSync.native(homeTarget));
  assert.equal(readFileSync(path.join(runtime, "presets.ini"), "utf8"), "[small]\n");
  assert.equal(existsSync(target), false, "the copy moved away from is still there");
});

test("a move that cannot finish leaves the models where they were, and takes away its half-made copy", async () => {
  const { runtime, otherRoot, drives, rootOf } = scene();
  installSome(runtime);
  const started = startStorageMove(runtime, other, {
    ...windows, drives, rootOf, engineIsOthers: () => false,
    withEngineStopped: async () => { throw new Error("the engine would not stop"); }
  });
  assert.equal(started.ok, true);
  const job = await finished();
  assert.equal(job.state, "failed");
  assert.match(job.error ?? "", /stay where they are/);
  assert.equal(lstatSync(runtime).isSymbolicLink(), false);
  assert.equal(readFileSync(path.join(runtime, "models", "small.gguf")).length, 2 * 1024 * 1024);
  assert.equal(existsSync(path.join(otherRoot, "TRHAI-Storage", "runtime")), false);
});

test("a move is refused, with the reason, when it should not start", () => {
  const { runtime, drives, rootOf } = scene();
  const base: MoveDeps = { ...windows, drives, rootOf, engineIsOthers: () => false, withEngineStopped: stopped };

  assert.match((startStorageMove(runtime, other, base) as { error: string }).error, /Nothing is installed yet/);
  installSome(runtime);
  assert.match((startStorageMove(runtime, other, { ...base, engineIsOthers: () => true }) as { error: string }).error, /Another copy of AETHQORIN/);
  assert.match((startStorageMove(runtime, other, { ...base, busy: () => "A download is running." }) as { error: string }).error, /download is running/);
  assert.match((startStorageMove(runtime, other, { ...base, env: { TRHAI_RUNTIME_DIR: runtime } }) as { error: string }).error, /TRHAI_RUNTIME_DIR/);
  assert.match((startStorageMove(runtime, "W:", base) as { error: string }).error, /not one of this PC's own drives/);
  assert.match((startStorageMove(runtime, home, base) as { error: string }).error, /already/);
  const full: Drive[] = [drives[0], { letter: other, freeBytes: 1024, totalBytes: 2048 }];
  assert.match((startStorageMove(runtime, other, { ...base, drives: full }) as { error: string }).error, /moving needs about/);
  assert.equal(lstatSync(runtime).isSymbolicLink(), false);
  assert.equal(readdirSync(path.join(runtime, "models")).length, 2);
});

test("the set-up screen is told where the models really are, how much they take, and a roomier drive", () => {
  const { runtime, otherRoot, drives, rootOf } = scene();
  installSome(runtime);
  const before = storageStatus(runtime, drives, {});
  assert.equal(before.drive, home);
  assert.equal(before.sizeBytes, 5 * 1024 * 1024 + "program".length + "[small]\n".length);
  assert.equal(before.better?.letter, other);

  const placed = scene();
  placeNewRuntime(placed.runtime, { ...windows, drives: placed.drives, rootOf: placed.rootOf });
  const after = storageStatus(placed.runtime, [placed.drives[0], { letter: other, freeBytes: 1, totalBytes: 2 }]);
  assert.equal(after.path, placed.runtime);
  assert.equal(realpathSync.native(after.storedAt), realpathSync.native(path.join(placed.otherRoot, "TRHAI-Storage", "runtime")));
  void otherRoot;
  void rootOf;
});

test("a move is offered only where one could start: not into a named folder, and not with nothing installed", () => {
  // Found showing the app live: a copy whose folder TRHAI_RUNTIME_DIR names was offered "Move to
  // drive D:", which the move then refuses.
  const named = scene();
  installSome(named.runtime);
  assert.equal(storageStatus(named.runtime, named.drives, { TRHAI_RUNTIME_DIR: named.runtime }).better, null);
  assert.equal(storageStatus(named.runtime, named.drives, {}).better?.letter, other);

  const empty = scene();
  mkdirSync(empty.runtime, { recursive: true });
  assert.equal(storageStatus(empty.runtime, empty.drives, {}).better, null);
  assert.equal(storageStatus(path.join(empty.root, "not-made"), empty.drives, {}).better, null);
});

test("the drives are read once at start; after that a stale answer comes at once and a fresh one is read in the background", async () => {
  // The 0.1.14 release check (2026-12-08) found the API held by commands run while it answered;
  // PowerShell, read here once a minute while set-up runs, can take up to 20 s on a busy PC.
  const saved = process.env.TRHAI_FIXED_DRIVES;
  process.env.TRHAI_FIXED_DRIVES = '[{"DeviceID":"C:","FreeSpace":10,"Size":20}]';
  forgetDrivesForTests();
  try {
    let asked = 0;
    let answer: (drives: Drive[] | null) => void = () => {};
    const later = () => { asked += 1; return new Promise<Drive[] | null>((resolve) => { answer = resolve; }); };
    const start = 1_000_000;
    // The first read, at start, is waited for.
    assert.deepEqual(fixedDrivesNow(start, later).map((d) => d.letter), ["C"]);
    assert.equal(asked, 0, "the first read is the one at start, not a background one");
    // Within the minute: what was read, and nothing started.
    assert.deepEqual(fixedDrivesNow(start + 1000, later).map((d) => d.letter), ["C"]);
    assert.equal(asked, 0);
    // Past the minute: the old answer at once, and one read in the background, however often it is asked.
    const stale = start + drivesReadEveryMs + 1;
    assert.deepEqual(fixedDrivesNow(stale, later).map((d) => d.letter), ["C"]);
    assert.deepEqual(fixedDrivesNow(stale + 1, later).map((d) => d.letter), ["C"]);
    assert.equal(asked, 1, "one background read at a time");
    answer([{ letter: "D", freeBytes: 5, totalBytes: 9 }]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(fixedDrivesNow(stale + 2, later).map((d) => d.letter), ["D"], "the fresh answer once it is in");
    // A read that fails keeps what was read before, and is not tried again at the next ask.
    const failing = () => { asked += 1; return Promise.resolve(null); };
    const later2 = stale + drivesReadEveryMs + 10;
    fixedDrivesNow(later2, failing);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(fixedDrivesNow(later2 + 1, failing).map((d) => d.letter), ["D"], "a failed read leaves the drives as they were");
    assert.equal(asked, 2);
  } finally {
    if (saved === undefined) delete process.env.TRHAI_FIXED_DRIVES; else process.env.TRHAI_FIXED_DRIVES = saved;
    forgetDrivesForTests();
  }
});
