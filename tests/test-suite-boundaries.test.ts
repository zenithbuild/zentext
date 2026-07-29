import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { productTestConfig } from "../vitest.config.js";
import { helixResearchTestConfig } from "../vitest.research-helix.config.js";
import {
  HELIXDB_RESEARCH_TEST_GLOB,
  isHelixDbResearchTestPath,
} from "../vitest.suites.js";

const TESTS_ROOT = dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = dirname(TESTS_ROOT);
const THIS_TEST = "tests/test-suite-boundaries.test.ts";

function testFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return testFiles(path);
    return entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

function repositoryPath(path: string): string {
  return relative(REPOSITORY_ROOT, path).split(sep).join("/");
}

describe("test suite boundaries", () => {
  it("keeps HelixDB container tests explicit and outside the product suite", () => {
    const dockerDependentTests = testFiles(TESTS_ROOT)
      .map((path) => ({
        path: repositoryPath(path),
        source: readFileSync(path, "utf8"),
      }))
      .filter(({ path }) => path !== THIS_TEST)
      .filter(
        ({ source }) =>
          source.includes("helixdb-lifecycle") ||
          source.includes("startHelixDbContainer"),
      )
      .map(({ path }) => path);

    expect(dockerDependentTests.length).toBeGreaterThan(0);
    expect(dockerDependentTests.every(isHelixDbResearchTestPath)).toBe(true);
    expect(productTestConfig.test?.exclude).toContain(
      HELIXDB_RESEARCH_TEST_GLOB,
    );
    expect(helixResearchTestConfig.test?.include).toEqual([
      HELIXDB_RESEARCH_TEST_GLOB,
    ]);
  });
});
