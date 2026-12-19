import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("VS Code webview design-system fallbacks", () => {
  it("defines stable Huefy chrome tokens for browser and smoke runs", () => {
    const shellCss = readFileSync("src/product/WebviewShell.module.css", "utf8");

    expect(shellCss).toContain("--huefy-webview-fg: var(--cb-page-fg);");
    expect(shellCss).toContain("--huefy-webview-bg: var(--cb-page-bg);");
    expect(shellCss).toContain("--huefy-webview-primary-bg: var(--cb-accent-primary);");
    expect(shellCss).toContain("--huefy-webview-secondary-bg: var(--cb-layer-glass-tint-xs);");
    expect(shellCss).not.toContain("--huefy-webview-primary-bg: var(--vscode-button-background");
    expect(shellCss).not.toContain(
      "--huefy-webview-secondary-bg: var(--vscode-button-secondaryBackground",
    );
    expect(shellCss).toContain("--huefy-webview-font: var(--vscode-font-family");
    expect(shellCss).toContain("--huefy-webview-code-font: var(");
  });

  it("consumes fallback tokens in ExtensionStudio chrome", () => {
    const studioCss = readFileSync("src/product/ExtensionStudio.module.css", "utf8");

    expect(studioCss).toContain("color: var(--huefy-webview-fg);");
    expect(studioCss).toContain("background: var(--huefy-webview-bg);");
    expect(studioCss).toContain("border: 1px solid var(--huefy-webview-border);");
    expect(studioCss).toContain("background: var(--huefy-webview-primary-bg);");
    expect(studioCss).toContain("background: var(--huefy-webview-secondary-bg);");
  });
});
