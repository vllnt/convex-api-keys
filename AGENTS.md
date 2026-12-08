<!-- convex-ai-start -->
This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read `example/convex/_generated/ai/guidelines.md` first** for
important guidelines on how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running `npx convex ai-files install`.
<!-- convex-ai-end -->

`example/convex/_generated/ai/guidelines.md` is generated and git-ignored, so a fresh clone lacks
it. `pnpm exec convex ai-files install` creates it (network needed) and rewrites the Convex block
above, which is expected, but it also writes `CLAUDE.md` and a `.claude/` folder of agent skills
from an unpinned `npx skills@latest`; `pnpm check:agents` rejects both, so delete them. If you don't
want those side effects, or have no network, read <https://docs.convex.dev/ai/overview> instead.

# @vllnt/convex-api-keys

Secure API key management as a Convex component — create, validate, revoke, rotate, and track usage
with owner-scoped admin APIs, server-side secret generation, and structured audit logging.

A sandboxed Convex component following the vllnt Component Standard (see the `oss-packages` hub
`AGENTS.md`).

## Agent instructions

`AGENTS.md` is the sole agent-instruction source for this repository. Do not add
`CLAUDE.md` or `.claude` content.

## Architecture

```
src/
├── shared.ts              # shared types, validators, crypto utils (sha256Hex, timingSafeEqual)
├── log.ts                 # minimal structured logger (Convex-safe)
├── test.ts                # convex-test register() helper
├── client/
│   ├── index.ts           # ApiKeys client class (consumer-facing API)
│   └── types.ts           # public TypeScript interfaces
└── component/
    ├── mutations.ts        # all mutations (create, validate, revoke, revokeByTag, rotate, update, disable, enable, configure)
    ├── queries.ts          # all queries (matchStatus, list, listByTag, getUsage)
    ├── lookup.ts           # findKey (key-string → row match) and requireOwnedKey (id + owner check)
    ├── validators.ts       # shared validators (jsonValue alias for v.any())
    ├── schema.ts           # sandboxed tables (apiKeys, config)
    └── convex.config.ts    # defineComponent("apiKeys"); child: @convex-dev/sharded-counter
```

## Ownership boundary

- **Component owns:** the `apiKeys` and `config` sandboxed tables; key lifecycle (active →
  disabled/rotating/revoked/expired/exhausted); hash storage; prefix-indexed lookup; usage counting
  via sharded-counter; structured audit logging.
- **Host owns:** identity, auth, the domain concept of "who may mint or revoke a key"; derives
  `ownerId` from its own auth layer and passes it in as an opaque string; decides when to expose key
  operations to end-users.
- **Auth:** the host gates every management mutation; the component never calls auth libs — it only
  enforces, in the key-level admin calls, that the supplied `ownerId` matches the key's stored owner
  (prevents cross-tenant bugs, not a compromised host). `configure` takes no `ownerId`, so the host
  alone decides who may call it.

## Key design decisions

- **Secret material generated server-side:** both `create()` and `rotate()` generate `lookupPrefix`,
  `secretHex`, and the SHA-256 hash inside the component mutation — raw material never travels from
  the client to the server.
- **Raw key never stored:** only the SHA-256 hash persists; the raw key is returned once at creation
  and is irrecoverable after that call completes.
- **Prefix-indexed O(1) lookup:** an 8-char `lookupPrefix` is stored and indexed so `validate()` can
  find the candidate row in O(1), then uses constant-time hash comparison to prevent timing attacks.
- **No rate limiting in the component:** rate limiting belongs at the host's HTTP action/mutation
  layer where real caller context (IP, plan, auth) is available; the component has none.
- **No event table:** structured logging (`log.ts`) replaces a `apiKeyEvents` DB table — eliminates
  unbounded growth, O(N) scans, and retention complexity.
- **`ownerId` as the only auth boundary:** the key-level admin calls (`revoke`, `rotate`, `update`,
  `disable`, `enable`, `getUsage`) assert `key.ownerId === args.ownerId` before changing or reading
  the key; `revokeByTag` selects only the owner's keys through its index; `configure` takes no
  `ownerId`. This prevents cross-tenant bugs in honest host apps, not a hostile host.

## Conventions

- Mutations in `mutations.ts`, queries in `queries.ts` (enforced by the `convexNode` preset of
  `@vllnt/eslint-config`).
- Explicit `args` + `returns` on every Convex function.
- No bare `v.any()` — aliased as `jsonValue` in `validators.ts`.
- Terminal statuses (`revoked`, `expired`, `exhausted`) cannot be transitioned out of.
- 100% test coverage is BLOCKING (`vitest.config.mts` thresholds).
- Runtime deps: only official `@convex-dev/*` + `@vllnt/*`.

## Foundation

This package follows @vllnt/typescript and @vllnt/eslint-config strictly. Never turn off a tsconfig flag, add a
local rule override or ignore, or use an inline eslint config to get green. A disable comment is for one line, names
the rule and gives a reason (`// eslint-disable-next-line <rule> -- <why>`). If a rule is wrong, fix it in
@vllnt/eslint-config. `pnpm lint` and `pnpm typecheck` pass with zero warnings.

## Generated code

- Every `**/_generated/**` file is owned exclusively by Convex CLI codegen.
- Never create, edit, lint, or format generated files manually.
- Run `pnpm codegen` to regenerate them and commit the generated output unchanged.

## Development

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm test:coverage
```

Use `pnpm build:codegen` only when regenerating checked-in Convex `_generated` files and you have
access to the selected Convex project.

## Docs sync (MANDATORY)

When any of these change, update the matching docs in the SAME commit (then `pnpm generate:llms`):

| Change | Update |
|--------|--------|
| Mutation/query args or return types | `docs/API.md`, README API table, Errors and fixes |
| Schema table added/removed/modified | this file (Architecture), README Limits and gotchas |
| Child component added/removed | README Compatibility, this file (Architecture) |
| New feature / breaking change | `CHANGELOG.md`, README When to use, API table and Common tasks |
| Security model | README Security, `docs/API.md` Security Model |
| `peerDependencies.convex` range | `llms.txt` context line, `docs/API.md` Compatibility line |
