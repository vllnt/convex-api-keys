import type {
  FunctionReference,
  GenericActionCtx,
  GenericDataModel,
  GenericMutationCtx,
  GenericQueryCtx,
} from "convex/server";
import { expect, expectTypeOf, test } from "vitest";

import type { ComponentApi } from "../component/_generated/component.js";

import { ApiKeys, type RunMutationCtx, type RunQueryCtx } from "./index.js";

// Checked by `pnpm typecheck:ci`: the ApiKeys methods must accept the `ctx` of
// every Convex function that can run them, including actions and HTTP actions.
test("RunMutationCtx accepts mutation and action contexts", () => {
  expectTypeOf<
    GenericMutationCtx<GenericDataModel>
  >().toExtend<RunMutationCtx>();
  expectTypeOf<GenericActionCtx<GenericDataModel>>().toExtend<RunMutationCtx>();
  expectTypeOf<
    GenericQueryCtx<GenericDataModel>
  >().not.toExtend<RunMutationCtx>();
});

test("RunQueryCtx accepts query, mutation and action contexts", () => {
  expectTypeOf<GenericQueryCtx<GenericDataModel>>().toExtend<RunQueryCtx>();
  expectTypeOf<GenericMutationCtx<GenericDataModel>>().toExtend<RunQueryCtx>();
  expectTypeOf<GenericActionCtx<GenericDataModel>>().toExtend<RunQueryCtx>();
});

test("RunMutationCtx and RunQueryCtx run public and internal references", () => {
  type Ref<
    TType extends "mutation" | "query",
    TVisibility extends "internal" | "public",
  > = FunctionReference<TType, TVisibility, Record<string, never>, null>;
  const call = (
    ctx: RunMutationCtx & RunQueryCtx,
    references: {
      internalMutation: Ref<"mutation", "internal">;
      internalQuery: Ref<"query", "internal">;
      publicMutation: Ref<"mutation", "public">;
      publicQuery: Ref<"query", "public">;
    },
  ) => [
    ctx.runMutation(references.publicMutation, {}),
    ctx.runMutation(references.internalMutation, {}),
    ctx.runQuery(references.publicQuery, {}),
    ctx.runQuery(references.internalQuery, {}),
  ];
  expectTypeOf(call).toBeFunction();
});

test("create returns keyId before key, whatever order the component used", async () => {
  const component = { mutations: { create: "create" } };
  const ctx = {
    runMutation: () =>
      Promise.resolve({ key: "vk_secret_live_k", keyId: "id" }),
  };
  const client = new ApiKeys(component as unknown as ComponentApi);
  const result = await client.create(ctx, {
    name: "k",
    ownerId: "owner",
  });
  expect(Object.keys(result)).toEqual(["keyId", "key"]);
});
