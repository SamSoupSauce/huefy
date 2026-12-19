import { describe, expect, it } from "vitest";
import {
  buildApplyThemeMessage,
  buildRecipeConsumedMessage,
  buildRevertThemeMessage,
  buildWebviewReadyMessage,
  parseBridgeResultMessage,
  parseLoadRecipeMessage,
} from "../../../src/shared/infra/vscodeBridgeMessages";

describe("vscode bridge deeplink messages", () => {
  it("builds webview-ready and recipe-consumed messages", () => {
    expect(buildWebviewReadyMessage()).toEqual({ type: "webview-ready" });
    expect(buildRecipeConsumedMessage("recipe-3")).toEqual({
      type: "recipe-consumed",
      commandId: "recipe-3",
    });
  });

  it("adds request ids and expectedHostThemeId to apply and revert messages when provided", () => {
    expect(buildApplyThemeMessage({ payload: "settings" }, "apply-1")).toEqual({
      type: "apply-theme",
      payload: { payload: "settings" },
      requestId: "apply-1",
    });
    expect(
      buildApplyThemeMessage({ payload: "settings" }, "apply-2", {
        colorsOnly: true,
        live: false,
        expectedHostThemeId: "vscode.theme-defaults::Dark+",
      }),
    ).toEqual({
      type: "apply-theme",
      payload: { payload: "settings" },
      requestId: "apply-2",
      colorsOnly: true,
      live: false,
      expectedHostThemeId: "vscode.theme-defaults::Dark+",
    });
    expect(buildRevertThemeMessage("revert-1")).toEqual({
      type: "revert-theme",
      requestId: "revert-1",
    });
  });

  it("parses a load-recipe message with or without commandId", () => {
    expect(parseLoadRecipeMessage({ type: "load-recipe", recipe: "abc" })).toEqual({
      type: "load-recipe",
      recipe: "abc",
    });
    expect(
      parseLoadRecipeMessage({ type: "load-recipe", recipe: "abc", commandId: "recipe-1" }),
    ).toEqual({
      type: "load-recipe",
      recipe: "abc",
      commandId: "recipe-1",
    });
  });

  it("rejects non load-recipe shapes", () => {
    expect(parseLoadRecipeMessage({ type: "load-recipe" })).toBeNull();
    expect(parseLoadRecipeMessage({ type: "load-recipe", recipe: "" })).toBeNull();
    expect(parseLoadRecipeMessage({ type: "apply-theme", recipe: "abc" })).toBeNull();
    expect(parseLoadRecipeMessage(null)).toBeNull();
  });

  it("parses apply and revert result acknowledgements", () => {
    expect(
      parseBridgeResultMessage({
        type: "apply-result",
        requestId: "apply-1",
        ok: true,
      }),
    ).toEqual({ type: "apply-result", requestId: "apply-1", ok: true });

    expect(
      parseBridgeResultMessage({
        type: "revert-result",
        requestId: "revert-1",
        ok: false,
        error: "failed",
      }),
    ).toEqual({
      type: "revert-result",
      requestId: "revert-1",
      ok: false,
      error: "failed",
    });

    expect(
      parseBridgeResultMessage({
        type: "apply-result",
        requestId: "apply-1",
        ok: false,
        reason: "host-theme-mismatch",
        activeHostThemeId: "local::Light+",
        activeHostThemeLabel: "Light+",
        error: "VS Code active theme changed before apply",
      }),
    ).toEqual({
      type: "apply-result",
      requestId: "apply-1",
      ok: false,
      reason: "host-theme-mismatch",
      activeHostThemeId: "local::Light+",
      activeHostThemeLabel: "Light+",
      error: "VS Code active theme changed before apply",
    });

    expect(parseBridgeResultMessage({ type: "apply-result", ok: true })).toBeNull();
    expect(parseBridgeResultMessage({ type: "ignored", requestId: "x", ok: true })).toBeNull();
  });
});
