import { defineConfig } from "vitest/config";

import { PRODUCT_TEST_EXCLUDES } from "./vitest.suites.js";

export const productTestConfig = defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: PRODUCT_TEST_EXCLUDES,
    testTimeout: 120000,
  },
});

export default productTestConfig;
