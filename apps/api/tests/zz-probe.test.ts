import test from "node:test";
import { classifyIntent } from "../src/services/actionIntent.js";
import { asksForWork, isNotANewWebApp } from "../src/services/workRequests.js";
import { makeKindOf } from "../src/services/makeRequests.js";
import { composeReply } from "../src/services/replyComposer.js";
import { planSteps } from "../src/services/workPlan.js";
const asks = [
  "Run the tests in the catfight-game project and tell me how many passed.",
  "can you start working on my game catfight now",
  "beuilding the ame up trim scratch",
  "building the game up from scratch",
  "give me a full run down of that you can do",
  "In my workspace, open catfight-game and read DEVELOPMENT_STATE.md and the code. Add a pause: pressing Escape freezes the fight and the timer and shows PAUSED, and pressing it again resumes. Add a test for it, run the tests, and tell me what you changed.",
  "# CATFIGHT — Complete Master Development Plan\n\nWe're going to approach CATFIGHT as a serious commercial fighting game. D:\\Vexora\\workspace\\CatfightUE\\CatfightUE.uproject. Never report a successful test without running the test. Show me what you can do. Remember these rules."
];
test("probe", () => { for (const ask of asks) {
  const v = classifyIntent(ask); const c = composeReply({ message: ask, memories: [{ content: "Never claim tests passed without executing them" }, { content: "want you to detect the tests" }], history: [], mode: "assist" } as never);
  console.log(JSON.stringify({ ask: ask.slice(0, 60), act: v.action, kind: v.kind, expects: v.expects?.join(","), work: asksForWork(ask), notWeb: isNotANewWebApp(ask), make: makeKindOf(ask), strategy: c.strategy, steps: planSteps(ask).length }));
} });
