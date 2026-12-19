import { useState, type ReactNode } from "react";
import styles from "./BuilderPanel.module.css";
import { Button, cn, Disclosure, SelectField, TextAreaField } from "@/shared/ui";
import {
  resolvePreviewPresetId,
  resolvePreviewLanguageForFileName,
  type PreviewPreset,
  type PreviewPresetId,
} from "@/shared/model/preview";
import type { MessageKey } from "@/shared/model/i18n";
import type { Theme } from "@/shared/model/models";
import { TerminalLivePreview } from "@/features/builder/TerminalLivePreview";

type BuilderPreviewCardProps = {
  theme: Theme;
  previewText: string;
  previewFileName: string;
  previewPresetId: PreviewPresetId;
  previewPresets: readonly PreviewPreset[];
  preview: ReactNode;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
  onRunGlobalAdjust: (mode: "vivid" | "soft") => void;
  onSwitchPreviewPreset: (nextPresetId: PreviewPresetId) => void;
  onResetPreviewText: () => void;
  onSetPreviewText: (text: string) => void;
  showToolbar?: boolean;
  showDetailsDisclosure?: boolean;
};

export const BuilderPreviewCard = ({
  theme,
  previewText,
  previewFileName,
  previewPresetId,
  previewPresets,
  preview,
  t,
  onRunGlobalAdjust,
  onSwitchPreviewPreset,
  onResetPreviewText,
  onSetPreviewText,
  showToolbar = true,
  showDetailsDisclosure = true,
}: BuilderPreviewCardProps) => {
  const [isPreviewDetailsOpen, setIsPreviewDetailsOpen] = useState(false);
  const selectedPreviewPreset =
    previewPresets.find((preset) => preset.id === previewPresetId) ?? previewPresets[0];
  const previewLanguage = resolvePreviewLanguageForFileName(
    previewFileName,
    selectedPreviewPreset.language,
  );

  return (
    <div className={cn(styles.card, styles["code-card"])}>
      {showToolbar && (
        <div className={styles["preview-toolbar"]}>
          <SelectField
            label={t("preview.sampleLabel")}
            className={styles["preview-control"]}
            aria-label={t("preview.sampleLabel")}
            value={previewPresetId}
            onChange={(event) => onSwitchPreviewPreset(resolvePreviewPresetId(event.target.value))}
          >
            {previewPresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </SelectField>
          <Button
            variant="ghost"
            size="sm"
            className={cn(styles.button, styles.ghost)}
            onClick={onResetPreviewText}
          >
            {t("preview.resetLabel")}
          </Button>
        </div>
      )}
      {preview}
      {showDetailsDisclosure && (
        <Disclosure
          title={t("preview.detailsDisclosure")}
          open={isPreviewDetailsOpen}
          onOpenChange={setIsPreviewDetailsOpen}
          className={styles["preview-disclosure"]}
          bodyClassName={styles["preview-disclosure-body"]}
        >
          <TextAreaField
            label={t("preview.detailsDisclosure")}
            hideLabel
            className={cn(styles.mono, styles["preview-textarea"])}
            spellCheck={false}
            value={previewText}
            onChange={(event) => onSetPreviewText(event.target.value)}
          />
          <div className={styles["terminal-preview"]}>
            <div className={styles["terminal-headline"]}>
              <div className={styles["section-title-strong"]}>{t("preview.terminalTitle")}</div>
              <div className={styles["terminal-actions"]}>
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles.button}
                  aria-label={`${t("action.moreVivid")} · ${t("preview.terminalTitle")}`}
                  onClick={() => onRunGlobalAdjust("vivid")}
                >
                  {t("action.moreVivid")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles.button}
                  aria-label={`${t("action.moreSoft")} · ${t("preview.terminalTitle")}`}
                  onClick={() => onRunGlobalAdjust("soft")}
                >
                  {t("action.moreSoft")}
                </Button>
              </div>
            </div>
            <TerminalLivePreview
              theme={theme}
              previewLanguage={previewLanguage}
              previewFileName={previewFileName}
              t={t}
            />
          </div>
        </Disclosure>
      )}
    </div>
  );
};
