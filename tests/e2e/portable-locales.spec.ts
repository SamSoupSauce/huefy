import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const examples = [
  [
    "en",
    "Choose base or sample theme",
    "Drop or choose a theme JSON or JSONC file",
    "Fine-tune",
    "Edit imported original",
    "Background source RGB",
    "Enter six HEX digits, for example #415573.",
    "Download edited original",
  ],
  [
    "zh-CN",
    "选择基础或示例主题",
    "拖放或选择 JSON 或 JSONC 主题文件",
    "微调",
    "编辑导入的原始主题",
    "背景的原始 RGB",
    "请输入六位十六进制色值，例如 #415573。",
    "以原格式下载编辑后的文件",
  ],
  [
    "es",
    "Elegir tema base o de muestra",
    "Suelta o selecciona un archivo de tema JSON o JSONC",
    "Ajuste fino",
    "Editar el tema original importado",
    "Fondo: RGB original",
    "Introduce seis dígitos hexadecimales, por ejemplo #415573.",
    "Descargar el archivo editado en su formato original",
  ],
  [
    "pt-BR",
    "Escolher tema base ou de exemplo",
    "Solte ou selecione um arquivo de tema JSON ou JSONC",
    "Ajuste fino",
    "Editar tema original importado",
    "RGB original de Fundo",
    "Digite seis dígitos HEX, por exemplo #415573.",
    "Baixar original editado",
  ],
  [
    "ja",
    "ベースまたはサンプルテーマを選択",
    "テーマの JSON または JSONC ファイルを選択またはドロップ",
    "微調整",
    "読み込んだ元のテーマを編集",
    "背景の元の RGB",
    "#415573 のような 6 桁の HEX 値を入力してください。",
    "編集したファイルを元の形式でダウンロード",
  ],
  [
    "ko",
    "기준 또는 샘플 테마 선택",
    "테마 JSON 또는 JSONC 파일 선택",
    "미세 조정",
    "가져온 원본 보존 편집",
    "배경 원본 RGB",
    "#415573처럼 여섯 자리 HEX 값을 입력하세요.",
    "원본 보존으로 다운로드",
  ],
] as const;

for (const [
  locale,
  chooseBase,
  fileInput,
  fineTune,
  sectionName,
  backgroundName,
  validation,
  downloadLabel,
] of examples) {
  test("import, edit and download an original in " + locale, async ({ page }, info) => {
    // Two cold Studio starts, file import, live preview and file download are one journey.
    test.slow();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/studio");
    const language = page.getByRole("banner").getByRole("combobox");
    await language.selectOption(locale);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await language.focus();
    await expect(language).toBeFocused();
    await page.reload();
    await expect(language).toHaveValue(locale);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    const copy = page.locator("button[data-hex]").first();
    const copyVerb = {
      en: "Copy",
      "zh-CN": "复制",
      es: "Copiar",
      "pt-BR": "Copiar",
      ja: "コピー",
      ko: "복사",
    }[locale];
    await expect(copy).toHaveAccessibleName(new RegExp(copyVerb));
    await expect(copy).toHaveAttribute("title", (await copy.getAttribute("aria-label")) ?? "");
    await page.getByRole("button", { name: chooseBase, exact: true }).click();
    const source = {
      name: "Huefy RGB fixture",
      colors: {
        "editor.background": "#241935",
        "editor.selectionBackground": "#6f7bb640",
      },
    };
    await page.getByLabel(fileInput, { exact: true }).setInputFiles({
      name: "colors.jsonc",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(source)),
    });
    await expect
      .poll(() =>
        page
          .locator(".monaco-editor .monaco-editor-background")
          .first()
          .evaluate((node) => getComputedStyle(node).backgroundColor),
      )
      .toBe("rgb(36, 25, 53)");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: fineTune, exact: true }).first().click();
    const area = page.getByRole("region", { name: sectionName, exact: true });
    const input = area.getByRole("textbox", { name: backgroundName, exact: true });
    await expect(input).toHaveValue("#241935");
    await input.fill("BADHEX");
    await input.press("Enter");
    await expect(area.getByRole("alert")).toHaveText(validation);
    await input.fill("#334455");
    await input.press("Enter");
    await expect(input).toHaveValue("#334455");
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      area.getByRole("button", { name: downloadLabel, exact: true }).click(),
    ]);
    const exported = JSON.parse(await readFile((await file.path())!, "utf8"));
    expect(exported.colors).toEqual({ ...source.colors, "editor.background": "#334455" });
    await info.attach("original-" + locale, {
      body: await area.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
  });
}
