import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  buildCurrentThemeSnapshot,
  loadThemeDocument,
  parseJsoncText,
  parseTmThemePlist,
  stripJsonCommentsAndTrailingCommas,
  type ThemeExtension,
} from "../../../extensions/vscode/src/themeArtifacts/themeSnapshot";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map(async (dir) => {
      await fs.rm(dir, { recursive: true, force: true });
    }),
  );
});

const createThemeFixture = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "huefy-theme-"));
  tempDirs.push(root);

  await fs.writeFile(
    path.join(root, "tokens.json"),
    JSON.stringify([
      {
        scope: "string",
        settings: { foreground: "#00ff00" },
      },
    ]),
    "utf8",
  );

  await fs.writeFile(
    path.join(root, "base.json"),
    JSON.stringify({
      colors: {
        "editor.background": "#111111",
      },
      tokenColors: [
        {
          scope: "comment",
          settings: { foreground: "#333333" },
        },
      ],
      semanticTokenColors: {
        variable: "#444444",
      },
    }),
    "utf8",
  );

  await fs.writeFile(
    path.join(root, "theme.json"),
    JSON.stringify({
      include: "./base.json",
      colors: {
        "editor.foreground": "#ffffff",
      },
      tokenColors: "./tokens.json",
      semanticTokenColors: {
        variable: "#ff00ff",
      },
    }),
    "utf8",
  );

  return {
    root,
    themePath: path.join(root, "theme.json"),
  };
};

describe("loadThemeDocument", () => {
  it("merges include chains and token color files", async () => {
    const fixture = await createThemeFixture();

    const doc = await loadThemeDocument(fixture.themePath);

    expect(doc.colors).toEqual({
      "editor.background": "#111111",
      "editor.foreground": "#ffffff",
    });
    expect(doc.tokenColors).toEqual([
      {
        scope: "comment",
        settings: { foreground: "#333333" },
      },
      {
        scope: "string",
        settings: { foreground: "#00ff00" },
      },
    ]);
    expect(doc.semanticTokenColors).toEqual({
      variable: "#ff00ff",
    });
  });

  it("prevents circular include infinite loops (self and mutual cycles) while keeping child overrides", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "huefy-cycle-"));
    tempDirs.push(root);

    await fs.writeFile(
      path.join(root, "parent.json"),
      JSON.stringify({
        include: "./child.json",
        colors: {
          "editor.background": "#101216",
          "editor.foreground": "#aaaaaa",
        },
        tokenColors: [{ scope: "keyword", settings: { foreground: "#1111ff" } }],
      }),
      "utf8",
    );
    await fs.writeFile(
      path.join(root, "child.json"),
      JSON.stringify({
        include: "./parent.json",
        colors: {
          "editor.foreground": "#eeeeee",
        },
        tokenColors: [{ scope: "keyword", settings: { foreground: "#55ccff" } }],
      }),
      "utf8",
    );

    const mutual = await loadThemeDocument(path.join(root, "child.json"));
    expect(mutual.colors["editor.background"]).toBe("#101216");
    expect(mutual.colors["editor.foreground"]).toBe("#eeeeee");
    expect(mutual.tokenColors).toHaveLength(2);
    expect(mutual.tokenColors[1]).toEqual({
      scope: "keyword",
      settings: { foreground: "#55ccff" },
    });

    await fs.writeFile(
      path.join(root, "self.json"),
      JSON.stringify({
        include: "./self.json",
        colors: { "editor.background": "#0d0e10" },
      }),
      "utf8",
    );
    const selfDoc = await loadThemeDocument(path.join(root, "self.json"));
    expect(selfDoc.colors["editor.background"]).toBe("#0d0e10");
  });

  it("blocks include and tokenColors path traversal outside allowedRootDir", async () => {
    const outer = await fs.mkdtemp(path.join(os.tmpdir(), "huefy-outer-"));
    tempDirs.push(outer);
    const extRoot = path.join(outer, "ext");
    await fs.mkdir(path.join(extRoot, "themes"), { recursive: true });

    await fs.writeFile(
      path.join(outer, "secret.json"),
      JSON.stringify({
        colors: { "editor.background": "#deadbe" },
      }),
      "utf8",
    );
    await fs.writeFile(
      path.join(extRoot, "themes", "evil.json"),
      JSON.stringify({
        include: "../../secret.json",
        colors: { "editor.foreground": "#dde1e7" },
      }),
      "utf8",
    );

    const doc = await loadThemeDocument(path.join(extRoot, "themes", "evil.json"), new Set(), {
      allowedRootDir: extRoot,
    });
    expect(doc.colors["editor.background"]).toBeUndefined();
    expect(doc.colors["editor.foreground"]).toBe("#dde1e7");
  });

  it("parses JSONC theme files containing BOM, URLs with //, globs with /* */, and trailing commas", () => {
    const raw = `\uFEFF{
      // Schema URL must stay intact
      "$schema": "vscode://schemas/color-theme",
      "homepage": "https://huefy.tech/theme//spec",
      "glob": "src/**/*.ts",
      /* Block comment */
      "colors": {
        "editor.background": "#121418", // comment after comma
      },
    }`;

    const parsed = parseJsoncText(raw) as Record<string, unknown>;
    expect(parsed["$schema"]).toBe("vscode://schemas/color-theme");
    expect(parsed.homepage).toBe("https://huefy.tech/theme//spec");
    expect(parsed.glob).toBe("src/**/*.ts");
    expect((parsed.colors as Record<string, string>)["editor.background"]).toBe("#121418");

    expect(() => stripJsonCommentsAndTrailingCommas('{"a": 1 /* unclosed')).toThrow(SyntaxError);
  });
});

describe("buildCurrentThemeSnapshot", () => {
  it("combines the contributed theme with global and theme-scoped overrides while ignoring other themes", async () => {
    const fixture = await createThemeFixture();
    const extensions: ThemeExtension[] = [
      {
        extensionPath: fixture.root,
        themes: [
          {
            label: "Fixture Theme",
            path: "theme.json",
          },
        ],
      },
    ];

    const snapshot = await buildCurrentThemeSnapshot({
      extensions,
      workbench: {
        colorTheme: "Fixture Theme",
        colorCustomizations: {
          "activityBar.background": "#999999",
          "[Fixture Theme]": {
            "editor.lineHighlightBackground": "#20242c",
          },
          "[Other Theme]": {
            "editor.background": "#ff0000",
          },
        },
      },
      editor: {
        tokenColorCustomizations: {
          textMateRules: [
            {
              scope: "keyword",
              settings: { foreground: "#ff0000" },
            },
          ],
          "[Fixture Theme]": {
            textMateRules: [
              {
                scope: "number",
                settings: { foreground: "#b5e28a" },
              },
            ],
          },
        },
        semanticTokenColorCustomizations: {
          rules: {
            function: "#123456",
          },
          "[Fixture Theme]": {
            rules: {
              type: "#5fd4d0",
            },
          },
        },
        fontFamily: "Fira Code",
        fontSize: 16,
        lineHeight: 24,
        fontLigatures: true,
      },
      terminal: {
        fontFamily: "Hack",
        fontSize: 15,
        lineHeight: 18,
      },
    });

    expect(snapshot.name).toBe("Fixture Theme (Current)");
    expect(snapshot.colors).toEqual({
      "editor.background": "#111111",
      "editor.foreground": "#ffffff",
      "activityBar.background": "#999999",
      "editor.lineHighlightBackground": "#20242c",
    });
    expect(snapshot.tokenColors).toEqual([
      {
        scope: "comment",
        settings: { foreground: "#333333" },
      },
      {
        scope: "string",
        settings: { foreground: "#00ff00" },
      },
      {
        scope: "keyword",
        settings: { foreground: "#ff0000" },
      },
      {
        scope: "number",
        settings: { foreground: "#b5e28a" },
      },
    ]);
    expect(snapshot.semanticTokenColors).toEqual({
      variable: "#ff00ff",
      function: "#123456",
      type: "#5fd4d0",
    });
    expect(snapshot["editor.fontFamily"]).toBe("Fira Code");
    expect(snapshot["terminal.integrated.fontSize"]).toBe(15);
  });

  it("blocks symlink path traversal outside allowedRootDir on root, include, and tokenColors", async () => {
    const outer = await fs.mkdtemp(path.join(os.tmpdir(), "huefy-symlink-outer-"));
    tempDirs.push(outer);
    const extRoot = path.join(outer, "ext");
    await fs.mkdir(path.join(extRoot, "themes"), { recursive: true });

    const secretPath = path.join(outer, "secret.json");
    await fs.writeFile(
      secretPath,
      JSON.stringify({
        colors: { "editor.background": "#deadbe" },
        tokenColors: [{ scope: "keyword", settings: { foreground: "#beef00" } }],
      }),
      "utf8",
    );
    const secretTokensPath = path.join(outer, "secret-tokens.json");
    await fs.writeFile(
      secretTokensPath,
      JSON.stringify([{ scope: "string", settings: { foreground: "#bad000" } }]),
      "utf8",
    );

    const symlinkRoot = path.join(extRoot, "themes", "root-link.json");
    const symlinkInclude = path.join(extRoot, "themes", "inc-link.json");
    const symlinkTokens = path.join(extRoot, "themes", "tok-link.json");
    await fs.symlink(secretPath, symlinkRoot);
    await fs.symlink(secretPath, symlinkInclude);
    await fs.symlink(secretTokensPath, symlinkTokens);

    // 1. Root symlink pointing outside allowedRootDir MUST reject
    await expect(
      loadThemeDocument(symlinkRoot, new Set(), { allowedRootDir: extRoot }),
    ).rejects.toThrow(/escapes allowed extension root/i);

    // 2. Include & tokenColors symlinks pointing outside allowedRootDir MUST NOT read outside files
    const wrapperPath = path.join(extRoot, "themes", "wrapper.json");
    await fs.writeFile(
      wrapperPath,
      JSON.stringify({
        include: "./inc-link.json",
        tokenColors: "./tok-link.json",
        colors: { "editor.foreground": "#dde1e7" },
      }),
      "utf8",
    );
    const doc = await loadThemeDocument(wrapperPath, new Set(), { allowedRootDir: extRoot });
    expect(doc.colors["editor.background"]).toBeUndefined();
    expect(doc.colors["editor.foreground"]).toBe("#dde1e7");
    expect(doc.tokenColors).toEqual([]);
  });

  it("throws on missing, malformed, or empty root theme files instead of returning empty docs", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "huefy-broken-"));
    tempDirs.push(root);

    await expect(loadThemeDocument(path.join(root, "does-not-exist.json"))).rejects.toThrow();

    const brokenJson = path.join(root, "broken.json");
    await fs.writeFile(brokenJson, "{ bad json ", "utf8");
    await expect(loadThemeDocument(brokenJson)).rejects.toThrow();

    const emptyObj = path.join(root, "empty.json");
    await fs.writeFile(emptyObj, JSON.stringify({ name: "Empty" }), "utf8");
    await expect(loadThemeDocument(emptyObj)).rejects.toThrow(/no color or token definitions/i);

    const emptyRuleObj = path.join(root, "empty-rule.json");
    await fs.writeFile(emptyRuleObj, JSON.stringify({ tokenColors: [{}] }), "utf8");
    await expect(loadThemeDocument(emptyRuleObj)).rejects.toThrow(/no color or token definitions/i);

    const truncatedPlist = path.join(root, "truncated.tmTheme");
    await fs.writeFile(
      truncatedPlist,
      `<plist version="1.0"><dict><key>settings</key><array><dict><key>settings</key><dict><key>background</key><string>#121418</string></dict></dict></array></dict>`,
      "utf8",
    );
    await expect(loadThemeDocument(truncatedPlist)).rejects.toThrow(
      /unclosed or missing <\/plist>/i,
    );

    const interleavedPlist = path.join(root, "interleaved.tmTheme");
    await fs.writeFile(
      interleavedPlist,
      `<plist version="1.0"><dict><key>settings</key><array><dict><key>settings</key><dict><key>background</key><string>#121418</string></dict></dict></plist></array></dict>`,
      "utf8",
    );
    await expect(loadThemeDocument(interleavedPlist)).rejects.toThrow(/mismatched <\/plist>/i);

    const scalarTagInjection = path.join(root, "scalar-lt.tmTheme");
    await fs.writeFile(
      scalarTagInjection,
      `<plist version="1.0"><dict><key>name</key><string>Demo</plist></string><key>settings</key><array><dict><key>settings</key><dict><key>background</key><string>#121418</string></dict></dict></array></dict></plist>`,
      "utf8",
    );
    await expect(loadThemeDocument(scalarTagInjection)).rejects.toThrow(
      /unexpected '<' inside <string>/i,
    );

    // Malformed or missing referenced external tokenColors file MUST propagate failure (never return partial import)
    const badRefTmPath = path.join(root, "bad-ref.tmTheme");
    await fs.writeFile(
      badRefTmPath,
      `<plist version="1.0"><dict><key>name</key><string>Broken</plist></string></dict></plist>`,
      "utf8",
    );
    const wrapperWithBadTm = path.join(root, "wrapper-bad-tm.json");
    await fs.writeFile(
      wrapperWithBadTm,
      JSON.stringify({
        colors: { "editor.background": "#121418" },
        tokenColors: "./bad-ref.tmTheme",
      }),
      "utf8",
    );
    await expect(
      loadThemeDocument(wrapperWithBadTm, new Set(), { allowedRootDir: root }),
    ).rejects.toThrow();

    const wrapperWithMissingTokens = path.join(root, "wrapper-missing-tokens.json");
    await fs.writeFile(
      wrapperWithMissingTokens,
      JSON.stringify({
        colors: { "editor.background": "#121418" },
        tokenColors: "./missing-tokens.json",
      }),
      "utf8",
    );
    await expect(
      loadThemeDocument(wrapperWithMissingTokens, new Set(), { allowedRootDir: root }),
    ).rejects.toThrow();

    // Reject malformed trailing-comma edge cases in host JSONC parser too
    expect(() => parseJsoncText("{,}")).toThrow(SyntaxError);
    expect(() => parseJsoncText("[,]")).toThrow(SyntaxError);
    expect(() => parseJsoncText("[1,,]")).toThrow(SyntaxError);
  });

  it("parses .tmTheme XML plist files directly and via tokenColors references", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "huefy-tmtheme-"));
    tempDirs.push(root);

    const plistXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>name</key><string>Classic Monokai &amp; Friends</string>
  <key>settings</key>
  <array>
    <dict>
      <key>settings</key>
      <dict>
        <key>background</key><string>#272822</string>
        <key>foreground</key><string>#F8F8F2</string>
        <key>selection</key><string>#49483E</string>
        <key>lineHighlight</key><string>#3E3D32</string>
      </dict>
    </dict>
    <dict>
      <key>name</key><string>Comment</string>
      <key>scope</key><string>comment</string>
      <key>settings</key>
      <dict>
        <key>foreground</key><string>#75715E</string>
        <key>fontStyle</key><string>italic</string>
      </dict>
    </dict>
    <dict>
      <key>name</key><string>Keyword</string>
      <key>scope</key><string>keyword</string>
      <key>settings</key>
      <dict>
        <key>foreground</key><string>#F92672</string>
      </dict>
    </dict>
  </array>
</dict>
</plist>`;

    const directParsed = parseTmThemePlist(plistXml);
    expect(directParsed.colors["editor.background"]).toBe("#272822");
    expect(directParsed.colors["editor.foreground"]).toBe("#F8F8F2");
    expect(directParsed.colors["editor.selectionBackground"]).toBe("#49483E");
    expect(directParsed.tokenColors).toHaveLength(2);

    const tmPath = path.join(root, "Monokai.tmTheme");
    await fs.writeFile(tmPath, plistXml, "utf8");
    const wrapperPath = path.join(root, "theme.json");
    await fs.writeFile(
      wrapperPath,
      JSON.stringify({
        colors: { "editor.background": "#1e1f1c" },
        tokenColors: "./Monokai.tmTheme",
      }),
      "utf8",
    );

    const loaded = await loadThemeDocument(wrapperPath, new Set(), { allowedRootDir: root });
    expect(loaded.colors["editor.background"]).toBe("#1e1f1c");
    expect(loaded.colors["editor.foreground"]).toBe("#F8F8F2");
    expect(loaded.tokenColors).toHaveLength(2);
    expect(loaded.tokenColors[1]).toMatchObject({
      scope: "keyword",
      settings: { foreground: "#F92672" },
    });
  });

  it("supports multi-theme [Theme A][Theme B] scoped overrides and shorthand tokenColorCustomizations", async () => {
    const fixture = await createThemeFixture();
    const extensions: ThemeExtension[] = [
      {
        extensionPath: fixture.root,
        themes: [{ label: "Fixture Theme", path: "theme.json" }],
      },
    ];

    const snapshot = await buildCurrentThemeSnapshot({
      extensions,
      workbench: {
        colorTheme: "Fixture Theme",
        colorCustomizations: {
          "[Other Theme][Fixture Theme]": {
            "editor.selectionBackground": "#243b55",
          },
        },
      },
      editor: {
        tokenColorCustomizations: {
          comments: "#7a869a",
          "[Other Theme][Fixture Theme]": {
            strings: { foreground: "#9ece6a", fontStyle: "italic" },
          },
        },
        semanticTokenColorCustomizations: {
          "[Other Theme][Fixture Theme]": {
            rules: {
              property: "#7dcfff",
            },
          },
        },
      },
      terminal: {},
    });

    expect(snapshot.colors["editor.selectionBackground"]).toBe("#243b55");
    expect(snapshot.tokenColors).toContainEqual({
      scope: ["comment", "punctuation.definition.comment"],
      settings: { foreground: "#7a869a" },
    });
    expect(snapshot.tokenColors).toContainEqual({
      scope: ["string"],
      settings: { foreground: "#9ece6a", fontStyle: "italic" },
    });
    expect(snapshot.semanticTokenColors.property).toBe("#7dcfff");
  });
});
