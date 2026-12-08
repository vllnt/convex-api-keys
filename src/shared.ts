import { v } from "convex/values";

export const KEY_TYPE = v.union(v.literal("secret"), v.literal("publishable"));
/** Key type, encoded in the key string as `secret` or `pub`. */
export type KeyType = "publishable" | "secret";

export const KEY_STATUS = v.union(
  v.literal("active"),
  v.literal("disabled"),
  v.literal("revoked"),
  v.literal("rotating"),
  v.literal("expired"),
  v.literal("exhausted"),
);
/** Stored key status. `revoked`, `expired` and `exhausted` are final. */
export type KeyStatus =
  "active" | "disabled" | "exhausted" | "expired" | "revoked" | "rotating";

export const TERMINAL_STATUSES: ReadonlySet<KeyStatus> = new Set([
  "revoked",
  "expired",
  "exhausted",
]);

export const TAG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9-]*$/;
export const KEY_PREFIX_PATTERN = /^[a-zA-Z0-9]+$/;
export const ENV_PATTERN = /^[a-zA-Z0-9-]+$/;

export const MAX_METADATA_SIZE = 4096;
export const MAX_SCOPES = 50;
export const MAX_TAGS = 20;
export const MAX_STRING_LENGTH = 256;

export function validateKeyPrefix(prefix: string): void {
  if (!KEY_PREFIX_PATTERN.test(prefix)) {
    throw new Error(
      `Invalid keyPrefix "${prefix}": must match ^[a-zA-Z0-9]+$ (alphanumeric only, no underscores)`,
    );
  }
  if (prefix.length > MAX_STRING_LENGTH) {
    throw new Error(`keyPrefix must be <= ${MAX_STRING_LENGTH} characters`);
  }
}

export function validateEnvironment(environment: string): void {
  if (!ENV_PATTERN.test(environment)) {
    throw new Error(
      `Invalid env "${environment}": must match ^[a-zA-Z0-9-]+$ (no underscores — would break key parsing)`,
    );
  }
  if (environment.length > MAX_STRING_LENGTH) {
    throw new Error(`env must be <= ${MAX_STRING_LENGTH} characters`);
  }
}

/**
 * `JSON.stringify(metadata).length`, except that Convex values JSON cannot
 * hold are counted too: an ArrayBuffer adds its byteLength (JSON would write
 * `{}`) and a bigint counts as its decimal string (JSON would throw).
 */
function metadataSize(metadata: unknown): number {
  let bytes = 0;
  const json = JSON.stringify(metadata, (_key, value: unknown) => {
    if (typeof value === "bigint") return value.toString();
    if (value instanceof ArrayBuffer) {
      bytes += value.byteLength;
      return "";
    }
    return value;
  });
  return json.length + bytes;
}

function validateMetadataSize(metadata: unknown): void {
  if (metadata === undefined) {
    return;
  }
  const size = metadataSize(metadata);
  if (size > MAX_METADATA_SIZE) {
    throw new Error(
      `metadata must be <= ${MAX_METADATA_SIZE} bytes (got ${size})`,
    );
  }
}

export function validateSizeLimits(input: {
  metadata?: unknown;
  name?: string;
  scopes?: string[];
  tags?: string[];
}): void {
  validateMetadataSize(input.metadata);
  if (input.scopes && input.scopes.length > MAX_SCOPES) {
    throw new Error(
      `scopes must have <= ${MAX_SCOPES} entries (got ${input.scopes.length})`,
    );
  }
  if (input.scopes?.some((scope) => scope.length > MAX_STRING_LENGTH)) {
    throw new Error(`each scope must be <= ${MAX_STRING_LENGTH} characters`);
  }
  if (input.tags && input.tags.length > MAX_TAGS) {
    throw new Error(
      `tags must have <= ${MAX_TAGS} entries (got ${input.tags.length})`,
    );
  }
  if (input.name && input.name.length > MAX_STRING_LENGTH) {
    throw new Error(`name must be <= ${MAX_STRING_LENGTH} characters`);
  }
}

export function validateNonEmpty(field: string, value: string): void {
  if (value.length === 0) {
    throw new Error(`${field} must not be empty`);
  }
}

export function validateLimit(limit: number | undefined): void {
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) {
    throw new Error("limit must be a positive integer");
  }
}

export function validateTag(tag: string): void {
  if (!TAG_PATTERN.test(tag)) {
    throw new Error(
      `Invalid tag "${tag}": must be alphanumeric with hyphens, starting with alphanumeric`,
    );
  }
}

export function validateTags(tags: string[]): void {
  tags.forEach((tag) => {
    validateTag(tag);
  });
}

export const KEY_PREFIX_SEPARATOR = "_";

type ParsedKey = {
  env: string;
  lookupPrefix: string;
  prefix: string;
  secret: string;
  type: string;
  valid: true;
};

type MalformedKey = {
  reason: "malformed";
  valid: false;
};

export function parseKeyString(key: string): MalformedKey | ParsedKey {
  const parts = key.split(KEY_PREFIX_SEPARATOR);
  if (parts.length !== 5) {
    return { reason: "malformed", valid: false };
  }
  const [prefix, type, environment, lookupPrefix, secret] = parts;
  if (!prefix || !type || !environment || !lookupPrefix || !secret) {
    return { reason: "malformed", valid: false };
  }
  if (type !== "secret" && type !== "pub") {
    return { reason: "malformed", valid: false };
  }
  if (lookupPrefix.length !== 8) {
    return { reason: "malformed", valid: false };
  }
  if (secret.length !== 64) {
    return { reason: "malformed", valid: false };
  }
  return { env: environment, lookupPrefix, prefix, secret, type, valid: true };
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const result = Array.from(
    { length: a.length },
    (_, index) =>
      // eslint-disable-next-line unicorn/prefer-code-point -- compares UTF-16 code units at the same index of both strings, as main did
      a.charCodeAt(index) ^ b.charCodeAt(index),
  ).reduce((accumulator, bits) => accumulator | bits, 0);
  return result === 0;
}

/** Compute SHA-256 hash of input, returned as lowercase hex string. */
export async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}
