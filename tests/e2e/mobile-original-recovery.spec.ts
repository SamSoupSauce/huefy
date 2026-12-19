import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.use({ locale: "ko-KR", reducedMotion: "reduce" });

const moss = {
  name: "이른 아침에 비가 그친 뒤의 긴 초록색 편집 팔레트",
  customMetadata: { keep: ["synthetic source only", 2, true] },
  colors: {
    "editor.background": "#263d2f",
    "editor.foreground": "#f3eedb",
    "editor.selectionBackground": "#6f7bb640",
    "terminal.selectionBackground": "#6986a840",
  },
  tokenColors: [
    { scope: ["comment", "keyword"], settings: { foreground: "#ae8abc", fontStyle: "italic" } },
  ],
  semanticTokenColors: { namespace: "#bf91ca" },
};
const dusk = {
  name: "햇빛이 남은 긴 보라색 비교 테마",
  colors: { "editor.background": "#402943", "editor.selectionBackground": "#bc84a2a0" },
};
const selection = "#829bad";
const editedOriginal = {
  ...moss,
  colors: {
    ...moss.colors,
    "editor.selectionBackground": selection + "40",
  },
};
const exact = { exact: true };

const stored = (page: Page) =>
  page.evaluate(() => {
    const current = JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null");
    const base = JSON.parse(localStorage.getItem("huefy:portable-source-baseline:v1") ?? "null");
    return {
      name: current?.name,
      selection: current?.meta?.portableSource?.edits?.selection,
      comparisonName: base?.theme?.name,
    };
  });

async function keyboardEnter(page: Page, button: Locator) {
  await expect(button).toBeEnabled();
  await button.scrollIntoViewIfNeeded();
  await button.focus();
  await expect(button).toBeFocused();
  // IntersectionObserver may round a fully exposed edge by a subpixel in WebKit.
  await expect(button).toBeInViewport({ ratio: 0.99 });
  await expect
    .poll(() =>
      button.evaluate((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        const target = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        return (
          left >= -1 &&
          right <= innerWidth + 1 &&
          top >= -1 &&
          bottom <= innerHeight + 1 &&
          (target === element || element.contains(target))
        );
      }),
    )
    .toBe(true);
  await page.keyboard.press("Enter");
}

async function download(page: Page, button: Locator) {
  const [file] = await Promise.all([page.waitForEvent("download"), keyboardEnter(page, button)]);
  const contents = await readFile((await file.path())!, "utf8");
  await file.delete();
  return contents;
}

test("an unavailable source comparison at 320px offers a keyboardable edited palette download", async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin &&
    ["GET", "HEAD"].includes(route.request().method())
      ? route.continue()
      : route.abort(),
  );

  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "ko"));
  await page.goto("/studio");
  const tabs = page.getByRole("group", { name: "스튜디오 모바일 섹션", ...exact });
  const choose = (name: string) =>
    keyboardEnter(page, tabs.getByRole("button", { name, ...exact }));
  const original = page.getByRole("region", { name: "가져온 원본 보존 편집", ...exact });
  const downloadOriginal = original.getByRole("button", {
    name: "원본 보존으로 다운로드",
    ...exact,
  });
  const fallback = original.getByRole("button", { name: "편집 팔레트 JSON 다운로드", ...exact });
  const importFile = async (theme: typeof moss | typeof dusk) => {
    await choose("소스");
    await page
      .locator("input[type=file]:visible")
      .first()
      .setInputFiles({
        name: "annotated-source.jsonc",
        mimeType: "application/jsonc",
        buffer: Buffer.from("// local synthetic original\n" + JSON.stringify(theme, null, 2)),
      });
  };
  const expectNoOverflow = async () => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
  };

  await importFile(moss);
  await expect.poll(() => stored(page)).toMatchObject({ name: moss.name });
  await choose("색상");
  const field = original.getByRole("textbox", { name: "선택 영역 원본 RGB", ...exact });
  await field.fill(selection);
  await field.press("Enter");
  await expect(field).toBeFocused();
  const raw = await download(page, downloadOriginal);
  expect(JSON.parse(raw)).toEqual(editedOriginal);

  // An ordinary missing file can still be reattached. Do not replace its exact
  // export with a generated download just because a document was reloaded.
  await page.reload();
  await choose("색상");
  await expect(original).toContainText(
    "원본 형식으로 다운로드하려면 소스에서 같은 파일을 다시 선택하세요",
  );
  await expect(downloadOriginal).toBeDisabled();
  await expect(fallback).toHaveCount(0);
  await importFile(moss);
  await choose("색상");
  expect(await download(page, downloadOriginal)).toBe(raw);

  await importFile(dusk);
  await expect.poll(() => stored(page)).toMatchObject({ name: dusk.name });
  await keyboardEnter(
    page,
    page.getByRole("banner").getByRole("button", { name: "되돌리기", ...exact }),
  );
  const savedDraft = { name: moss.name, selection, comparisonName: dusk.name };
  await expect.poll(() => stored(page)).toEqual(savedDraft);
  await page.reload();
  await choose("색상");

  await expect(downloadOriginal).toBeDisabled();
  await expect(fallback).toBeVisible();
  await expect(original).toContainText("원본 파일 대신 새 Huefy 팔레트를 저장해요");
  await expect(original).not.toContainText("‘내보내기’에서 편집본을 저장하세요");
  await expectNoOverflow();
  const fromMobile = await download(page, fallback);
  const generated = JSON.parse(fromMobile);
  expect(generated.colors["editor.background"].toLowerCase()).toBe("#263d2f");
  expect(generated.customMetadata).toBeUndefined();
  await expect.poll(() => stored(page)).toEqual(savedDraft);
  await expect(downloadOriginal).toBeDisabled();

  // Normal desktop Export stays available and yields the exact same generated
  // file without a second mobile-only recovery control.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(fallback).toHaveCount(0);
  await keyboardEnter(page, page.getByRole("button", { name: "내보내기", ...exact }));
  const normal = page
    .getByRole("region", { name: "내보내기", ...exact })
    .getByRole("button", { name: "VS Code theme.json 다운로드", ...exact });
  expect(await download(page, normal)).toBe(fromMobile);
  await expect.poll(() => stored(page)).toEqual(savedDraft);
});
