import { getRelativeLuminance as luminance } from "@/shared/domain/colorMath";

// Preserve the export contract: accept RGB and RRGGBB, not CSS names or alpha.
export const getRelativeLuminance = (input: string) => {
  const hex = input.trim();
  return /^#?(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(hex) ? luminance(hex) : 0;
};

export const inferColorScheme = (background: string): "dark" | "light" =>
  getRelativeLuminance(background) > 0.4 ? "light" : "dark";
