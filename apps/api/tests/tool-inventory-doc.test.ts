// The shared documents say how many tools there are and list each one with its level. On 2026-12-06
// they said 54 while the code had 63, and make_picture had no row: nine tools had been added and nobody
// had gone back. A count in a document is only true while something checks it.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { toolDefinitions } = await import("../src/services/agentTools.js");
const { toolPermissions } = await import("../src/services/toolPermissions.js");

const root = (name: string) => readFileSync(fileURLToPath(new URL(`../../../${name}`, import.meta.url)), "utf8");

const names: string[] = toolDefinitions.map((definition: { function: { name: string } }) => definition.function.name);

/** The rows of the inventory's table: tool name and the level written beside it. */
function inventoryRows(): Array<{ tool: string; level: number }> {
  const rows: Array<{ tool: string; level: number }> = [];
  for (const line of root("TOOL_INVENTORY.md").split(/\r?\n/)) {
    const cells = line.split("|").map((cell) => cell.trim());
    if (cells.length < 10 || !/^\d+[a-z]?$/.test(cells[1] ?? "")) continue;
    rows.push({ tool: cells[2] ?? "", level: Number(cells[3]) });
  }
  return rows;
}

test("TOOL_INVENTORY.md has one row for every tool, and none for a tool that is gone", () => {
  const listed = inventoryRows().map((row) => row.tool);
  assert.deepEqual(names.filter((name) => !listed.includes(name)), [], "tools with no row in TOOL_INVENTORY.md");
  assert.deepEqual(listed.filter((tool) => !names.includes(tool)), [], "rows for tools that do not exist");
  assert.equal(new Set(listed).size, listed.length, "a tool is listed twice");
});

test("each row's level is the level the code gives the tool", () => {
  const levels = toolPermissions as Record<string, number>;
  const wrong = inventoryRows().filter((row) => levels[row.tool] !== row.level).map((row) => `${row.tool}: written ${row.level}, is ${levels[row.tool]}`);
  assert.deepEqual(wrong, []);
});

test("the inventory's totals are the real ones", () => {
  const text = root("TOOL_INVENTORY.md");
  assert.equal(Number(/\*\*(\d+) tools\*\*/.exec(text)?.[1]), names.length, "the headline count");
  const levels = Object.values(toolPermissions as Record<string, number>);
  const written = /\*\*1 safe\*\* \((\d+)\)[\s\S]*?\*\*2 development\*\* \((\d+)\)[\s\S]*?\*\*3 destructive\*\* \((\d+)\)[\s\S]*?\*\*4 external\*\* \((\d+)\)/.exec(text);
  assert.ok(written, "the line that counts each level");
  assert.deepEqual(written.slice(1, 5).map(Number), [1, 2, 3, 4].map((level) => levels.filter((value) => value === level).length));
});

test("the other shared documents give the same number of tools", () => {
  for (const name of ["ARCHITECTURE.md", "PROJECT_STATUS.md", "ROADMAP.md", "KNOWN_ISSUES.md"]) {
    // Two digits or more: "up to 4 tool rounds" is a different count.
    const counts = [...root(name).matchAll(/\b(\d{2,}) tools\b/g)].map((match) => Number(match[1]));
    assert.ok(counts.length > 0, `${name} no longer says how many tools there are`);
    assert.deepEqual(counts.filter((count) => count !== names.length), [], `${name} gives another number of tools`);
  }
});
