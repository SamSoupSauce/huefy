import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sharedUiCssFiles = [
  "src/shared/ui/ErrorBoundary.module.css",
  "src/shared/ui/Toolbar.module.css",
  "src/features/export/ExportPanel.module.css",
  "src/product/WebviewShell.module.css",
];

const rawColorPattern = /(?:rgba?\(|#[0-9a-fA-F]{3,8}\b)/;

describe("shared UI token audit", () => {
  it.each(sharedUiCssFiles)(
    "%s uses design tokens instead of raw product chrome colors",
    (file) => {
      const css = readFileSync(file, "utf8");

      expect(css).not.toMatch(rawColorPattern);
    },
  );
});
