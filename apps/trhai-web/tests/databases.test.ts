import test from "node:test";
import assert from "node:assert/strict";
import { chatName, describeServer, emptyServerForm, formFor, serverBody, serverName, type DatabaseServerView } from "../src/lib/databases.js";
import { filterSections } from "../src/lib/settings.js";

// Settings > Databases: the servers the assistant may look at. The password goes to the service and
// never comes back, so the form never holds one it did not have typed into it.

const saved: DatabaseServerView = {
  name: "game-server", host: "localhost", port: 3306, user: "fivem", database: "qbcore", tls: false, savedAt: "2026-12-07T00:00:00Z", hasPassword: true
};

test("changing a saved server starts with an empty password, and an empty one is not sent", () => {
  const form = formFor(saved);
  assert.equal(form.password, "");
  assert.equal("password" in serverBody(form), false, "the saved password is kept");
  assert.equal(serverBody({ ...form, password: "typed" }).password, "typed");
  assert.deepEqual(serverBody({ ...emptyServerForm, host: " db.local ", user: " me " }), { host: "db.local", port: "3306", user: "me", database: "", tls: false });
});

test("a server is named in chat the way the assistant takes it, and found in a search of Settings", () => {
  assert.equal(chatName(saved), "game-server/qbcore");
  assert.equal(chatName({ ...saved, database: undefined }), "game-server");
  assert.equal(describeServer(saved), "fivem@localhost:3306, database qbcore");
  assert.equal(describeServer({ ...saved, database: undefined, tls: true }), "fivem@localhost:3306, encrypted");
  assert.equal(serverName(" Game-Server "), "game-server");
  assert.deepEqual(filterSections("mariadb").map((section) => section.id), ["databases"]);
});
