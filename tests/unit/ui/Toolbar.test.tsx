import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Toolbar } from "../../../src/shared/ui/Toolbar";
import { translate, type MessageKey } from "../../../src/shared/model/i18n";

const t = (key: MessageKey, params?: Record<string, string | number>) =>
  translate("en", key, params);

describe("Toolbar", () => {
  it("renders unified brand link to Studio and Themes nav without a redundant Studio nav item", () => {
    const markup = renderToStaticMarkup(<Toolbar t={t} />);

    expect(markup).not.toContain("<select");
    expect(markup).toContain('href="/studio"');
    expect(markup).toContain("<span>Huefy</span></a>");
    expect(markup).not.toContain('viewBox="0 0 20 20"');
    expect(markup).toContain('href="/themes"');
    expect(markup).toContain(">Themes</a>");
    expect(markup).not.toContain(">Studio</a>");
    expect(markup).not.toContain('aria-label="Language"');
    expect(markup).not.toContain('aria-pressed="false"');
  });

  it("renders the locale switcher when locale and onSetLocale are provided", () => {
    const markup = renderToStaticMarkup(<Toolbar locale="en" onSetLocale={() => {}} t={t} />);

    expect(markup).toContain("<select");
    expect(markup).toContain('title="Language"');
    expect(markup).toContain(">Language</span>");
  });

  it("keeps browser toolbar links inside the Pages project base path", () => {
    const browserRoutes = { home: "/huefy/", feed: "/huefy/themes", studio: "/huefy/studio" };
    const web = renderToStaticMarkup(
      <Toolbar t={t} browserRoutes={browserRoutes} currentView="feed" />,
    );
    expect(web).toContain('href="/huefy/studio"');
    expect(web).toContain('href="/huefy/themes"');
    expect(web).not.toContain(">Studio</a>");
  });
});
