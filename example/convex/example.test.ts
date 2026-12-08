/// <reference types="vite/client" />
import shardedCounterTest from "@convex-dev/sharded-counter/test";
import { convexTest } from "convex-test";
import {
  afterEach,
  assert,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import { ApiKeys } from "../../src/client/index.js";
import testSupport, { register } from "../../src/test.js";

import { api, components } from "./_generated/api.js";

const modules = import.meta.glob("./**/*.ts");

const HOUR = 3_600_000;

test("published test support exposes registration assets", () => {
  expect(testSupport.register).toBe(register);
  expect(testSupport.schema).toBeDefined();
  expect(testSupport.modules).toBeDefined();
});

function setup() {
  const t = convexTest(undefined, modules);
  register(t, "apiKeys");
  shardedCounterTest.register(t, "apiKeys/shardedCounter");
  return t;
}

// ─── create ──────────────────────────────────────────────────────

describe("create", () => {
  test("creates a secret key with all options", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      env: "live",
      expiresAt: Date.now() + HOUR,
      metadata: { plan: "enterprise" },
      name: "Full Options",
      ownerId: "org_1",
      remaining: 1000,
      scopes: ["read:users", "write:orders"],
      tags: ["sdk", "v2"],
      type: "secret",
    });
    expect(created.key).toContain("myapp_secret_live_");
    expect(created.keyId).toBeDefined();
  });

  test("creates a publishable key via defaultType", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createPubKey, {
      name: "Pub Key",
      ownerId: "org_1",
    });
    expect(created.key).toContain("myapp_pub_live_");
  });

  test("rejects expiresAt in the past", async () => {
    const t = setup();
    await expect(
      t.mutation(api.mutations.createKey, {
        expiresAt: Date.now() - 1000,
        name: "Expired",
        ownerId: "org_1",
      }),
    ).rejects.toThrow("expiresAt must be in the future");
  });

  test("rejects remaining <= 0", async () => {
    const t = setup();
    await expect(
      t.mutation(api.mutations.createKey, {
        name: "Zero",
        ownerId: "org_1",
        remaining: 0,
      }),
    ).rejects.toThrow("remaining must be > 0");
  });

  test("rejects invalid tags", async () => {
    const t = setup();
    await expect(
      t.mutation(api.mutations.createKey, {
        name: "Bad Tags",
        ownerId: "org_1",
        tags: ["valid", "-invalid"],
      }),
    ).rejects.toThrow("Invalid tag");
  });

  test("creates key with default prefix (vk) and default type (secret)", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createDefaultKey, {
      name: "Default Config",
      ownerId: "org_1",
    });
    expect(created.key).toContain("vk_secret_live_");
  });
});

// ─── not found errors ────────────────────────────────────────────

// The "key not found" branches of revoke/rotate/update/disable/enable/getUsage
// need an id whose row is gone; src/component/component.test.ts covers them
// ("orphaned key identifiers").

// ─── test helper and client config ──────────────────────────────

describe("test helper and client config", () => {
  test("register(t) mounts the component as apiKeys by default", async () => {
    const t = convexTest(undefined, modules);
    register(t);
    shardedCounterTest.register(t, "apiKeys/shardedCounter");
    expect(
      await t.run((ctx) =>
        ctx.runQuery(components.apiKeys.queries.list, { ownerId: "org_1" }),
      ),
    ).toEqual([]);
    expect(await t.query(api.queries.listKeys, { ownerId: "org_1" })).toEqual(
      [],
    );
  });

  test("a client prefix with an underscore makes create throw Invalid keyPrefix", async () => {
    const t = setup();
    const client = new ApiKeys(components.apiKeys, { prefix: "a_b" });
    await expect(
      t.run((ctx) => client.create(ctx, { name: "k", ownerId: "org_1" })),
    ).rejects.toThrow(
      'Invalid keyPrefix "a_b": must match ^[a-zA-Z0-9]+$ (alphanumeric only, no underscores)',
    );
  });
});

// ─── validate ────────────────────────────────────────────────────

describe("validate", () => {
  test("validates a valid key and returns metadata", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      env: "live",
      metadata: { level: 1 },
      name: "Valid Key",
      ownerId: "org_1",
      scopes: ["read"],
      tags: ["test"],
    });
    const result = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    assert(result.valid);
    expect(result.ownerId).toBe("org_1");
    expect(result.scopes).toEqual(["read"]);
    expect(result.tags).toEqual(["test"]);
    expect(result.env).toBe("live");
    expect(result.type).toBe("secret");
    expect(result.metadata).toEqual({ level: 1 });
  });

  test("rejects malformed key (wrong segment count)", async () => {
    const t = setup();
    const result = await t.mutation(api.mutations.validateKey, {
      key: "not_a_valid_key",
    });
    expect(result).toEqual({ reason: "malformed", valid: false });
  });

  test("rejects malformed key (bad type segment)", async () => {
    const t = setup();
    const result = await t.mutation(api.mutations.validateKey, {
      key: "pre_badtype_live_12345678_" + "a".repeat(64),
    });
    expect(result).toEqual({ reason: "malformed", valid: false });
  });

  test("rejects malformed key (wrong lookupPrefix length)", async () => {
    const t = setup();
    const result = await t.mutation(api.mutations.validateKey, {
      key: "pre_secret_live_short_" + "a".repeat(64),
    });
    expect(result).toEqual({ reason: "malformed", valid: false });
  });

  test("rejects malformed key (wrong secret length)", async () => {
    const t = setup();
    const result = await t.mutation(api.mutations.validateKey, {
      key: "pre_secret_live_12345678_tooshort",
    });
    expect(result).toEqual({ reason: "malformed", valid: false });
  });

  test("rejects key with unknown lookupPrefix (not_found)", async () => {
    const t = setup();
    const result = await t.mutation(api.mutations.validateKey, {
      key: "myapp_secret_live_zzzzzzzz_" + "f".repeat(64),
    });
    expect(result).toEqual({ reason: "not_found", valid: false });
  });

  test("rejects key with correct lookupPrefix but wrong hash (not_found)", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Hash Mismatch",
      ownerId: "org_1",
    });
    // Extract the lookupPrefix from the real key, but swap the secret
    const parts = created.key.split("_");
    const fakeKey = [
      parts[0],
      parts[1],
      parts[2],
      parts[3],
      "b".repeat(64),
    ].join("_");
    const result = await t.mutation(api.mutations.validateKey, {
      key: fakeKey,
    });
    expect(result).toEqual({ reason: "not_found", valid: false });
  });

  test("rejects revoked key", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Revoke Me",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.revokeKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    const result = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    expect(result).toEqual({ reason: "revoked", valid: false });
  });

  test("rejects disabled key", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Disable Me",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.disableKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    const result = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    expect(result).toEqual({ reason: "disabled", valid: false });
  });
});

// ─── expiry ──────────────────────────────────────────────────────

describe("expiry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("rejects expired key", async () => {
    const t = setup();
    const now = Date.now();
    const created = await t.mutation(api.mutations.createKey, {
      expiresAt: now + HOUR,
      name: "Expiring",
      ownerId: "org_1",
    });

    // Valid before expiry
    let result = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    expect(result.valid).toBe(true);

    // Advance past expiry
    vi.advanceTimersByTime(HOUR + 1);

    result = await t.mutation(api.mutations.validateKey, { key: created.key });
    expect(result).toEqual({ reason: "expired", valid: false });
  });

  test("grace period expiry after rotation", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Rotate Grace",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.rotateKey, {
      gracePeriodMs: HOUR,
      keyId: created.keyId,
      ownerId: "org_1",
    });

    // Old key valid during grace period
    let result = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    expect(result.valid).toBe(true);

    // Advance past grace period
    vi.advanceTimersByTime(HOUR + 1);

    result = await t.mutation(api.mutations.validateKey, { key: created.key });
    expect(result).toEqual({ reason: "expired", valid: false });

    // Persisted terminal state must remain terminal on every later validation.
    result = await t.mutation(api.mutations.validateKey, { key: created.key });
    expect(result).toEqual({ reason: "expired", valid: false });
  });
});

// ─── finite-use / exhaustion ─────────────────────────────────────

describe("finite-use keys", () => {
  test("remaining counter decrements on each validate", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "3-use token",
      ownerId: "org_1",
      remaining: 3,
    });

    const r1 = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    assert(r1.valid);
    expect(r1.remaining).toBe(2);

    const r2 = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    assert(r2.valid);
    expect(r2.remaining).toBe(1);

    const r3 = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    assert(r3.valid);
    expect(r3.remaining).toBe(0);

    // 4th use: exhausted
    const r4 = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    expect(r4).toEqual({ reason: "exhausted", valid: false });
  });

  test("one-time token exhausts after single use", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "One-time",
      ownerId: "org_1",
      remaining: 1,
    });

    const r1 = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    assert(r1.valid);
    expect(r1.remaining).toBe(0);

    const r2 = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    expect(r2).toEqual({ reason: "exhausted", valid: false });
  });
});

// ─── disable / enable ────────────────────────────────────────────

describe("disable / enable", () => {
  test("disable then enable restores validation", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Toggle",
      ownerId: "org_1",
    });

    await t.mutation(api.mutations.disableKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    let result = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    expect(result).toEqual({ reason: "disabled", valid: false });

    await t.mutation(api.mutations.enableKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    result = await t.mutation(api.mutations.validateKey, { key: created.key });
    expect(result.valid).toBe(true);
  });

  test("disable already disabled key is idempotent", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Already Disabled",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.disableKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    // Second disable should not throw
    await t.mutation(api.mutations.disableKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
  });

  test("enable already active key is idempotent", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Already Active",
      ownerId: "org_1",
    });
    // Enable when already active should not throw
    await t.mutation(api.mutations.enableKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
  });

  test("disable non-active key throws", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Revoked",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.revokeKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.disableKey, {
        keyId: created.keyId,
        ownerId: "org_1",
      }),
    ).rejects.toThrow("can only disable active keys");
  });

  test("enable non-disabled key throws", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Revoked",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.revokeKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.enableKey, {
        keyId: created.keyId,
        ownerId: "org_1",
      }),
    ).rejects.toThrow("can only enable disabled keys");
  });
});

// ─── update ──────────────────────────────────────────────────────

describe("update", () => {
  test("updates name, scopes, tags, metadata", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Original",
      ownerId: "org_1",
      scopes: ["read"],
      tags: ["v1"],
    });

    await t.mutation(api.mutations.updateKey, {
      keyId: created.keyId,
      metadata: { updated: true },
      name: "Renamed",
      ownerId: "org_1",
      scopes: ["read", "write"],
      tags: ["v2"],
    });

    const keys = await t.query(api.queries.listKeys, { ownerId: "org_1" });
    const key = keys.find((k: { keyId: string }) => k.keyId === created.keyId);
    expect(key?.name).toBe("Renamed");
    expect(key?.scopes).toEqual(["read", "write"]);
    expect(key?.tags).toEqual(["v2"]);
    expect(key?.metadata).toEqual({ updated: true });
  });

  test("update with no changes is a no-op", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "No-Op",
      ownerId: "org_1",
    });
    // Should not throw
    await t.mutation(api.mutations.updateKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
  });

  test("update terminal key throws", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Terminal",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.revokeKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.updateKey, {
        keyId: created.keyId,
        name: "Can't",
        ownerId: "org_1",
      }),
    ).rejects.toThrow("cannot update terminal key");
  });

  test("update with invalid tags throws", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Bad Tags",
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.updateKey, {
        keyId: created.keyId,
        ownerId: "org_1",
        tags: ["-nope"],
      }),
    ).rejects.toThrow("Invalid tag");
  });
});

// ─── revoke ──────────────────────────────────────────────────────

describe("revoke", () => {
  test("revoking already revoked key is idempotent", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Double Revoke",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.revokeKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    // Second revoke should not throw
    await t.mutation(api.mutations.revokeKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
  });
});

// ─── revokeByTag ─────────────────────────────────────────────────

describe("revokeByTag", () => {
  test("bulk revokes keys matching tag", async () => {
    const t = setup();
    await t.mutation(api.mutations.createKey, {
      name: "Key A",
      ownerId: "org_1",
      tags: ["compromised"],
    });
    await t.mutation(api.mutations.createKey, {
      name: "Key B",
      ownerId: "org_1",
      tags: ["compromised"],
    });
    await t.mutation(api.mutations.createKey, {
      name: "Key C",
      ownerId: "org_1",
      tags: ["safe"],
    });

    const result = await t.mutation(api.mutations.revokeByTag, {
      ownerId: "org_1",
      tag: "compromised",
    });
    expect(result.revokedCount).toBe(2);

    const active = await t.query(api.queries.listKeys, {
      ownerId: "org_1",
      status: "active",
    });
    expect(active.length).toBe(1);
    expect(active[0]?.tags).toEqual(["safe"]);
  });

  test("revokeByTag with no matches returns 0", async () => {
    const t = setup();
    await t.mutation(api.mutations.createKey, {
      name: "No Match",
      ownerId: "org_1",
      tags: ["safe"],
    });
    const result = await t.mutation(api.mutations.revokeByTag, {
      ownerId: "org_1",
      tag: "nonexistent",
    });
    expect(result.revokedCount).toBe(0);
  });
});

// ─── rotate ──────────────────────────────────────────────────────

describe("rotate", () => {
  test("rotated key validates and old key enters grace period", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Rotate Me",
      ownerId: "org_1",
    });

    const rotated = await t.mutation(api.mutations.rotateKey, {
      gracePeriodMs: HOUR,
      keyId: created.keyId,
      ownerId: "org_1",
    });

    expect(rotated.newKey).toBeDefined();
    expect(rotated.newKeyId).toBeDefined();

    // New key validates
    const newResult = await t.mutation(api.mutations.validateKey, {
      key: rotated.newKey,
    });
    expect(newResult.valid).toBe(true);

    // Old key still valid during grace period
    const oldResult = await t.mutation(api.mutations.validateKey, {
      key: created.key,
    });
    expect(oldResult.valid).toBe(true);
  });

  test("rotates publishable keys with the publishable key shape", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Publishable",
      ownerId: "org_1",
      type: "publishable",
    });
    const rotated = await t.mutation(api.mutations.rotateKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    expect(rotated.newKey).toContain("_pub_");
  });

  test("rotated key preserves env (regression: was hardcoded to live)", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      env: "test",
      name: "Test Env",
      ownerId: "org_1",
    });

    const rotated = await t.mutation(api.mutations.rotateKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });

    expect(rotated.newKey).toContain("_test_");
    expect(rotated.newKey).not.toContain("_live_");

    const result = await t.mutation(api.mutations.validateKey, {
      key: rotated.newKey,
    });
    expect(result.valid).toBe(true);
  });

  test("cannot rotate a disabled or already-rotating key", async () => {
    const t = setup();
    const disabled = await t.mutation(api.mutations.createKey, {
      name: "Disabled",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.disableKey, {
      keyId: disabled.keyId,
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.rotateKey, {
        keyId: disabled.keyId,
        ownerId: "org_1",
      }),
    ).rejects.toThrow("can only rotate active keys");

    const rotating = await t.mutation(api.mutations.createKey, {
      name: "Rotating",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.rotateKey, {
      keyId: rotating.keyId,
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.rotateKey, {
        keyId: rotating.keyId,
        ownerId: "org_1",
      }),
    ).rejects.toThrow("can only rotate active keys");
  });

  test("cannot rotate a finite-use key because it would duplicate quota", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Finite",
      ownerId: "org_1",
      remaining: 3,
    });
    await expect(
      t.mutation(api.mutations.rotateKey, {
        keyId: created.keyId,
        ownerId: "org_1",
      }),
    ).rejects.toThrow("cannot rotate finite-use keys");
  });

  test("oldKeyExpiresAt honors an earlier absolute expiry", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const t = setup();
      const created = await t.mutation(api.mutations.createKey, {
        expiresAt: 2 * 60_000,
        name: "Expiring",
        ownerId: "org_1",
      });
      const rotated = await t.mutation(api.mutations.rotateKey, {
        gracePeriodMs: HOUR,
        keyId: created.keyId,
        ownerId: "org_1",
      });
      expect(rotated.oldKeyExpiresAt).toBe(2 * 60_000);
    } finally {
      vi.useRealTimers();
    }
  });

  test("cannot rotate a key past its absolute expiry", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const t = setup();
      const created = await t.mutation(api.mutations.createKey, {
        expiresAt: 2 * 60_000,
        name: "Expired before rotation",
        ownerId: "org_1",
      });
      vi.advanceTimersByTime(2 * 60_000);
      await expect(
        t.mutation(api.mutations.rotateKey, {
          keyId: created.keyId,
          ownerId: "org_1",
        }),
      ).rejects.toThrow("cannot rotate an expired key");
    } finally {
      vi.useRealTimers();
    }
  });

  test("cannot rotate a revoked key", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Revoked",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.revokeKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.rotateKey, {
        keyId: created.keyId,
        ownerId: "org_1",
      }),
    ).rejects.toThrow("cannot rotate a terminal key");
  });
});

// ─── list ────────────────────────────────────────────────────────

describe("list", () => {
  test("lists keys by owner", async () => {
    const t = setup();
    await t.mutation(api.mutations.createKey, {
      name: "Key A",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.createKey, {
      name: "Key B",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.createKey, {
      name: "Other",
      ownerId: "org_2",
    });

    const keys = await t.query(api.queries.listKeys, { ownerId: "org_1" });
    expect(keys.length).toBe(2);
  });

  test("filters by env", async () => {
    const t = setup();
    await t.mutation(api.mutations.createKey, {
      env: "live",
      name: "Live",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.createKey, {
      env: "test",
      name: "Test",
      ownerId: "org_1",
    });

    const live = await t.query(api.queries.listKeys, {
      env: "live",
      ownerId: "org_1",
    });
    expect(live.length).toBe(1);
    expect(live[0]?.env).toBe("live");
  });

  test("filters by env and status", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      env: "live",
      name: "Active Live",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.createKey, {
      env: "live",
      name: "Active Live 2",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.disableKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });

    const active = await t.query(api.queries.listKeys, {
      env: "live",
      ownerId: "org_1",
      status: "active",
    });
    expect(active.length).toBe(1);
  });

  test("filters by status only", async () => {
    const t = setup();
    await t.mutation(api.mutations.createKey, {
      name: "Active",
      ownerId: "org_1",
    });
    const toRevoke = await t.mutation(api.mutations.createKey, {
      name: "Revoked",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.revokeKey, {
      keyId: toRevoke.keyId,
      ownerId: "org_1",
    });

    const active = await t.query(api.queries.listKeys, {
      ownerId: "org_1",
      status: "active",
    });
    expect(active.length).toBe(1);
  });
});

// ─── listByTag ───────────────────────────────────────────────────

describe("listByTag", () => {
  test("lists keys matching a specific tag", async () => {
    const t = setup();
    await t.mutation(api.mutations.createKey, {
      name: "SDK Key",
      ownerId: "org_1",
      tags: ["sdk", "v2"],
    });
    await t.mutation(api.mutations.createKey, {
      name: "Admin Key",
      ownerId: "org_1",
      tags: ["admin"],
    });

    const sdkKeys = await t.query(api.queries.listByTag, {
      ownerId: "org_1",
      tag: "sdk",
    });
    expect(sdkKeys.length).toBe(1);
    expect(sdkKeys[0]?.name).toBe("SDK Key");
  });
});

// ─── matchStatus ─────────────────────────────────────────────────

describe("matchStatus", () => {
  test("reads the stored status through the client without counting usage", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Status",
      ownerId: "org_1",
    });
    expect(await t.query(api.queries.matchStatus, { key: created.key })).toBe(
      "active",
    );
    expect(await t.query(api.queries.matchStatus, { key: "nope" })).toBeNull();
    const usage = await t.query(api.queries.getUsage, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    expect(usage.total).toBe(0);
  });
});

// ─── getUsage ────────────────────────────────────────────────────

describe("getUsage", () => {
  test("returns total usage count", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Usage Key",
      ownerId: "org_1",
    });

    // Two validations
    await t.mutation(api.mutations.validateKey, { key: created.key });
    await t.mutation(api.mutations.validateKey, { key: created.key });

    const usage = await t.query(api.queries.getUsage, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    expect(usage.total).toBe(2);
  });

  test("returns remaining for finite-use keys", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Finite",
      ownerId: "org_1",
      remaining: 5,
    });
    await t.mutation(api.mutations.validateKey, { key: created.key });

    const usage = await t.query(api.queries.getUsage, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    expect(usage.remaining).toBe(4);
  });
});

// ─── shared.ts edge cases ────────────────────────────────────────

describe("parseKeyString edge cases", () => {
  test("rejects key with empty segment (5 parts but one empty)", async () => {
    const t = setup();
    const result = await t.mutation(api.mutations.validateKey, {
      key: "pre__live_12345678_" + "a".repeat(64),
    });
    expect(result).toEqual({ reason: "malformed", valid: false });
  });
});

// ─── configure ───────────────────────────────────────────────────

describe("configure", () => {
  test("sets and updates configuration", async () => {
    const t = setup();
    await t.mutation(api.mutations.configureKeys, {
      cleanupIntervalMs: 3_600_000,
      defaultExpiryMs: 86_400_000,
    });
    await t.mutation(api.mutations.configureKeys, {
      cleanupIntervalMs: 7_200_000,
    });
  });

  test("rejects negative cleanupIntervalMs", async () => {
    const t = setup();
    await expect(
      t.mutation(api.mutations.configureKeys, { cleanupIntervalMs: -1 }),
    ).rejects.toThrow("cleanupIntervalMs must be > 0");
  });

  test("rejects zero defaultExpiryMs", async () => {
    const t = setup();
    await expect(
      t.mutation(api.mutations.configureKeys, { defaultExpiryMs: 0 }),
    ).rejects.toThrow("defaultExpiryMs must be > 0");
  });
});

// ─── auth boundary (cross-tenant) ───────────────────────────────

describe("auth boundary", () => {
  test("revoke rejects wrong ownerId", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Auth Test",
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.revokeKey, {
        keyId: created.keyId,
        ownerId: "org_2",
      }),
    ).rejects.toThrow("unauthorized");
  });

  test("disable rejects wrong ownerId", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Auth Test",
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.disableKey, {
        keyId: created.keyId,
        ownerId: "org_2",
      }),
    ).rejects.toThrow("unauthorized");
  });

  test("enable rejects wrong ownerId", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Auth Test",
      ownerId: "org_1",
    });
    await t.mutation(api.mutations.disableKey, {
      keyId: created.keyId,
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.enableKey, {
        keyId: created.keyId,
        ownerId: "org_2",
      }),
    ).rejects.toThrow("unauthorized");
  });

  test("update rejects wrong ownerId", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Auth Test",
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.updateKey, {
        keyId: created.keyId,
        name: "Hacked",
        ownerId: "org_2",
      }),
    ).rejects.toThrow("unauthorized");
  });

  test("rotate rejects wrong ownerId", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Auth Test",
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.rotateKey, {
        keyId: created.keyId,
        ownerId: "org_2",
      }),
    ).rejects.toThrow("unauthorized");
  });

  test("getUsage rejects wrong ownerId", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Auth Test",
      ownerId: "org_1",
    });
    await expect(
      t.query(api.queries.getUsage, {
        keyId: created.keyId,
        ownerId: "org_2",
      }),
    ).rejects.toThrow("unauthorized");
  });
});

// ─── input validation ───────────────────────────────────────────

describe("input validation", () => {
  test("rejects env with underscores", async () => {
    const t = setup();
    await expect(
      t.mutation(api.mutations.createKey, {
        env: "live_test",
        name: "Bad Env",
        ownerId: "org_1",
      }),
    ).rejects.toThrow("Invalid env");
  });

  test("rejects metadata over 4KB", async () => {
    const t = setup();
    await expect(
      t.mutation(api.mutations.createKey, {
        metadata: { data: "x".repeat(5000) },
        name: "Big Meta",
        ownerId: "org_1",
      }),
    ).rejects.toThrow("metadata must be <= 4096 bytes");
  });

  test("rejects more than 50 scopes", async () => {
    const t = setup();
    const scopes = Array.from({ length: 51 }, (_, index) => `scope${index}`);
    await expect(
      t.mutation(api.mutations.createKey, {
        name: "Too Many Scopes",
        ownerId: "org_1",
        scopes,
      }),
    ).rejects.toThrow("scopes must have <= 50 entries");
  });

  test("rejects more than 20 tags", async () => {
    const t = setup();
    const tags = Array.from({ length: 21 }, (_, index) => `tag${index}`);
    await expect(
      t.mutation(api.mutations.createKey, {
        name: "Too Many Tags",
        ownerId: "org_1",
        tags,
      }),
    ).rejects.toThrow("tags must have <= 20 entries");
  });
});

// ─── gracePeriodMs bounds ───────────────────────────────────────

describe("gracePeriodMs bounds", () => {
  test("rejects gracePeriodMs below minimum (60s)", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Grace Test",
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.rotateKey, {
        gracePeriodMs: 59_999,
        keyId: created.keyId,
        ownerId: "org_1",
      }),
    ).rejects.toThrow("gracePeriodMs must be between");
  });

  test("rejects gracePeriodMs above maximum (30 days)", async () => {
    const t = setup();
    const created = await t.mutation(api.mutations.createKey, {
      name: "Grace Test",
      ownerId: "org_1",
    });
    await expect(
      t.mutation(api.mutations.rotateKey, {
        gracePeriodMs: 30 * 24 * 60 * 60 * 1000 + 1,
        keyId: created.keyId,
        ownerId: "org_1",
      }),
    ).rejects.toThrow("gracePeriodMs must be between");
  });
});
