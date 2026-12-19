import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  applyMode: "overlay",
  applyOverlay: vi.fn<(payload: unknown, options?: unknown) => Promise<void>>(
    async () => undefined,
  ),
  applySlot: vi.fn<(payload: unknown) => Promise<void>>(async () => undefined),
  applyLive: vi.fn<(payload: unknown) => Promise<void>>(async () => undefined),
  applyIterm2Palette: vi.fn<(workbench: unknown) => Promise<void>>(async () => undefined),
  showWarningMessage: vi.fn<(message: string) => Promise<void>>(async () => undefined),
}));

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: () => ({
      get: (key: string, fallback: unknown) => (key === "applyMode" ? mocks.applyMode : fallback),
      inspect: () => undefined,
      update: async () => undefined,
    }),
  },
  window: {
    showWarningMessage: mocks.showWarningMessage,
    showInformationMessage: vi.fn(async () => undefined),
  },
  l10n: {
    t: (message: string, ...args: unknown[]) =>
      message.replace(/\{(\d+)\}/g, (_match, index: string) => String(args[Number(index)] ?? "")),
  },
  ConfigurationTarget: { Global: 1 },
}));

vi.mock("../../../extensions/vscode/src/host/iterm2Apply", () => ({
  applyIterm2Palette: mocks.applyIterm2Palette,
}));

vi.mock("../../../extensions/vscode/src/themeArtifacts/settingsTransaction", () => ({
  createSettingsTransactionManager: () => ({
    applyOverlay: mocks.applyOverlay,
    applySlot: mocks.applySlot,
    applyLive: mocks.applyLive,
    revert: vi.fn(async () => ({ reverted: false })),
    reloadJournal: vi.fn(),
    hasAppliedState: () => false,
    getAppliedState: () => null,
    runExclusive: vi.fn(),
  }),
}));

import { createThemeApplyController } from "../../../extensions/vscode/src/controllers/applyController";
import type { ExtensionState } from "../../../extensions/vscode/src/host/extensionState";

const payload = {
  "workbench.colorCustomizations": { "terminal.background": "#101010" },
  "editor.tokenColorCustomizations": {},
} as never;

const createController = () => createThemeApplyController({} as ExtensionState);

describe("applyThemePayloadByMode iTerm2 auto-apply", () => {
  beforeEach(() => {
    mocks.applyMode = "overlay";
    mocks.applyOverlay.mockClear();
    mocks.applySlot.mockClear();
    mocks.applyLive.mockClear();
    mocks.applyIterm2Palette.mockReset();
    mocks.applyIterm2Palette.mockResolvedValue(undefined);
    mocks.showWarningMessage.mockClear();
  });

  it("runs iTerm2 apply for colorsOnly (Studio / Pack / deeplink) applies", async () => {
    mocks.applyMode = "slot";
    await createController().applyThemePayloadByMode(payload, { colorsOnly: true });

    expect(mocks.applyOverlay).toHaveBeenCalledWith(payload, { colorsOnly: true });
    expect(mocks.applySlot).not.toHaveBeenCalled();
    expect(mocks.applyIterm2Palette).toHaveBeenCalledTimes(1);
    expect(mocks.applyIterm2Palette).toHaveBeenCalledWith({ "terminal.background": "#101010" });
  });

  it("still runs iTerm2 apply for full-mode applies", async () => {
    mocks.applyMode = "slot";
    await createController().applyThemePayloadByMode(payload);

    expect(mocks.applySlot).toHaveBeenCalledWith(payload);
    expect(mocks.applyIterm2Palette).toHaveBeenCalledTimes(1);
  });

  it("warns without failing the theme apply when iTerm2 apply throws", async () => {
    mocks.applyIterm2Palette.mockRejectedValueOnce(new Error("osascript denied"));

    await expect(
      createController().applyThemePayloadByMode(payload, { colorsOnly: true }),
    ).resolves.toBeUndefined();

    expect(mocks.applyOverlay).toHaveBeenCalledTimes(1);
    expect(mocks.showWarningMessage).toHaveBeenCalledTimes(1);
    expect(mocks.showWarningMessage.mock.calls[0]?.[0]).toContain("osascript denied");
  });

  it("never sends live orb-drag updates to iTerm2", async () => {
    await createController().applyLiveThemePayload(payload);

    expect(mocks.applyLive).toHaveBeenCalledWith(payload);
    expect(mocks.applyIterm2Palette).not.toHaveBeenCalled();
  });
});
