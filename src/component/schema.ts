import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import { KEY_STATUS, KEY_TYPE } from "../shared.js";

import { jsonValue } from "./validators.js";

export default defineSchema({
  apiKeys: defineTable({
    env: v.string(),
    expiresAt: v.optional(v.number()),
    gracePeriodEnd: v.optional(v.number()),
    hash: v.string(),
    keyPrefix: v.string(),
    lastUsedAt: v.optional(v.number()),
    lookupPrefix: v.string(),
    metadata: v.optional(jsonValue),
    name: v.string(),
    ownerId: v.string(),
    remaining: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    rotatedFromId: v.optional(v.id("apiKeys")),
    scopes: v.array(v.string()),
    status: KEY_STATUS,
    tags: v.array(v.string()),
    type: KEY_TYPE,
  })
    .index("by_lookup_prefix", ["lookupPrefix"])
    .index("by_owner_status", ["ownerId", "status"])
    .index("by_owner_env", ["ownerId", "env", "status"]),

  config: defineTable({
    cleanupIntervalMs: v.optional(v.number()),
    defaultExpiryMs: v.optional(v.number()),
  }),
});
