import { configDefaults } from "vitest/config";

export const HELIXDB_RESEARCH_TEST_GLOB =
  "tests/graph-research/helixdb*.test.ts";
export const PACKED_PACKAGE_TEST_GLOB = "tests/npm-pack.test.ts";

export const PRODUCT_TEST_EXCLUDES = [
  ...configDefaults.exclude,
  HELIXDB_RESEARCH_TEST_GLOB,
  PACKED_PACKAGE_TEST_GLOB,
];

export function isHelixDbResearchTestPath(path: string): boolean {
  return (
    path.startsWith("tests/graph-research/helixdb") &&
    path.endsWith(".test.ts")
  );
}
