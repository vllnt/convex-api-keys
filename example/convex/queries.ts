import { v } from "convex/values";

import { KEY_STATUS } from "../../src/shared.js";

import { query } from "./_generated/server.js";
import { apiKeys } from "./clients.js";
import { passThrough } from "./validators.js";

export const listKeys = query({
  args: {
    env: v.optional(v.string()),
    ownerId: v.string(),
    status: v.optional(KEY_STATUS),
  },
  handler: async (ctx, args) => {
    return await apiKeys.list(ctx, args);
  },
  returns: passThrough,
});

export const listByTag = query({
  args: {
    ownerId: v.string(),
    tag: v.string(),
  },
  handler: async (ctx, args) => {
    return await apiKeys.listByTag(ctx, args);
  },
  returns: passThrough,
});

export const matchStatus = query({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    return await apiKeys.matchStatus(ctx, args);
  },
  returns: v.union(KEY_STATUS, v.null()),
});

export const getUsage = query({
  args: {
    keyId: v.string(),
    ownerId: v.string(),
  },
  handler: async (ctx, args) => {
    return await apiKeys.getUsage(ctx, args);
  },
  returns: passThrough,
});
