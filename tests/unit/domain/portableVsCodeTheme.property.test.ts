import fc from "fast-check";
import { expect, it } from "vitest";
import { buildPreservedVsCodeDocument } from "../../../src/shared/infra/portableVsCodeTheme";
import { parseVsCodeJsonc } from "../../../src/shared/infra/vscodeParser";

const replay = { seed: 20261214, numRuns: 100 };
const rgb = fc.integer({ min: 0, max: 0xffffff }).map((n) => "#" + n.toString(16).padStart(6, "0"));
const alpha = fc.integer({ min: 0, max: 255 }).map((n) => n.toString(16).padStart(2, "0"));
const originalColor = fc.oneof(
  rgb.map((value) => ({ value, suffix: "" })),
  fc.tuple(rgb, alpha).map(([color, suffix]) => ({ value: color + suffix.toUpperCase(), suffix })),
  fc
    .integer({ min: 0, max: 15 })
    .map((n) => ({ value: "#abc" + n.toString(16), suffix: n.toString(16).repeat(2) })),
);

it("round-trips a single editor edit without changing matching colors or metadata from imported JSONC", () => {
  const role = fc.constantFrom("background" as const, "selection" as const);
  fc.assert(
    fc.property(role, originalColor, rgb, fc.string(), (target, { value, suffix }, next, title) => {
      const original = {
        name: title + " // 링크 https://example.org/a/*b*/",
        colors: {
          "editor.background": value,
          "editor.selectionBackground": value,
          "terminal.selectionBackground": value,
        },
        tokenColors: [{ scope: "keyword", settings: { foreground: value, fontStyle: "italic" } }],
        semanticTokenColors: { variable: value },
      };
      const json = JSON.stringify(original);
      const raw = "\ufeff{\r\n// source\r\n" + json.slice(1, -1) + ", /* end */\r\n}";
      const source = parseVsCodeJsonc(raw) as typeof original;
      const edited = buildPreservedVsCodeDocument(source, { [target]: next });
      const key = target === "background" ? "editor.background" : "editor.selectionBackground";
      expect(parseVsCodeJsonc(JSON.stringify(edited))).toStrictEqual({
        ...original,
        colors: { ...original.colors, [key]: next + suffix },
      });
      expect(source).toStrictEqual(original);
    }),
    replay,
  );
});

it("preserves independent TextMate and semantic opacity or refuses the whole mixed-scope edit", () => {
  fc.assert(
    fc.property(originalColor, originalColor, rgb, fc.boolean(), (text, semantic, next, mixed) => {
      const scope = mixed ? ["comment", "keyword"] : ["comment", "comment.line"];
      const doc = {
        colors: { "editor.background": "#abcdef" },
        tokenColors: [{ scope, settings: { foreground: text.value, fontStyle: "italic" } }],
        semanticTokenColors: { comment: semantic.value, variable: semantic.value },
      };
      const before = structuredClone(doc);
      const edited = buildPreservedVsCodeDocument(doc, { comment: next });
      expect(doc).toStrictEqual(before);
      expect(edited).toStrictEqual(
        mixed
          ? null
          : {
              ...before,
              tokenColors: [
                { scope, settings: { foreground: next + text.suffix, fontStyle: "italic" } },
              ],
              semanticTokenColors: { comment: next + semantic.suffix, variable: semantic.value },
            },
      );
    }),
    replay,
  );
});
