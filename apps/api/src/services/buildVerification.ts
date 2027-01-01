import { spawn } from "node:child_process";
import { childEnvironment } from "./childEnv.js";
import { resolveInWorkspace } from "./workspace.js";

// Verifying a build the assistant just wrote.
//
// build_app used to write files and report success on the strength of the
// write succeeding, never on the strength of the thing actually running.
// Every generated project ships its own smoke test with zero dependencies —
// see projectGenerator.ts's smokeFile — so there is no reason not to run it.
//
// The result is a report, not a boolean: "ran and failed" and "could not be
// run at all" are different situations and must not collapse into the same
// false. A verification step that quietly reports nothing on its own failure
// would recreate the exact problem this exists to close, one level up.

export type VerificationResult =
  | { ran: false; reason: string }
  | { ran: true; passed: boolean; output: string };

/**
 * However long the generated server takes to boot and answer six requests.
 *
 * Raised from 20s after watching the same build report "could not verify it
 * automatically: the check did not finish within 20s" on one run and pass on
 * the next. The budget was sized for the templated projects, whose smoke test
 * is written here and does the same six things every time. A model-authored
 * app writes its own, and that one can spawn a child process, poll a port and
 * back off between attempts - on a machine that is also running a 7B model,
 * twenty seconds is inside the noise.
 *
 * "Could not verify" is deliberately not "failed", so this was never reported
 * as a broken app. But an app of unknown quality is nearly as unhelpful, and
 * the cost of waiting longer is only paid when something is genuinely stuck.
 */
const verifyTimeoutMs = Number(process.env.TRHAI_VERIFY_TIMEOUT_MS ?? 60_000);

/**
 * Run a just-built project's own smoke test and report what happened.
 *
 * `folder` is resolved through the same containment check every other
 * workspace write goes through, rather than joined directly. build_app's own
 * `folder` always comes from slugify, which cannot itself produce "..", so
 * this was not reachable through that one caller — but this function does not
 * know who is calling it, and trusting a caller's incidental safety instead
 * of enforcing the invariant here is exactly the inconsistency the rest of
 * this codebase has been caught repeating.
 */
export async function verifyBuiltProject(
  folder: string,
  /** Whether this project's code may be run now. The checks are a script in its folder. */
  mayRun: boolean,
  /** Overridable so a test can exercise the hang path without waiting for it. */
  timeoutMs = verifyTimeoutMs
): Promise<VerificationResult> {
  const projectDir = resolveInWorkspace(folder);
  if (!projectDir) {
    return { ran: false, reason: "that path is outside the workspace" };
  }
  if (!mayRun) return { ran: false, reason: "its checks are its own code, and running that needs machine access" };

  // A port unlikely to collide with this app's own services (4000, 5173,
  // 11434/11435) or with a second verification running at the same moment.
  const port = 4300 + Math.floor(Math.random() * 500);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: VerificationResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(process.execPath, ["smoke.js"], {
        cwd: projectDir,
        // PORT as well as SMOKE_PORT.
        //
        // The template's own smoke script reads SMOKE_PORT, but an app the
        // model wrote has never heard of it and reads PORT like any other Node
        // program. Setting only SMOKE_PORT left those checks on a hardcoded
        // 3000 — fine in isolation, and a collision with anything already
        // listening there, reported as the built app being broken.
        env: { ...childEnvironment(), SMOKE_PORT: String(port), PORT: String(port) },
        stdio: ["ignore", "pipe", "pipe"],
        // Its own process group off Windows, so killTree can reach the
        // server it starts.
        detached: process.platform !== "win32"
      });
    } catch (error) {
      finish({ ran: false, reason: error instanceof Error ? error.message : "could not start the check" });
      return;
    }

    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
    child.stderr?.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });

    // The smoke script starts its own server and is expected to exit on its
    // own; this bound exists only for the case where the generated server
    // hangs and never answers /health, so one bad build cannot stall the
    // agent loop indefinitely.
    const timer = setTimeout(() => {
      killTree(child);
      finish({
        ran: false,
        reason: "the check did not finish within " + Math.round(timeoutMs / 1000) + "s"
      });
    }, timeoutMs);

    child.on("error", (error) => {
      clearTimeout(timer);
      finish({ ran: false, reason: error.message });
    });

    child.on("exit", (code) => {
      clearTimeout(timer);
      // smoke.js exits 0 only when every check passed; a non-zero code
      // (including a crash) is a failed build, not an inconclusive one, since
      // the script itself already ran to completion and said so.
      const summary = summarize(output);
      finish({ ran: true, passed: code === 0, output: summary });
    });
  });
}

/**
 * Stop the smoke test and everything it started.
 *
 * smoke.js spawns the app's server.js and kills it in a finally block - which
 * never runs when smoke.js itself is killed here on timeout. That left a
 * `node server.js` from a probe build running for hours, holding its folder
 * open (the folder could not be deleted) and a port. On Windows only
 * taskkill /T reaches the children; elsewhere the group signal does.
 */
export function killTree(child: ReturnType<typeof spawn>): void {
  if (!child.pid) return;
  if (process.platform === "win32") {
    try {
      spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
        .on("error", () => child.kill());
    } catch {
      child.kill();
    }
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

/** The checks and their results, without the per-request noise. */
function summarize(output: string): string {
  const lines = output.split("\n").map((line) => line.trim()).filter(Boolean);
  const checks = lines.filter((line) => line.startsWith("ok") || line.startsWith("FAIL"));
  if (checks.length === 0) return output.trim().slice(0, 400) || "no output";

  const passed = checks.filter((line) => line.startsWith("ok")).length;
  const failed = checks.filter((line) => line.startsWith("FAIL"));

  return failed.length === 0
    ? passed + "/" + checks.length + " checks passed"
    : passed + "/" + checks.length + " checks passed; failed: " + failed.join("; ");
}
