import type { PictureRunner } from "@ascend/shared";
import { runTool, type ToolContext } from "./agentTools.js";

// GENERATE IMAGE in an automation flow (KNOWN_ISSUES #6). The step runs the very tool a chat request
// for a picture runs - make_picture - so it gets the same checks, the same place to save it (the
// workspace's Documents, as an unattended run stays in the workspace), the same "Pictures is not
// installed" when it is not, and the same check of the PNG before it is reported as made.
//
// Unattended: a flow runs on a schedule with nobody there, and from the Automation window it is run
// by a person who built the step, not asked of a model - either way no folder outside the workspace.

export function flowPictureMaker(context: Partial<ToolContext> = {}): PictureRunner {
  return async (prompt) => {
    const result = await runTool(
      { name: "make_picture", arguments: { prompt } },
      { memories: [], knowledge: [], unattended: true, ...context }
    );
    return {
      ok: result.ok,
      ...(result.ok && typeof result.path === "string" ? { path: result.path } : {}),
      message: result.content
    };
  };
}
