import type { CSSProperties } from "react";
import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import type { MessageKey } from "@/shared/model/i18n";
import type { Theme } from "@/shared/model/models";
import type { PreviewLanguage } from "@/shared/model/preview";
import { createTerminalPreviewScenario } from "@/shared/model/preview";
import styles from "./BuilderPanel.module.css";

type TerminalLivePreviewProps = {
  theme: Theme;
  previewLanguage: PreviewLanguage;
  previewFileName: string;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
};

const TERMINAL_SWATCH_ORDER = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const;

export const TerminalLivePreview = ({
  theme,
  previewLanguage,
  previewFileName,
  t,
}: TerminalLivePreviewProps) => {
  const palette = deriveAnsiPalette(theme);
  const scenario = createTerminalPreviewScenario(previewLanguage, previewFileName);
  const terminalStyle = {
    "--terminal-bg": palette.background,
    "--terminal-fg": palette.foreground,
    "--terminal-border": theme.ui.activeLine,
    "--terminal-muted": palette.brightBlack,
    "--terminal-font-family": `"${theme.typography.terminalFontFamily}", "SFMono-Regular", Consolas, monospace`,
    "--terminal-font-size": `${theme.typography.terminalFontSize}px`,
    "--terminal-line-height": String(theme.typography.terminalLineHeight),
  } as CSSProperties;

  return (
    <div className={styles["terminal-wrap"]} style={terminalStyle}>
      <div className={styles["terminal-head"]}>
        <div className={styles["terminal-traffic"]} aria-hidden>
          <span className={`${styles["terminal-dot"]} ${styles["terminal-dot-red"]}`} />
          <span className={`${styles["terminal-dot"]} ${styles["terminal-dot-yellow"]}`} />
          <span className={`${styles["terminal-dot"]} ${styles["terminal-dot-green"]}`} />
        </div>
        <span className={styles["terminal-title"]}>{scenario.tabLabel}</span>
      </div>
      <div className={styles["terminal-body"]}>
        <div className={styles["terminal-session"]}>
          <span style={{ color: palette.green }}>{t("preview.terminal.userHost")}</span>
          <span style={{ color: palette.brightBlack }}>:</span>
          <span style={{ color: palette.blue }}>{scenario.cwd}</span>
        </div>
        {scenario.lines.map((line, index) => (
          <p key={`${line.text}-${index}`} className={styles[`terminal-line-${line.kind}`]}>
            {line.kind === "command" ? (
              <>
                <span style={{ color: palette.brightBlack }}>$</span>{" "}
                <span style={{ color: palette.brightYellow }}>{line.text}</span>
              </>
            ) : (
              <span
                style={{
                  color:
                    line.kind === "info"
                      ? palette.cyan
                      : line.kind === "success"
                        ? palette.green
                        : line.kind === "warning"
                          ? palette.yellow
                          : line.kind === "error"
                            ? palette.red
                            : palette.brightBlack,
                }}
              >
                {line.text}
              </span>
            )}
          </p>
        ))}
      </div>
      <div className={styles["terminal-swatches"]}>
        {TERMINAL_SWATCH_ORDER.map((key) => (
          <span
            key={key}
            className={styles["terminal-swatch"]}
            style={{ background: palette[key] }}
            title={key}
          />
        ))}
      </div>
    </div>
  );
};
