import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const liveScripts = ["scripts/build-static-theme-og.mjs"];

describe("live smoke env loading", () => {
  it("loads repo-local env before reading live verification variables", () => {
    for (const script of liveScripts) {
      expect(readFileSync(script, "utf8")).toContain(
        'import { loadLocalEnv } from "./load-local-env.mjs";',
      );
      expect(readFileSync(script, "utf8")).toContain("loadLocalEnv();");
    }
  });
});
