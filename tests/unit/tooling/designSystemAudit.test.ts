import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { isAchromaticMachinedGradient } from "../../../scripts/design-system-audit.mjs";

describe("design-system audit script", () => {
  it("prints report-mode JSON with token, inline style, native control, gradient, and shared UI usage fields", () => {
    const result = spawnSync(process.execPath, ["./scripts/design-system-audit.mjs", "--json"], {
      encoding: "utf8",
    });

    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout) as {
      cssTokenizationRatio?: number;
      rawColorFindings?: Array<{ allowlisted?: boolean }>;
      inlineStyleFindings?: Array<{ allowlisted?: boolean }>;
      decorativeGradientFindings?: Array<{ file?: string; expression?: string }>;
      missingDesignSystemTokens?: string[];
      nativeControlFindings?: Array<{
        allowlisted?: boolean;
        total?: number;
        counts?: Record<string, number>;
      }>;
      nativeControlSummary?: {
        total?: number;
        nonAllowlisted?: number;
        nonAllowlistedFiles?: number;
      };
      cssDebtSummary?: {
        radiusNonToken?: number;
        spacingNonToken?: number;
        directSurfacePatterns?: number;
      };
      sharedUiUsage?: {
        productComponentFiles?: number;
      };
    };

    expect(typeof report.cssTokenizationRatio).toBe("number");
    expect(Array.isArray(report.rawColorFindings)).toBe(true);
    expect(Array.isArray(report.inlineStyleFindings)).toBe(true);
    expect(Array.isArray(report.nativeControlFindings)).toBe(true);
    expect(report.nativeControlSummary?.total).toBeGreaterThan(0);
    expect(report.nativeControlSummary?.nonAllowlisted).toBe(0);
    expect(report.cssDebtSummary?.radiusNonToken).toBe(0);
    expect(report.cssDebtSummary?.spacingNonToken).toBe(0);
    expect(report.cssDebtSummary?.directSurfacePatterns).toBe(0);
    expect(report.decorativeGradientFindings).toEqual([]);
    expect(report.missingDesignSystemTokens).toEqual([]);
    expect(report.sharedUiUsage).toBeTruthy();
    expect(report.sharedUiUsage?.productComponentFiles).toBeGreaterThanOrEqual(5);
    expect(report.rawColorFindings?.filter((finding) => !finding.allowlisted)).toEqual([]);
    expect(report.inlineStyleFindings?.filter((finding) => !finding.allowlisted)).toEqual([]);
    expect(report.nativeControlFindings?.some((finding) => (finding.total ?? 0) > 0)).toBe(true);
  });

  it("permits only achromatic machined-aluminum vertical sheens and blocks colorful decorative gradients", () => {
    expect(
      isAchromaticMachinedGradient({
        kind: "linear-gradient",
        body: "180deg, rgba(255, 255, 255, 0.04) 0%, rgba(255, 255, 255, 0) 38%",
      }),
    ).toBe(true);
    expect(
      isAchromaticMachinedGradient({
        kind: "linear-gradient",
        body: "180deg, rgba(251, 252, 254, 0.92) 0%, rgba(226, 231, 238, 0.88) 100%",
      }),
    ).toBe(true);
    expect(
      isAchromaticMachinedGradient({
        kind: "linear-gradient",
        body: "180deg, rgba(56, 189, 248, 0.2) 0%, rgba(99, 102, 241, 0.2) 100%",
      }),
    ).toBe(false);
    expect(
      isAchromaticMachinedGradient({
        kind: "linear-gradient",
        body: "180deg, rgba(249, 115, 22, 0.2) 0%, rgba(245, 158, 11, 0.1) 100%",
      }),
    ).toBe(false);
    expect(
      isAchromaticMachinedGradient({
        kind: "radial-gradient",
        body: "circle, rgba(255, 255, 255, 0.08) 0%, transparent 70%",
      }),
    ).toBe(false);
  });
});
