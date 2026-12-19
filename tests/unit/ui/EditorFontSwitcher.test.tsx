import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { EditorFontSwitcher } from "../../../src/shared/ui/EditorFontSwitcher";
import { VscodePreviewShell } from "../../../src/shared/ui/VscodePreviewShell";
import { defaultTheme } from "../../../src/shared/model/models";

describe("EditorFontSwitcher", () => {
  it("renders a compact accessible trigger button without injecting a native select", () => {
    const markup = renderToStaticMarkup(
      <EditorFontSwitcher
        value="JetBrains Mono"
        label="Editor font"
        localBadgeLabel="Local"
        onSelectFont={() => {}}
      />,
    );

    expect(markup).toContain('aria-haspopup="listbox"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('aria-label="Editor font: JetBrains Mono"');
    expect(markup).toContain("JetBrains Mono");
    expect(markup).not.toContain("<select");
  });

  it("renders inside VscodePreviewShell tab bar only when onSelectEditorFont is provided", () => {
    const labels = {
      explorer: "Explorer",
      commandPalette: "Command Palette",
      liveBadge: "LIVE",
      diffFile: "preview.diff",
      problems: "PROBLEMS",
      output: "OUTPUT",
      terminal: "TERMINAL",
      watchMode: "preview synced",
    };

    const interactiveMarkup = renderToStaticMarkup(
      <VscodePreviewShell
        theme={defaultTheme}
        previewLanguage="js"
        previewTitle="Huefy"
        previewSubtitle=""
        labels={labels}
        editorFontLabel="에디터 폰트"
        onSelectEditorFont={() => {}}
      >
        <div>code</div>
      </VscodePreviewShell>,
    );
    expect(interactiveMarkup).toContain('data-testid="editor-font-trigger"');
    expect(interactiveMarkup).toContain('aria-label="에디터 폰트: Geist Mono"');

    const readOnlyMarkup = renderToStaticMarkup(
      <VscodePreviewShell
        theme={defaultTheme}
        previewLanguage="js"
        previewTitle="Huefy"
        previewSubtitle=""
        labels={labels}
      >
        <div>code</div>
      </VscodePreviewShell>,
    );
    expect(readOnlyMarkup).not.toContain('data-testid="editor-font-trigger"');
  });
});
