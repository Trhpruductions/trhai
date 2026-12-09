import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { childEnvironment } from "./childEnv.js";
import { killTree } from "./buildVerification.js";
import { lowerPriority } from "./politeProcess.js";

// Checking a project's packages for known security problems: `npm audit`.
//
// "are my app's packages safe?", "any vulnerabilities in my-app?" had nothing to reach for but
// run_command, which needs machine access and says only an exit code. This runs npm's own audit in
// the project's folder and reads its report: how many problems, how bad, in which packages, and
// whether `npm audit fix` can mend them without a breaking upgrade.
//
// npm audit runs none of the project's own scripts: it reads the lock file and asks the package
// registry (registry.npmjs.org, or the one the project's .npmrc names) which of those versions have
// advisories. So it is a read (level 1), and it does leave the PC: the list of package names and
// versions goes to the registry, nothing else. It changes nothing; fixing is the person's call.

export type Severity = "critical" | "high" | "moderate" | "low" | "info";
const severities: Severity[] = ["critical", "high", "moderate", "low", "info"];

export type AuditFinding = {
  name: string;
  severity: Severity;
  /** The advisory's own title, or the package it comes through when this one only depends on a bad one. */
  title: string;
  direct: boolean;
  /** "fix": `npm audit fix` mends it; "breaking": only with a major upgrade (`--force`); "none": no fix yet. */
  fix: "fix" | "breaking" | "none";
};

export type AuditReport =
  | { ok: true; counts: Record<Severity, number>; total: number; packages: number | null; findings: AuditFinding[] }
  | { ok: false; reason: string };

/** Whether the folder can be audited: an npm project with a lock file. The reason when it cannot. */
export function auditableProject(dir: string): { ok: true } | { ok: false; reason: string } {
  const has = (name: string) => existsSync(path.join(dir, name));
  if (!has("package.json")) {
    if (has("requirements.txt") || has("pyproject.toml")) return { ok: false, reason: "it is a Python project, and only npm projects can be checked so far" };
    return { ok: false, reason: "it has no package.json, so it has no npm packages to check" };
  }
  if (!has("package-lock.json") && !has("npm-shrinkwrap.json")) {
    return { ok: false, reason: "it has no package-lock.json, which npm audit reads; running npm install makes one" };
  }
  return { ok: true };
}

function asSeverity(value: unknown): Severity {
  return severities.includes(value as Severity) ? value as Severity : "info";
}

/** npm audit's JSON report (auditReportVersion 2, npm 7 and later), read into what the person is told. */
export function readAuditReport(raw: string): AuditReport {
  let parsed: unknown;
  try {
    // npm can print a warning line before the JSON.
    const start = raw.indexOf("{");
    parsed = JSON.parse(start >= 0 ? raw.slice(start) : raw);
  } catch {
    return { ok: false, reason: "npm audit did not give a report that could be read" };
  }
  const report = parsed as {
    error?: { code?: string; summary?: string };
    vulnerabilities?: Record<string, { name?: string; severity?: string; isDirect?: boolean; via?: unknown[]; fixAvailable?: unknown }>;
    metadata?: { vulnerabilities?: Partial<Record<Severity | "total", number>>; dependencies?: { total?: number } | number };
  };
  if (report.error) {
    const code = report.error.code ?? "";
    if (code === "ENOLOCK") return { ok: false, reason: "it has no package-lock.json, which npm audit reads; running npm install makes one" };
    if (/^(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH)$/.test(code)) {
      return { ok: false, reason: "the package registry could not be reached (is the PC online?)" };
    }
    return { ok: false, reason: (report.error.summary ?? code ?? "npm audit failed").split("\n")[0].trim() || "npm audit failed" };
  }
  const meta = report.metadata?.vulnerabilities;
  if (!meta && !report.vulnerabilities) return { ok: false, reason: "npm audit did not give a report that could be read" };

  const counts = Object.fromEntries(severities.map((severity) => [severity, Number(meta?.[severity] ?? 0)])) as Record<Severity, number>;
  const total = Number(meta?.total ?? severities.reduce((sum, severity) => sum + counts[severity], 0));
  const dependencies = report.metadata?.dependencies;
  const packages = typeof dependencies === "number" ? dependencies : typeof dependencies?.total === "number" ? dependencies.total : null;

  const findings: AuditFinding[] = Object.entries(report.vulnerabilities ?? {}).map(([key, entry]) => {
    const via = Array.isArray(entry.via) ? entry.via : [];
    const advisory = via.find((item): item is { title?: string } => typeof item === "object" && item !== null && typeof (item as { title?: unknown }).title === "string");
    const through = via.filter((item): item is string => typeof item === "string");
    const fixAvailable = entry.fixAvailable;
    const fix: AuditFinding["fix"] = fixAvailable === true
      ? "fix"
      : typeof fixAvailable === "object" && fixAvailable !== null
        ? (fixAvailable as { isSemVerMajor?: boolean }).isSemVerMajor ? "breaking" : "fix"
        : "none";
    return {
      name: entry.name ?? key,
      severity: asSeverity(entry.severity),
      title: advisory?.title ?? (through.length > 0 ? `through ${through.slice(0, 3).join(", ")}` : "a known advisory"),
      direct: entry.isDirect === true,
      fix
    };
  });
  findings.sort((a, b) => severities.indexOf(a.severity) - severities.indexOf(b.severity) || Number(b.direct) - Number(a.direct) || a.name.localeCompare(b.name));
  return { ok: true, counts, total, packages, findings };
}

/** What the person is told, from the report itself. */
export function describeAudit(project: string, report: AuditReport, seconds: number): { ok: boolean; content: string } {
  if (!report.ok) return { ok: false, content: `The packages in ${project} could not be checked: ${report.reason}.` };
  const where = `npm audit in ${project}, ${seconds}s`;
  const of = report.packages !== null ? ` in its ${report.packages} packages` : "";
  if (report.total === 0) return { ok: true, content: `No known vulnerabilities${of} (${where}).` };

  const bySeverity = severities.filter((severity) => report.counts[severity] > 0).map((severity) => `${report.counts[severity]} ${severity}`).join(", ");
  const shown = report.findings.slice(0, 10);
  const fixWords = { fix: "npm audit fix mends it", breaking: "only a major upgrade mends it (npm audit fix --force)", none: "no fix published yet" };
  const lines = shown.map((finding) => `- ${finding.name} (${finding.severity}${finding.direct ? ", used directly" : ""}): ${finding.title}; ${fixWords[finding.fix]}`);
  const more = report.findings.length - shown.length;
  const fixable = report.findings.filter((finding) => finding.fix === "fix").length;
  const breaking = report.findings.filter((finding) => finding.fix === "breaking").length;
  const advice = [
    fixable > 0 ? `${fixable} can be fixed with \`npm audit fix\`` : "",
    breaking > 0 ? `${breaking} only with a major upgrade (\`npm audit fix --force\`, which can break the app)` : ""
  ].filter(Boolean).join("; ");
  return {
    ok: true,
    content: [
      `${report.total} known ${report.total === 1 ? "vulnerability" : "vulnerabilities"}${of}: ${bySeverity} (${where}).`,
      ...lines,
      ...(more > 0 ? [`(and ${more} more packages)`] : []),
      ...(advice ? [`${advice[0].toUpperCase()}${advice.slice(1)}. Nothing was changed.`] : ["Nothing was changed."])
    ].join("\n")
  };
}

const auditTimeoutMs = Number(process.env.TRHAI_AUDIT_TIMEOUT_MS ?? 2 * 60_000);

/** Runs `npm audit --json` in `dir` and reads its report. */
export async function runDependencyAudit(dir: string, timeoutMs = auditTimeoutMs): Promise<{ report: AuditReport; seconds: number }> {
  const started = Date.now();
  const seconds = () => Math.round((Date.now() - started) / 100) / 10;
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      // npm is a .cmd on Windows, which Node will only start through a shell. The command is this
      // fixed string; nothing the model or the project wrote is put into it.
      child = spawn("npm audit --json", {
        cwd: dir,
        env: { ...childEnvironment(), NO_COLOR: "1", FORCE_COLOR: "0", npm_config_update_notifier: "false", npm_config_fund: "false" },
        shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32"
      });
      lowerPriority(child.pid);
    } catch (error) {
      resolve({ report: { ok: false, reason: error instanceof Error ? error.message : "npm could not be started" }, seconds: seconds() });
      return;
    }
    let output = "";
    let errors = "";
    child.stdout?.on("data", (chunk: Buffer) => { if (output.length < 5_000_000) output += chunk.toString("utf8"); });
    child.stderr?.on("data", (chunk: Buffer) => { if (errors.length < 20_000) errors += chunk.toString("utf8"); });
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killTree(child);
      resolve({ report: { ok: false, reason: `npm audit did not finish within ${Math.round(timeoutMs / 1000)} seconds` }, seconds: seconds() });
    }, timeoutMs);
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({ report: { ok: false, reason: error.code === "ENOENT" ? "npm is not installed on this PC (or not on its PATH)" : error.message }, seconds: seconds() });
    });
    child.on("close", () => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      // npm audit exits 1 when it finds anything: the report, not the exit code, says what was found.
      const report = output.trim()
        ? readAuditReport(output)
        : { ok: false as const, reason: errors.trim().split("\n")[0]?.trim() || "npm audit printed nothing" };
      resolve({ report, seconds: seconds() });
    });
  });
}

/**
 * Whether a request asks for a project's packages to be checked for security problems, so
 * audit_dependencies is offered: "npm audit my-app", "any vulnerabilities in my app?", "are its
 * packages safe?", "check the dependencies for security issues". Not "audit my spending".
 */
export function asksForDependencyAudit(message: string): boolean {
  const text = (message ?? "").toLowerCase();
  return /\bnpm audit\b/.test(text)
    || /\b(?:vulnerab\w*|cves?|security advisor(?:y|ies))\b/.test(text)
    || /\baudit\b[^.?!]{0,40}\b(?:dependenc\w*|packages?|deps|node[_ ]modules|npm)\b/.test(text)
    || /\b(?:dependenc\w*|packages?|deps|node[_ ]modules)\b[^.?!]{0,40}\b(?:safe|secure|security|insecure|vulnerab\w*|audit\w*)\b/.test(text)
    || /\b(?:security|safety)\b[^.?!]{0,20}\b(?:check|scan|audit)\b[^.?!]{0,40}\b(?:dependenc\w*|packages?|deps|project|app)\b/.test(text);
}
