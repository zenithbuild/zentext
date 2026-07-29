import { defineConfig } from "vitest/config";

import { PACKED_PACKAGE_TEST_GLOB } from "./vitest.suites.js";

export const packageTestConfig = defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: [PACKED_PACKAGE_TEST_GLOB],
    testTimeout: 120000,
  },
});

export default packageTestConfig;
