import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("useLocale hook", () => {
  it("uses persisted locale storage instead of a fixed English locale", () => {
    const source = readFileSync("src/app/locale/useLocale.ts", "utf8");

    expect(source).toContain("loadLocale");
    expect(source).toContain("saveLocale");
    expect(source).not.toContain("FIXED_LOCALE");
    expect(source).not.toContain('const [locale, setLocaleState] = useState<Locale>("en")');
  });
});
