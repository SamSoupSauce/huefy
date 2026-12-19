import { readFileSync } from "node:fs";
import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ExportPanel } from "../../../src/features/export/ExportPanel";
import { translate, type MessageKey } from "../../../src/shared/model/i18n";

const t = (key: MessageKey, params?: Record<string, string | number>) =>
  translate("en", key, params);

describe("ExportPanel", () => {
  it("gives the export format select an explicit accessible name", () => {
    const markup = renderToStaticMarkup(
      <ExportPanel
        t={t}
        onExportThemeJson={() => {}}
        onCopySettings={() => {}}
        onExportIterm2={() => {}}
        onExportWindowsTerminalJson={() => {}}
        onExportAlacrittyToml={() => {}}
        onExportKittyConf={() => {}}
        onExportTerminalBundle={() => {}}
      />,
    );

    expect(markup).toContain('aria-label="Export format"');
    expect(markup).toContain("VS Code theme.json");
    expect(markup).toContain("VS Code settings snippet");
    expect(markup).not.toContain("VS Code format");
    expect(markup).not.toContain("iTerm2");
    expect(markup).not.toContain("kitty");
  });

  it("exposes Ghostty, cmux, and JetBrains targets when multi-target mode is enabled", () => {
    const markup = renderToStaticMarkup(
      <ExportPanel
        includeMultiTarget
        t={t}
        onExportThemeJson={() => {}}
        onCopySettings={() => {}}
        onExportIterm2={() => {}}
        onExportWindowsTerminalJson={() => {}}
        onExportAlacrittyToml={() => {}}
        onExportKittyConf={() => {}}
        onExportTerminalBundle={() => {}}
        onExportGhostty={() => {}}
        onExportCmux={() => {}}
        onExportJetBrains={() => {}}
      />,
    );

    expect(markup).toContain('value="ghostty"');
    expect(markup).toContain('value="cmux"');
    expect(markup).toContain('value="jetbrains"');
  });

  it("preserves SelectField dropdown chevron, labels 10 formats honestly, and avoids duplicate helper notes", () => {
    const css = readFileSync("src/features/export/ExportPanel.module.css", "utf8");
    expect(css).toContain("background-color: var(--cb-control-subtle);");
    expect(css).not.toMatch(/\.label select\s*\{[^}]*\bbackground\s*:/);

    const markup = renderToStaticMarkup(
      <ExportPanel
        includeMultiTarget
        t={t}
        onExportThemeJson={() => {}}
        onCopySettings={() => {}}
        onExportIterm2={() => {}}
        onExportWindowsTerminalJson={() => {}}
        onExportAlacrittyToml={() => {}}
        onExportKittyConf={() => {}}
        onExportTerminalBundle={() => {}}
        onExportGhostty={() => {}}
        onExportCmux={() => {}}
        onExportJetBrains={() => {}}
      />,
    );

    expect(markup).toContain('aria-label="Export format"');
    expect(markup).toContain("Export format · 10");
    expect(markup).toContain("Destination · Editor");
    expect(markup).toContain(">Save</span>");
    expect(markup).not.toContain("Browser mode");
    expect(markup).not.toContain("VS Code format");
    expect(markup).not.toContain("Format notes");
    expect(css).not.toContain("environment-badge");
    expect(css).not.toContain("category-badge");
    expect(css).not.toContain("cb-radius-pill");
    expect(markup).toContain("Add this JSON file to a VS Code color-theme extension.");
    expect(markup.split("Add this JSON file to a VS Code color-theme extension.").length - 1).toBe(
      1,
    );
  });
});
