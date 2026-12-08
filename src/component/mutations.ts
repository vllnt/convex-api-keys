import { ShardedCounter } from "@convex-dev/sharded-counter";
import { type ObjectType, v } from "convex/values";

import { createLogger } from "../log.js";
import {
  KEY_PREFIX_SEPARATOR,
  KEY_TYPE,
  type KeyType,
  MAX_STRING_LENGTH,
  sha256Hex,
  TERMINAL_STATUSES,
  validateEnvironment,
  validateKeyPrefix,
  validateNonEmpty,
  validateSizeLimits,
  validateTag,
  validateTags,
} from "../shared.js";

import { components } from "./_generated/api.js";
import type { Doc, Id } from "./_generated/dataModel.js";
import {
  type DatabaseReader,
  type DatabaseWriter,
  mutation,
} from "./_generated/server.js";
import { findKey, type KeyLookup, requireOwnedKey } from "./lookup.js";
import { jsonValue } from "./validators.js";

const log = createLogger("api-keys");

const counter = new ShardedCounter(components.shardedCounter);

function generateRandomHex(length: number): string {
  const bytes = new Uint8Array(length / 2);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** A new raw key and the stored parts derived from it. */
async function mintKey(
  prefix: string,
  type: KeyType,
  environment: string,
): Promise<{ hash: string; lookupPrefix: string; rawKey: string }> {
  const typeShort = type === "publishable" ? "pub" : "secret";
  const lookupPrefix = generateRandomHex(8);
  const secretHex = generateRandomHex(64);
  const rawKey = [prefix, typeShort, environment, lookupPrefix, secretHex].join(
    KEY_PREFIX_SEPARATOR,
  );
  const hash = await sha256Hex(rawKey);
  return { hash, lookupPrefix, rawKey };
}

const createArgs = {
  env: v.optional(v.string()),
  expiresAt: v.optional(v.number()),
  keyPrefix: v.optional(v.string()),
  metadata: v.optional(jsonValue),
  name: v.string(),
  ownerId: v.string(),
  remaining: v.optional(v.number()),
  scopes: v.optional(v.array(v.string())),
  tags: v.optional(v.array(v.string())),
  type: v.optional(KEY_TYPE),
};

function validateCreateLimits(args: ObjectType<typeof createArgs>): void {
  validateNonEmpty("ownerId", args.ownerId);
  validateNonEmpty("name", args.name);
  if (args.ownerId.length > MAX_STRING_LENGTH) {
    throw new Error(`ownerId must be <= ${MAX_STRING_LENGTH} characters`);
  }
  // NaN and Infinity never compare as expired, so reject them explicitly.
  if (
    args.expiresAt !== undefined &&
    !(Number.isFinite(args.expiresAt) && args.expiresAt > Date.now())
  ) {
    throw new Error("expiresAt must be in the future (finite timestamp)");
  }
  if (
    args.remaining !== undefined &&
    !(Number.isInteger(args.remaining) && args.remaining > 0)
  ) {
    throw new Error("remaining must be > 0 (finite integer)");
  }
  if (args.tags) {
    validateTags(args.tags);
  }
}

/** Checks `create` arguments in main's order and fills in the defaults. */
type CreateSettings = { environment: string; prefix: string; type: KeyType };

function createSettings(args: ObjectType<typeof createArgs>): CreateSettings {
  validateCreateLimits(args);
  const prefix = args.keyPrefix ?? "vk";
  validateKeyPrefix(prefix);
  const environment = args.env ?? "live";
  validateEnvironment(environment);
  validateSizeLimits(args);
  return { environment, prefix, type: args.type ?? "secret" };
}

/** Mints a key and inserts its row; returns the id and the raw key. */
async function insertNewKey(
  db: DatabaseWriter,
  args: ObjectType<typeof createArgs>,
  settings: CreateSettings,
): Promise<{ keyId: Id<"apiKeys">; rawKey: string }> {
  const { environment, prefix, type } = settings;
  const { hash, lookupPrefix, rawKey } = await mintKey(
    prefix,
    type,
    environment,
  );
  const keyId = await db.insert("apiKeys", {
    env: environment,
    hash,
    keyPrefix: prefix,
    lookupPrefix,
    name: args.name,
    ownerId: args.ownerId,
    scopes: args.scopes ?? [],
    status: "active",
    tags: args.tags ?? [],
    type,
    ...(args.expiresAt === undefined ? {} : { expiresAt: args.expiresAt }),
    ...(args.metadata === undefined ? {} : { metadata: args.metadata }),
    ...(args.remaining === undefined ? {} : { remaining: args.remaining }),
  });
  return { keyId, rawKey };
}

export const create = mutation({
  args: createArgs,
  handler: async (ctx, args) => {
    const settings = createSettings(args);
    const { keyId, rawKey } = await insertNewKey(ctx.db, args, settings);
    const { ownerId } = args;
    const { environment, type } = settings;
    // eslint-disable-next-line perfectionist/sort-objects -- log field order is visible in Convex logs; keep main's order
    log.info("key.created", { keyId, ownerId, type, env: environment });
    return { key: rawKey, keyId };
  },
  returns: v.object({
    key: v.string(),
    keyId: v.id("apiKeys"),
  }),
});

const LAST_USED_AT_THROTTLE_MS = 60_000;

/** Statuses that `validate` refuses as stored, without a write. */
const REFUSED_STATUSES: ReadonlySet<string> = new Set([
  "disabled",
  "exhausted",
  "expired",
  "revoked",
]);

type ValidationFailure = { reason: string; valid: false };

/**
 * The failure for a key that has run out of time or uses; marks a key past
 * `expiresAt` or past its grace window as expired, and a key with no uses
 * left as exhausted.
 */
async function lapsedRefusal(
  db: DatabaseWriter,
  key: Doc<"apiKeys">,
  now: number,
): Promise<undefined | ValidationFailure> {
  if (key.expiresAt && key.expiresAt <= now) {
    await db.patch("apiKeys", key._id, { status: "expired" });
    log.info("key.expired", { keyId: key._id });
    return { reason: "expired", valid: false };
  }
  if (
    key.status === "rotating" &&
    key.gracePeriodEnd &&
    key.gracePeriodEnd <= now
  ) {
    await db.patch("apiKeys", key._id, { status: "expired" });
    log.info("key.expired", { keyId: key._id, reason: "grace_period_ended" });
    return { reason: "expired", valid: false };
  }
  if (key.remaining !== undefined && key.remaining <= 0) {
    await db.patch("apiKeys", key._id, { status: "exhausted" });
    log.info("key.exhausted", { keyId: key._id });
    return { reason: "exhausted", valid: false };
  }
  return undefined;
}

/** The failure for a key that `validate` must refuse, or undefined. */
async function refusal(
  db: DatabaseWriter,
  key: Doc<"apiKeys">,
  now: number,
): Promise<undefined | ValidationFailure> {
  if (REFUSED_STATUSES.has(key.status)) {
    log.info("key.validate_failed", { keyId: key._id, reason: key.status });
    return { reason: key.status, valid: false };
  }
  return await lapsedRefusal(db, key, now);
}

/** The failure for a key string that is malformed or matches no key. */
function lookupFailure(
  lookup: Extract<KeyLookup, { found: false }>,
): ValidationFailure {
  log.info("key.validate_failed", {
    reason: lookup.reason,
    ...(lookup.lookupPrefix === undefined
      ? {}
      : { lookupPrefix: lookup.lookupPrefix }),
  });
  return { reason: lookup.reason, valid: false };
}

/** Counts one use: updates `remaining`, `status` and `lastUsedAt` as needed. */
async function recordUse(
  db: DatabaseWriter,
  key: Doc<"apiKeys">,
  now: number,
): Promise<number | undefined> {
  const newRemaining =
    key.remaining === undefined ? undefined : key.remaining - 1;
  const shouldUpdateLastUsed =
    !key.lastUsedAt || now - key.lastUsedAt >= LAST_USED_AT_THROTTLE_MS;

  const patch: Partial<Doc<"apiKeys">> = {};
  if (newRemaining !== undefined) {
    patch.remaining = newRemaining;
    if (newRemaining === 0) {
      patch.status = "exhausted";
    }
  }
  if (shouldUpdateLastUsed) {
    patch.lastUsedAt = now;
  }
  if (Object.keys(patch).length > 0) {
    await db.patch("apiKeys", key._id, patch);
  }
  if (newRemaining === 0) {
    log.info("key.exhausted", { keyId: key._id });
  }
  return newRemaining;
}

/** The success result for `key`; logs the use. */
function validated(key: Doc<"apiKeys">, remaining: number | undefined) {
  log.info("key.validated", { keyId: key._id, ownerId: key.ownerId });
  return {
    env: key.env,
    keyId: key._id,
    ownerId: key.ownerId,
    scopes: key.scopes,
    tags: key.tags,
    type: key.type,
    valid: true as const,
    ...(key.metadata === undefined ? {} : { metadata: key.metadata }),
    ...(remaining === undefined ? {} : { remaining }),
  };
}

export const validate = mutation({
  args: {
    key: v.string(),
  },
  handler: async (ctx, { key }) => {
    const lookup = await findKey(ctx.db, key);
    if (!lookup.found) {
      return lookupFailure(lookup);
    }
    const matchedKey = lookup.key;
    const now = Date.now();
    const refused = await refusal(ctx.db, matchedKey, now);
    if (refused) {
      return refused;
    }
    const newRemaining = await recordUse(ctx.db, matchedKey, now);
    await counter.add(ctx, matchedKey._id, 1);
    return validated(matchedKey, newRemaining);
  },
  returns: v.union(
    v.object({
      env: v.string(),
      keyId: v.id("apiKeys"),
      metadata: v.optional(jsonValue),
      ownerId: v.string(),
      remaining: v.optional(v.number()),
      scopes: v.array(v.string()),
      tags: v.array(v.string()),
      type: KEY_TYPE,
      valid: v.literal(true),
    }),
    v.object({
      reason: v.string(),
      valid: v.literal(false),
    }),
  ),
});

export const revoke = mutation({
  args: {
    keyId: v.id("apiKeys"),
    ownerId: v.string(),
  },
  handler: async (ctx, { keyId, ownerId }) => {
    const key = await requireOwnedKey(ctx.db, keyId, ownerId);
    // Revoked, expired and exhausted keys are final: revoking one changes nothing.
    if (TERMINAL_STATUSES.has(key.status)) {
      return null;
    }
    await ctx.db.patch("apiKeys", keyId, {
      revokedAt: Date.now(),
      status: "revoked",
    });
    log.info("key.revoked", { keyId, ownerId });
    return null;
  },
  returns: v.null(),
});

/** Keys of `ownerId` with `status`, through the owner/status index. */
async function ownerKeysWithStatus(
  db: DatabaseReader,
  ownerId: string,
  status: "active" | "disabled" | "rotating",
): Promise<Doc<"apiKeys">[]> {
  return await db
    .query("apiKeys")
    .withIndex("by_owner_status", (q) =>
      q.eq("ownerId", ownerId).eq("status", status),
    )
    .collect();
}

export const revokeByTag = mutation({
  args: {
    ownerId: v.string(),
    tag: v.string(),
  },
  handler: async (ctx, { ownerId, tag }) => {
    validateTag(tag);
    const allKeys = [
      ...(await ownerKeysWithStatus(ctx.db, ownerId, "active")),
      ...(await ownerKeysWithStatus(ctx.db, ownerId, "rotating")),
      ...(await ownerKeysWithStatus(ctx.db, ownerId, "disabled")),
    ];
    let revokedCount = 0;
    const now = Date.now();
    for (const key of allKeys) {
      if (key.tags.includes(tag)) {
        await ctx.db.patch("apiKeys", key._id, {
          revokedAt: now,
          status: "revoked",
        });
        revokedCount++;
      }
    }
    // eslint-disable-next-line perfectionist/sort-objects -- log field order is visible in Convex logs; keep main's order
    log.info("key.bulk_revoked", { ownerId, tag, revokedCount });
    return { revokedCount };
  },
  returns: v.object({ revokedCount: v.number() }),
});

const MIN_GRACE_PERIOD_MS = 60_000;
const MAX_GRACE_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_GRACE_PERIOD_MS = 3_600_000;

/** Throws unless `key` may be rotated at `now`. */
function requireRotatable(key: Doc<"apiKeys">, now: number): void {
  if (TERMINAL_STATUSES.has(key.status)) {
    throw new Error("cannot rotate a terminal key");
  }
  if (key.status !== "active") {
    throw new Error("can only rotate active keys");
  }
  if (key.remaining !== undefined) {
    throw new Error("cannot rotate finite-use keys");
  }
  if (key.expiresAt !== undefined && key.expiresAt <= now) {
    throw new Error("cannot rotate an expired key");
  }
}

/** When the old key stops working: `now + gracePeriodMs`, capped at its expiry. */
function gracePeriodEndFor(
  key: Doc<"apiKeys">,
  now: number,
  gracePeriodMs: number,
): number {
  // Written so NaN fails the range check instead of slipping past it.
  if (!(
    gracePeriodMs >= MIN_GRACE_PERIOD_MS && gracePeriodMs <= MAX_GRACE_PERIOD_MS
  )) {
    throw new Error(
      `gracePeriodMs must be between ${MIN_GRACE_PERIOD_MS} (60s) and ${MAX_GRACE_PERIOD_MS} (30 days)`,
    );
  }
  return Math.min(
    now + gracePeriodMs,
    key.expiresAt ?? Number.POSITIVE_INFINITY,
  );
}

/** Inserts the active key that replaces `oldKey`, with a new secret. */
async function insertReplacement(
  db: DatabaseWriter,
  oldKey: Doc<"apiKeys">,
): Promise<{ newKeyId: Id<"apiKeys">; rawKey: string }> {
  const { hash, lookupPrefix, rawKey } = await mintKey(
    oldKey.keyPrefix,
    oldKey.type,
    oldKey.env,
  );
  const newKeyId = await db.insert("apiKeys", {
    env: oldKey.env,
    hash,
    keyPrefix: oldKey.keyPrefix,
    lookupPrefix,
    name: oldKey.name,
    ownerId: oldKey.ownerId,
    rotatedFromId: oldKey._id,
    scopes: oldKey.scopes,
    status: "active",
    tags: oldKey.tags,
    type: oldKey.type,
    ...(oldKey.expiresAt === undefined ? {} : { expiresAt: oldKey.expiresAt }),
    ...(oldKey.metadata === undefined ? {} : { metadata: oldKey.metadata }),
  });
  return { newKeyId, rawKey };
}

export const rotate = mutation({
  args: {
    gracePeriodMs: v.optional(v.number()),
    keyId: v.id("apiKeys"),
    ownerId: v.string(),
  },
  handler: async (ctx, args) => {
    const oldKey = await requireOwnedKey(ctx.db, args.keyId, args.ownerId);
    const now = Date.now();
    requireRotatable(oldKey, now);
    const gracePeriodEnd = gracePeriodEndFor(
      oldKey,
      now,
      args.gracePeriodMs ?? DEFAULT_GRACE_PERIOD_MS,
    );
    await ctx.db.patch("apiKeys", args.keyId, {
      gracePeriodEnd,
      status: "rotating",
    });

    const { newKeyId, rawKey } = await insertReplacement(ctx.db, oldKey);
    log.info("key.rotated", {
      keyId: args.keyId,
      newKeyId,
      ownerId: oldKey.ownerId,
    });
    return { newKey: rawKey, newKeyId, oldKeyExpiresAt: gracePeriodEnd };
  },
  returns: v.object({
    newKey: v.string(),
    newKeyId: v.id("apiKeys"),
    oldKeyExpiresAt: v.number(),
  }),
});

export const update = mutation({
  args: {
    keyId: v.id("apiKeys"),
    metadata: v.optional(jsonValue),
    name: v.optional(v.string()),
    ownerId: v.string(),
    scopes: v.optional(v.array(v.string())),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { keyId, ownerId, ...updates }) => {
    const key = await requireOwnedKey(ctx.db, keyId, ownerId);
    if (TERMINAL_STATUSES.has(key.status)) {
      throw new Error("cannot update terminal key");
    }
    if (updates.name !== undefined) {
      validateNonEmpty("name", updates.name);
    }
    if (updates.tags) {
      validateTags(updates.tags);
    }
    validateSizeLimits(updates);

    const patch: Partial<Doc<"apiKeys">> = {};
    if (updates.name !== undefined) patch.name = updates.name;
    if (updates.scopes !== undefined) patch.scopes = updates.scopes;
    if (updates.tags !== undefined) patch.tags = updates.tags;
    if (updates.metadata !== undefined) patch.metadata = updates.metadata;

    if (Object.keys(patch).length > 0) {
      await ctx.db.patch("apiKeys", keyId, patch);
      // eslint-disable-next-line perfectionist/sort-objects -- log field order is visible in Convex logs; keep main's order
      log.info("key.updated", { keyId, ownerId, fields: Object.keys(patch) });
    }

    return null;
  },
  returns: v.null(),
});

export const disable = mutation({
  args: {
    keyId: v.id("apiKeys"),
    ownerId: v.string(),
  },
  handler: async (ctx, { keyId, ownerId }) => {
    const key = await requireOwnedKey(ctx.db, keyId, ownerId);
    if (key.status === "disabled") {
      return null;
    }
    if (key.status !== "active") {
      throw new Error("can only disable active keys");
    }
    await ctx.db.patch("apiKeys", keyId, { status: "disabled" });
    log.info("key.disabled", { keyId, ownerId });
    return null;
  },
  returns: v.null(),
});

export const enable = mutation({
  args: {
    keyId: v.id("apiKeys"),
    ownerId: v.string(),
  },
  handler: async (ctx, { keyId, ownerId }) => {
    const key = await requireOwnedKey(ctx.db, keyId, ownerId);
    if (key.status === "active") {
      return null;
    }
    if (key.status !== "disabled") {
      throw new Error("can only enable disabled keys");
    }
    await ctx.db.patch("apiKeys", keyId, { status: "active" });
    log.info("key.enabled", { keyId, ownerId });
    return null;
  },
  returns: v.null(),
});

function requirePositiveFinite(name: string, value: number | undefined): void {
  if (value !== undefined && !(Number.isFinite(value) && value > 0)) {
    throw new Error(`${name} must be > 0 (finite number)`);
  }
}

export const configure = mutation({
  // Both values are stored but not applied yet (issue #35 tracks an expired-key sweep).
  args: {
    cleanupIntervalMs: v.optional(v.number()),
    defaultExpiryMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    requirePositiveFinite("cleanupIntervalMs", args.cleanupIntervalMs);
    requirePositiveFinite("defaultExpiryMs", args.defaultExpiryMs);

    const existing = await ctx.db.query("config").first();
    const oldValues = existing
      ? {
          cleanupIntervalMs: existing.cleanupIntervalMs,
          defaultExpiryMs: existing.defaultExpiryMs,
        }
      : {};

    await (existing
      ? ctx.db.patch("config", existing._id, args)
      : ctx.db.insert("config", args));

    // eslint-disable-next-line perfectionist/sort-objects -- log field order is visible in Convex logs; keep main's order
    log.info("config.updated", { old: oldValues, new: args });
    return null;
  },
  returns: v.null(),
});
