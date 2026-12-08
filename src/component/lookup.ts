import { parseKeyString, sha256Hex, timingSafeEqual } from "../shared.js";

import type { Doc, Id } from "./_generated/dataModel.js";
import type { DatabaseReader } from "./_generated/server.js";

export type KeyLookup =
  | { found: false; lookupPrefix?: string; reason: "malformed" | "not_found" }
  | { found: true; key: Doc<"apiKeys"> };

/**
 * Finds the stored key whose hash matches a full key string. Shared by the
 * `validate` mutation and the read-only `matchStatus` query so both match the
 * same row the same way (lookup-prefix index, constant-time hash compare).
 */
export async function findKey(
  db: DatabaseReader,
  key: string,
): Promise<KeyLookup> {
  const parsed = parseKeyString(key);
  if (!parsed.valid) {
    return { found: false, reason: "malformed" };
  }
  const { lookupPrefix } = parsed;
  const candidates = await db
    .query("apiKeys")
    .withIndex("by_lookup_prefix", (q) => q.eq("lookupPrefix", lookupPrefix))
    .collect();
  if (candidates.length === 0) {
    return { found: false, lookupPrefix, reason: "not_found" };
  }
  const keyHash = await sha256Hex(key);
  const matched = candidates.find((candidate) =>
    timingSafeEqual(candidate.hash, keyHash),
  );
  return matched === undefined
    ? { found: false, lookupPrefix, reason: "not_found" }
    : { found: true, key: matched };
}

/** The key `keyId`, after checking that it exists and belongs to `ownerId`. */
export async function requireOwnedKey(
  db: DatabaseReader,
  keyId: Id<"apiKeys">,
  ownerId: string,
): Promise<Doc<"apiKeys">> {
  const key = await db.get("apiKeys", keyId);
  if (!key) {
    throw new Error("key not found");
  }
  if (key.ownerId !== ownerId) {
    throw new Error("unauthorized: key does not belong to owner");
  }
  return key;
}
