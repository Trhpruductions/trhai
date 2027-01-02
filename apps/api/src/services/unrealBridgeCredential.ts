import { spawn } from "node:child_process";
import { existsSync, mkdirSync, renameSync, writeFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { unrealBridgeSecret } from "./unrealBridgeAuth.js";

/** The one port the Unreal plugin talks to (it is written into the plugin). */
export const unrealBridgePort = 4000;

export type BridgeCredentialOptions = {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
};

/**
 * Whether this process is the one the plugin talks to, and so may write the credential it reads.
 *
 * There is one credential file per Windows user, outside the app's data folder. A second copy of the
 * app - a test stack with its own data folder - would otherwise replace the real one with its own
 * secret, and the plugin would be refused until the real app wrote it again.
 */
export function ownsUnrealBridge(options: BridgeCredentialOptions = {}): boolean {
  const env = options.env ?? process.env;
  if ((options.platform ?? process.platform) !== "win32") return false;
  if (env.NODE_TEST_CONTEXT || env.TRHAI_UNREAL_BRIDGE?.trim().toLowerCase() === "off") return false;
  // A copy told to write a file of its own cannot replace the real one, on any port.
  if (env.TRHAI_UNREAL_BRIDGE_FILE?.trim()) return true;
  return Number(env.PORT ?? unrealBridgePort) === unrealBridgePort;
}

/**
 * Where the plugin reads it: %LOCALAPPDATA%\\TRHAI\\unreal-bridge.dpapi. A test copy names its own
 * file in TRHAI_UNREAL_BRIDGE_FILE and starts an editor told to read that one.
 */
export function unrealBridgeCredentialFile(env: NodeJS.ProcessEnv = process.env): string | null {
  const own = env.TRHAI_UNREAL_BRIDGE_FILE?.trim();
  if (own) return path.resolve(own);
  const localAppData = env.LOCALAPPDATA?.trim();
  return localAppData ? path.join(localAppData, "TRHAI", "unreal-bridge.dpapi") : null;
}

/** Keeps the file in step at start, but only for someone who has already used the bridge. */
export async function refreshUnrealBridgeCredential(options: BridgeCredentialOptions = {}): Promise<boolean> {
  const file = unrealBridgeCredentialFile(options.env);
  if (!ownsUnrealBridge(options) || !file || !existsSync(file)) return false;
  return provisionUnrealBridgeCredential();
}

/**
 * Provision a DPAPI CurrentUser-protected credential for the native Unreal plugin.
 * Plaintext is passed over stdin and is never written to disk. True when a new file was written.
 */
export async function provisionUnrealBridgeCredential(options: BridgeCredentialOptions = {}): Promise<boolean> {
  if (!ownsUnrealBridge(options)) {
    return false;
  }

  const destination = unrealBridgeCredentialFile(options.env ?? process.env);
  if (!destination) {
    throw new Error("LOCALAPPDATA is unavailable; cannot provision the Unreal Bridge credential.");
  }

  const secret = unrealBridgeSecret();
  const directory = path.dirname(destination);
  const temporary = `${destination}.tmp-${process.pid}`;

  const script = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$expected = [Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd())",
    "if (Test-Path -LiteralPath $env:TRHAI_BRIDGE_DPAPI_FILE) {",
    "  try {",
    "    $existing = [IO.File]::ReadAllBytes($env:TRHAI_BRIDGE_DPAPI_FILE)",
    "    $plain = [Security.Cryptography.ProtectedData]::Unprotect($existing, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)",
    "    if ([Convert]::ToBase64String($plain) -ceq [Convert]::ToBase64String($expected)) { [Console]::Out.Write('VALID'); exit 0 }",
    "  } catch { }",
    "}",
    "$protected = [Security.Cryptography.ProtectedData]::Protect($expected, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)",
    "[Console]::Out.Write([Convert]::ToBase64String($protected))"
  ].join("; ");

  mkdirSync(directory, { recursive: true });

  // Not spawnSync: PowerShell takes a second or two to start, and the server must keep answering.
  const output = await new Promise<string>((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], {
      windowsHide: true,
      timeout: 10000,
      env: { ...process.env, TRHAI_BRIDGE_DPAPI_FILE: destination }
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (part: string) => { stdout += part; });
    child.stderr.setEncoding("utf8").on("data", (part: string) => { stderr += part; });
    child.on("error", reject);
    child.on("close", (code) => (code === 0
      ? resolve(stdout.trim())
      : reject(new Error(`Windows DPAPI operation failed: ${stderr.trim() || "unknown PowerShell error"}`))));
    child.stdin.on("error", () => { /* The exit code says what happened. */ });
    child.stdin.end(secret);
  });

  if (output === "VALID") return false;

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(output)) {
    throw new Error("Windows DPAPI returned an invalid encrypted credential.");
  }

  const encrypted = Buffer.from(output, "base64");
  if (encrypted.length < 32) {
    throw new Error("Windows DPAPI returned an unexpectedly short credential.");
  }

  try {
    writeFileSync(temporary, encrypted, { mode: 0o600 });
    renameSync(temporary, destination);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // Preserve the original write/rename error.
    }
    throw error;
  }

  return true;
}
