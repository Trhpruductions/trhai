import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { dataFile } from "./dataDirectory.js";
import { readProtectedJsonFile, writeProtectedJsonFile, sameSecret } from "./protectedJson.js";

const secretFile = () => dataFile("unreal-bridge.json");

type StoredBridgeSecret = {
  secret?: unknown;
  createdAt?: unknown;
};

/** Returns the persistent, locally protected credential for the Unreal bridge. */
export function unrealBridgeSecret(): string {
  const file = secretFile();

  if (existsSync(file)) {
    const stored = readProtectedJsonFile(file) as StoredBridgeSecret | null;

    if (typeof stored?.secret === "string" && stored.secret.length >= 32) {
      return stored.secret;
    }

    throw new Error("The stored Unreal Bridge credential is invalid. Refusing to replace it.");
  }

  mkdirSync(path.dirname(file), { recursive: true });

  const secret = randomBytes(32).toString("base64url");
  writeProtectedJsonFile(file, {
    secret,
    createdAt: new Date().toISOString()
  });

  return secret;
}

/** Validates a bridge credential without exposing the stored secret. */
export function isValidUnrealBridgeSecret(candidate: unknown): boolean {
  if (typeof candidate !== "string" || candidate.length < 32 || candidate.length > 256) {
    return false;
  }

  return sameSecret(candidate, unrealBridgeSecret());
}
