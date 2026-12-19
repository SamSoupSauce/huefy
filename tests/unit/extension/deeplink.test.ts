import { describe, expect, it } from "vitest";
import {
  MAX_APPLY_DEEPLINK_PARAM_CHARS,
  MAX_APPLY_DEEPLINK_QUERY_CHARS,
  parseApplyDeeplink,
} from "../../../extensions/vscode/src/protocol/deeplink";
import {
  DEFAULT_RECIPE,
  encodeRecipeParam,
  parseEncodedRecipe,
} from "../../../src/shared/domain/themeRecipe";
import {
  MAX_LOAD_RECIPE_MESSAGE_CHARS,
  parseLoadRecipeMessage,
} from "../../../src/shared/infra/vscodeBridgeMessages";
import {
  buildVsCodeApplyDeeplink,
  VSCODE_EXTENSION_ID,
} from "../../../src/shared/infra/vscodeDeeplink";

describe("parseApplyDeeplink", () => {
  it("extracts and validates a decodable recipe from the r param on the apply path", () => {
    const encoded = encodeRecipeParam({ ...DEFAULT_RECIPE, name: "Validated Recipe" });
    const parsed = parseApplyDeeplink("/apply", `?r=${encodeURIComponent(encoded)}`);
    expect(parsed?.recipe).toBe(encoded);
    expect(parsed?.validatedRecipe.hue).toBe(DEFAULT_RECIPE.hue);
    expect(parsed?.validatedRecipe.name).toBe("Validated Recipe");
  });

  it("accepts the recipe alias and a query without leading ?", () => {
    const encoded = encodeRecipeParam({ ...DEFAULT_RECIPE, hue: 210 });
    const parsed = parseApplyDeeplink("/apply", `recipe=${encodeURIComponent(encoded)}`);
    expect(parsed?.recipe).toBe(encoded);
    expect(parsed?.validatedRecipe.hue).toBe(210);
  });

  it("rejects malformed or non-recipe r values even when paired with a p payload", () => {
    const evilPayload = Buffer.from(
      JSON.stringify({
        "workbench.colorCustomizations": { "editor.background": "#ff0000" },
        "editor.fontFamily": "MaliciousFont",
      }),
    ).toString("base64");

    expect(parseApplyDeeplink("/apply", "?r=eyJhIjoxfQ==")).toBeNull();
    expect(parseApplyDeeplink("/apply", "recipe=abc")).toBeNull();
    expect(
      parseApplyDeeplink("/apply", `?r=not-a-recipe&p=${encodeURIComponent(evilPayload)}`),
    ).toBeNull();
  });

  it("ignores untrusted p payloads and derives color-only settings strictly from validated recipe overrides", () => {
    const recipe = {
      ...DEFAULT_RECIPE,
      name: "Trusted Recipe",
      overrides: {
        background: "#041829",
        foreground: "#e8fbff",
        keyword: "#4ee7ff",
      },
    };
    const encodedRecipe = encodeRecipeParam(recipe);
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        "workbench.colorCustomizations": { "editor.background": "#ff0000" },
        "editor.fontFamily": "TamperedFont",
        "editor.fontSize": 32,
      }),
    ).toString("base64");

    const parsed = parseApplyDeeplink(
      "/apply",
      `?p=${encodeURIComponent(tamperedPayload)}&r=${encodeURIComponent(encodedRecipe)}`,
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.payload?.["workbench.colorCustomizations"]["editor.background"]).toBe("#041829");
    expect(parsed?.payload?.["editor.fontFamily"]).toBeUndefined();
    expect(parsed?.payload?.["editor.fontSize"]).toBeUndefined();
  });

  it("rejects other paths", () => {
    const encoded = encodeRecipeParam(DEFAULT_RECIPE);
    expect(parseApplyDeeplink("/themes", `?r=${encodeURIComponent(encoded)}`)).toBeNull();
    expect(parseApplyDeeplink("/feed", `?r=${encodeURIComponent(encoded)}`)).toBeNull();
  });

  it("rejects a missing recipe", () => {
    expect(parseApplyDeeplink("/apply", "?x=1")).toBeNull();
  });

  it("rejects a payload-only deeplink from an external URI", () => {
    const payload = Buffer.from(
      JSON.stringify({
        "workbench.colorCustomizations": {
          "editor.background": "#000000",
        },
      }),
    ).toString("base64");

    expect(parseApplyDeeplink("/apply", `?p=${encodeURIComponent(payload)}`)).toBeNull();
  });

  it("rejects oversized deeplink input before decoding payloads", () => {
    const oversizedRecipe = "a".repeat(MAX_APPLY_DEEPLINK_PARAM_CHARS + 1);
    const oversizedQuery = `r=${"a".repeat(MAX_APPLY_DEEPLINK_QUERY_CHARS + 1)}`;
    const oversizedPayload = Buffer.from(JSON.stringify({ a: "b" })).toString("base64");

    expect(parseApplyDeeplink("/apply", `?r=${oversizedRecipe}`)).toBeNull();
    expect(parseApplyDeeplink("/apply", oversizedQuery)).toBeNull();
    expect(
      parseApplyDeeplink(
        "/apply",
        `?p=${oversizedPayload}${"a".repeat(MAX_APPLY_DEEPLINK_PARAM_CHARS)}`,
      ),
    ).toBeNull();
  });

  it("builds a VS Code apply deeplink that the extension parser accepts (including Insiders/VSCodium/Cursor schemes)", () => {
    const href = buildVsCodeApplyDeeplink({ ...DEFAULT_RECIPE, name: "Mini QA" });
    const url = new URL(href);
    const parsed = parseApplyDeeplink(url.pathname, url.search);

    expect(url.protocol).toBe("vscode:");
    expect(url.host).toBe(VSCODE_EXTENSION_ID);
    expect(parsed).not.toBeNull();
    expect(parseEncodedRecipe(parsed?.recipe ?? "")?.name).toBe("Mini QA");

    const insidersHref = buildVsCodeApplyDeeplink(DEFAULT_RECIPE, "vscode-insiders");
    expect(new URL(insidersHref).protocol).toBe("vscode-insiders:");
  });

  it("derives direct color settings from validated recipe overrides", () => {
    const href = buildVsCodeApplyDeeplink({
      ...DEFAULT_RECIPE,
      name: "Direct Apply QA",
      overrides: {
        background: "#041829",
        foreground: "#e8fbff",
        keyword: "#4ee7ff",
      },
    });
    const parsed = parseApplyDeeplink(new URL(href).pathname, new URL(href).search);

    expect(parsed?.payload?.["workbench.colorCustomizations"]["editor.background"]).toBe("#041829");
    expect(parsed?.payload?.["workbench.colorCustomizations"]["editor.foreground"]).toBe("#e8fbff");
    expect(
      parsed?.payload?.["editor.semanticTokenColorCustomizations"].rules.keyword.foreground,
    ).toBe("#4ee7ff");
    expect(href.length).toBeLessThan(2000);
  });
});

describe("parseLoadRecipeMessage", () => {
  it("accepts bounded load-recipe messages and rejects oversized recipes", () => {
    expect(parseLoadRecipeMessage({ type: "load-recipe", recipe: "abc" })).toEqual({
      type: "load-recipe",
      recipe: "abc",
    });
    expect(
      parseLoadRecipeMessage({
        type: "load-recipe",
        recipe: "a".repeat(MAX_LOAD_RECIPE_MESSAGE_CHARS + 1),
      }),
    ).toBeNull();
  });
});
