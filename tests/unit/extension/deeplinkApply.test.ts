import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyEncodedRecipeToVsCodeHost,
  themeFromEncodedRecipe,
} from "../../../src/shared/infra/vscodeLiveApplyHost";
import {
  DEFAULT_RECIPE,
  encodeRecipeParam,
  serializeRecipe,
} from "../../../src/shared/domain/themeRecipe";
import { postApplyThemeToVsCode } from "../../../src/shared/infra/vscodeBridge";

vi.mock("../../../src/shared/infra/vscodeBridge", () => ({
  postApplyThemeToVsCode: vi.fn(),
}));

const encode = (recipe = DEFAULT_RECIPE) => btoa(serializeRecipe(recipe));

describe("deeplink recipe apply", () => {
  afterEach(() => vi.clearAllMocks());

  it("derives a theme from a valid encoded recipe", () => {
    const theme = themeFromEncodedRecipe(encode());
    expect(theme).not.toBeNull();
    expect(theme?.ui.background).toMatch(/^#/);
    expect(theme?.tokens.keyword.color).toMatch(/^#/);
  });

  it("derives a theme from UTF-8 recipe names", () => {
    const theme = themeFromEncodedRecipe(
      encodeRecipeParam({
        ...DEFAULT_RECIPE,
        name: "서울 Syntax",
        hue: 244,
      }),
    );

    expect(theme).not.toBeNull();
    expect(theme?.ui.background).toMatch(/^#/);
  });

  it("returns null for malformed base64 or recipe", () => {
    expect(themeFromEncodedRecipe("@@@not-base64@@@")).toBeNull();
    expect(themeFromEncodedRecipe(btoa("not json"))).toBeNull();
  });

  it("posts an apply message for a valid recipe and reports success", () => {
    expect(applyEncodedRecipeToVsCodeHost(encode())).toBe(true);
    expect(postApplyThemeToVsCode).toHaveBeenCalledTimes(1);
  });

  it("does not post for an invalid recipe", () => {
    expect(applyEncodedRecipeToVsCodeHost("@@@")).toBe(false);
    expect(postApplyThemeToVsCode).not.toHaveBeenCalled();
  });
});
