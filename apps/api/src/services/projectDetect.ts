import { type Dirent, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// What a project is, read from the files that say so: its kind, where it starts, what it depends on, and the commands
// that build and test it. It only looks. Nothing is run, installed or written, and no file that usually holds a secret
// is opened. A command is reported only when a file in the project declares it or the toolchain fixes it; what cannot
// be told from the files is said to be unknown, not guessed.

const skipped = new Set([
  "node_modules", ".git", ".next", ".nuxt", ".cache", ".turbo", "dist", "build", "out", "coverage", "__pycache__", ".venv",
  "venv", ".godot", ".gradle", ".idea", ".vs", "target", "bin", "obj", "Binaries", "Intermediate", "Saved", "DerivedDataCache"
]);
const maxEntries = 20_000;
const maxDepth = 6;
const maxReadBytes = 512 * 1024;

export type ProjectFacts = {
  kinds: string[];
  entryPoints: string[];
  packageManager: string | null;
  dependencies: string[];
  dependencyCount: number;
  commands: Array<{ for: string; command: string }>;
  configFiles: string[];
  folders: Array<{ name: string; files: number }>;
  languages: Array<{ name: string; files: number }>;
  /** Folders one level down that are projects of their own. */
  inner: string[];
  truncated: boolean;
};

const extensionNames: Record<string, string> = {
  ".ts": "TypeScript", ".tsx": "TypeScript", ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript",
  ".cjs": "JavaScript", ".py": "Python", ".cpp": "C++", ".cc": "C++", ".cxx": "C++", ".hpp": "C++", ".h": "C/C++ header",
  ".c": "C", ".cs": "C#", ".html": "HTML", ".htm": "HTML", ".css": "CSS", ".scss": "CSS", ".sql": "SQL", ".gd": "GDScript",
  ".rs": "Rust", ".go": "Go", ".java": "Java", ".lua": "Lua", ".php": "PHP", ".rb": "Ruby"
};

/** Files that mark a folder as a project's root. */
const markers = [
  /^package\.json$/i, /\.uproject$/i, /\.uplugin$/i, /^project\.godot$/i, /^pyproject\.toml$/i, /^requirements\.txt$/i,
  /^setup\.py$/i, /^CMakeLists\.txt$/i, /\.sln$/i, /\.csproj$/i, /\.vcxproj$/i, /^Cargo\.toml$/i, /^go\.mod$/i,
  /^index\.html$/i
];

const configNames = /^(?:tsconfig(?:\.[\w-]+)?\.json|next\.config\.\w+|vite\.config\.\w+|webpack\.config\.\w+|eslint\.config\.\w+|\.eslintrc[\w.]*|jest\.config\.\w+|vitest\.config\.\w+|tailwind\.config\.\w+|pytest\.ini|tox\.ini|Dockerfile|docker-compose\.ya?ml|\.editorconfig|\.gitignore|DefaultEngine\.ini)$/i;

function list(directory: string): Dirent[] {
  try { return readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); } catch { return []; }
}

function read(file: string): string | null {
  try {
    if (statSync(file).size > maxReadBytes) return null;
    return readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  } catch { return null; }
}

function json(file: string): Record<string, unknown> | null {
  const text = read(file);
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** A script's name as written in package.json, safe to show inside a command. */
const plainName = /^[\w:.-]{1,60}$/;

export function detectProject(root: string): ProjectFacts {
  const facts: ProjectFacts = {
    kinds: [], entryPoints: [], packageManager: null, dependencies: [], dependencyCount: 0, commands: [], configFiles: [],
    folders: [], languages: [], inner: [], truncated: false
  };
  const kinds = new Set<string>();
  const entries = new Set<string>();
  const languages = new Map<string, number>();
  const files: string[] = [];
  let seen = 0;

  const walk = (directory: string, prefix: string, depth: number): number => {
    let count = 0;
    for (const entry of list(directory)) {
      if (seen >= maxEntries) { facts.truncated = true; break; }
      seen += 1;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      // A link can point anywhere; what it points at is not this project.
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (skipped.has(entry.name) || depth >= maxDepth) continue;
        const inside = walk(path.join(directory, entry.name), relative, depth + 1);
        if (depth === 0 && inside > 0) facts.folders.push({ name: entry.name, files: inside });
        count += inside;
        continue;
      }
      if (!entry.isFile()) continue;
      count += 1;
      files.push(relative);
      const language = extensionNames[path.extname(entry.name).toLowerCase()];
      if (language) languages.set(language, (languages.get(language) ?? 0) + 1);
    }
    return count;
  };
  walk(root, "", 0);

  const top = files.filter((file) => !file.includes("/"));
  const has = (pattern: RegExp) => top.find((file) => pattern.test(file));
  const present = (name: string) => files.includes(name);
  const command = (purpose: string, text: string) => {
    if (!facts.commands.some((entry) => entry.command === text)) facts.commands.push({ for: purpose, command: text });
  };
  const depend = (names: string[]) => {
    facts.dependencyCount += names.length;
    for (const name of names) if (facts.dependencies.length < 15 && !facts.dependencies.includes(name)) facts.dependencies.push(name);
  };

  const uproject = has(/\.uproject$/i);
  if (uproject) {
    kinds.add("Unreal Engine project");
    const described = json(path.join(root, uproject));
    const version = typeof described?.EngineAssociation === "string" ? described.EngineAssociation : "";
    if (version) kinds.add(`Unreal ${version.slice(0, 20)}`);
    entries.add(uproject);
    for (const module of Array.isArray(described?.Modules) ? described.Modules : []) {
      const name = record(module).Name;
      if (typeof name === "string" && plainName.test(name)) entries.add(`module ${name}`);
    }
  }
  if (has(/\.uplugin$/i)) { kinds.add("Unreal Engine plugin"); entries.add(has(/\.uplugin$/i) as string); }
  if (has(/^project\.godot$/i)) {
    kinds.add("Godot project");
    const scene = /run\/main_scene\s*=\s*"([^"]{1,120})"/.exec(read(path.join(root, "project.godot")) ?? "");
    if (scene) entries.add(scene[1]);
  }

  if (has(/^package\.json$/i)) {
    kinds.add("Node.js");
    const manifest = json(path.join(root, "package.json"));
    if (!manifest) kinds.add("package.json that does not parse");
    const all = { ...record(manifest?.dependencies), ...record(manifest?.devDependencies) };
    depend(Object.keys(all));
    if ("react" in all) kinds.add("React");
    if ("next" in all) kinds.add("Next.js");
    if ("express" in all) kinds.add("Express");
    if ("electron" in all) kinds.add("Electron");
    if ("typescript" in all || has(/^tsconfig.*\.json$/i)) kinds.add("TypeScript");
    const lock: Array<[RegExp, string]> = [[/^pnpm-lock\.yaml$/i, "pnpm"], [/^yarn\.lock$/i, "yarn"], [/^bun\.lockb?$/i, "bun"], [/^package-lock\.json$/i, "npm"]];
    facts.packageManager = lock.find(([pattern]) => has(pattern))?.[1] ?? "npm";
    if (manifest && typeof manifest.main === "string") entries.add(manifest.main.slice(0, 120));
    const scripts = record(manifest?.scripts);
    for (const name of ["dev", "start", "build", "test", "lint", "typecheck"]) {
      if (typeof scripts[name] === "string") command(name, `${facts.packageManager} run ${name}`);
    }
    for (const name of Object.keys(scripts).filter((n) => plainName.test(n) && /^(?:build|test):/.test(n)).slice(0, 4)) {
      command(name, `${facts.packageManager} run ${name}`);
    }
    if (Array.isArray(manifest?.workspaces)) kinds.add("workspace with several packages");
  }

  if (has(/^(?:pyproject\.toml|requirements\.txt|setup\.py|Pipfile)$/i) || (languages.get("Python") ?? 0) > 0) {
    kinds.add("Python");
    const requirements = read(path.join(root, "requirements.txt"));
    if (requirements !== null) {
      depend(requirements.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#") && !line.startsWith("-"))
        .map((line) => line.split(/[<>=!~;[ ]/)[0]).filter(Boolean));
    }
    facts.packageManager ??= present("poetry.lock") ? "poetry" : present("Pipfile") ? "pipenv" : requirements !== null ? "pip" : null;
    if (requirements !== null) command("install", "python -m pip install -r requirements.txt");
    const toml = read(path.join(root, "pyproject.toml")) ?? "";
    if (has(/^pytest\.ini$/i) || /\[tool\.pytest/i.test(toml) || files.some((file) => /(?:^|\/)test_[^/]+\.py$/i.test(file))) command("test", "python -m pytest");
    for (const name of ["main.py", "app.py", "manage.py", "__main__.py", "src/main.py"]) if (present(name)) entries.add(name);
  }

  if (has(/^CMakeLists\.txt$/i)) {
    kinds.add("C++ (CMake)");
    command("configure", "cmake -S . -B build");
    command("build", "cmake --build build");
  }
  if (has(/\.vcxproj$/i)) kinds.add("C++ (Visual Studio)");
  const csproj = has(/\.csproj$/i) ?? files.find((file) => /\.csproj$/i.test(file));
  if (csproj && !uproject) {
    kinds.add("C# (.NET)");
    command("build", "dotnet build");
    if (files.some((file) => /tests?[^/]*\.csproj$/i.test(file))) command("test", "dotnet test");
    else command("run", "dotnet run");
    depend([...(read(path.join(root, csproj)) ?? "").matchAll(/PackageReference\s+Include="([^"]{1,100})"/g)].map((match) => match[1]));
    facts.packageManager ??= "NuGet";
  }
  for (const name of files) if (/(?:^|\/)Program\.cs$/.test(name) && entries.size < 12) entries.add(name);
  if (has(/^Cargo\.toml$/i)) { kinds.add("Rust"); facts.packageManager ??= "cargo"; command("build", "cargo build"); command("test", "cargo test"); if (present("src/main.rs")) entries.add("src/main.rs"); }
  if (has(/^go\.mod$/i)) { kinds.add("Go"); command("build", "go build ./..."); command("test", "go test ./..."); if (present("main.go")) entries.add("main.go"); }

  if (has(/^index\.html$/i)) { kinds.add("web page"); entries.add("index.html"); }
  for (const name of ["src/index.ts", "src/index.tsx", "src/index.js", "src/main.ts", "src/main.tsx", "src/main.js", "src/main.cpp", "main.cpp", "server.js", "index.js"]) {
    if (present(name)) entries.add(name);
  }
  if ((languages.get("SQL") ?? 0) > 0) kinds.add("SQL files");

  facts.kinds = [...kinds];
  facts.entryPoints = [...entries].slice(0, 12);
  facts.configFiles = files.filter((file) => file.split("/").length <= 2 && configNames.test(path.basename(file))).slice(0, 15);
  facts.folders.sort((a, b) => b.files - a.files);
  facts.folders = facts.folders.slice(0, 10);
  facts.languages = [...languages.entries()].map(([name, count]) => ({ name, files: count })).sort((a, b) => b.files - a.files).slice(0, 8);
  facts.inner = list(root)
    .filter((entry) => entry.isDirectory() && !skipped.has(entry.name))
    .filter((entry) => list(path.join(root, entry.name)).some((file) => file.isFile() && markers.some((marker) => marker.test(file.name))))
    .map((entry) => entry.name)
    .slice(0, 20);
  return facts;
}

/** The facts in words. `shown` is the folder as the person knows it. */
export function describeProject(shown: string, facts: ProjectFacts): string {
  const lines: string[] = [];
  lines.push(facts.kinds.length > 0
    ? `${shown}: ${facts.kinds.join(", ")}.`
    : `${shown}: nothing in it says what kind of project it is.`);
  if (facts.languages.length > 0) lines.push(`Code: ${facts.languages.map((entry) => `${entry.name} (${entry.files})`).join(", ")}.`);
  if (facts.entryPoints.length > 0) lines.push(`Starts at: ${facts.entryPoints.join(", ")}.`);
  if (facts.packageManager) lines.push(`Package manager: ${facts.packageManager}.`);
  if (facts.dependencyCount > 0) {
    const more = facts.dependencyCount - facts.dependencies.length;
    lines.push(`Depends on: ${facts.dependencies.join(", ")}${more > 0 ? ` and ${more} more` : ""}.`);
  }
  lines.push(facts.commands.length > 0
    ? `Commands:\n${facts.commands.map((entry) => `- ${entry.for}: ${entry.command}`).join("\n")}`
    : "Commands: none is declared in its files.");
  if (facts.configFiles.length > 0) lines.push(`Settings files: ${facts.configFiles.join(", ")}.`);
  if (facts.folders.length > 0) lines.push(`Folders: ${facts.folders.map((entry) => `${entry.name} (${entry.files})`).join(", ")}.`);
  if (facts.inner.length > 0) lines.push(`Projects inside it: ${facts.inner.join(", ")}. Ask about one by its folder for its own commands.`);
  if (facts.truncated) lines.push("It is large, so only the first part was read.");
  lines.push("Read from the files only: nothing was run or changed.");
  return lines.join("\n");
}
