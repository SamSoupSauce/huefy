import { describe, expect, it } from "vitest";
import {
  defaultPreviewPresetId,
  findPreviewPreset,
  previewPresets,
  resolvePreviewPresetId,
} from "../../../src/shared/model/preview";

describe("preview presets", () => {
  it("keeps preview preset registry immutable", () => {
    expect(Object.isFrozen(previewPresets)).toBe(true);
    expect(() => {
      Array.prototype.push.call(previewPresets, previewPresets[0]);
    }).toThrow();
  });

  it("has a valid default preset", () => {
    const preset = findPreviewPreset(defaultPreviewPresetId);
    expect(preset.id).toBe(defaultPreviewPresetId);
    expect(preset.code.length).toBeGreaterThan(0);
  });

  it("contains non-empty code samples for every preset", () => {
    for (const preset of previewPresets) {
      expect(preset.label.length).toBeGreaterThan(0);
      expect(preset.code.trim().length).toBeGreaterThan(0);
    }
  });

  it("falls back to default for unknown runtime ids", () => {
    const preset = findPreviewPreset(resolvePreviewPresetId("unknown"));
    expect(preset.id).toBe(defaultPreviewPresetId);
  });
});
