// Writes THIRD-PARTY-NOTICES.txt for the installer: every open-source package
// the installed app carries, with its version, its licence and the licence's
// own text (KNOWN_ISSUES #14).
//
// What ships, and so what is listed:
// - the service: one bundled file (apps/api/scripts/bundle.mjs), which records
//   the packages that went into it in apps/api/.bundle/packages.json;
// - the screens: Next's standalone build, whose node_modules is exactly what
//   Next traced the server to need (and next itself, with the libraries it
//   carries compiled inside it, each with a package.json of its own);
// - the desktop shell: the production dependencies of apps/desktop, which the
//   packager puts in the app archive;
// - the fonts, whose notice is apps/trhai-web/public/fonts/NOTICE.txt.
// Electron and Chromium put their own notices beside the program
// (LICENSE.electron.txt, LICENSES.chromium.html); the file says where.
//
// node scripts/third-party-notices.mjs   (after the API bundle and the web build;
// scripts/package-win.ps1 runs it). Writes apps/desktop/build/THIRD-PARTY-NOTICES.txt.

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** This project's own packages, which are not third parties'. */
const ownPackage = (name) => name.startsWith("@ascend/") || name === "trhai-web" || name === "ascend-ai" || name === "trh-ai";

/** Files that carry a licence or a notice, at a package's top level. */
const licenceFile = /^(licen[cs]e|copying|notice)([-._].*)?$/i;

/** The folder of the package a bundled file came from: ".../node_modules/@scope/name/lib/x.js" -> ".../node_modules/@scope/name". */
export function packageRoot(file) {
  const parts = file.split(/[\\/]+/);
  const at = parts.lastIndexOf("node_modules");
  if (at < 0 || at + 1 >= parts.length) return null;
  const take = parts[at + 1].startsWith("@") ? 2 : 1;
  if (at + take >= parts.length) return null;
  return parts.slice(0, at + 1 + take).join("/");
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** A package's licence as its package.json states it, or null. */
export function statedLicence(pkg) {
  const one = (value) => (typeof value === "string" ? value : value && typeof value.type === "string" ? value.type : null);
  if (pkg.license) return one(pkg.license);
  if (Array.isArray(pkg.licenses)) {
    const all = pkg.licenses.map(one).filter(Boolean);
    return all.length ? all.join(" OR ") : null;
  }
  return null;
}

/**
 * A package as listed: who it is, what it is under, and the text of each licence or notice file it
 * carries. `unversioned` accepts a package.json with a name and no version: a library another
 * package carries compiled inside it (next/dist/compiled/*), listed as bundled in that one.
 */
export function readPackage(dir, { unversioned = null } = {}) {
  const pkg = readJson(path.join(dir, "package.json"));
  if (!pkg || typeof pkg.name !== "string" || !pkg.name) return null;
  if (typeof pkg.version !== "string" && !unversioned) return null;
  const version = typeof pkg.version === "string" ? pkg.version : `(bundled in ${unversioned})`;
  return { name: pkg.name, version, licence: statedLicence(pkg), texts: licenceTexts(dir) };
}

/** The text of each licence or notice file at the top of a package's folder. */
function licenceTexts(dir) {
  let names = [];
  try {
    names = readdirSync(dir).filter((name) => licenceFile.test(name)).sort();
  } catch { /* no listing: no files */ }
  const texts = [];
  for (const name of names) {
    try {
      if (lstatSync(path.join(dir, name)).isFile()) texts.push({ file: name, text: readFileSync(path.join(dir, name), "utf8").trim() });
    } catch { /* unreadable: left out */ }
  }
  return texts;
}

/** The package a library compiled inside another sits in: ".../node_modules/next/dist/compiled/zod" -> "next". */
function carrierOf(dir) {
  const parts = dir.split(/[\\/]+/);
  const at = parts.lastIndexOf("compiled");
  if (at < 0) return null;
  const root = packageRoot(parts.slice(0, at).join("/"));
  return root ? root.slice(root.lastIndexOf("node_modules/") + "node_modules/".length) : null;
}

/**
 * Every package under a node_modules folder, nested ones included, and every library a package
 * carries compiled inside it with a package.json of its own (next/dist/compiled/*). Links are
 * not followed.
 *
 * `fullCopies` are node_modules folders laid out the same way, holding whole copies of the same
 * packages. Next's standalone build keeps only the files the server loads, which leaves out every
 * licence file; a package found with none takes its texts from the whole copy at the same place,
 * when that copy is the same package.
 */
export function packagesUnder(nodeModules, { fullCopies = [] } = {}) {
  const found = [];
  const visit = (dir, depth) => {
    if (depth > 12) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((entry) => entry.isFile() && entry.name === "package.json")) {
      const listed = readPackage(dir, { unversioned: carrierOf(dir) });
      if (listed && !ownPackage(listed.name)) {
        if (listed.texts.length === 0) {
          const relative = path.relative(nodeModules, dir);
          for (const copy of fullCopies) {
            const whole = readPackage(path.join(copy, relative), { unversioned: listed.version.startsWith("(") ? "x" : null });
            if (whole && whole.name === listed.name && (listed.version.startsWith("(") || whole.version === listed.version) && whole.texts.length > 0) {
              listed.texts = whole.texts;
              break;
            }
          }
        }
        found.push(listed);
      }
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.isSymbolicLink() && entry.name !== ".bin" && entry.name !== ".cache") visit(path.join(dir, entry.name), depth + 1);
    }
  };
  visit(nodeModules, 0);
  return found;
}

/** A package and everything it depends on to run, found the way Node finds them: up the folders from where it is. */
export function dependencyTree(fromDir, names) {
  const found = new Map();
  const locate = (name, startDir) => {
    for (let dir = startDir; ; dir = path.dirname(dir)) {
      const candidate = path.join(dir, "node_modules", name);
      if (existsSync(path.join(candidate, "package.json"))) return candidate;
      if (path.dirname(dir) === dir) return null;
    }
  };
  const visit = (name, startDir) => {
    if (ownPackage(name)) return;
    const dir = locate(name, startDir);
    if (!dir || found.has(dir)) return;
    const listed = readPackage(dir);
    if (!listed) return;
    found.set(dir, listed);
    const pkg = readJson(path.join(dir, "package.json")) ?? {};
    for (const next of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) visit(next, dir);
  };
  for (const name of names) visit(name, fromDir);
  return [...found.values()];
}

/** One entry per name and version, saying which parts of the app carry it, in name order. */
export function mergePackages(groups) {
  const byKey = new Map();
  for (const [part, packages] of groups) {
    for (const listed of packages) {
      const key = `${listed.name}@${listed.version}`;
      const entry = byKey.get(key) ?? { ...listed, parts: [] };
      if (!entry.parts.includes(part)) entry.parts.push(part);
      if (entry.texts.length === 0 && listed.texts.length > 0) entry.texts = listed.texts;
      byKey.set(key, entry);
    }
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version, undefined, { numeric: true }));
}

const rule = "=".repeat(78);

export function formatNotices(entries, { fontsNotice = null } = {}) {
  const lines = [
    "THIRD-PARTY NOTICES",
    "",
    "This program includes open-source software made by other people. Each package",
    "is listed below with its version, the parts of the app that carry it, its",
    "licence as the package states it, and the licence and notice texts the package",
    "itself ships. Where a package ships no licence text, its stated licence applies",
    "and its text is at the package's own repository.",
    "",
    "Electron and Chromium, which make the app's window, carry their notices beside",
    "the program: LICENSE.electron.txt and LICENSES.chromium.html.",
    "",
    "The model engine, the voices, the speech recogniser and the video tool are not",
    "part of this program: the app downloads them when asked, and shows each one's",
    "licence on its install screen (Settings, Engine and models).",
    "",
    `${entries.length} packages.`,
    ""
  ];
  for (const entry of entries) {
    lines.push(rule, `${entry.name} ${entry.version}`, `Licence: ${entry.licence ?? "not stated in the package"}`, `Carried by: ${entry.parts.join(", ")}`, rule, "");
    if (entry.texts.length === 0) lines.push("(The package ships no licence text.)", "");
    for (const { file, text } of entry.texts) lines.push(`--- ${file} ---`, text, "");
  }
  if (fontsNotice) lines.push(rule, "Fonts (Geist, Geist Mono, Orbitron, Oxanium)", rule, "", fontsNotice.trim(), "");
  return `${lines.join("\n")}\n`;
}

function main() {
  const bundled = path.join(repo, "apps", "api", ".bundle", "packages.json");
  if (!existsSync(bundled)) throw new Error(`no ${path.relative(repo, bundled)}: bundle the API first (npm run bundle --workspace @ascend/api)`);
  const webModules = path.join(repo, "apps", "trhai-web", ".next", "standalone", "node_modules");
  if (!existsSync(webModules)) throw new Error(`no ${path.relative(repo, webModules)}: build the web app first (npm run build --workspace trhai-web)`);

  const service = JSON.parse(readFileSync(bundled, "utf8")).map((dir) => readPackage(path.resolve(repo, dir))).filter((entry) => entry && !ownPackage(entry.name));
  const screens = packagesUnder(webModules, {
    fullCopies: [path.join(repo, "node_modules"), path.join(repo, "apps", "trhai-web", "node_modules")]
  });
  const desktopDir = path.join(repo, "apps", "desktop");
  const desktop = dependencyTree(desktopDir, Object.keys(readJson(path.join(desktopDir, "package.json"))?.dependencies ?? {}));
  const entries = mergePackages([["the service", service], ["the screens", screens], ["the desktop shell", desktop]]);

  const fontsFile = path.join(repo, "apps", "trhai-web", "public", "fonts", "NOTICE.txt");
  const out = path.join(desktopDir, "build", "THIRD-PARTY-NOTICES.txt");
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, formatNotices(entries, { fontsNotice: existsSync(fontsFile) ? readFileSync(fontsFile, "utf8") : null }));
  const unstated = entries.filter((entry) => !entry.licence).map((entry) => `${entry.name}@${entry.version}`);
  console.log(`wrote ${path.relative(repo, out)}: ${entries.length} packages (${service.length} in the service, ${screens.length} in the screens, ${desktop.length} in the desktop shell)`);
  if (unstated.length) console.log(`no licence stated by: ${unstated.join(", ")}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
