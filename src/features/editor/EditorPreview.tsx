import { useEffect, useRef, useState } from "react";
import styles from "./EditorPreview.module.css";
import type * as Monaco from "monaco-editor";
import type { Theme } from "@/shared/model/models";
import type { PreviewLanguage } from "@/shared/model/preview";
import {
  createMonacoThemeRefreshScheduler,
  MONACO_THEME_REFRESH_DELAY_MS,
} from "@/features/editor/monacoThemeScheduler";
import {
  attachMonacoFontRemeasure,
  createMonacoLivePreviewController,
  getOrCreateMonacoTelemetry,
  type MonacoLivePreviewController,
} from "@/features/editor/monacoLivePreview";
import { ensureEditorFontLoaded } from "@/shared/infra/editorFontLoader";

interface EditorPreviewProps {
  value: string;
  theme: Theme;
  language: PreviewLanguage;
  readOnly?: boolean;
  isLivePreview?: boolean;
  className?: string;
  ariaLabel?: string;
  keyboardLabel?: string;
  loadingText: string;
  unavailableText: string;
  onChange?: (value: string) => void;
}

type MonacoThemeModule = typeof import("./monacoTheme");

const MONACO_THEME_COMMIT_DELAY_MS = MONACO_THEME_REFRESH_DELAY_MS;
const MONACO_INITIAL_TOKENS_TIMEOUT_MS = 350;

const hasPaintedSyntaxTokens = (dom: HTMLElement | null): boolean => {
  if (!dom) return false;
  const spans = dom.querySelectorAll(".view-lines span[class*='mtk']");
  if (spans.length === 0) return false;
  const classes = new Set<string>();
  for (const span of spans) {
    const match = /\bmtk\d+\b/.exec(span.className);
    if (match) {
      classes.add(match[0]);
      if (classes.size >= 2) return true;
    }
  }
  return false;
};

const optionSignature = (theme: Theme, readOnly: boolean, ariaLabel?: string) =>
  [
    theme.typography.editorFontFamily,
    theme.typography.editorFontSize,
    theme.typography.editorLineHeight,
    theme.typography.editorLigatures ? "liga" : "plain",
    readOnly ? "ro" : "rw",
    ariaLabel ?? "",
  ].join("|");

function EditorPreview({
  value,
  theme,
  language,
  readOnly = true,
  isLivePreview = false,
  className,
  ariaLabel,
  keyboardLabel,
  loadingText,
  unavailableText,
  onChange,
}: EditorPreviewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelRef = useRef<Monaco.editor.ITextModel | null>(null);
  const monacoModuleRef = useRef<MonacoThemeModule | null>(null);
  const livePreviewRef = useRef<MonacoLivePreviewController | null>(null);
  const roleDecorationsRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const valueRef = useRef(value);
  const themeRef = useRef(theme);
  const languageRef = useRef(language);
  const ariaLabelRef = useRef(ariaLabel);
  const isLivePreviewRef = useRef(isLivePreview);
  const wasLivePreviewRef = useRef(isLivePreview);
  const optionSignatureRef = useRef(optionSignature(theme, readOnly, ariaLabel));
  const lastRemeasuredFontRef = useRef(theme.typography.editorFontFamily);
  const onChangeRef = useRef(onChange);
  const readOnlyRef = useRef(readOnly);
  const themeRefreshSchedulerRef = useRef<ReturnType<
    typeof createMonacoThemeRefreshScheduler
  > | null>(null);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    readOnlyRef.current = readOnly;
    const editor = editorRef.current;
    const monacoTools = monacoModuleRef.current;
    if (!editor || !monacoTools) return;
    const nextSignature = optionSignature(themeRef.current, readOnly, ariaLabelRef.current);
    if (optionSignatureRef.current === nextSignature) return;
    optionSignatureRef.current = nextSignature;
    editor.updateOptions(
      monacoTools.buildMonacoEditorOptions(themeRef.current, readOnly, ariaLabelRef.current),
    );
  }, [readOnly]);

  useEffect(() => {
    if (!hostRef.current) return;

    let disposed = false;
    let disposeContentSubscription: (() => void) | null = null;
    let disposeInitialReveal: (() => void) | null = null;
    let disposeFontRemeasure: (() => void) | null = null;
    const themeRefreshScheduler = createMonacoThemeRefreshScheduler({
      delayMs: MONACO_THEME_COMMIT_DELAY_MS,
      requestFrame: window.requestAnimationFrame.bind(window),
      cancelFrame: window.cancelAnimationFrame.bind(window),
      setTimer: window.setTimeout.bind(window),
      clearTimer: window.clearTimeout.bind(window),
    });
    themeRefreshSchedulerRef.current = themeRefreshScheduler;

    const releasePreview = () => {
      disposeInitialReveal?.();
      disposeInitialReveal = null;
      disposeFontRemeasure?.();
      disposeFontRemeasure = null;
      disposeContentSubscription?.();
      disposeContentSubscription = null;
      roleDecorationsRef.current?.clear();
      roleDecorationsRef.current = null;
      livePreviewRef.current?.dispose();
      livePreviewRef.current = null;
      editorRef.current?.dispose();
      modelRef.current?.dispose();
      monacoModuleRef.current = null;
      editorRef.current = null;
      modelRef.current = null;
    };

    void import("./monacoTheme")
      .then((monacoTools) => {
        if (disposed || !hostRef.current) return;

        monacoTools.configureMonacoWorkers();
        const initialTheme = themeRef.current;
        const controller = createMonacoLivePreviewController({
          host: hostRef.current,
          getEditorDom: () => editorRef.current?.getDomNode() ?? null,
          defineTheme: (nextTheme) => monacoTools.defineHuefyMonacoTheme(nextTheme),
          setTheme: () => monacoTools.monaco.editor.setTheme(monacoTools.HUEFY_MONACO_THEME_ID),
          getTokenizedLines: () => {
            const activeModel = modelRef.current;
            if (!activeModel) return null;
            const text = activeModel.getValue();
            return {
              text,
              lines: monacoTools.monaco.editor.tokenize(text, activeModel.getLanguageId()),
            };
          },
          syncRoleDecorations: (ranges) => {
            roleDecorationsRef.current?.set(
              ranges.map((item) => ({
                range: new monacoTools.monaco.Range(
                  item.lineNumber,
                  item.startColumn,
                  item.lineNumber,
                  item.endColumn,
                ),
                options: { inlineClassName: item.inlineClassName },
              })),
            );
          },
          telemetry: getOrCreateMonacoTelemetry(),
        });

        livePreviewRef.current = controller;
        controller.defineInitialTheme(initialTheme);
        optionSignatureRef.current = optionSignature(
          initialTheme,
          readOnlyRef.current,
          ariaLabelRef.current,
        );

        const model = monacoTools.monaco.editor.createModel(
          valueRef.current,
          monacoTools.toMonacoLanguage(languageRef.current),
        );
        modelRef.current = model;
        const editor = monacoTools.monaco.editor.create(hostRef.current, {
          ...monacoTools.buildMonacoEditorOptions(
            initialTheme,
            readOnlyRef.current,
            ariaLabelRef.current,
          ),
          model,
        });
        editorRef.current = editor;
        roleDecorationsRef.current = editor.createDecorationsCollection([]);
        const subscription = editor.onDidChangeModelContent(() => {
          if (!isLivePreviewRef.current) {
            livePreviewRef.current?.refreshCleanMtkMap(themeRef.current);
          }
          if (readOnlyRef.current || !onChangeRef.current) return;
          onChangeRef.current(editor.getValue());
        });

        disposeContentSubscription = () => subscription.dispose();
        monacoModuleRef.current = monacoTools;

        controller.finalizeInitialTheme(initialTheme);

        if (isLivePreviewRef.current) {
          wasLivePreviewRef.current = true;
          controller.updateLiveTheme(themeRef.current);
        }

        disposeFontRemeasure = attachMonacoFontRemeasure(
          typeof document !== "undefined" ? document.fonts : undefined,
          () => {
            if (disposed || !monacoModuleRef.current) return;
            monacoModuleRef.current.monaco.editor.remeasureFonts();
            controller.recordRemeasureFonts();
          },
        );

        let revealed = false;
        let revealFrameId: number | null = null;
        let revealTimerId: number | null = null;
        let tokenObserver: MutationObserver | null = null;

        const clearInitialReveal = () => {
          if (revealFrameId !== null) {
            window.cancelAnimationFrame(revealFrameId);
            revealFrameId = null;
          }
          if (revealTimerId !== null) {
            window.clearTimeout(revealTimerId);
            revealTimerId = null;
          }
          tokenObserver?.disconnect();
          tokenObserver = null;
        };
        disposeInitialReveal = clearInitialReveal;

        const commitReveal = () => {
          if (disposed || revealed) return;
          revealed = true;
          clearInitialReveal();
          if (!isLivePreviewRef.current) {
            livePreviewRef.current?.refreshCleanMtkMap(themeRef.current);
          }
          setStatus("ready");
        };

        const editorDom = editor.getDomNode();
        const needsSyntaxTokens =
          model.getLanguageId() !== "plaintext" &&
          model.getValue().trim().length > 0 &&
          editorDom !== null;

        const checkAndReveal = () => {
          if (disposed || revealed) return;
          if (!needsSyntaxTokens || hasPaintedSyntaxTokens(editorDom)) {
            commitReveal();
          }
        };

        if (!needsSyntaxTokens) {
          revealFrameId = window.requestAnimationFrame(() => {
            revealFrameId = null;
            commitReveal();
          });
        } else {
          if (typeof MutationObserver !== "undefined" && editorDom) {
            tokenObserver = new MutationObserver(() => {
              checkAndReveal();
            });
            tokenObserver.observe(editorDom, {
              subtree: true,
              childList: true,
              attributes: true,
              attributeFilter: ["class"],
            });
          }
          revealFrameId = window.requestAnimationFrame(() => {
            revealFrameId = null;
            checkAndReveal();
          });
          revealTimerId = window.setTimeout(commitReveal, MONACO_INITIAL_TOKENS_TIMEOUT_MS);
        }
      })
      .catch(() => {
        if (disposed) return;
        releasePreview();
        setStatus("unavailable");
      });

    return () => {
      disposed = true;
      themeRefreshScheduler.dispose();
      themeRefreshSchedulerRef.current = null;
      releasePreview();
    };
  }, []);

  useEffect(() => {
    if (status !== "ready" || readOnly || !keyboardLabel || !navigator.maxTouchPoints) return;
    // Monaco creates this focusable shortcut lazily, separately from the editor input.
    const editor = editorRef.current;
    editor?.getContribution("editor.contrib.iPadShowKeyboard");
    editor
      ?.getDomNode()
      ?.querySelector("textarea.iPadShowKeyboard")
      ?.setAttribute("aria-label", keyboardLabel);
  }, [status, readOnly, keyboardLabel]);

  useEffect(() => {
    valueRef.current = value;
    const model = modelRef.current;
    if (!model || model.getValue() === value) return;
    model.setValue(value);
    if (!isLivePreviewRef.current) {
      livePreviewRef.current?.refreshCleanMtkMap(themeRef.current);
    }
  }, [value]);

  useEffect(() => {
    languageRef.current = language;
    const model = modelRef.current;
    const monacoTools = monacoModuleRef.current;
    if (!model || !monacoTools) return;
    monacoTools.monaco.editor.setModelLanguage(model, monacoTools.toMonacoLanguage(language));
    if (!isLivePreviewRef.current) {
      livePreviewRef.current?.refreshCleanMtkMap(themeRef.current);
    }
  }, [language]);

  useEffect(() => {
    ariaLabelRef.current = ariaLabel;
    const editor = editorRef.current;
    const monacoTools = monacoModuleRef.current;
    if (!editor || !monacoTools) return;
    const nextSignature = optionSignature(themeRef.current, readOnlyRef.current, ariaLabel);
    if (optionSignatureRef.current === nextSignature) return;
    optionSignatureRef.current = nextSignature;
    editor.updateOptions(
      monacoTools.buildMonacoEditorOptions(themeRef.current, readOnlyRef.current, ariaLabel),
    );
  }, [ariaLabel]);

  useEffect(() => {
    themeRef.current = theme;
    isLivePreviewRef.current = isLivePreview;

    const monacoTools = monacoModuleRef.current;
    const controller = livePreviewRef.current;
    if (!monacoTools || !controller) {
      wasLivePreviewRef.current = isLivePreview;
      return;
    }

    const syncEditorOptions = (nextTheme: Theme) => {
      const editor = editorRef.current;
      const nextOptionSignature = optionSignature(
        nextTheme,
        readOnlyRef.current,
        ariaLabelRef.current,
      );
      if (optionSignatureRef.current === nextOptionSignature) return;
      optionSignatureRef.current = nextOptionSignature;
      editor?.updateOptions(
        monacoTools.buildMonacoEditorOptions(nextTheme, readOnlyRef.current, ariaLabelRef.current),
      );
    };

    // Active drag (Hue Orb / slider): update CSS custom properties only, avoiding defineTheme/setTheme calls.
    if (isLivePreview) {
      themeRefreshSchedulerRef.current?.cancel();
      controller.updateLiveTheme(theme);
      wasLivePreviewRef.current = true;
      return;
    }

    // Drag just committed (true -> false): single clean Monaco commit + drop live override.
    if (wasLivePreviewRef.current) {
      wasLivePreviewRef.current = false;
      themeRefreshSchedulerRef.current?.cancel();
      controller.commitTheme(theme);
      syncEditorOptions(theme);
      return;
    }

    // Discrete non-drag edit: instant next-frame commit via scheduler (delayMs = 0).
    themeRefreshSchedulerRef.current?.schedule(() => {
      const currentMonacoTools = monacoModuleRef.current;
      const currentController = livePreviewRef.current;
      if (!currentMonacoTools || !currentController || isLivePreviewRef.current) return;

      const currentTheme = themeRef.current;
      currentController.commitTheme(currentTheme);
      syncEditorOptions(currentTheme);
    });
  }, [theme, isLivePreview]);

  useEffect(() => {
    const requestedFont = theme.typography.editorFontFamily;
    let cancelled = false;

    void ensureEditorFontLoaded(requestedFont)
      .then((loadedWebfont) => {
        if (cancelled) return;
        const monacoTools = monacoModuleRef.current;
        const controller = livePreviewRef.current;
        if (!monacoTools || !controller || status !== "ready") return;
        const fontChanged = lastRemeasuredFontRef.current !== requestedFont;
        if (!fontChanged && !loadedWebfont) return;
        lastRemeasuredFontRef.current = requestedFont;
        monacoTools.monaco.editor.remeasureFonts();
        controller.recordRemeasureFonts();
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [theme.typography.editorFontFamily, status]);

  return (
    <div
      className={className ? `${className} ${styles.frame}` : styles.frame}
      aria-label={ariaLabel}
      data-preview-engine="monaco"
    >
      <div
        ref={hostRef}
        className={status === "ready" ? styles.host : `${styles.host} ${styles.hostLoading}`}
        aria-busy={status === "loading"}
        aria-hidden={status === "ready" ? undefined : true}
      />
      {status === "loading" && (
        <div className={styles.fallback}>
          <p className={styles.srOnly} role="status">
            {loadingText}
          </p>
        </div>
      )}
      {status === "unavailable" && (
        <div className={styles.fallback}>
          <p className={styles.status} role="status">
            {unavailableText}
          </p>
          <pre className={styles.code}>{value}</pre>
        </div>
      )}
    </div>
  );
}

export default EditorPreview;
