import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Disclosure } from "../../../src/shared/ui/Disclosure";

describe("Disclosure", () => {
  it("marks closed state with aria-expanded=false", () => {
    const markup = renderToStaticMarkup(
      <Disclosure title="Advanced tools">
        <div>Body</div>
      </Disclosure>,
    );

    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('hidden=""');
  });

  it("marks open state with aria-expanded=true", () => {
    const markup = renderToStaticMarkup(
      <Disclosure title="Advanced tools" open>
        <div>Body</div>
      </Disclosure>,
    );

    expect(markup).toContain('aria-expanded="true"');
    expect(markup).not.toContain('hidden=""');
  });

  it("hides the visual expansion indicator from assistive text", () => {
    const markup = renderToStaticMarkup(
      <Disclosure title="Advanced tools">
        <div>Body</div>
      </Disclosure>,
    );

    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain("<summary");
  });
});
