import { describe, expect, it } from "vitest";
import { collectUnnamedA11yControls } from "../../../scripts/qa/qa-helpers.mjs";
import { summarizePlaywrightJsonReport } from "../../../scripts/qa/run-playwright-gated.mjs";

type UnnamedAuditResult = {
  available: boolean;
  inspectedCount: number | null;
  unnamed: unknown[] | null;
};

describe("Non-vacuous a11y guards", () => {
  it("reports unavailable (null) instead of empty array when Playwright accessibility snapshot API is unavailable", async () => {
    const missingApi = (await collectUnnamedA11yControls({})) as UnnamedAuditResult;
    expect(missingApi.available).toBe(false);
    expect(missingApi.inspectedCount).toBeNull();
    expect(missingApi.unnamed).toBeNull();

    const nullSnap = (await collectUnnamedA11yControls({
      ariaSnapshotJSON: async () => null,
    })) as UnnamedAuditResult;
    expect(nullSnap.available).toBe(false);
    expect(nullSnap.inspectedCount).toBeNull();
    expect(nullSnap.unnamed).toBeNull();
  });
});

describe("Playwright gated count verifier", () => {
  it("respects declared failures without allowing unexpected passes", () => {
    const projectName = "chromium-desktop";
    const check = (status: string, result: string) =>
      summarizePlaywrightJsonReport(
        {
          suites: [
            {
              specs: [
                {
                  tests: [
                    {
                      projectName,
                      status,
                      expectedStatus: "failed",
                      results: [{ status: result }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        { [projectName]: 1 },
      );
    expect(check("expected", "failed").ok).toBe(true);
    expect(check("unexpected", "passed").ok).toBe(false);
  });

  it("keeps retries and missing attempts out of clean pass counts", () => {
    const projectName = "webkit-mobile";
    const tests = [
      { projectName, status: "flaky", results: [{ status: "failed" }, { status: "passed" }] },
      { projectName, status: "expected", results: [] },
      { projectName, status: "expected", results: [{ status: "passed" }] },
    ];
    const summary = summarizePlaywrightJsonReport(
      { suites: [{ suites: [{ specs: [{ tests }] }] }] },
      { [projectName]: 2 },
    );
    expect(summary.ok).toBe(false);
    expect(summary.issues).toEqual(['Project "webkit-mobile" had 1 flaky test(s)']);
    expect(summary.byProject[projectName]).toEqual({
      executed: 2,
      passed: 1,
      flaky: 1,
      failed: 0,
      skipped: 1,
    });
  });

  it("rejects a skipped fixture even when other tests meet the minimum", () => {
    const projectName = "webkit-mobile";
    const tests = [
      { projectName, status: "expected", results: [{ status: "passed" }] },
      { projectName, status: "skipped", results: [{ status: "skipped" }] },
    ];
    const report = { suites: [{ specs: [{ tests }] }] };
    const summary = summarizePlaywrightJsonReport(
      report,
      { [projectName]: 1 },
      { requireAll: true },
    );
    expect(summary.ok).toBe(false);
    expect(summary.issues).toEqual(['Project "webkit-mobile" skipped 1 required test(s)']);
  });

  it("fails when a required project silently skips tests below its minimum executed threshold", () => {
    const mockReport = {
      suites: [
        {
          specs: [
            {
              tests: [
                {
                  projectName: "chromium-desktop",
                  status: "expected",
                  results: [{ status: "passed" }],
                },
                {
                  projectName: "webkit-mobile",
                  status: "skipped",
                  results: [{ status: "skipped" }],
                },
              ],
            },
          ],
        },
      ],
    };

    const failRes = summarizePlaywrightJsonReport(mockReport, {
      "chromium-desktop": 1,
      "webkit-mobile": 1,
    }) as {
      ok: boolean;
      issues: string[];
      byProject: Record<string, { executed: number; skipped: number }>;
    };
    expect(failRes.ok).toBe(false);
    expect(failRes.byProject["webkit-mobile"].executed).toBe(0);
    expect(failRes.byProject["webkit-mobile"].skipped).toBe(1);
    expect(failRes.issues.some((i) => i.includes("webkit-mobile"))).toBe(true);

    const passRes = summarizePlaywrightJsonReport(mockReport, {
      "chromium-desktop": 1,
    }) as { ok: boolean };
    expect(passRes.ok).toBe(true);
  });
});
