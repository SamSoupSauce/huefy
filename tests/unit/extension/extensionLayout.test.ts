import { describe, expect, it } from "vitest";

import {
  resolvePanelPreOpenLayoutActions,
  resolvePanelColumnIntent,
} from "../../../extensions/vscode/src/host/layout";

describe("VS Code extension layout policy", () => {
  it("opens the Huefy controller beside a real editor file", () => {
    expect(
      resolvePanelColumnIntent({
        hasActiveTextEditor: true,
        immersive: false,
      }),
    ).toBe("beside");
  });

  it("keeps the focused Huefy command in the primary editor group", () => {
    expect(
      resolvePanelColumnIntent({
        hasActiveTextEditor: true,
        immersive: true,
      }),
    ).toBe("one");
  });

  it("leaves the user's workspace intact when opening Live Studio", () => {
    expect(resolvePanelPreOpenLayoutActions({ immersive: false })).toEqual({
      joinAllGroups: false,
      closeAllEditors: false,
      closePrimarySideBar: false,
      closeAuxiliaryBar: false,
      closePanel: false,
    });
  });

  it("reserves the full window layout for the explicit focus command", () => {
    expect(resolvePanelPreOpenLayoutActions({ immersive: true })).toEqual({
      joinAllGroups: true,
      closeAllEditors: true,
      closePrimarySideBar: true,
      closeAuxiliaryBar: true,
      closePanel: true,
    });
  });
});
