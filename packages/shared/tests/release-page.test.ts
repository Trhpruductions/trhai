import test from "node:test";
import assert from "node:assert/strict";
import { compareVersions, isRequiredReleaseText, releaseNotes, releasePageText, releasePageToShow, renameEraRequiredLine, requiredUpdateLine, type ReleaseNote } from "../src/releaseNotes.js";

const note: ReleaseNote = {
  version: "2.3.4",
  date: "2026-01-02",
  title: "A title for people",
  notes: ["The first change.", "The second change."]
};

test("the release page is the version's own note, with the files named after it", () => {
  const text = releasePageText("2.3.4", {}, [note]);
  assert.ok(text);
  assert.equal(text.split("\n")[0], "A title for people");
  assert.match(text, /^- The first change\.$/m);
  assert.match(text, /^- The second change\.$/m);
  assert.match(text, /TRH-AI-Setup-2\.3\.4\.exe/);
  assert.match(text, /TRH-AI-Portable-2\.3\.4\.exe/);
  assert.match(text, /SHA256SUMS\.txt/);
  assert.doesNotMatch(text, /release candidate/i);
});

test("a required release's page carries the one fixed line, under the title, and an ordinary one does not", () => {
  const text = releasePageText("2.3.4", {}, [{ ...note, required: true }]);
  assert.ok(text);
  const lines = text.split("\n");
  assert.equal(lines[0], "A title for people");
  assert.equal(lines[1], "");
  assert.equal(lines[2], requiredUpdateLine);
  assert.equal(lines[3], renameEraRequiredLine);
  assert.equal(lines[4], "");
  assert.equal(isRequiredReleaseText(text), true);
  assert.equal(isRequiredReleaseText(releasePageText("2.3.4", {}, [note]) ?? ""), false);
  // A release candidate is a pre-release that no installed copy is offered, so it does not promise the download.
  const candidate = releasePageText("2.3.4", { candidate: true }, [{ ...note, required: true }]) ?? "";
  assert.equal(isRequiredReleaseText(candidate), false);
  assert.match(candidate, /release candidate/i);
});

test("the line is the one every copy in the field looks for, letter for letter", () => {
  // Versions 0.1.8 to 0.1.12 hold this sentence and compare a page's lines with it exactly. If it
  // changes by one letter, a required release reaches none of them as required: they offer it and
  // wait to be clicked. It happened once (the rename to AETHQORIN, 2026-12-02) and was caught on
  // GitHub before 0.1.13 was published. The product's name changing is not a reason to change it.
  assert.equal(requiredUpdateLine, "Required update: TRH AI downloads this one by itself and restarts to install it.");
  // What v0.1.12 does with a page, copied from its source: a required page must pass it.
  const asVersion0112Reads = (text: string) => text.split(/\r?\n/).some((line) => line.trim() === "Required update: TRH AI downloads this one by itself and restarts to install it.");
  const page = releasePageText("2.3.4", {}, [{ ...note, required: true }]) ?? "";
  assert.equal(asVersion0112Reads(page), true);
  // And every required note that is really in the app.
  for (const entry of releaseNotes.filter((candidate) => candidate.required)) {
    assert.equal(asVersion0112Reads(releasePageText(entry.version) ?? ""), true, `${entry.version}'s page is not required to a copy on 0.1.12`);
  }
});

test("the app shows a release page without the line that is there for copies to find", () => {
  const page = releasePageText("2.3.4", {}, [{ ...note, required: true }]) ?? "";
  const shown = releasePageToShow(page);
  assert.ok(!shown.includes(requiredUpdateLine));
  assert.ok(!shown.includes("TRH AI downloads"));
  // The title, then an empty line, then the notes: the line's own empty line went with it.
  assert.deepEqual(shown.split("\n").slice(0, 3), ["A title for people", "", page.split("\n")[5]]);
  assert.ok(!shown.includes(renameEraRequiredLine));
  // Whatever the line ends, and a page without the line is left as it is.
  assert.ok(!releasePageToShow(page.replace(/\n/g, "\r\n")).includes(requiredUpdateLine));
  const ordinary = releasePageText("2.3.4", {}, [note]) ?? "";
  assert.equal(releasePageToShow(ordinary), ordinary);
  // A bullet that quotes it is a note, not the line.
  assert.equal(releasePageToShow(`- ${requiredUpdateLine}`), `- ${requiredUpdateLine}`);
  assert.equal(releasePageToShow(""), "");
});

test("the line is found on a line of its own, whatever the line ends, and nowhere else", () => {
  assert.equal(isRequiredReleaseText(`Title\r\n\r\n${requiredUpdateLine}\r\n- A change`), true);
  assert.equal(isRequiredReleaseText(`  ${requiredUpdateLine}  `), true);
  assert.equal(isRequiredReleaseText(`- ${requiredUpdateLine}`), false, "a bullet that quotes it is not it");
  assert.equal(isRequiredReleaseText("This is a required update for everyone."), false);
  assert.equal(isRequiredReleaseText(requiredUpdateLine.toLowerCase()), false);
  assert.equal(isRequiredReleaseText(requiredUpdateLine.slice(0, -1)), false);
  assert.equal(isRequiredReleaseText(""), false);
});

test("a required page also reaches copies built during the rename, which look for the AETHQORIN wording", () => {
  // A copy built from master on 2026-12-02 (the owner's own install, versioned 0.1.12) compares a
  // page's lines with this sentence. 0.1.15's page did not carry it, so that copy offered 0.1.15 and
  // never took it by itself.
  assert.equal(renameEraRequiredLine, "Required update: AETHQORIN downloads this one by itself and restarts to install it.");
  const asRenameEraReads = (text: string) => text.split(/\r?\n/).some((line) => line.trim() === "Required update: AETHQORIN downloads this one by itself and restarts to install it.");
  const asVersion0112Reads = (text: string) => text.split(/\r?\n/).some((line) => line.trim() === "Required update: TRH AI downloads this one by itself and restarts to install it.");
  const page = releasePageText("2.3.4", {}, [{ ...note, required: true }]) ?? "";
  assert.equal(asRenameEraReads(page), true);
  assert.equal(asVersion0112Reads(page), true, "and still every published copy");
  // An ordinary page carries neither.
  assert.equal(asRenameEraReads(releasePageText("2.3.4", {}, [note]) ?? ""), false);
  // This copy reads either wording as required, and shows neither.
  assert.equal(isRequiredReleaseText(`Title\n\n${renameEraRequiredLine}\n\n- A change`), true);
  assert.equal(releasePageToShow(`Title\n\n${renameEraRequiredLine}\n\n- A change`), "Title\n\n- A change");
  assert.equal(isRequiredReleaseText(`- ${renameEraRequiredLine}`), false, "a bullet that quotes it is not it");
});

test("no note is required until its version is one that a copy can be forced to, or its page would promise what the copy will not do", () => {
  for (const entry of releaseNotes) {
    // 0.1.8 is the first version that reads the line; a copy on 0.1.7 or before ignores it.
    if (compareVersions(entry.version, "0.1.8") <= 0) assert.notEqual(entry.required, true, entry.version);
  }
});

test("a release candidate says so", () => {
  assert.match(releasePageText("2.3.4", { candidate: true }, [note]) ?? "", /release candidate/i);
});

test("a version without a note has no page, so the workflow will not publish it", () => {
  assert.equal(releasePageText("2.3.5", {}, [note]), null);
  assert.equal(releasePageText("2.3", {}, [note]), null);
});

// The installed app shows the page as plain text and keeps 4,000 characters.
test("every version's page reads as plain text and fits what the app shows", () => {
  for (const entry of releaseNotes) {
    const text = releasePageText(entry.version, { candidate: true });
    assert.ok(text, entry.version);
    assert.ok(text.length <= 4000, `${entry.version}: ${text.length} characters`);
    assert.doesNotMatch(text, /\*\*|`|#\d|https?:\/\//, entry.version);
  }
});

test("a release candidate sorts below its own final release, and above the release before it", () => {
  assert.ok(compareVersions("0.1.18-rc.1", "0.1.18") < 0, "an rc is earlier than its final");
  assert.ok(compareVersions("0.1.18", "0.1.18-rc.1") > 0);
  assert.ok(compareVersions("0.1.18-rc.1", "0.1.17") > 0, "an rc is later than the previous release");
  assert.ok(compareVersions("v0.1.18-rc.2", "0.1.18-rc.1") > 0, "rc.2 after rc.1");
  assert.ok(compareVersions("0.1.18-rc.10", "0.1.18-rc.9") > 0, "numbers, not text");
  assert.ok(compareVersions("0.1.18-rc.1", "0.1.18-beta.5") > 0, "words compare as words");
  assert.ok(compareVersions("0.1.18-rc", "0.1.18-rc.1") < 0, "fewer parts is earlier");
  assert.equal(compareVersions("0.1.18-rc.1", "v0.1.18-rc.1"), 0);
  assert.equal(compareVersions("1.0", "1.0.0"), 0, "plain versions compare as before");
});
