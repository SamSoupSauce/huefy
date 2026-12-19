import type { ComponentProps } from "react";
import { Toolbar } from "@/shared/ui";
import type {
  PreviewInput,
  UsePanelCompositionParams,
} from "@/app/panel/usePanelComposition.types";

export const createToolbarProps = (
  inputs: Pick<UsePanelCompositionParams, "locale" | "t" | "onSetLocale">,
): ComponentProps<typeof Toolbar> => ({
  t: inputs.t,
  locale: inputs.locale,
  onSetLocale: inputs.onSetLocale,
});

export const createBuilderPreviewInput = (
  inputs: Pick<
    UsePanelCompositionParams,
    "theme" | "previewText" | "selectedPreviewLanguage" | "previewFileName"
  >,
): PreviewInput => ({
  theme: inputs.theme,
  previewText: inputs.previewText,
  previewLanguage: inputs.selectedPreviewLanguage,
  previewFileName: inputs.previewFileName,
});

export { createBuilderPanelPropsBase } from "@/app/panel/builderPanelProps";
