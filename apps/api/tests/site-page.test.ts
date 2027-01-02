import test from "node:test";
import assert from "node:assert/strict";
import { fitsOnOnePage, namedControls, missingFromPage, pageFrom, pagePrompt, siteFiles } from "../src/services/sitePage.js";
import { findAppFault, withOwnCheck } from "../src/services/appAuthor.js";

const request = "a website for a coffee shop with a menu of drinks with prices, opening hours, and a contact form that shows a thank-you message";
const form = "<form></form><script>show('Thank you')</script>";

test("what the request names is looked for on the page", () => {
  assert.deepEqual(missingFromPage(request, `<h2>Menu</h2><p>Latte $4.00</p>${form}`), ["opening hours"]);
  assert.deepEqual(missingFromPage(request, `<h2>Menu</h2><p>Latte $4.00</p><p>Mon-Fri 7am to 5pm</p>${form}`), []);
  // A word only in a style, a comment or a script is not on the page.
  assert.deepEqual(missingFromPage("a site with opening hours", "<!-- hours --><style>.hours{}</style><script>var hours</script>"), ["opening hours"]);
  assert.deepEqual(missingFromPage("a portfolio website", "<h1>Me</h1>"), [], "nothing is demanded that was not asked for");
});

test("the page is taken out of the reply, and a cut-off one is not a page", () => {
  assert.equal(pageFrom("Here it is:\n```html\n<!DOCTYPE html>\n<html><body>x</body></html>\n```"), "<!DOCTYPE html>\n<html><body>x</body></html>");
  assert.equal(pageFrom("<!DOCTYPE html>\n<html><body>x"), null);
  assert.match(pagePrompt(request, ["opening hours"]), /left these out: opening hours/);
});

test("the server that goes with the page is the app's own and passes its checks", () => {
  const files = withOwnCheck(siteFiles("Trial Coffee", "<html><body>hi</body></html>"));
  assert.deepEqual(files.map((file) => file.path).sort(), ["README.md", "package.json", "public/index.html", "server.js", "smoke.js"]);
  assert.equal(findAppFault(files), null);
});

test("buttons the request lists by name are picked out", () => {
  assert.deepEqual(namedControls("a stopwatch with start, stop, reset and lap times"), ["start", "stop", "reset", "lap"]);
  assert.deepEqual(namedControls("start by making me a converter"), []);
  assert.match(pagePrompt("a stopwatch with start, stop and lap"), /its own button.*start, stop, lap\./);
});

test("a tool that lives on its page needs no server from the model", () => {
  for (const asked of ["make me a stopwatch app with lap times", "make a unit converter", "build a snake game"]) {
    assert.equal(fitsOnOnePage(asked), true, asked);
  }
  for (const asked of ["a discord bot that runs a quiz", "a multiplayer game", "a timer with user accounts", "a chat app", "a python countdown script"]) {
    assert.equal(fitsOnOnePage(asked), false, asked);
  }
});
