import {
  loadPreviewState,
  savePreviewState,
  type PreviewStorageState,
} from "@/shared/infra/storage";
import type { TokenKey } from "@/shared/model/models";
import { findPreviewPreset, type PreviewPresetId } from "@/shared/model/preview";

export const resolvePreviewPresetDraft = (nextPresetId: PreviewPresetId) => {
  const preset = findPreviewPreset(nextPresetId);
  return {
    presetId: preset.id,
    fileName: preset.fileName,
    text: preset.code,
  };
};

export const buildPreviewStorageSnapshot = (
  presetId: PreviewPresetId,
  fileName: string,
  text: string,
  activeTokenKey: TokenKey,
): PreviewStorageState => ({
  presetId,
  fileName,
  text,
  activeTokenKey,
});

export const loadPersistedPreviewState = (): PreviewStorageState => loadPreviewState();

export const persistPreviewState = (
  presetId: PreviewPresetId,
  fileName: string,
  text: string,
  activeTokenKey: TokenKey,
): boolean =>
  savePreviewState(buildPreviewStorageSnapshot(presetId, fileName, text, activeTokenKey));
