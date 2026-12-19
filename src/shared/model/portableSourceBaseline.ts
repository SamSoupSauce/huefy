// Canonical English messages for the portable-source original-editing controls.
export const PORTABLE_SOURCE_EN = {
  "studio.portable.title": "Edit imported original",
  "studio.portable.intro":
    "Edit the source RGB and press Enter to preview. Existing opacity and unrelated settings are kept.",
  "studio.portable.resume":
    "Choose the same original file again in Sources to restore original-preserving download. Your edited draft is kept.",
  "studio.portable.storage":
    "The original comparison could not be stored in this browser. Download the original-preserving file before closing this tab.",
  "studio.portable.diverged":
    "Other palette edits are present. Undo those edits or export a new Huefy palette theme instead.",
  "studio.portable.mixed": "Mixed scopes cannot be edited in original-preserving mode.",
  "studio.portable.missing": "No color is directly declared in the source.",
  "studio.portable.rgb": "{{role}} source RGB",
  "studio.portable.opacity": "Keeps each rule’s opacity",
  "studio.portable.alpha": "Alpha kept: {{alpha}}",
  "studio.portable.download": "Download edited original",
  "studio.portable.note":
    "JSON formatting is normalized. The regular Export menu generates a new Huefy palette theme.",
  "studio.portable.invalid": "Enter six HEX digits, for example #415573.",
} as const;
