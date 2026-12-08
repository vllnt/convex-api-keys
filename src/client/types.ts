import type { KeyStatus, KeyType } from "../shared.js";

/** Options for `ApiKeys.create`. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- published interface; a type alias would drop declaration merging for consumers
export interface CreateKeyOptions {
  env?: string;
  expiresAt?: number;
  metadata?: Record<string, unknown>;
  name: string;
  ownerId: string;
  remaining?: number;
  scopes?: string[];
  tags?: string[];
  type?: KeyType;
}

/** Result of `ApiKeys.create`: the new key's id and its raw value, returned once. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- published interface; a type alias would drop declaration merging for consumers
export interface CreateKeyResult {
  key: string;
  keyId: string;
}

/** `validate` result for a usable key. */
export type ValidationSuccess = {
  env: string;
  keyId: string;
  metadata?: Record<string, unknown>;
  ownerId: string;
  remaining?: number;
  scopes: string[];
  tags: string[];
  type: KeyType;
  valid: true;
};

/** Why `validate` rejected a key. */
export type ValidationFailureReason =
  "disabled" | "exhausted" | "expired" | "malformed" | "not_found" | "revoked";

/** `validate` result for an unusable key. */
export type ValidationFailure = {
  reason: ValidationFailureReason;
  valid: false;
};

/** Result of `ApiKeys.validate`; narrow on `valid`. */
export type ValidationResult = ValidationFailure | ValidationSuccess;

/** One key as returned by `list` and `listByTag`, without the raw key or hash. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- published interface; a type alias would drop declaration merging for consumers
export interface KeyMetadata {
  createdAt: number;
  env: string;
  expiresAt?: number;
  keyId: string;
  lastUsedAt?: number;
  lookupPrefix: string;
  metadata?: Record<string, unknown>;
  name: string;
  remaining?: number;
  scopes: string[];
  status: KeyStatus;
  tags: string[];
  type: KeyType;
}

/** Result of `ApiKeys.getUsage`. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- published interface; a type alias would drop declaration merging for consumers
export interface UsageStats {
  remaining?: number;
  total: number;
}

/** Result of `ApiKeys.rotate`: the replacement key and when the old one stops working. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- published interface; a type alias would drop declaration merging for consumers
export interface RotateResult {
  newKey: string;
  newKeyId: string;
  oldKeyExpiresAt: number;
}

export type { KeyStatus, KeyType } from "../shared.js";
