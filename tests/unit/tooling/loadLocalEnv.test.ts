import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadLocalEnv } from "../../../scripts/load-local-env.mjs";

const touchedKeys = ["HUEFY_ENV_TEST_A", "HUEFY_ENV_TEST_B", "HUEFY_ENV_TEST_C"];

afterEach(() => {
  for (const key of touchedKeys) {
    delete process.env[key];
  }
});

describe("loadLocalEnv", () => {
  it("loads repo-local env files without overriding shell-provided values", () => {
    const dir = mkdtempSync(join(tmpdir(), "huefy-env-"));
    try {
      writeFileSync(
        join(dir, ".env.local"),
        "HUEFY_ENV_TEST_A=local-a\nHUEFY_ENV_TEST_B=local-b\n",
      );
      writeFileSync(join(dir, ".env"), "HUEFY_ENV_TEST_B=env-b\nHUEFY_ENV_TEST_C=env-c\n");
      process.env.HUEFY_ENV_TEST_A = "shell-a";

      const loaded = loadLocalEnv({ cwd: dir });

      expect(loaded).toEqual([".env.local", ".env"]);
      expect(process.env.HUEFY_ENV_TEST_A).toBe("shell-a");
      expect(process.env.HUEFY_ENV_TEST_B).toBe("local-b");
      expect(process.env.HUEFY_ENV_TEST_C).toBe("env-c");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
