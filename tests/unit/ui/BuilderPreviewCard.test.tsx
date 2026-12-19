import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BuilderPreviewCard } from "../../../src/features/builder/BuilderPreviewCard";
import { defaultTheme } from "../../../src/shared/model/models";
import { previewPresets } from "../../../src/shared/model/preview";

const t = (key: string) =>
  (
    ({
      "preview.sampleLabel": "Sample",
      "preview.resetLabel": "Reset",
      "preview.detailsDisclosure": "Open editor notes and terminal preview",
      "preview.terminalTitle": "Terminal live preview",
      "action.moreVivid": "More vivid",
      "action.moreSoft": "More soft",
    }) as Record<string, string>
  )[key] ?? key;

describe("BuilderPreviewCard", () => {
  it("renders the preview editor textarea with an accessible label", () => {
    const markup = renderToStaticMarkup(
      <BuilderPreviewCard
        theme={defaultTheme}
        previewText={previewPresets[0].code}
        previewFileName={previewPresets[0].fileName}
        previewPresetId={previewPresets[0].id}
        previewPresets={previewPresets}
        preview={<div>Preview canvas</div>}
        t={t}
        onRunGlobalAdjust={() => {}}
        onSwitchPreviewPreset={() => {}}
        onResetPreviewText={() => {}}
        onSetPreviewText={() => {}}
      />,
    );

    expect(markup).toContain("<textarea");
    expect(markup).toContain('aria-label="Open editor notes and terminal preview"');
    expect(markup).toContain('aria-label="Sample"');
    expect(markup).toContain(">Terminal live preview</div>");
    expect(markup).not.toContain("Terminal preset");
  });
});
