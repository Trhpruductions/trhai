// Checks a published AETHQORIN release: assets present, the Setup file's sha512 matches latest.yml, the page says
// what the release note says, and whether the required-update line is there. usage: node release-check.mjs v0.1.11 [download folder]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
// The app's own reading of a page, not a second copy of the line: the copy kept here once said
// "AETHQORIN" where every copy in the field looks for "TRH AI" (packages/shared/src/releaseNotes.ts).
import { isRequiredReleaseText } from "@ascend/shared";

const [tag, folder = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "out", "release-" + tag)] = process.argv.slice(2);
const repo = "Trhpruductions/trhai";
const release = JSON.parse(execFileSync("gh", ["release", "view", tag, "--repo", repo, "--json", "name,tagName,isDraft,isPrerelease,body,assets,publishedAt"], { encoding: "utf8" }));
console.log(`${release.tagName}: draft=${release.isDraft} prerelease=${release.isPrerelease} published=${release.publishedAt}`);
console.log(`assets: ${release.assets.map((a) => `${a.name} (${a.size})`).join(", ")}`);
console.log(`required line on the page: ${isRequiredReleaseText(release.body)}`);
console.log(`page chars: ${release.body.length}`);

mkdirSync(folder, { recursive: true });
const version = tag.replace(/^v/, "").replace(/-rc\.\d+$/, "");
const setup = `TRH-AI-Setup-${version}.exe`;
for (const name of ["latest.yml", setup, "SHA256SUMS.txt"]) {
  execFileSync("gh", ["release", "download", tag, "--repo", repo, "--pattern", name, "--dir", folder, "--clobber"], { stdio: "ignore" });
}
const yml = readFileSync(path.join(folder, "latest.yml"), "utf8");
const bytes = readFileSync(path.join(folder, setup));
const sha512 = createHash("sha512").update(bytes).digest("base64");
const sha256 = createHash("sha256").update(bytes).digest("hex");
const ymlSha = /sha512:\s*(\S+)/.exec(yml)?.[1];
const ymlSize = /size:\s*(\d+)/.exec(yml)?.[1];
const sums = readFileSync(path.join(folder, "SHA256SUMS.txt"), "utf8");
console.log(`latest.yml version: ${/version:\s*(\S+)/.exec(yml)?.[1]}`);
console.log(`setup bytes ${bytes.length} (latest.yml says ${ymlSize}): ${String(bytes.length) === ymlSize ? "match" : "MISMATCH"}`);
console.log(`sha512 ${sha512 === ymlSha ? "matches latest.yml" : "MISMATCH"}`);
console.log(`sha256 ${sha256} ${sums.includes(sha256) ? "is in SHA256SUMS.txt" : "NOT in SHA256SUMS.txt"}`);
console.log(`saved under ${folder}`);
