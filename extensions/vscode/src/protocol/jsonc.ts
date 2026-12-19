import { printParseErrorCode, visit } from "jsonc-parser";

// Shared by the browser, CLI and extension. Keep this leaf free of host APIs.
// Replace only JSONC trivia, retaining UTF-16 source offsets and line endings.
export const stripJsonc = (raw: string): string => {
  const text = raw.replace(/^\uFEFF/, " ");
  const chars = text.split("");
  let comma = -1;
  const beginValue = () => {
    comma = -1;
  };
  const endContainer = () => {
    if (comma !== -1) chars[comma] = " ";
    comma = -1;
  };

  visit(
    text,
    {
      onSeparator(separator, offset) {
        comma = separator === "," ? offset : -1;
      },
      onLiteralValue: beginValue,
      onArrayBegin: beginValue,
      onObjectBegin: beginValue,
      onArrayEnd: endContainer,
      onObjectEnd: endContainer,
      onComment(offset, length) {
        for (let i = offset; i < offset + length; i++) {
          if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = " ";
        }
      },
      // jsonc-parser otherwise recovers from incomplete or malformed input.
      onError(code, offset) {
        throw new SyntaxError(printParseErrorCode(code) + " at offset " + offset);
      },
    },
    { allowTrailingComma: true },
  );
  return chars.join("");
};

export const parseJsonc = (raw: string): unknown => {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return JSON.parse(stripJsonc(raw)) as unknown;
  }
};
