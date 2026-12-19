import { expect, test, type Browser } from "@playwright/test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const { buildInstalledThemeSnapshot, listInstalledThemesWithPreviews } = createRequire(
  import.meta.url,
)(
  "../../extensions/vscode/src/themeArtifacts/installedThemes.ts",
) as typeof import("../../extensions/vscode/src/themeArtifacts/installedThemes");

type BridgeRequest = {
  type: string;
  requestId: string;
  themeId?: string;
  draft?: unknown;
};

const CONTRIBUTION = "fixture.huefy-source";
const VALID_ID = `${CONTRIBUTION}::fixture-good`;
const BROKEN_ID = `${CONTRIBUTION}::fixture-missing`;
const validLabel = "Fixture Nordic Inherited";
const brokenLabel = "Fixture Missing Source";

const examples = [
  ["en", "Theme source", "Your draft is unchanged.", "Retry"],
  ["zh-CN", "主题来源", "草稿未被更改。", "重试"],
  ["es", "Tema de origen", "El borrador no ha cambiado.", "Reintentar"],
  ["pt-BR", "Origem do tema", "Seu rascunho não foi alterado.", "Tentar novamente"],
  ["ja", "元にするテーマ", "下書きは変更されていません。", "再試行"],
  ["ko", "테마 출처", "초안은 그대로예요.", "다시 시도"],
] as const;

for (const example of examples) {
  test(`an unreadable installed source preserves the draft and can be retried by keyboard in ${example[0]}`, async ({
    browser,
    baseURL,
  }) => {
    await checkRetry(browser, baseURL, example);
  });
}

async function checkRetry(
  browser: Browser,
  baseURL: string | undefined,
  [locale, sourceLabel, message, retryLabel]: (typeof examples)[number],
) {
  const directory = await mkdtemp(join(tmpdir(), "huefy-picker-fixture-"));
  const context = await browser.newContext({ viewport: { width: 1100, height: 820 } });
  try {
    await mkdir(join(directory, "themes"));
    await writeFile(
      join(directory, "themes/base.json"),
      `{
      // include and JSONC should supply the actual colors, not a default palette
      "colors": {"editor.background":"#223344","editor.foreground":"#dee7f1"},
      "tokenColors": [{"scope":"keyword","settings":{"foreground":"#9967db"}}],
    }`,
    );
    await writeFile(
      join(directory, "themes/good.json"),
      `{
      "include":"./base.json",
      "colors":{"editor.foreground":"#f0e6d8"},
    }`,
    );
    const extension = {
      extensionId: CONTRIBUTION,
      extensionName: "QA Fixture Theme Source",
      extensionPath: directory,
      themes: [
        { id: "fixture-good", label: validLabel, uiTheme: "vs-dark", path: "./themes/good.json" },
        {
          id: "fixture-missing",
          label: brokenLabel,
          uiTheme: "vs-dark",
          path: "./themes/missing.json",
        },
      ],
    };
    const requests: BridgeRequest[] = [];
    const outcomes: string[] = [];
    await context.exposeBinding(
      "__qaInstalledThemeBridge",
      async (_event, message: BridgeRequest) => {
        requests.push(message);
        if (message.type === "request-studio-draft") {
          return {
            type: "studio-draft-state",
            requestId: message.requestId,
            ok: true,
            draft: null,
            hasAppliedState: false,
          };
        }
        if (message.type === "list-installed-themes") {
          return {
            type: "installed-themes",
            requestId: message.requestId,
            themes: await listInstalledThemesWithPreviews([extension]),
          };
        }
        if (message.type === "load-installed-theme" && message.themeId) {
          try {
            const payload = await buildInstalledThemeSnapshot({
              themeId: message.themeId,
              extensions: [extension],
            });
            outcomes.push(message.themeId + ":success");
            return {
              type: "current-theme-snapshot",
              requestId: message.requestId,
              themeId: message.themeId,
              payload,
            };
          } catch (error) {
            outcomes.push(message.themeId + ":error");
            return {
              type: "current-theme-snapshot-error",
              requestId: message.requestId,
              themeId: message.themeId,
              error: String(error),
            };
          }
        }
        if (message.type === "save-studio-draft") {
          return { type: "studio-draft-result", requestId: message.requestId, ok: true };
        }
        return null;
      },
    );
    await context.addInitScript((webviewLocale) => {
      let state: object = {};
      const testWindow = window as Window & {
        __qaInstalledThemeBridge: (message: BridgeRequest) => Promise<unknown>;
        acquireVsCodeApi: () => object;
      };
      const markLocale = () => {
        if (!document.documentElement) return false;
        document.documentElement.setAttribute("data-huefy-vscode-locale", webviewLocale);
        return true;
      };
      if (!markLocale()) {
        const observer = new MutationObserver(() => {
          if (markLocale()) observer.disconnect();
        });
        observer.observe(document, { childList: true });
      }
      testWindow.acquireVsCodeApi = () => ({
        getState: () => state,
        setState: (next: object) => {
          state = next;
          return next;
        },
        postMessage: (message: BridgeRequest) => {
          void testWindow.__qaInstalledThemeBridge(message).then((data) => {
            if (data) window.dispatchEvent(new MessageEvent("message", { data }));
          });
        },
      });
    }, locale);
    const page = await context.newPage();
    await page.goto(baseURL ?? "http://127.0.0.1:4174");
    const source = page.getByTestId("ext-source-trigger");
    const picker = page.getByTestId("ext-theme-picker");
    const alert = page.getByTestId("ext-source-load-alert");
    const search = picker.getByRole("combobox");
    const openSelection = async (label: string) => {
      await source.click();
      await expect(picker.getByRole("tablist")).toHaveAccessibleName(sourceLabel);
      await search.fill(label);
      const option = picker.getByRole("option", { name: new RegExp(label) });
      await expect(option).toBeVisible();
      return option;
    };

    const valid = await openSelection(validLabel);
    await expect(valid.locator("[data-roles-found]")).toHaveAttribute("data-roles-found", "3");
    await search.press("Enter");
    await expect(source).toContainText(validLabel);
    await expect
      .poll(() =>
        JSON.stringify([...requests].reverse().find((m) => m.type === "save-studio-draft")?.draft),
      )
      .toContain("#223344");

    const broken = await openSelection(brokenLabel);
    await expect(broken.locator("[data-roles-found]")).toHaveAttribute("data-roles-found", "0");
    const savesBefore = requests.filter((m) => m.type === "save-studio-draft");
    await search.press("Enter");
    await expect.poll(() => outcomes).toEqual([VALID_ID + ":success", BROKEN_ID + ":error"]);
    await expect(source).toContainText(validLabel);
    await expect(picker).toBeHidden();
    await expect(alert).toBeVisible({ timeout: 3_000 });
    await expect(alert).toContainText(message);
    await expect(alert).not.toContainText(directory);
    await expect(source).toBeFocused();
    expect(requests.filter((m) => m.type === "save-studio-draft")).toEqual(savesBefore);
    expect(requests.some((m) => /^apply-/.test(m.type))).toBe(false);

    await writeFile(
      join(directory, "themes/missing.json"),
      `{
      "include":"./base.json", "colors":{"editor.background":"#553474"},
    }`,
    );
    const retry = alert.getByRole("button", {
      name: retryLabel,
      exact: true,
    });
    for (
      let step = 0;
      step < 14 && !(await retry.evaluate((el) => el === document.activeElement));
      step += 1
    ) {
      await page.keyboard.press("Tab");
    }
    await expect(retry).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(source).toContainText(brokenLabel);
    await expect(source).toBeFocused();
    await expect(alert).toHaveCount(0);
    await expect
      .poll(() =>
        JSON.stringify([...requests].reverse().find((m) => m.type === "save-studio-draft")?.draft),
      )
      .toContain("#553474");
    expect(outcomes).toEqual([VALID_ID + ":success", BROKEN_ID + ":error", BROKEN_ID + ":success"]);
    expect(requests.filter((m) => m.type === "list-installed-themes")).toHaveLength(1);
    expect(requests.some((m) => /^apply-/.test(m.type))).toBe(false);
  } finally {
    await context.close();
    await rm(directory, { recursive: true, force: true });
  }
}
