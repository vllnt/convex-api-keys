import type {
  FunctionReference,
  FunctionReturnType,
  FunctionVisibility,
  OptionalRestArgs,
} from "convex/server";

import type { ComponentApi } from "../component/_generated/component.js";

import type {
  CreateKeyOptions,
  CreateKeyResult,
  KeyMetadata,
  KeyStatus,
  KeyType,
  RotateResult,
  UsageStats,
  ValidationResult,
} from "./types.js";

export type {
  CreateKeyOptions,
  CreateKeyResult,
  KeyMetadata,
  KeyStatus,
  KeyType,
  RotateResult,
  UsageStats,
  ValidationFailureReason,
  ValidationResult,
} from "./types.js";

/** Any Convex context that can run a mutation: a mutation, action or HTTP action `ctx`. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- published interface; a type alias would drop declaration merging for consumers
export interface RunMutationCtx {
  runMutation<
    TMutation extends FunctionReference<"mutation", FunctionVisibility>,
  >(
    mutation: TMutation,
    ...args: OptionalRestArgs<TMutation>
  ): Promise<FunctionReturnType<TMutation>>;
}

/** Any Convex context that can run a query: a query, mutation, action or HTTP action `ctx`. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- published interface; a type alias would drop declaration merging for consumers
export interface RunQueryCtx {
  runQuery<TQuery extends FunctionReference<"query", FunctionVisibility>>(
    query: TQuery,
    ...args: OptionalRestArgs<TQuery>
  ): Promise<FunctionReturnType<TQuery>>;
}

/** Options for `new ApiKeys(component, config)`. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- published interface; a type alias would drop declaration merging for consumers
export interface ApiKeysConfig {
  /** Key type when `create` gets no `type`. Default `"secret"`. */
  defaultType?: KeyType;
  /** First segment of every key created by this client; letters and digits only. Default `"vk"`. */
  prefix?: string;
}

/**
 * Client for the API keys component. Construct it once per mount with
 * `components.apiKeys` and call its methods from your own Convex functions.
 *
 * @example
 * ```ts
 * const apiKeys = new ApiKeys(components.apiKeys, { prefix: "myapp" });
 * ```
 *
 * @see https://oss.vllnt.com/packages/convex-api-keys
 */
export class ApiKeys {
  /** The mounted component API this client calls (`components.apiKeys`). */
  public component: ComponentApi;
  private readonly prefix: string;
  private readonly defaultType: KeyType;

  /**
   * Create a client for one mounted component.
   * @param component - The mounted component, `components.apiKeys`.
   * @param config - Key prefix and default key type.
   */
  constructor(component: ComponentApi, config?: ApiKeysConfig) {
    this.component = component;
    this.prefix = config?.prefix ?? "vk";
    this.defaultType = config?.defaultType ?? "secret";
  }

  /**
   * Create a key. Secret material is generated server-side; only its SHA-256
   * hash is stored.
   * @returns `{ keyId, key }`. `key` is the raw key and is returned only here.
   */
  async create(
    ctx: RunMutationCtx,
    options: CreateKeyOptions,
  ): Promise<CreateKeyResult> {
    const result = await ctx.runMutation(this.component.mutations.create, {
      env: options.env ?? "live",
      keyPrefix: this.prefix,
      name: options.name,
      ownerId: options.ownerId,
      type: options.type ?? this.defaultType,
      ...(options.expiresAt === undefined
        ? {}
        : { expiresAt: options.expiresAt }),
      ...(options.metadata === undefined ? {} : { metadata: options.metadata }),
      ...(options.remaining === undefined
        ? {}
        : { remaining: options.remaining }),
      ...(options.scopes === undefined ? {} : { scopes: options.scopes }),
      ...(options.tags === undefined ? {} : { tags: options.tags }),
    });

    // eslint-disable-next-line perfectionist/sort-objects -- the caller gets this object as is; keep the key order main returned
    return { keyId: result.keyId, key: result.key };
  }

  /**
   * Check a key and count one use (decrements `remaining` when set). Never
   * throws for a bad key.
   * @returns `{ valid: true, ...key fields }` or `{ valid: false, reason }`.
   */
  async validate(
    ctx: RunMutationCtx,
    args: { key: string },
  ): Promise<ValidationResult> {
    return (await ctx.runMutation(this.component.mutations.validate, {
      key: args.key,
    })) as ValidationResult;
  }

  /**
   * Permanently revoke a key owned by `ownerId`. Does nothing for a key that is
   * already `revoked`, `expired` or `exhausted`.
   */
  async revoke(
    ctx: RunMutationCtx,
    args: { keyId: string; ownerId: string },
  ): Promise<void> {
    await ctx.runMutation(this.component.mutations.revoke, {
      keyId: args.keyId,
      ownerId: args.ownerId,
    });
  }

  /**
   * Revoke every `active`, `rotating` or `disabled` key of `ownerId` that has `tag`.
   * @returns `{ revokedCount }`.
   */
  async revokeByTag(
    ctx: RunMutationCtx,
    args: { ownerId: string; tag: string },
  ): Promise<{ revokedCount: number }> {
    return await ctx.runMutation(this.component.mutations.revokeByTag, args);
  }

  /**
   * Create a replacement for an `active` unlimited-use key. The old key stays
   * valid for `gracePeriodMs` (default 1 hour, 60 s to 30 days), capped at its own expiry.
   * @returns `{ newKeyId, newKey, oldKeyExpiresAt }`.
   */
  async rotate(
    ctx: RunMutationCtx,
    args: { gracePeriodMs?: number; keyId: string; ownerId: string },
  ): Promise<RotateResult> {
    return await ctx.runMutation(this.component.mutations.rotate, {
      keyId: args.keyId,
      ownerId: args.ownerId,
      ...(args.gracePeriodMs === undefined
        ? {}
        : { gracePeriodMs: args.gracePeriodMs }),
    });
  }

  /**
   * Up to `limit` (default 100) keys of `ownerId`, optionally filtered by `env`
   * and `status`. No raw keys or hashes; no cursor.
   */
  async list(
    ctx: RunQueryCtx,
    args: { env?: string; limit?: number; ownerId: string; status?: KeyStatus },
  ): Promise<KeyMetadata[]> {
    return await ctx.runQuery(this.component.queries.list, args);
  }

  /** Up to `limit` (default 100) keys of `ownerId` that have `tag`. No cursor. */
  async listByTag(
    ctx: RunQueryCtx,
    args: { limit?: number; ownerId: string; tag: string },
  ): Promise<KeyMetadata[]> {
    return await ctx.runQuery(this.component.queries.listByTag, args);
  }

  /** Change `name`, `scopes`, `tags` or `metadata` of a key that is not final. */
  async update(
    ctx: RunMutationCtx,
    args: {
      keyId: string;
      metadata?: Record<string, unknown>;
      name?: string;
      ownerId: string;
      scopes?: string[];
      tags?: string[];
    },
  ): Promise<void> {
    await ctx.runMutation(this.component.mutations.update, {
      keyId: args.keyId,
      ownerId: args.ownerId,
      ...(args.metadata === undefined ? {} : { metadata: args.metadata }),
      ...(args.name === undefined ? {} : { name: args.name }),
      ...(args.scopes === undefined ? {} : { scopes: args.scopes }),
      ...(args.tags === undefined ? {} : { tags: args.tags }),
    });
  }

  /** Pause an `active` key; `validate` then returns `reason: "disabled"`. */
  async disable(
    ctx: RunMutationCtx,
    args: { keyId: string; ownerId: string },
  ): Promise<void> {
    await ctx.runMutation(this.component.mutations.disable, {
      keyId: args.keyId,
      ownerId: args.ownerId,
    });
  }

  /** Resume a `disabled` key. */
  async enable(
    ctx: RunMutationCtx,
    args: { keyId: string; ownerId: string },
  ): Promise<void> {
    await ctx.runMutation(this.component.mutations.enable, {
      keyId: args.keyId,
      ownerId: args.ownerId,
    });
  }

  /**
   * Stored status of the key matching `key`, or null for a malformed or
   * unknown key. Read-only: no usage count, no expiry update. `active` and
   * `rotating` still need `validate()` before the key is trusted.
   */
  async matchStatus(
    ctx: RunQueryCtx,
    args: { key: string },
  ): Promise<KeyStatus | null> {
    return await ctx.runQuery(this.component.queries.matchStatus, {
      key: args.key,
    });
  }

  /**
   * Usage count of a key owned by `ownerId`.
   * @returns `{ total, remaining? }`.
   */
  async getUsage(
    ctx: RunQueryCtx,
    args: { keyId: string; ownerId: string },
  ): Promise<UsageStats> {
    return await ctx.runQuery(this.component.queries.getUsage, {
      keyId: args.keyId,
      ownerId: args.ownerId,
    });
  }

  /**
   * Store `cleanupIntervalMs` and `defaultExpiryMs`. Not scoped by owner, so
   * gate it in your own code. Both are stored but not applied yet (see each
   * option).
   */
  async configure(
    ctx: RunMutationCtx,
    args: {
      /**
       * @deprecated Stored but not applied yet: no cleanup job runs. Issue #35
       * tracks a real expired-key sweep.
       */
      cleanupIntervalMs?: number;
      /**
       * @deprecated Stored but not applied yet: `create` does not set an expiry
       * from it; pass `expiresAt` to `create` instead.
       */
      defaultExpiryMs?: number;
    },
  ): Promise<void> {
    await ctx.runMutation(this.component.mutations.configure, args);
  }
}
