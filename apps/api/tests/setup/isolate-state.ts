import { legalFacts } from "@ascend/shared";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { atProcessEnd } from "../../src/services/atProcessEnd.js";

// One folder for everything this process's tests put in the temp folder, removed when the
// process ends.
//
// The tests make a throwaway folder wherever they need one, some three hundred places, and
// almost none of them takes it away again. Each is small; a full run left about seven
// hundred, and after ten weeks of runs the temp folder of the PC this is built on held 145,000
// of them. Nothing says the temp folder is ever emptied.
//
// Rather than three hundred clean-ups, and one more for every test written later: the temp
// folder itself is made this run's own (os.tmpdir() reads these variables each time it is
// asked), and that one folder is removed at the end. Programs the tests start get the same
// folder. Each test file is a process of its own and has its own.
//
// The removal comes after everything else that runs as the process ends (atProcessEnd): the
// activity record is saved then, and saved after the removal it put the folder back.
//
// Only the folder made here is ever removed, by the path this process was given for it: not
// whatever the variables say by then, which a test may have changed.
const runTemp = mkdtempSync(path.join(tmpdir(), "trhai-t-"));
process.env.TEMP = runTemp;
process.env.TMP = runTemp;
process.env.TMPDIR = runTemp;
atProcessEnd(() => {
  try {
    rmSync(runTemp, { recursive: true, force: true, maxRetries: 2 });
  } catch {
    // Something in it is still in use. It stays, as all of them did before.
  }
});

// Keep the test run out of the real machine's state.
//
// Loaded before any test file, via --import in the test script, because the
// thing it protects is read when a module loads and per-file guards therefore
// run too late: ESM hoists imports, so a test file setting an environment
// variable at the top of its body has already imported the module that read it.
//
// Two failures made this necessary, in opposite directions and both real:
//
//   - Tests that disarm deleted the developer's actual grant file, so running
//     the suite silently revoked machine access from the app they were using.
//     Their assistant stopped being able to reach their files mid-task, for a
//     reason nothing on screen could explain.
//
//   - Then, with a grant in place, tests asserting "a path outside the
//     workspace is refused" found access granted and failed. A suite whose
//     result depends on whether somebody used the app that afternoon is not
//     testing the code.
//
// A throwaway file per run settles both. It is empty, so nothing has been
// decided and access starts at the product's default - on, unless
// TRHAI_MACHINE_ACCESS=off (commandRunner.ts). It is not forced off here: tests
// check that default itself, and a test that needs access off switches it off.
process.env.TRHAI_ARM_FILE = path.join(
  mkdtempSync(path.join(tmpdir(), "trhai-test-arm-")),
  "command-arm.json"
);

// And the same for the workspace, where the person's own projects are. A test run is given a
// throwaway one (workspaceRoot) unless ASCEND_WORKSPACE names another - and on a PC that runs
// the app it is set, to the real one: a test wrote a file into the owner's game folder.
// Dropped here, as CI has none; a test that needs a particular folder names it itself.
delete process.env.ASCEND_WORKSPACE;

// The same for the machine's app data, where installed apps and devices leave
// their traces - Phone Link's linked phone, for one. The CI runner has none of
// it and a developer's PC has plenty, so a test whose stand-in missed a code
// path passed here, on the real phone, and failed only in CI (#58). An empty
// folder makes every run see what CI sees; a test that needs a device says so
// with a stand-in. (The data-key store already keeps to a temp file in tests.)
process.env.LOCALAPPDATA = mkdtempSync(path.join(tmpdir(), "trhai-test-localappdata-"));

// And the same for the model engine. With nothing set, a model request goes to
// AETHQORIN's own engine on this PC, which is running whenever the app is: a test
// without a stand-in would be answered by the real model, and would load it
// onto the graphics card of the PC the suite runs on. A port nothing listens
// on makes "no model" the answer wherever a test has not supplied one - what
// CI sees. Tests that restore this variable after their stand-in put this
// value back, not the real engine's address.
process.env.TRHAI_ENGINE_URL = "http://127.0.0.1:9";

// And the same for the browser. "Open spotify.com" opens a window on whatever PC runs the suite,
// and a test that forgot to hand over a stand-in would do it for real. With this set the real
// launcher refuses, says so, and opens nothing; the launcher's own tests give it a stand-in
// process and an environment of their own.
process.env.TRHAI_OPEN_BROWSER = "off";

// And the same for the drives. The first download puts the models on the PC's roomiest drive,
// and Settings can move them there (storagePlacement.ts). With no drives named, a test run never
// reads this PC's drives or moves anything; the placement tests name drives of their own.
process.env.TRHAI_FIXED_DRIVES = "[]";

// What draws on the graphics card is watched by a small helper that puts it below normal there
// (gpuPriority.ts). The stand-in programs the tests start would each get one; the GPU priority
// tests give it an environment of their own.
process.env.TRHAI_GPU_PRIORITY = "normal";

// A finished change opens its page in a browser nobody sees (pageOpen.ts). The tests of that turn it
// on; the others do not start a browser for every small change they make.
process.env.TRHAI_PAGE_BROWSER = "off";

// The product's minimum age is 18 (legalFacts). The tests register accounts without an age
// confirmation, and the age path has its own tests which set 18 and put null back, so the
// tests start from no minimum age.
legalFacts.minimumAge = null;
