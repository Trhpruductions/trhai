import test from "node:test";
import assert from "node:assert/strict";
import { accountRole } from "../src/lib/access.js";

test("the account button shows the role the service gave, and no role it did not", () => {
  assert.equal(accountRole(false, null), "Owner");
  assert.equal(accountRole(true, null), "Signed in");
  assert.equal(accountRole(true, { signedIn: false, role: "owner" }), "Signed in");
  assert.deepEqual((["owner", "admin", "user"] as const).map((role) => accountRole(true, { signedIn: true, role })), ["Owner", "Administrator", "Member"]);
});
