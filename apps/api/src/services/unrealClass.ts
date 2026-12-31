// A new C++ class in an Unreal project. The files are the same shape every time, so they are
// written from here and not by the model: a small model leaves out the generated header or the
// module's export name, and the build fails for reasons that have nothing to do with the game.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { unrealProject } from "./unrealProject.js";
import { writeFileAt } from "./workspace.js";

type Parent = {
  prefix: "A" | "U";
  base: string;
  include: string;
  /** The engine module the base class lives in, when the usual three do not cover it. */
  module?: string;
  words: RegExp;
  kind: "actor" | "character" | "component" | "object" | "plain";
};

// Longest names first: "player controller" is not an "actor", "actor component" is not either.
const parents: Parent[] = [
  { prefix: "U", base: "USceneComponent", include: "Components/SceneComponent.h", words: /^scene component$/, kind: "component" },
  { prefix: "U", base: "UActorComponent", include: "Components/ActorComponent.h", words: /^(?:actor )?component$/, kind: "component" },
  { prefix: "A", base: "AGameModeBase", include: "GameFramework/GameModeBase.h", words: /^game ?mode$/, kind: "plain" },
  { prefix: "A", base: "APlayerController", include: "GameFramework/PlayerController.h", words: /^player controller$/, kind: "plain" },
  { prefix: "A", base: "AAIController", include: "AIController.h", module: "AIModule", words: /^ai controller$/, kind: "plain" },
  { prefix: "A", base: "AHUD", include: "GameFramework/HUD.h", words: /^hud$/, kind: "plain" },
  { prefix: "U", base: "UGameInstance", include: "Engine/GameInstance.h", words: /^game instance$/, kind: "plain" },
  { prefix: "U", base: "UUserWidget", include: "Blueprint/UserWidget.h", module: "UMG", words: /^(?:user )?widget$/, kind: "plain" },
  { prefix: "U", base: "UBlueprintFunctionLibrary", include: "Kismet/BlueprintFunctionLibrary.h", words: /^(?:blueprint )?function library$/, kind: "plain" },
  { prefix: "A", base: "ACharacter", include: "GameFramework/Character.h", words: /^character$/, kind: "character" },
  { prefix: "A", base: "APawn", include: "GameFramework/Pawn.h", words: /^pawn$/, kind: "character" },
  { prefix: "A", base: "AActor", include: "GameFramework/Actor.h", words: /^actor$/, kind: "actor" },
  { prefix: "U", base: "UObject", include: "UObject/Object.h", words: /^(?:uobject|object)$/, kind: "object" }
];

const kinds = "scene component|actor component|component|game ?mode|player controller|ai controller|hud|game instance|user widget|widget|blueprint function library|function library|character|pawn|actor|uobject|object";

export type UnrealClassRequest = { project: string; name: string; parent: string };

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");

const asked = new RegExp(
  String.raw`^\s*(?:(?:please|can you|could you|now)\s+)*(?:create|make|add|write|generate)\s+(?:me\s+)?(?:an?\s+)?(?:new\s+)?`
  + String.raw`(?:(unreal(?: engine)?)\s+)?(c\+\+\s+|cpp\s+)?(?:(${kinds})\s+)?(?:c\+\+\s+|cpp\s+)?class\s+`
  + String.raw`(?:(?:called|named)\s+)?["'\x60]?([A-Za-z_]\w{1,48})["'\x60]?`
  + String.raw`(?:\s+(?:in|to|for)\s+(?:the\s+|my\s+)?(.+?))?(?:\s+(?:please|for me|now))?\s*[.!]?\s*$`, "i");

/**
 * "create a C++ actor class called HealthPickup in CatfightUE". Null unless the whole message is
 * that and it is about an Unreal project: `projects` are the workspace folders that hold one.
 */
export function unrealClassRequest(message: string, projects: string[], active: string | null | undefined): UnrealClassRequest | null {
  const found = asked.exec(message ?? "");
  if (!found) return null;
  const [, unreal, cpp, kind, name, where] = found;
  // "a class called X" with no more said could be any language.
  if (!unreal && !cpp && !kind) return null;
  if (/^(?:in|to|for|called|named)$/i.test(name)) return null;
  let project: string | undefined;
  if (where) {
    const said = squash(where);
    project = projects.find((candidate) => squash(candidate) === said || squash(candidate) === said.replace(/(?:game|project)$/, ""));
    if (!project && /^(?:game|project|unrealgame|unrealproject)$/.test(said) && projects.length === 1) project = projects[0];
  } else if (unreal || cpp) {
    project = projects.find((candidate) => candidate === active) ?? (projects.length === 1 ? projects[0] : undefined);
  }
  return project ? { project, name, parent: (kind ?? "actor").toLowerCase() } : null;
}

/** The module holding the game's code: the folder of Source that has its own build file. */
function gameModule(dir: string, projectName: string): string | null {
  const source = path.join(dir, "Source");
  let modules: string[];
  try {
    modules = readdirSync(source, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(path.join(source, entry.name, `${entry.name}.Build.cs`)))
      .map((entry) => entry.name);
  } catch {
    return null;
  }
  return modules.find((name) => squash(name) === squash(projectName)) ?? modules.sort()[0] ?? null;
}

/** A folder of the module named after the game ("Catfight" for CatfightUE) is where its own code is. */
function gameFolder(moduleDir: string, projectName: string): string {
  const own = readdirSync(moduleDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.length >= 4 && squash(projectName).startsWith(squash(entry.name)));
  return own.length === 1 ? path.join(moduleDir, own[0].name) : moduleDir;
}

function declares(dir: string, name: string): string | null {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = declares(full, name);
      if (found) return found;
    } else if (/\.h$/i.test(entry.name)) {
      if (entry.name.toLowerCase() === `${name.toLowerCase()}.h`) return full;
      if (new RegExp(`\\b(?:class|struct)\\s+(?:\\w+_API\\s+)?[AUF]${name}\\b\\s*(?:final\\s*)?[:{]`).test(readFileSync(full, "utf8"))) return full;
    }
  }
  return null;
}

function files(parent: Parent, name: string, api: string): { header: string; code: string } {
  const type = `${parent.prefix}${name}`;
  const component = parent.kind === "component";
  const ticks = parent.kind === "actor" || parent.kind === "character";
  const begins = ticks || component;
  const lines = (values: string[]) => `${values.join("\n")}\n`;
  const members: string[] = [];
  if (begins || parent.kind === "object") members.push("public:", `\t${type}();`);
  if (begins) members.push("", "protected:", "\tvirtual void BeginPlay() override;");
  const header = lines([
    "#pragma once",
    "",
    "#include \"CoreMinimal.h\"",
    `#include "${parent.include}"`,
    `#include "${name}.generated.h"`,
    "",
    component ? "UCLASS(ClassGroup=(Custom), meta=(BlueprintSpawnableComponent))" : parent.kind === "object" ? "UCLASS(BlueprintType, Blueprintable)" : "UCLASS()",
    `class ${api} ${type} : public ${parent.base}`,
    "{",
    "\tGENERATED_BODY()",
    ...(members.length > 0 ? ["", ...members] : []),
    "};"
  ]);
  const code: string[] = [`#include "${name}.h"`];
  if (begins || parent.kind === "object") {
    code.push("", `${type}::${type}()`, "{");
    if (ticks) code.push("\tPrimaryActorTick.bCanEverTick = false;");
    if (component) code.push("\tPrimaryComponentTick.bCanEverTick = false;");
    code.push("}");
  }
  if (begins) code.push("", `void ${type}::BeginPlay()`, "{", "\tSuper::BeginPlay();", "}");
  return { header, code: lines(code) };
}

/** Adds an engine module to the game's build file, when the new class needs one it does not list. */
function needModule(buildFile: string, module: string): boolean {
  const text = readFileSync(buildFile, "utf8");
  if (new RegExp(`"${module}"`).test(text)) return false;
  const changed = text.replace(/(PublicDependencyModuleNames\s*\.\s*AddRange\s*\(\s*new\s+string\s*\[\s*\]\s*\{)/, `$1 "${module}",`);
  if (changed === text) return false;
  const written = writeFileAt(buildFile, changed);
  if (!written.ok) throw new Error(written.reason);
  return true;
}

export type MadeClass =
  | { ok: true; type: string; base: string; files: string[]; added?: string }
  | { ok: false; reason: string };

/** Writes the header and source of a new class. Refuses a name that is already taken. */
export function createUnrealClass(dir: string, name: string, kind: string): MadeClass {
  const project = unrealProject(dir);
  if (!project) return { ok: false, reason: "there is no .uproject file in it" };
  const parent = parents.find((candidate) => candidate.words.test(kind.toLowerCase()));
  if (!parent) return { ok: false, reason: `I do not have the files for a "${kind}" class` };
  // "AHealthPickup" was meant as the class; its files are named without the letter.
  const bare = new RegExp(`^${parent.prefix}(?=[A-Z][a-z])`).test(name) ? name.slice(1) : name;
  if (!/^[A-Za-z]\w{1,47}$/.test(bare)) return { ok: false, reason: `"${name}" is not a name a class can have` };
  const gameCode = gameModule(dir, project.name);
  if (!gameCode) return { ok: false, reason: "it has no C++ module yet (no Source folder with a .Build.cs file); add one C++ class in the Unreal editor first" };
  const source = path.join(dir, "Source");
  const taken = declares(source, bare);
  if (taken) return { ok: false, reason: `there is already a ${bare} class, in ${path.relative(dir, taken).split(path.sep).join("/")}` };

  const moduleDir = path.join(source, gameCode);
  const folder = gameFolder(moduleDir, project.name);
  const text = files(parent, bare, `${gameCode.toUpperCase()}_API`);
  const written: string[] = [];
  for (const [file, content] of [[`${bare}.h`, text.header], [`${bare}.cpp`, text.code]]) {
    const full = path.join(folder, file);
    if (existsSync(full)) return { ok: false, reason: `${file} is already there` };
    const result = writeFileAt(full, content);
    if (!result.ok) return { ok: false, reason: result.reason };
    written.push(path.relative(dir, full).split(path.sep).join("/"));
  }
  const buildFile = path.join(moduleDir, `${gameCode}.Build.cs`);
  let added: string | undefined;
  if (parent.module && needModule(buildFile, parent.module)) {
    added = parent.module;
    written.push(path.relative(dir, buildFile).split(path.sep).join("/"));
  }
  return { ok: true, type: `${parent.prefix}${bare}`, base: parent.base, files: written, ...(added ? { added } : {}) };
}
