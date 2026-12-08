import { ShardedCounter } from "@convex-dev/sharded-counter";
import { v } from "convex/values";

import { KEY_STATUS, KEY_TYPE, validateLimit } from "../shared.js";

import { components } from "./_generated/api.js";
import type { Doc } from "./_generated/dataModel.js";
import { query } from "./_generated/server.js";
import { findKey, requireOwnedKey } from "./lookup.js";
import { jsonValue } from "./validators.js";

const counter = new ShardedCounter(components.shardedCounter);

const DEFAULT_PAGE_SIZE = 100;

const keyItemValidator = v.object({
  createdAt: v.number(),
  env: v.string(),
  expiresAt: v.optional(v.number()),
  keyId: v.id("apiKeys"),
  lastUsedAt: v.optional(v.number()),
  lookupPrefix: v.string(),
  metadata: v.optional(jsonValue),
  name: v.string(),
  remaining: v.optional(v.number()),
  scopes: v.array(v.string()),
  status: KEY_STATUS,
  tags: v.array(v.string()),
  type: KEY_TYPE,
});

function mapKey(key: Doc<"apiKeys">) {
  return {
    createdAt: key._creationTime,
    env: key.env,
    keyId: key._id,
    lookupPrefix: key.lookupPrefix,
    name: key.name,
    scopes: key.scopes,
    status: key.status,
    tags: key.tags,
    type: key.type,
    ...(key.expiresAt === undefined ? {} : { expiresAt: key.expiresAt }),
    ...(key.lastUsedAt === undefined ? {} : { lastUsedAt: key.lastUsedAt }),
    ...(key.metadata === undefined ? {} : { metadata: key.metadata }),
    ...(key.remaining === undefined ? {} : { remaining: key.remaining }),
  };
}

/**
 * Read-only lookup of a key's stored status: the status of the key whose hash
 * matches `key`, or null when the string is malformed or matches no key. Lets
 * a caller refuse unknown, revoked, disabled, expired or exhausted keys
 * without running the `validate` mutation (no write, no usage count).
 *
 * The stored status is not re-evaluated: a key past `expiresAt`, or a
 * rotating key past its grace window, reads as `active` / `rotating` until
 * `validate` marks it expired. Treat `active` and `rotating` as "not yet checked"
 * and call `validate` before trusting the key.
 */
export const matchStatus = query({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const lookup = await findKey(ctx.db, key);
    return lookup.found ? lookup.key.status : null;
  },
  returns: v.union(KEY_STATUS, v.null()),
});

export const list = query({
  args: {
    env: v.optional(v.string()),
    limit: v.optional(v.number()),
    ownerId: v.string(),
    status: v.optional(KEY_STATUS),
  },
  handler: async (ctx, { env, limit, ownerId, status }) => {
    validateLimit(limit);
    const pageSize = limit ?? DEFAULT_PAGE_SIZE;
    let keysQuery;
    if (env !== undefined) {
      keysQuery = ctx.db.query("apiKeys").withIndex("by_owner_env", (q) => {
        const q2 = q.eq("ownerId", ownerId).eq("env", env);
        return status ? q2.eq("status", status) : q2;
      });
    } else if (status) {
      keysQuery = ctx.db
        .query("apiKeys")
        .withIndex("by_owner_status", (q) =>
          q.eq("ownerId", ownerId).eq("status", status),
        );
    } else {
      keysQuery = ctx.db
        .query("apiKeys")
        .withIndex("by_owner_status", (q) => q.eq("ownerId", ownerId));
    }

    const keys = await keysQuery.take(pageSize);
    return keys.map(mapKey);
  },
  returns: v.array(keyItemValidator),
});

export const listByTag = query({
  args: {
    limit: v.optional(v.number()),
    ownerId: v.string(),
    tag: v.string(),
  },
  handler: async (ctx, { limit, ownerId, tag }) => {
    validateLimit(limit);
    const pageSize = limit ?? DEFAULT_PAGE_SIZE;
    const matches: Doc<"apiKeys">[] = [];
    for await (const key of ctx.db
      .query("apiKeys")
      .withIndex("by_owner_status", (q) => q.eq("ownerId", ownerId))) {
      if (key.tags.includes(tag)) {
        matches.push(key);
        if (matches.length >= pageSize) {
          break;
        }
      }
    }
    return matches.map(mapKey);
  },
  returns: v.array(keyItemValidator),
});

export const getUsage = query({
  args: {
    keyId: v.id("apiKeys"),
    ownerId: v.string(),
  },
  handler: async (ctx, { keyId, ownerId }) => {
    const key = await requireOwnedKey(ctx.db, keyId, ownerId);
    const total = await counter.count(ctx, keyId);
    return {
      total,
      ...(key.remaining === undefined ? {} : { remaining: key.remaining }),
    };
  },
  returns: v.object({
    remaining: v.optional(v.number()),
    total: v.number(),
  }),
});
