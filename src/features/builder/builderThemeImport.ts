import { hasConvertibleVsCodePalette, parseVsCodeJsonc } from "@/shared/infra/vscodeParser";
import type { PortableSourceEditor } from "@/shared/ui/panelContracts";

export type BuilderThemeImportError =
  | "studio.importEmptyError"
  | "studio.importJsonError"
  | "studio.importCompanionError"
  | "studio.portableBaselineUnavailable";

export type BuilderThemeImportOptions = {
  portableSource?: Pick<PortableSourceEditor, "importOriginal">;
  onApplyPopularTheme: (raw: string, label: string) => void;
  onLoadReferenceJson?: (raw: string) => void;
};

type ImportTarget = BuilderThemeImportOptions & {
  onResult: (error: BuilderThemeImportError | null) => void;
};

type ThemeFile = Pick<File, "name" | "text">;
type DigestProvider = () => Pick<SubtleCrypto, "digest"> | undefined;

export type PortableSourceReconnectMetadata = {
  expectedId: string | null;
  canUndoDivergence: boolean;
  restoreOriginalEdits?: () => boolean;
};

const portableSourceMeta = new WeakMap<object, PortableSourceReconnectMetadata>();

export const registerPortableSourceMeta = (
  editor: object,
  meta: PortableSourceReconnectMetadata,
): void => {
  portableSourceMeta.set(editor, meta);
};

export const getPortableSourceMeta = (
  editor: object,
): PortableSourceReconnectMetadata | undefined => portableSourceMeta.get(editor);

const objectDocument = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const hasCompanionPath = (value: unknown): boolean =>
  typeof value === "string" && value.trim().length > 0;

/**
 * Produces a deterministic canonical JSON string independent of whitespace,
 * line endings, comments, trailing commas, or object key order so reformatting
 * the same portable theme file yields an identical semantic identity.
 */
export const canonicalizePortableJson = (value: unknown): string => {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value
      .map((item) => canonicalizePortableJson(item === undefined ? null : item))
      .join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(([key, entryValue]) => `${JSON.stringify(key)}:${canonicalizePortableJson(entryValue)}`)
    .join(",")}}`;
};

export const computePortableSourceId = async (
  document: Record<string, unknown>,
  label: string,
  digest: Pick<SubtleCrypto, "digest">,
): Promise<string> => {
  const canonicalPayload = canonicalizePortableJson({
    label: label.trim(),
    document,
  });
  const bytes = new TextEncoder().encode(canonicalPayload);
  const hash = await digest.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

export type ParsedPortableCandidate =
  | { ok: true; document: Record<string, unknown>; label: string }
  | { ok: false; error: BuilderThemeImportError };

export const parsePortableThemeCandidate = (
  raw: string,
  fallbackName: string,
): ParsedPortableCandidate => {
  const text = raw.trim();
  if (!text) return { ok: false, error: "studio.importEmptyError" };
  try {
    const document = objectDocument(parseVsCodeJsonc(text));
    if (!document) return { ok: false, error: "studio.importJsonError" };
    if (hasCompanionPath(document.include) || hasCompanionPath(document.tokenColors)) {
      return { ok: false, error: "studio.importCompanionError" };
    }
    if (!hasConvertibleVsCodePalette(document)) {
      return { ok: false, error: "studio.importJsonError" };
    }
    const label = (typeof document.name === "string" && document.name.trim()) || fallbackName;
    return { ok: true, document, label };
  } catch {
    return { ok: false, error: "studio.importJsonError" };
  }
};

// Exactly one read can apply. Even an invalid later selection or an edit to the
// paste field supersedes a file read/hash still running in the background.
export const createBuilderThemeImportFlow = (
  getDigest: DigestProvider = () => globalThis.crypto?.subtle,
) => {
  let latestAttempt = 0;
  const startAttempt = () => {
    const attempt = ++latestAttempt;
    return () => attempt === latestAttempt;
  };

  const importSource = async (
    raw: string,
    fallbackName: string,
    target: ImportTarget,
    isCurrent: () => boolean,
  ): Promise<void> => {
    const finish = (error: BuilderThemeImportError | null) => {
      if (isCurrent()) target.onResult(error);
    };
    const text = raw.trim();
    if (!text) {
      finish("studio.importEmptyError");
      return;
    }

    try {
      const document = objectDocument(parseVsCodeJsonc(text));
      if (!document) {
        finish("studio.importJsonError");
        return;
      }
      if (hasCompanionPath(document.include) || hasCompanionPath(document.tokenColors)) {
        // One file cannot resolve an extension's include or tokenColors file.
        finish("studio.importCompanionError");
        return;
      }

      const label = (typeof document.name === "string" && document.name.trim()) || fallbackName;
      const { portableSource } = target;
      const digest = portableSource ? getDigest() : undefined;
      if (portableSource && digest) {
        if (!hasConvertibleVsCodePalette(document)) {
          finish("studio.importJsonError");
          return;
        }
        // Hash the canonical semantic document + label so whitespace/formatting
        // changes in the same original file reconnect cleanly without wiping edits.
        const id = await computePortableSourceId(document, label, digest);
        if (!isCurrent()) return;
        if (!portableSource.importOriginal(document, label, id)) {
          finish("studio.portableBaselineUnavailable");
          return;
        }
      } else {
        target.onApplyPopularTheme(text, label);
        target.onLoadReferenceJson?.(text);
      }

      finish(null);
    } catch {
      finish("studio.importJsonError");
    }
  };

  const importThemeFile = async (file: ThemeFile | null, target: ImportTarget): Promise<void> => {
    if (!file) return;
    const isCurrent = startAttempt();
    try {
      const text = await file.text();
      if (isCurrent()) {
        await importSource(text, file.name.replace(/\.jsonc?$/i, ""), target, isCurrent);
      }
    } catch {
      if (isCurrent()) target.onResult("studio.importJsonError");
    }
  };

  return {
    importThemeText: (raw: string, fallbackName: string, target: ImportTarget) =>
      importSource(raw, fallbackName, target, startAttempt()),
    importThemeFile,
    cancelPendingImport() {
      latestAttempt += 1;
    },
  };
};
