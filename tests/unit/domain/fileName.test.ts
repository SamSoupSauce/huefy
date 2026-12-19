import { describe, expect, it } from "vitest";
import { toFileBaseName } from "../../../src/shared/infra/fileName";

describe("toFileBaseName", () => {
  it("normalizes spaces and casing", () => {
    expect(toFileBaseName("My Theme Name")).toBe("my-theme-name");
  });

  it("removes unsafe characters and repeated separators", () => {
    expect(toFileBaseName("  Neon///Blue::v2  ")).toBe("neon-blue-v2");
  });

  it("falls back when name has no valid ascii token", () => {
    expect(toFileBaseName("@@@###")).toBe("huefy-theme");
  });
});
