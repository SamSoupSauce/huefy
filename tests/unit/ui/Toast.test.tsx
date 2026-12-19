import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Toast } from "../../../src/shared/ui/Toast";

describe("Toast", () => {
  it("renders a polite live region when visible", () => {
    const markup = renderToStaticMarkup(<Toast visible message="Saved" className="toast" />);

    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain('aria-atomic="true"');
    expect(markup).toContain(">Saved<");
  });

  it("renders nothing when hidden", () => {
    const markup = renderToStaticMarkup(<Toast visible={false} message="Saved" />);

    expect(markup).toBe("");
  });
});
