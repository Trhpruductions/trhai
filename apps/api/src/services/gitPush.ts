import { failureText, gitSaid, readConfig, readStatus, runGit, type ConfigEntry, type Repository } from "./gitTools.js";

// git_push: the one git tool that reaches another machine. It exists because the owner chose, on 2026-12-11, to
// allow it; everything below is what keeps that from being more than was chosen.
//
//   - It is an external action (level 4): held until the person says yes to a question that names the remote, its
//     address (without any login in it), the branch and how many commits would go. See planPush / describePushPlan.
//   - It never forces, never deletes a remote branch, never pushes tags or submodules, and sends only commits.
//   - It never runs a program the repository names: a repository's own credential helper, ssh command, askpass,
//     proxy or transport helper (ext::) is refused, as is a repository that names a filter or signing program.
//   - It never asks for, reads, stores or passes a password or token. Git is told never to ask; it uses whatever
//     sign-in the person's own git already holds (Git Credential Manager, an ssh agent). With none, it fails with a
//     plain message and the person signs in with their own tool.
//   - Afterwards the remote is asked what it holds, so "pushed" means the remote has this commit.

/** Settings in a repository's own config that a push would act on and that name a program or a proxy of its choosing. */
const pushProgramSetting = /^(?:credential\..*|core\.(?:sshcommand|askpass|gitproxy)|remote\.[^.]+\.(?:receivepack|uploadpack|vcs|proxy)|http\.(?:.*\.)?proxy)$/;

export function pushProgramSettings(entries: ConfigEntry[]): string[] {
  return entries
    .filter((entry) => (entry.scope === "local" || entry.scope === "worktree") && pushProgramSetting.test(entry.key))
    .map((entry) => entry.key);
}

/** An address as it can be shown: no user name or password in front of the host. */
export function addressWithoutLogin(address: string): string {
  return address.trim().replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]*@/i, "$1");
}

/** An address a push may go to: a web or ssh address or a folder, never a program (ext::, fd::, any "name::"). */
export function addressIsSafe(address: string): boolean {
  const text = address.trim();
  if (!text || text.startsWith("-")) return false;
  if (/^[a-z0-9+._-]+::/i.test(text)) return false;
  return true;
}

export type PushPlan = {
  branch: string;
  remote: string;
  address: string;
  /** Commits not yet on the remote's copy of the branch; null when the branch is new there (or the remote's copy was never fetched). */
  ahead: number | null;
  upstream: boolean;
  uncommitted: number;
};

/** What a push would do, read without touching the network. Or why there is nothing to push to. */
export async function planPush(repo: Repository, options: { remote?: string } = {}): Promise<{ ok: true; plan: PushPlan } | { ok: false; content: string }> {
  const settings = pushProgramSettings(await readConfig(repo.top));
  if (settings.length > 0) {
    return {
      ok: false,
      content: `Nothing was pushed: this repository's own settings name a program or proxy for a push to use (${settings.join(", ")}). `
        + "That is how a downloaded folder could run code or take a sign-in, so I leave pushing from this one to you."
    };
  }
  const head = await runGit(repo.top, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const branch = head.ok ? head.stdout.trim() : "";
  if (!branch) return { ok: false, content: "Nothing was pushed: this repository is on a detached HEAD, not a branch. Switch to a branch first." };

  const remotesRun = await runGit(repo.top, ["remote"]);
  const remotes = remotesRun.ok ? remotesRun.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : [];
  if (remotes.length === 0) {
    return { ok: false, content: "Nothing was pushed: this repository has no remote, so there is nowhere to push to. Add one yourself (git remote add origin <address>) and ask again; I do not choose an address for you." };
  }
  const configured = await runGit(repo.top, ["config", "--get", `branch.${branch}.remote`]);
  const given = (options.remote ?? "").trim();
  const remote = given || (configured.ok && configured.stdout.trim()) || (remotes.length === 1 ? remotes[0] : remotes.includes("origin") ? "origin" : "");
  if (!remote) return { ok: false, content: `Nothing was pushed: this repository has several remotes (${remotes.join(", ")}) and none is set for ${branch}. Say which one.` };
  if (!/^[A-Za-z0-9._-]+$/.test(remote) || remote.startsWith("-") || !remotes.includes(remote)) {
    return { ok: false, content: `Nothing was pushed: this repository has no remote called ${given || remote}. Its remotes: ${remotes.join(", ")}.` };
  }
  const urlRun = await runGit(repo.top, ["remote", "get-url", "--push", remote]);
  const address = urlRun.ok ? urlRun.stdout.trim() : "";
  if (!address) return { ok: false, content: `Nothing was pushed: the remote ${remote} has no address.` };
  if (!addressIsSafe(address)) {
    return { ok: false, content: `Nothing was pushed: the remote ${remote} points at "${addressWithoutLogin(address).slice(0, 80)}", which tells git to start a program instead of reaching a server. I leave that one to you.` };
  }

  const tracking = await runGit(repo.top, ["rev-parse", "--verify", "--quiet", `refs/remotes/${remote}/${branch}`]);
  let ahead: number | null = null;
  if (tracking.ok) {
    const count = await runGit(repo.top, ["rev-list", "--count", `refs/remotes/${remote}/${branch}..HEAD`]);
    if (count.ok) ahead = Number(count.stdout.trim());
  }
  const upstream = (await runGit(repo.top, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"])).ok;
  const status = await readStatus(repo);
  const uncommitted = status.ok ? status.status.entries.length : 0;
  return { ok: true, plan: { branch, remote, address: addressWithoutLogin(address), ahead, upstream, uncommitted } };
}

/** The plan in words, for the question put to the person before anything leaves the PC. */
export function describePushPlan(plan: PushPlan): string {
  const what = plan.ahead === null
    ? `the branch ${plan.branch} (new there, or not fetched since)`
    : plan.ahead === 0
      ? `the branch ${plan.branch} (nothing new as far as this PC knows)`
      : `${plan.ahead} new commit${plan.ahead === 1 ? "" : "s"} on the branch ${plan.branch}`;
  const lines = [`It would push ${what} to the remote "${plan.remote}" at ${plan.address}. It never forces, so work on the remote cannot be overwritten, and it sends only commits, not uncommitted changes.`];
  if (plan.uncommitted > 0) lines.push(`${plan.uncommitted} file${plan.uncommitted === 1 ? " has" : "s have"} uncommitted changes, which would not go.`);
  return lines.join(" ");
}

const pushRejected = /rejected|non-fast-forward|fetch first|failed to push some refs/i;
const pushNoLogin = /could not read (?:username|password)|authentication failed|terminal prompts disabled|invalid credentials|permission denied|access denied|requested url returned error: 40[13]|no (?:saved |stored )?credentials|gcm_interactive/i;
const pushNoServer = /could not resolve host|unable to access|network is unreachable|connection (?:refused|timed out|reset)|repository not found|does not appear to be a git repository|operation timed out/i;

/** Git is told never to ask: a missing sign-in must fail, not wait for a prompt nobody sees. */
const neverAsk = { GCM_INTERACTIVE: "never", GIT_ASKPASS: "echo", SSH_ASKPASS: "echo", GIT_SSH_COMMAND: "ssh -o BatchMode=yes" };

/**
 * Push the current branch to its remote under the same name, then ask the remote what it holds.
 * The caller has already had the person's yes (level 4); this is the push itself.
 */
export async function gitPush(repo: Repository, options: { remote?: string; address?: string } = {}): Promise<{ ok: boolean; content: string }> {
  const planned = await planPush(repo, options);
  if (!planned.ok) return planned;
  const { plan } = planned;
  if (options.address && options.address !== plan.address) {
    return { ok: false, content: `Nothing was pushed: the remote ${plan.remote} now points at ${plan.address}, not at ${options.address}, which is what was approved. Ask again to see the new address.` };
  }
  const ref = `refs/heads/${plan.branch}`;
  const args = ["push", "--no-verify", "--recurse-submodules=no", ...(plan.upstream ? [] : ["--set-upstream"]), plan.remote, `${ref}:${ref}`];
  const run = await runGit(repo.top, args, { timeoutMs: 120_000, env: neverAsk });
  if (!run.ok) {
    const said = `${run.stderr}\n${run.stdout}`;
    if (run.timedOut) return { ok: false, content: `Nothing was confirmed: the push to ${plan.remote} did not finish within two minutes and was stopped. Check the connection and try again.` };
    if (pushNoLogin.test(said)) {
      const host = /^[a-z][a-z0-9+.-]*:\/\/([^/\s]+)/i.exec(plan.address)?.[1] ?? plan.address;
      return { ok: false, content: `Nothing was pushed: git has no saved sign-in for ${host} that works, or the account may not write there. I never ask for or handle a password. Sign in once with your own git tool (run git push in a terminal in this folder, or sign in to Git Credential Manager) and ask again.` };
    }
    if (pushRejected.test(said)) {
      return { ok: false, content: `The push to ${plan.remote} was refused: the remote has commits this PC does not, or the branch moved. I never force a push, so nothing was overwritten. Bring those commits in first (git pull), then ask again.` };
    }
    if (pushNoServer.test(said)) {
      // GitHub answers a signed-out push to a private repository with "not found", so that case names the sign-in too.
      const hint = /repository not found|not found/i.test(said) ? " It may not exist, or git may hold no sign-in that can see it; I never ask for a password, so sign in with your own git tool if it is private." : "";
      return { ok: false, content: `Nothing was pushed: ${plan.remote} could not be reached at ${plan.address} (${gitSaid(run)}).${hint}` };
    }
    return { ok: false, content: `Nothing was pushed. ${failureText(run)}` };
  }
  const [local, remoteHas] = await Promise.all([
    runGit(repo.top, ["rev-parse", "HEAD"]),
    runGit(repo.top, ["ls-remote", "--heads", plan.remote, ref], { timeoutMs: 60_000, env: neverAsk })
  ]);
  const mine = local.ok ? local.stdout.trim() : "";
  const theirs = remoteHas.ok ? remoteHas.stdout.trim().split(/\s+/)[0] : "";
  const sent = plan.ahead === null ? `the branch ${plan.branch}` : plan.ahead === 0 ? `the branch ${plan.branch} (it was already up to date)` : `${plan.ahead} commit${plan.ahead === 1 ? "" : "s"} on ${plan.branch}`;
  if (mine && theirs === mine) return { ok: true, content: `Pushed ${sent} to ${plan.remote} (${plan.address}). Checked: the remote now holds ${mine.slice(0, 8)}, this branch's latest commit.` };
  if (mine && theirs && theirs !== mine) return { ok: false, content: `Git said the push to ${plan.remote} went through, but the remote's ${plan.branch} is ${theirs.slice(0, 8)} and this one is ${mine.slice(0, 8)}, so I cannot say it is there. Look at the remote.` };
  return { ok: true, content: `Pushed ${sent} to ${plan.remote} (${plan.address}). I could not ask the remote to confirm it afterwards, so I can say only that git reported success.` };
}
