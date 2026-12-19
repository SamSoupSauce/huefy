import { describe, expect, it } from "vitest";
import {
  CRITICAL_SYNTAX_PAIRS,
  checkSyntaxColorConflicts,
} from "../../../src/shared/domain/colorEngine";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

const buildWellSeparatedTheme = () => {
  const theme = cloneTheme(defaultTheme);
  theme.ui.background = "#0d1117";
  theme.ui.foreground = "#e6edf3";
  theme.tokens.keyword.color = "#ff7b72";
  theme.tokens.function.color = "#d2a8ff";
  theme.tokens.string.color = "#7ee787";
  theme.tokens.number.color = "#f2cc60";
  theme.tokens.comment.color = "#7d8590";
  theme.tokens.type.color = "#58a6ff";
  theme.tokens.variable.color = "#ffa657";
  theme.tokens.operator.color = "#79c0ff";
  theme.tokens.property.color = "#56d4dd";
  theme.tokens.error.color = "#ff3b5c";
  return theme;
};

describe("syntaxConflictCheck (D3)", () => {
  it("reports zero high-severity conflicts on a well-separated multi-hue theme", () => {
    const clean = buildWellSeparatedTheme();
    const report = checkSyntaxColorConflicts(clean);

    expect(report.pairCountChecked).toBe(56); // C(11, 2) + comment/background
    expect(report.hasHighSeverity).toBe(false);
    expect(CRITICAL_SYNTAX_PAIRS).toHaveLength(12);
  });

  it("detects high-severity critical semantic pair collisions sorted by severity and distance", () => {
    const colliding = buildWellSeparatedTheme();
    colliding.tokens.keyword.color = "#58a6ff";
    colliding.tokens.function.color = "#5ca9ff"; // nearly identical to keyword
    colliding.tokens.string.color = "#6b7280";
    colliding.tokens.comment.color = "#6e7582"; // nearly identical to string

    const report = checkSyntaxColorConflicts(colliding);

    expect(report.hasHighSeverity).toBe(true);
    const hasKeywordFunction = report.conflicts.some(
      (c) =>
        c.severity === "high" &&
        ((c.roleA === "keyword" && c.roleB === "function") ||
          (c.roleA === "function" && c.roleB === "keyword")),
    );
    const hasStringComment = report.conflicts.some(
      (c) =>
        c.severity === "high" &&
        ((c.roleA === "string" && c.roleB === "comment") ||
          (c.roleA === "comment" && c.roleB === "string")),
    );

    expect(hasKeywordFunction).toBe(true);
    expect(hasStringComment).toBe(true);

    // High-severity conflicts must precede medium-severity ones.
    const firstMediumIndex = report.conflicts.findIndex((c) => c.severity === "medium");
    if (firstMediumIndex !== -1) {
      expect(report.conflicts.slice(firstMediumIndex).every((c) => c.severity === "medium")).toBe(
        true,
      );
    }
  });

  it("flags comment vs background invisibility", () => {
    const hiddenComment = buildWellSeparatedTheme();
    hiddenComment.ui.background = "#141923";
    hiddenComment.tokens.comment.color = "#1b212d";

    const report = checkSyntaxColorConflicts(hiddenComment);
    const bgConflict = report.conflicts.find(
      (c) =>
        (c.roleA === "comment" && c.roleB === "background") ||
        (c.roleA === "background" && c.roleB === "comment"),
    );

    expect(bgConflict).toBeDefined();
    expect(bgConflict?.severity).toBe("high");
    expect(bgConflict?.distance).toBeLessThan(0.14);
  });

  it("flags non-critical token pairs when colors are identical", () => {
    const duplicate = buildWellSeparatedTheme();
    duplicate.tokens.number.color = duplicate.tokens.property.color;

    const report = checkSyntaxColorConflicts(duplicate);
    const found = report.conflicts.find(
      (c) =>
        (c.roleA === "number" && c.roleB === "property") ||
        (c.roleA === "property" && c.roleB === "number"),
    );

    expect(found).toBeDefined();
    expect(found?.distance).toBe(0);
    expect(found?.severity).toBe("high");
  });
});
