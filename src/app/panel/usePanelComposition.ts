import { type ComponentProps } from "react";
import { Toolbar } from "@/shared/ui";
import type { BuilderPanelProps } from "@/shared/ui";
import {
  createBuilderPanelPropsBase,
  createBuilderPreviewInput,
  createToolbarProps,
} from "@/app/panel/panelProps";
import type {
  PreviewInput,
  UsePanelCompositionParams,
} from "@/app/panel/usePanelComposition.types";

export const usePanelComposition = (params: UsePanelCompositionParams) => {
  const toolbarProps: ComponentProps<typeof Toolbar> = createToolbarProps({
    locale: params.locale,
    t: params.t,
    onSetLocale: params.onSetLocale,
  });

  const builderPanelPropsBase: Omit<BuilderPanelProps, "preview"> =
    createBuilderPanelPropsBase(params);

  const builderPreviewInput: PreviewInput = createBuilderPreviewInput({
    theme: params.theme,
    previewFileName: params.previewFileName,
    previewText: params.previewText,
    selectedPreviewLanguage: params.selectedPreviewLanguage,
  });

  return {
    toolbarProps,
    builderPanelPropsBase,
    builderPreviewInput,
    referenceTheme: params.referenceTheme,
  };
};
