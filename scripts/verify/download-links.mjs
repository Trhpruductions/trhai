// Every file a copy downloads - the engine, the models, the optional parts - and their licence
// pages: does each still answer, with the size it is pinned at? Nothing is downloaded (HEAD
// requests). Exits 1 when any does not, naming it.
//
//   npm run verify:links
//
// Runs in the release workflow before anything is published, and once a week
// (.github/workflows/links.yml), so a maker moving a file is found before a new copy's set-up is.
// The list comes from the app's own catalogues (apps/api/src/services/downloadLinks.ts).
import { checkLinks, downloadLinks } from "../../apps/api/src/services/downloadLinks.ts";

const links = downloadLinks();
const files = links.filter((link) => link.sizeBytes !== null).length;
console.log(`checking ${links.length} links (${files} downloads, ${links.length - files} pages)`);
const results = await checkLinks(links);
const bad = results.filter((result) => !result.ok);
for (const result of results) console.log(`${result.ok ? "ok  " : "FAIL"} ${result.status} ${result.url}${result.detail ? ` - ${result.detail}` : ""}`);
console.log(bad.length === 0 ? `all ${results.length} links answer` : `${bad.length} of ${results.length} links do not answer as pinned`);
process.exit(bad.length === 0 ? 0 : 1);
