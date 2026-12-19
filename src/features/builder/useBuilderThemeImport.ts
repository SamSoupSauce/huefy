import { useEffect, useState } from "react";
import {
  createBuilderThemeImportFlow,
  type BuilderThemeImportError,
  type BuilderThemeImportOptions,
} from "@/features/builder/builderThemeImport";

export const useBuilderThemeImport = (options: BuilderThemeImportOptions) => {
  const [flow] = useState(createBuilderThemeImportFlow);
  const [jsonPaste, setJsonPaste] = useState("");
  const [jsonImportError, setJsonImportError] = useState<BuilderThemeImportError | null>(null);

  useEffect(() => flow.cancelPendingImport, [flow]);

  const target = {
    ...options,
    onResult: (error: BuilderThemeImportError | null) => {
      setJsonImportError(error);
      if (error === null) setJsonPaste("");
    },
  };

  return {
    jsonPaste,
    jsonImportError,
    updateJsonPaste(next: string) {
      flow.cancelPendingImport();
      setJsonPaste(next);
      setJsonImportError(null);
    },
    importPastedTheme: (fallbackName: string) =>
      flow.importThemeText(jsonPaste, fallbackName, target),
    importThemeFile: (file: File | null) => flow.importThemeFile(file, target),
    cancelPendingImport: flow.cancelPendingImport,
  };
};
