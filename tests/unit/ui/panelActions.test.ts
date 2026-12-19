import { describe, expect, it, vi } from "vitest";
import { createBuilderActions } from "../../../src/app/panel/builderPanelActions";

const createFunctionProxy = <T extends object>() => {
  const fns: Record<string, ReturnType<typeof vi.fn>> = {};
  const proxy = new Proxy({} as T, {
    get(_, prop) {
      const key = String(prop);
      if (!fns[key]) {
        fns[key] = vi.fn();
      }
      return fns[key];
    },
  });

  return { proxy, fns };
};

describe("panel action mappers", () => {
  it("passes builder action handlers through cleanly", () => {
    const { proxy, fns } = createFunctionProxy<Parameters<typeof createBuilderActions>[0]>();
    const actions = createBuilderActions(proxy);

    expect(actions.onPreviewPalette).toBe(fns.onPreviewPalette);
    expect(actions.onCommitThemePreview).toBe(fns.onCommitThemePreview);
    expect(actions.onExportThemeJson).toBe(fns.onExportThemeJson);
    expect(actions.onCopyConfig).toBe(fns.onCopyConfig);
    expect(actions.onLoadReferenceJson).toBe(fns.onLoadReferenceJson);
    expect(actions.onSetFamousThemeId).toBe(fns.onSetFamousThemeId);
    expect(actions.onApplyPopularTheme).toBe(fns.onApplyPopularTheme);
    expect(actions.onUndo).toBe(fns.onUndo);
    expect(actions.onRedo).toBe(fns.onRedo);
  });
});
