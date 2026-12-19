import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LOCALE_OPTIONS } from "../../../src/shared/model/i18n";

const I18N_DIR = path.resolve("src/shared/model/i18n");
const REVIEW_COMMENT_PATTERN = /^\/\/ Locale coverage: .+? \| Date: .+? \| Review: .+$/m;

describe("locale review metadata", () => {
  it("keeps a completed review header in every non-English locale catalog", () => {
    const files = fs
      .readdirSync(I18N_DIR)
      .filter((entry) => entry.endsWith(".ts"))
      .filter((entry) => !["en.ts", "types.ts", "catalogs.ts", "index.ts"].includes(entry))
      .sort();

    expect(files).toEqual(["es.ts", "ja.ts", "ko.ts", "pt-BR.ts", "zh-CN.ts"]);

    for (const file of files) {
      const source = fs.readFileSync(path.join(I18N_DIR, file), "utf8");
      const reviewMatch = source.match(REVIEW_COMMENT_PATTERN);
      expect(reviewMatch, `${file} should keep a review metadata header`).not.toBeNull();
      expect(reviewMatch?.[0], `${file} should be reviewed before shipping`).not.toMatch(
        /pending|awaiting/i,
      );
    }
  });

  it("ships all selector locales as production options with no beta suffix", () => {
    for (const option of LOCALE_OPTIONS) {
      expect(option.label).not.toMatch(/beta/i);
    }
  });
});
