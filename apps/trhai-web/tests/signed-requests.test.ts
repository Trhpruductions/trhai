import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { mediaPass, withMediaPass } from "../src/lib/mediaPass.js";

// Every request to the service carries the signed-in account.
//
// On a copy that answers only a signed-in account, a request without the account's token is
// refused. The voice did that: the microphone's and the speaker's own requests were plain fetch()
// calls, so on the owner's copy speaking a request and hearing a reply were refused every time while
// everything else worked. This reads the source for every call to the service and checks that each
// one sends requestHeaders() - which carries the token - so the next one written cannot do the same.

const sourceRoot = path.resolve(import.meta.dirname, "..", "src");

function sources(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) found.push(...sources(full));
    else if (/\.(ts|tsx)$/.test(entry)) found.push(full);
  }
  return found;
}

/** Each fetch() or apiFetch() to the service, with the call's own text (to its closing parenthesis). */
function serviceCalls(): Array<{ where: string; call: string }> {
  const calls: Array<{ where: string; call: string }> = [];
  for (const file of sources(sourceRoot)) {
    const text = readFileSync(file, "utf8");
    const pattern = /\b(?:fetch|apiFetch)\(\s*`\$\{apiBaseUrl\}/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      // The call runs to the parenthesis that closes it.
      let depth = 0;
      let end = match.index;
      for (let at = text.indexOf("(", match.index); at < text.length; at += 1) {
        if (text[at] === "(") depth += 1;
        if (text[at] === ")") { depth -= 1; if (depth === 0) { end = at; break; } }
      }
      const line = text.slice(0, match.index).split("\n").length;
      calls.push({ where: `${path.relative(sourceRoot, file)}:${line}`, call: text.slice(match.index, end + 1) });
    }
  }
  return calls;
}

test("the calls to the service are actually being found", () => {
  // A check that silently finds nothing reports success forever.
  assert.ok(serviceCalls().length >= 15, `only ${serviceCalls().length} calls found`);
});

test("every call to the service sends the signed-in account's headers", () => {
  const unsigned = serviceCalls().filter(({ call }) => !/requestHeaders\(|currentAuthHeaders\(|authHeaderFor\(|Authorization/.test(call));
  // The sign-in itself has no account to send yet.
  const allowed = unsigned.filter(({ where }) => !/^lib[\\/]auth\.ts:/.test(where));
  assert.deepEqual(allowed.map(({ where }) => where), []);
});

test("a picture's address carries the media pass when there is one, and is left as it is when not", () => {
  const raw = "http://127.0.0.1:4000/v1/files/raw?path=a%20b.png";
  assert.equal(withMediaPass(raw, null), raw);
  assert.equal(withMediaPass(raw, "p.q"), `${raw}&ticket=p.q`);
  assert.equal(withMediaPass("http://x/v1/files/raw", "a+b/c"), "http://x/v1/files/raw?ticket=a%2Bb%2Fc");
});

test("no pass is asked for without a sign-in", async () => {
  let asked = 0;
  const pass = await mediaPass(async () => { asked += 1; return new Response("{}"); });
  assert.equal(pass, null);
  assert.equal(asked, 0);
});
