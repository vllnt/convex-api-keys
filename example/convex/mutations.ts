import { v } from "convex/values";

import { mutation } from "./_generated/server.js";
import { apiKeys, defaultKeys, pubKeys } from "./clients.js";
import { jsonValue, passThrough } from "./validators.js";

export const createKey = mutation({
  args: {
    env: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    metadata: v.optional(jsonValue),
    name: v.string(),
    ownerId: v.string(),
    remaining: v.optional(v.number()),
    scopes: v.optional(v.array(v.string())),
    tags: v.optional(v.array(v.string())),
    type: v.optional(v.union(v.literal("secret"), v.literal("publishable"))),
  },
  handler: async (ctx, args) => {
    return await apiKeys.create(ctx, args);
  },
  returns: v.object({
    key: v.string(),
    keyId: v.string(),
  }),
});

export const createPubKey = mutation({
  args: {
    env: v.optional(v.string()),
    name: v.string(),
    ownerId: v.string(),
  },
  handler: async (ctx, args) => {
    return await pubKeys.create(ctx, args);
  },
  returns: v.object({
    key: v.string(),
    keyId: v.string(),
  }),
});

export const validateKey = mutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    return await apiKeys.validate(ctx, { key });
  },
  returns: passThrough,
});

export const revokeKey = mutation({
  args: { keyId: v.string(), ownerId: v.string() },
  handler: async (ctx, { keyId, ownerId }) => {
    await apiKeys.revoke(ctx, { keyId, ownerId });
    return null;
  },
  returns: v.null(),
});

export const revokeByTag = mutation({
  args: {
    ownerId: v.string(),
    tag: v.string(),
  },
  handler: async (ctx, args) => {
    return await apiKeys.revokeByTag(ctx, args);
  },
  returns: passThrough,
});

export const rotateKey = mutation({
  args: {
    gracePeriodMs: v.optional(v.number()),
    keyId: v.string(),
    ownerId: v.string(),
  },
  handler: async (ctx, args) => {
    return await apiKeys.rotate(ctx, args);
  },
  returns: passThrough,
});

export const updateKey = mutation({
  args: {
    keyId: v.string(),
    metadata: v.optional(jsonValue),
    name: v.optional(v.string()),
    ownerId: v.string(),
    scopes: v.optional(v.array(v.string())),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    await apiKeys.update(ctx, args);
    return null;
  },
  returns: v.null(),
});

export const disableKey = mutation({
  args: { keyId: v.string(), ownerId: v.string() },
  handler: async (ctx, { keyId, ownerId }) => {
    await apiKeys.disable(ctx, { keyId, ownerId });
    return null;
  },
  returns: v.null(),
});

export const enableKey = mutation({
  args: { keyId: v.string(), ownerId: v.string() },
  handler: async (ctx, { keyId, ownerId }) => {
    await apiKeys.enable(ctx, { keyId, ownerId });
    return null;
  },
  returns: v.null(),
});

export const createDefaultKey = mutation({
  args: {
    name: v.string(),
    ownerId: v.string(),
  },
  handler: async (ctx, args) => {
    return await defaultKeys.create(ctx, args);
  },
  returns: v.object({
    key: v.string(),
    keyId: v.string(),
  }),
});

export const configureKeys = mutation({
  args: {
    cleanupIntervalMs: v.optional(v.number()),
    defaultExpiryMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await apiKeys.configure(ctx, args);
    return null;
  },
  returns: v.null(),
});
