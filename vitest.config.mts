import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      include: [
        "src/shared.ts",
        "src/log.ts",
        "src/test.ts",
        "src/client/index.ts",
        "src/component/lookup.ts",
        "src/component/mutations.ts",
        "src/component/queries.ts",
        "src/component/validators.ts",
        "src/component/schema.ts",
        "example/convex/clients.ts",
        "example/convex/mutations.ts",
        "example/convex/queries.ts",
        "example/convex/validators.ts",
      ],
      thresholds: {
        branches: 100,
        functions: 100,
        lines: 100,
        statements: 100,
      },
    },
    environment: "edge-runtime",
    exclude: ["**/node_modules/**", "dist/**"],
    // Shared dev hosts: keep test parallelism low.
    maxWorkers: 2,
    typecheck: {
      tsconfig: "./tsconfig.test.json",
    },
  },
});
