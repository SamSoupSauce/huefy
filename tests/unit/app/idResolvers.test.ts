import { describe, expect, it } from "vitest";
import { resolveFamousThemeId } from "../../../src/shared/model/famousThemes";
import { resolvePreviewPresetId } from "../../../src/shared/model/preview";

describe("id resolvers", () => {
  it("resolves known ids", () => {
    expect(resolveFamousThemeId("nord")).toBe("nord");
    expect(resolvePreviewPresetId("markdown")).toBe("markdown");
  });

  it("falls back for unknown ids", () => {
    expect(resolveFamousThemeId("__unknown__")).toBe("vscode-dark-plus");
    expect(resolvePreviewPresetId("__unknown__")).toBe("js");
  });
});
