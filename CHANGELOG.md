# Changelog

## [Unreleased]

### Changed

- Internal: code meets @vllnt/eslint-config 2.4.0 and @vllnt/typescript with no loosening; no API
  change.

## [0.4.1] - 2026-12-02

### Fixed

- The 4096 `metadata` limit now counts an `ArrayBuffer` by its byte length
  (before, it counted as 2 characters, so large binary metadata got through) and
  a `bigint` by its quoted decimal string (before, `create` and `update` threw a raw
  `TypeError`). Binary metadata that passed on 0.4.0 can now be rejected with
  `metadata must be <= 4096 bytes (got <n>)`.
- `list` with `env: ""` filters by the empty env; before, it ignored the filter
  and returned keys of every env. It returns no keys unless the owner has keys
  created with an empty `env` on 0.1.0, which did not validate `env`; it
  returns those.

### Changed

- Internal: privacy check gives the same result on macOS as on Linux
  (unsupported pattern forms are refused instead of silently missing); scripts
  run on macOS bash 3.2; CI fails red on an invalid private-pattern secret line.
- Internal: the dev-only minimatch override moves to 11.0.9 (fixes
  GHSA-cf2h-pxjq-68xw in dev tooling; the published package is unchanged).

### Deprecated

- `configure`'s `cleanupIntervalMs` and `defaultExpiryMs` are marked
  `@deprecated` in the types: they are stored but not applied yet (no cleanup
  job runs, and `create` sets no default expiry). Behavior is unchanged; issue
  #35 tracks a real expired-key sweep.

## [0.4.0] - 2026-11-29

### Added

- The npm package now ships `docs/API.md`, `CHANGELOG.md` and `llms.txt`, so
  coding agents can read docs that match the installed version from
  `node_modules/@vllnt/convex-api-keys/`. `llms.txt` links shipped files by
  relative path.
- `docs/API.md` documents the package entry points and exported types.
- Every public export and `ApiKeys` method has a TSDoc summary, shipped in the
  `.d.ts` files; `ApiKeys` links its package page with `@see`.

### Changed

- **Breaking: `create` rejects an `ownerId` over 256 characters
  (`ownerId must be <= 256 characters`), and `create` and `update` reject any
  `scopes` entry over 256 characters (`each scope must be <= 256 characters`).**
  Before, only the number of scopes (50) was capped. Length is JavaScript
  string `.length` (UTF-16 code units), as for `name`. Validate, shorten or map
  `ownerId` and scope strings to at most 256 characters before calling
  `create` or `update`. Keys stored earlier with longer values keep working;
  `rotate` copies them to the new key unchanged, and an `update` that passes
  `scopes` must meet the limit. If you map a long `ownerId` (for example to a
  hash), use the mapped value on every call for new keys; keys already stored
  under the raw id stay under it, so keep passing the raw id for them.
- **Breaking: `engines.node` is now `>=20`**, matching the lowest supported
  `convex` (1.45.0, which declares `node >=20.0.0`). Node 18 users must
  upgrade.
- **Behaviour change: `revoke()` keeps a final status final.** On a key whose
  stored status is `expired` or `exhausted` it now does nothing, as it already
  did for a `revoked` key: the status and `revokedAt` stay as they are and no
  `key.revoked` log entry is written. Before, it changed the status to `revoked`
  and set `revokedAt`. It still returns without error. If your app read
  `status === "revoked"` or `revokedAt` to mean "revoke was called", also treat
  `expired` and `exhausted` as final.
- Every push to `main` publishes a canary release; a repository variable no
  longer gates them.
- `homepage` points to https://oss.vllnt.com/packages/convex-api-keys.
- Update `@convex-dev/sharded-counter` to `^0.2.4`.
- The README is organised for coding agents: When to use, Install, Quick
  start, an API table of every export, Common tasks, an Errors and fixes table
  of every message and `validate` reason, Limits and gotchas, and
  Compatibility. `llms.txt` carries the same summary and links.
- `package.json` `description` and `keywords` describe what the package does.
- The README intro is the `package.json` `description`, the same sentence as
  the `llms.txt` summary.
- The README has a Links section (docs, release feed, package search, source,
  issues and npm, community, author, sponsor) that replaces the Author section.
- README Related packages lists only packages this one uses in code; it is now
  "None.".
- The `llms.txt` Ecosystem block links the release feed and package search.
- Docs: `list()` and `listByTag()` never had a cursor; they return at most
  `limit` keys (default 100). The 0.2.0 entry called this pagination. The
  0.2.0 `ownerId` check covers the key-level admin calls only; `configure`
  takes no `ownerId`.
- The README and `docs/API.md` document that `list` and `listByTag` return keys
  in index order (status, then creation time), so the order and which keys a
  `limit` returns change when a key is created, rotated or changes status.
- They document that `rotate` copies `name`, `scopes`, `tags`, `metadata`,
  `expiresAt`, `env`, type and prefix to the new key, so a later `revokeByTag`
  also revokes the replacement; and that keys with `remaining` cannot be
  rotated.
- They document that `listByTag` accepts any `tag` (an invalid one matches
  nothing) while `revokeByTag` throws `Invalid tag`.
- They document read limits: `revokeByTag` reads every active, rotating and
  disabled key of the owner and `listByTag` scans until it finds `limit`
  matches, so an owner with very many keys can hit Convex read limits; and
  that `tags` entries have no length limit.
- The README Testing section says `vite` must be a direct devDependency under
  pnpm for `/// <reference types="vite/client" />`; `tsc` fails with `TS2688`
  otherwise.
- The docs describe `metadata`'s limit as 4096 of the JSON's JavaScript string
  length (UTF-16 code units; the error message still says bytes), the
  `ApiKeys.component` property, the `./package.json` export, calling component
  functions directly, and that the component's own `validate` returns
  `reason: string`.
- Internal: a docs check (`scripts/check-docs.mjs`), a packed-tarball consumer
  test (`scripts/test-consumer.mjs`), a tarball check that the shipped docs are
  present and that `npm pkg fix` would rewrite no field, CI type-checking of
  tests and `example/convex/`, `.spec.mts`/`.spec.cts` blocking in the
  package-contents check, the 7-day dependency release age moved to
  `pnpm-workspace.yaml`, and tests for every documented API behaviour. There is
  no update bot: dependency updates are a manual pass under the 7-day rule. CI
  and publish set up pnpm through Corepack instead of `pnpm/action-setup`, so
  every action in `ci.yml` and `publish.yml` is GitHub's own and pinned to a
  commit; the privacy guard pins `actions/checkout` and `actions/setup-node` to
  a commit.

### Fixed

- `package.json` `repository.url` uses the form npm expects, so publishing no
  longer prints an auto-correction warning.
- `RunMutationCtx` and `RunQueryCtx` accept action and HTTP action contexts.
  They were `Pick`s of the mutation and query context types, which an action
  `ctx` does not satisfy, so calling `ApiKeys` methods from an action or HTTP
  action failed to type-check. They are now interfaces with only the
  `runMutation` / `runQuery` call, for public and internal function references.

## [0.3.0] - 2026-11-26

### Added

- `matchStatus` query (component `queries.matchStatus` and client
  `matchStatus(ctx, { key })`): the stored status of the key matching a key
  string, or `null` for a malformed or unknown key. Read-only, so a caller can
  refuse revoked, disabled, expired or exhausted keys without running the
  `validate` mutation. `validate` and `matchStatus` share one key lookup.

### Fixed

- Reject `NaN` and `Infinity` for `expiresAt`, and `NaN`, `Infinity`, fractional
  values for `remaining`. They previously compared as "not expired" and "not
  exhausted", producing keys that never expired or never ran out.
- Reject a `NaN` `gracePeriodMs` in `rotate()`. It previously slipped past the
  range check and left the old key valid forever.
- Reject non-finite `cleanupIntervalMs` and `defaultExpiryMs` in `configure()`.
- Reject an empty `ownerId` or `name` in `create()`, an empty `name` in
  `update()`, and an empty or malformed `tag` in `revokeByTag()`.
- Reject a non-positive or non-integer `limit` in `list()` and `listByTag()`.
- Keep expired keys terminal across repeated validation, restrict rotation to
  active unlimited-use keys, and cap the old key's grace window at its absolute
  expiry.
- Stop shipping unit-test files in the npm package.

### Changed

- `listByTag` stops reading once it has `limit` matches instead of collecting every key the
  owner ever had (including revoked and expired history) before filtering.
- **Peer range**: requires `convex@^1.45.0` (0.2.0 required `^1.36.1`).
- **License**: relicensed from Apache-2.0 to MIT.
- Enforce the documented 100% statement, branch, function, and line coverage
  gate.
- Treat Convex `_generated` output as CLI-owned, exclude it from formatting, and
  expose a dedicated codegen script.
- Update `@convex-dev/sharded-counter` to `^0.2.3`.
- README documents installing the stable release, how to use `/test` in a
  consuming app (`convex-test` and `vitest` are required there), and that scope
  and rate-limit enforcement belong to the host.
- Releases are published from CI only (trusted publishing with provenance);
  stable versions come from `v*.*.*` tags.

## [0.2.0] - 2026-04-25

### Breaking Changes

- **Convex compatibility**: this release targets `convex@^1.36.1` and
  `convex-test@^0.0.50`.
- **`create()` / `rotate()`**: Secret material (lookupPrefix, secretHex, hash)
  now generated server-side. Remove these from client args.
- **Admin mutations** (`revoke`, `disable`, `enable`, `update`, `rotate`,
  `getUsage`): `ownerId` is now a required argument for auth boundary
  enforcement.
- **`apiKeyEvents` table removed**: Audit trail replaced with structured logging
  (Convex dashboard). Export existing event data before upgrading.
- **`@convex-dev/rate-limiter` removed**: Rate limiting is now the integrator's
  responsibility at their HTTP action/mutation layer. Remove
  `rateLimiterTest.register()` from test setup.
- **`@convex-dev/aggregate` and `@convex-dev/crons` removed**: Remove
  `aggregateTest.register()` and `cronsTest.register()` from test setup.
- **`getUsage()`**: `period` param removed (counter-only). `lastUsedAt` removed
  from return type.
- **`validate()`**: `retryAfter` removed from failure response (no internal rate
  limiting).
- **`list()` / `listByTag()`**: Now paginated with `limit` param (default 100).

### Migration Guide

```ts
// BEFORE (v0.1)
const { key } = await apiKeys.create(ctx, {
  name: "My Key",
  ownerId: "org_1",
  lookupPrefix,
  secretHex,
  hash, // ← REMOVE these
});
await apiKeys.revoke(ctx, { keyId });
await apiKeys.rotate(ctx, { keyId, lookupPrefix, secretHex });
const usage = await apiKeys.getUsage(ctx, { keyId, period: { start, end } });

// AFTER (v0.2)
const { key } = await apiKeys.create(ctx, {
  name: "My Key",
  ownerId: "org_1",
  // secret material generated server-side
});
await apiKeys.revoke(ctx, { keyId, ownerId: "org_1" }); // ← ADD ownerId
await apiKeys.rotate(ctx, { keyId, ownerId: "org_1" }); // ← ADD ownerId
const usage = await apiKeys.getUsage(ctx, { keyId, ownerId: "org_1" }); // ← ADD ownerId, REMOVE period
```

Test setup:

```ts
// BEFORE
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import aggregateTest from "@convex-dev/aggregate/test";
import cronsTest from "@convex-dev/crons/test";
rateLimiterTest.register(t, "apiKeys/rateLimiter");
aggregateTest.register(t, "apiKeys/usageAggregate");
cronsTest.register(t, "apiKeys/crons");

// AFTER — only shardedCounter remains
import shardedCounterTest from "@convex-dev/sharded-counter/test";
shardedCounterTest.register(t, "apiKeys/shardedCounter");
```

### New Features

- Public client wrapper now forwards optional `limit` to `list()` and
  `listByTag()`
- `ValidationFailure` no longer advertises the removed `retryAfter` field
- Auth boundary: `ownerId` cross-check on all admin mutations
- Server-side secret generation for `create()` and `rotate()`
- Input validation: keyPrefix charset, env charset, gracePeriodMs bounds
  (60s–30d), metadata size (4KB), scopes (50), tags (20)
- Configure bounds validation (reject negative/zero)
- Structured audit logging on all mutation outcomes
- lastUsedAt throttled to 60s (reduces OCC contention)
- Remaining decrement decoupled from lastUsedAt write (single merged patch)
- revokeByTag expanded to include `rotating` and `disabled` statuses
- Paginated list/listByTag with configurable limit

## 0.1.1

Not published to npm.

- CI fix: add --ignore-scripts to npm publish

## [0.1.0] - 2026-03-23

- Initial release
- Key creation with SHA-256 hashing, prefix-indexed lookup
- Key validation with status/expiry/remaining checks
- Key revocation (single + bulk by tag)
- Key rotation with configurable grace period
- Key listing by owner, tag, environment
- Key update (name, scopes, tags, metadata) without rotation
- Key disable/enable (reversible pause)
- Finite-use keys (remaining counter with atomic decrement)
- Key types (secret / publishable) with type-encoded prefix
- Environment-aware key format
- Multi-tenant isolation (ownerId-scoped queries)
- Audit event log (apiKeyEvents table)
- Usage analytics via event counting
- Child components: @convex-dev/rate-limiter, sharded-counter, aggregate, crons
