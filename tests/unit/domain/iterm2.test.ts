import { describe, expect, it } from "vitest";

import { buildItermApplyCommand } from "../../../extensions/vscode/src/host/iterm2";

describe("buildItermApplyCommand", () => {
  it("returns null when no valid terminal colors are present", () => {
    expect(
      buildItermApplyCommand({
        "terminal.background": "invalid",
        "terminal.foreground": null,
      }),
    ).toBeNull();
  });

  it("builds a printf command from valid terminal colors and ignores invalid ones", () => {
    const command = buildItermApplyCommand({
      "terminal.background": "#112233",
      "terminal.foreground": "aabbcc",
      "terminal.selectionBackground": "#abcdef",
      "terminal.ansiRed": "#ff0000",
      "terminal.ansiBlue": "oops",
    });

    expect(command).toContain("printf '");
    expect(command).toContain("SetColors=bg=112233");
    expect(command).toContain("SetColors=fg=aabbcc");
    expect(command).toContain("SetColors=selbg=abcdef");
    expect(command).toContain("SetColors=red=ff0000");
    expect(command).not.toContain("blue=");
  });
});
