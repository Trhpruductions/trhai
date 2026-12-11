import { type Dirent, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import path from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";

// A project folder made into one zip file, ready to upload to a host or send to someone: the deploy step that needs no
// account and no key. Written here rather than taken from a library, because it is small and because the proof matters:
// after the file is written it is opened again and every entry is read back and checked, so "packaged" means a zip that
// reads, not a zip that was asked for.
//
// What it leaves out, and says so: dependencies and caches that are rebuilt (node_modules, .git, build caches), and
// anything that looks like a secret (.env files, private keys, .npmrc, credentials files). A secret in a zip that is about
// to be uploaded somewhere is the mistake this is built to prevent; the person is told what was left out and why.

export const maxFiles = 5000;
export const maxTotalBytes = 200 * 1024 * 1024;

const skippedFolders = new Set([
  "node_modules", ".git", ".next", ".nuxt", ".cache", ".turbo", ".parcel-cache", "__pycache__", ".venv", "venv", ".godot", ".gradle",
  ".idea", ".vs", "coverage", ".pytest_cache", ".mypy_cache", "target"
]);

/** Why a file is a secret, or null. The names are the usual homes of keys and tokens. */
export function secretReason(name: string): string | null {
  const lower = name.toLowerCase();
  if (/^\.env(\..+)?$/.test(lower) && !/\.(?:example|sample|template|dist)$/.test(lower)) return "an environment file";
  if (/\.(?:pem|key|pfx|p12|keystore|jks)$/.test(lower)) return "a private key or certificate";
  if (/^id_(?:rsa|dsa|ecdsa|ed25519)/.test(lower)) return "an SSH key";
  if (/^\.(?:npmrc|netrc|pypirc)$/.test(lower)) return "a file that can hold a login token";
  if (/^(?:credentials|secrets?)\.(?:json|ya?ml|toml)$/.test(lower)) return "a credentials file";
  return null;
}

export type Collected = {
  files: Array<{ relative: string; absolute: string; size: number; modified: Date }>;
  totalBytes: number;
  skippedFolders: Map<string, number>;
  secrets: Array<{ relative: string; why: string }>;
  skippedLinks: number;
};

/** Every file to include, with what was left out and why. Refuses (returns a reason) when it is too much. */
export function collect(root: string): { ok: true; found: Collected } | { ok: false; reason: string } {
  const found: Collected = { files: [], totalBytes: 0, skippedFolders: new Map(), secrets: [], skippedLinks: 0 };
  let tooMany = false;
  const walk = (directory: string, prefix: string) => {
    if (tooMany) return;
    let entries: Dirent[];
    try { entries = readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(directory, entry.name);
      // A link (or a junction) can point anywhere; following one would put files from outside the project in the zip.
      if (entry.isSymbolicLink()) { found.skippedLinks += 1; continue; }
      if (entry.isDirectory()) {
        if (skippedFolders.has(entry.name)) { found.skippedFolders.set(entry.name, (found.skippedFolders.get(entry.name) ?? 0) + 1); continue; }
        walk(absolute, relative);
        continue;
      }
      if (!entry.isFile()) continue;
      const why = secretReason(entry.name);
      if (why) { found.secrets.push({ relative, why }); continue; }
      let stats;
      try { stats = statSync(absolute); } catch { continue; }
      found.files.push({ relative, absolute, size: stats.size, modified: stats.mtime });
      found.totalBytes += stats.size;
      if (found.files.length > maxFiles || found.totalBytes > maxTotalBytes) { tooMany = true; return; }
    }
  };
  walk(root, "");
  if (tooMany) {
    return { ok: false, reason: `That folder holds more than ${maxFiles.toLocaleString("en-US")} files or ${Math.round(maxTotalBytes / 1048576)} MB once dependencies and caches are left out. Name a smaller folder, or the part of it that is the site or app itself. Nothing was packaged.` };
  }
  return { ok: true, found };
}

// ---------------------------------------------------------------------------------------------- the zip format

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

type CentralEntry = { name: Buffer; method: number; crc: number; compressed: number; size: number; time: number; date: number; offset: number };

/** Writes the zip, a file at a time (nothing is held whole), and returns what it put in. */
export function writeZip(target: string, files: Collected["files"]): { entries: number; bytes: number } {
  const fd = openSync(target, "wx");
  const central: CentralEntry[] = [];
  let offset = 0;
  const put = (buffer: Buffer) => { writeSync(fd, buffer); offset += buffer.length; };
  try {
    for (const file of files) {
      const data = readFileSync(file.absolute);
      const deflated = deflateRawSync(data);
      const stored = deflated.length >= data.length;
      const body = stored ? data : deflated;
      const name = Buffer.from(file.relative, "utf8");
      const stamp = dosTime(file.modified);
      const entry: CentralEntry = { name, method: stored ? 0 : 8, crc: crc32(data), compressed: body.length, size: data.length, time: stamp.time, date: stamp.date, offset };
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(0x0800, 6);
      header.writeUInt16LE(entry.method, 8);
      header.writeUInt16LE(entry.time, 10);
      header.writeUInt16LE(entry.date, 12);
      header.writeUInt32LE(entry.crc, 14);
      header.writeUInt32LE(entry.compressed, 18);
      header.writeUInt32LE(entry.size, 22);
      header.writeUInt16LE(name.length, 26);
      header.writeUInt16LE(0, 28);
      put(header); put(name); put(body);
      central.push(entry);
    }
    const directoryStart = offset;
    for (const entry of central) {
      const record = Buffer.alloc(46);
      record.writeUInt32LE(0x02014b50, 0);
      record.writeUInt16LE(20, 4);
      record.writeUInt16LE(20, 6);
      record.writeUInt16LE(0x0800, 8);
      record.writeUInt16LE(entry.method, 10);
      record.writeUInt16LE(entry.time, 12);
      record.writeUInt16LE(entry.date, 14);
      record.writeUInt32LE(entry.crc, 16);
      record.writeUInt32LE(entry.compressed, 20);
      record.writeUInt32LE(entry.size, 24);
      record.writeUInt16LE(entry.name.length, 28);
      record.writeUInt32LE(entry.offset, 42);
      put(record); put(entry.name);
    }
    const directorySize = offset - directoryStart;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(directorySize, 12);
    end.writeUInt32LE(directoryStart, 16);
    put(end);
    return { entries: central.length, bytes: offset };
  } finally {
    closeSync(fd);
  }
}

export type ZipRead = { ok: true; entries: Array<{ name: string; size: number }> } | { ok: false; reason: string };

/** Opens a zip again and reads every entry back: the sizes and the checksum of each must match what the zip says. */
export function readZip(file: string): ZipRead {
  let data: Buffer;
  try { data = readFileSync(file); } catch { return { ok: false, reason: "the file could not be read back" }; }
  if (data.length < 22) return { ok: false, reason: "the file is too small to be a zip" };
  const endAt = data.length - 22;
  if (data.readUInt32LE(endAt) !== 0x06054b50) return { ok: false, reason: "the end of the zip is not where it should be" };
  const count = data.readUInt16LE(endAt + 10);
  let at = data.readUInt32LE(endAt + 16);
  const entries: Array<{ name: string; size: number }> = [];
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) return { ok: false, reason: `entry ${i + 1} of the directory is damaged` };
    const method = data.readUInt16LE(at + 10);
    const crc = data.readUInt32LE(at + 16);
    const compressed = data.readUInt32LE(at + 20);
    const size = data.readUInt32LE(at + 24);
    const nameLength = data.readUInt16LE(at + 28);
    const extra = data.readUInt16LE(at + 30);
    const comment = data.readUInt16LE(at + 32);
    const local = data.readUInt32LE(at + 42);
    const name = data.toString("utf8", at + 46, at + 46 + nameLength);
    if (local + 30 > data.length || data.readUInt32LE(local) !== 0x04034b50) return { ok: false, reason: `${name} has no header where the directory says` };
    const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
    if (start + compressed > data.length) return { ok: false, reason: `${name} runs past the end of the file` };
    const body = data.subarray(start, start + compressed);
    let content: Buffer;
    try { content = method === 8 ? inflateRawSync(body) : body; } catch { return { ok: false, reason: `${name} does not unpack` }; }
    if (content.length !== size) return { ok: false, reason: `${name} unpacks to the wrong size` };
    if (crc32(content) !== crc) return { ok: false, reason: `${name} does not match its checksum` };
    entries.push({ name, size });
    at += 46 + nameLength + extra + comment;
  }
  return { ok: true, entries };
}

// ---------------------------------------------------------------------------------------------- the whole thing

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const sizeWords = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} bytes`);
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "project";

export type PackageResult = { ok: boolean; content: string; file?: string };

/**
 * Packages the folder into a zip in `outDir`, never over a zip that is there, then reads it back. The files sit at the
 * top of the zip (not inside a wrapper folder), which is what an upload to a static host or a shared link expects.
 */
export function packageProject(options: { source: string; label: string; outDir: string; shownOutDir: string; now: Date }): PackageResult {
  const { source, outDir, shownOutDir, now } = options;
  if (!existsSync(source) || !statSync(source).isDirectory()) return { ok: false, content: `${options.label} is not a folder, so nothing was packaged.` };
  const collected = collect(source);
  if (!collected.ok) return { ok: false, content: collected.reason };
  const { found } = collected;
  if (found.files.length === 0) return { ok: false, content: `${options.label} has nothing to package once dependencies, caches and secrets are left out. Nothing was packaged.` };

  mkdirSync(outDir, { recursive: true });
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  let name = `${slug(path.basename(source))}-${day}.zip`;
  for (let n = 2; existsSync(path.join(outDir, name)); n += 1) name = `${slug(path.basename(source))}-${day}-${n}.zip`;
  const target = path.join(outDir, name);

  let written: { entries: number; bytes: number };
  try { written = writeZip(target, found.files); } catch (error) {
    rmSync(target, { force: true });
    return { ok: false, content: `The zip could not be written (${error instanceof Error ? error.message : "an error"}), so nothing was packaged.` };
  }
  const back = readZip(target);
  if (!back.ok) {
    rmSync(target, { force: true });
    return { ok: false, content: `The zip was written but did not read back: ${back.reason}. It was removed, so nothing was packaged.` };
  }
  if (back.entries.length !== found.files.length || back.entries.some((entry, index) => entry.name !== found.files[index].relative || entry.size !== found.files[index].size)) {
    rmSync(target, { force: true });
    return { ok: false, content: "The zip read back with different files than were put in. It was removed, so nothing was packaged." };
  }

  const left: string[] = [];
  for (const [folder, count] of found.skippedFolders) left.push(`${folder}${count > 1 ? ` (${count} places)` : ""}`);
  if (found.skippedLinks > 0) left.push(`${plural(found.skippedLinks, "link")}`);
  const secrets = found.secrets.length > 0
    ? ` Left out because they look like secrets: ${found.secrets.slice(0, 8).map((secret) => `${secret.relative} (${secret.why})`).join(", ")}${found.secrets.length > 8 ? `, and ${found.secrets.length - 8} more` : ""}. A host that needs them should have them set there, not uploaded.`
    : "";
  return {
    ok: true,
    file: path.posix.join(shownOutDir.replace(/\\/g, "/"), name),
    content: `Packaged ${options.label} into ${path.posix.join(shownOutDir.replace(/\\/g, "/"), name)}: ${plural(back.entries.length, "file")}, ${sizeWords(found.totalBytes)} unpacked, ${sizeWords(written.bytes)} zipped. `
      + `Checked: the zip was opened again and every file read back with its size and checksum matching.`
      + `${left.length > 0 ? ` Left out because they are rebuilt: ${left.join(", ")}.` : ""}${secrets}`
  };
}
