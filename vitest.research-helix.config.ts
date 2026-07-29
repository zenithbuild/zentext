import { defineConfig } from "vitest/config";

import { HELIXDB_RESEARCH_TEST_GLOB } from "./vitest.suites.js";

export const helixResearchTestConfig = defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: [HELIXDB_RESEARCH_TEST_GLOB],
    testTimeout: 120000,
  },
});

export default helixResearchTestConfig;
