import { describe, expect, it } from "vitest";
import {
  parseVsCodeJsonc,
  stripJsoncCommentsAndTrailingCommas,
} from "../../../src/shared/infra/vscodeParser";
import {
  parseJsoncText,
  stripJsonCommentsAndTrailingCommas,
} from "../../../extensions/vscode/src/themeArtifacts/themeSnapshot";

describe.each([
  { target: "web/CLI", parse: parseVsCodeJsonc, strip: stripJsoncCommentsAndTrailingCommas },
  { target: "VS Code", parse: parseJsoncText, strip: stripJsonCommentsAndTrailingCommas },
])("$target JSONC boundary", ({ parse, strip }) => {
  it("keeps literal offsets, CRLFs and escaped strings when comments surround commas", () => {
    const literal = JSON.stringify('https://huefy.tech/a//b/*text*/,\\"},]');
    const source =
      '\uFEFF{\r\n/* 색🎨\r\n팔레트 */ "url": ' +
      literal +
      ', "items": [true, [], {}, null, /* 🙂 */ ], // tail\r\n}';
    const clean = strip(source);
    expect(clean.indexOf(literal)).toBe(source.indexOf(literal));
    expect(clean.length).toBe(source.length);
    expect(clean.match(/\r\n/g)).toEqual(source.match(/\r\n/g));
    expect(parse(source)).toEqual({ url: JSON.parse(literal), items: [true, [], {}, null] });
    expect(JSON.parse(clean)).toEqual(parse(source));
  });

  it("retains native JSON semantics, including duplicate keys and negative zero", () => {
    const raw = '{"n": 123, "n": -0, "values":[true, false, null, 2e3]}';
    expect(parse("/* JSONC */ " + raw)).toStrictEqual(JSON.parse(raw));
  });

  it.each([
    "{,}",
    "[,]",
    "[1,,]",
    "[1, /* gap */ ,]",
    '{"x": 1, ,}',
    '{"a":1 /* split */2}',
    '["bad\\q"]',
    "/* missing */",
    "true false",
    '{"x": "open}',
    "{} /*",
    '{"n":01}',
    '{"a":null // unfinished',
    '{"a":true "b":false}',
    '{"a": 1, /* comment */ "b": }',
  ])("rejects malformed input instead of returning a partial document: %s", (raw) => {
    expect(() => parse(raw)).toThrow(SyntaxError);
  });
});
