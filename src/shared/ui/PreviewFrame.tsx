import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/shared/ui/cn";
import styles from "./PreviewFrame.module.css";

type PreviewFramePalette = {
  background: string;
  activeLine: string;
  foreground: string;
  comment: string;
  error: string;
  number: string;
  string: string;
  keyword?: string;
  function?: string;
  type?: string;
};

export type PreviewFrameProps = {
  palette: PreviewFramePalette;
  fileName: string;
  children: ReactNode;
  size?: "sm" | "md" | "lg";
  surface?: "card" | "flush";
  paletteDots?: string[];
  isLightTheme?: boolean;
  overlay?: ReactNode;
  className?: string;
  "aria-label"?: string;
};

export type PreviewTokenProps = {
  color: string;
  weight?: 400 | 500 | 600 | 700;
  children: ReactNode;
};

export function PreviewToken({ color, weight = 400, children }: PreviewTokenProps) {
  return <span style={{ color, fontWeight: weight }}>{children}</span>;
}

export function PreviewFrame({
  palette,
  fileName,
  children,
  size = "md",
  surface = "card",
  paletteDots,
  isLightTheme = false,
  overlay,
  className,
  "aria-label": ariaLabel,
}: PreviewFrameProps) {
  const frameStyle = {
    "--preview-bg": palette.background,
    "--preview-active-line": palette.activeLine,
    "--preview-fg": palette.foreground,
    "--preview-comment": palette.comment,
  } as CSSProperties;

  const dots = (
    paletteDots && paletteDots.length > 0
      ? paletteDots
      : [
          palette.keyword ?? palette.foreground,
          palette.function ?? palette.string,
          palette.string,
          palette.number,
          palette.error,
        ]
  ).slice(0, 5);

  return (
    <div
      className={cn(styles.frame, styles[size], surface === "flush" && styles.flush, className)}
      style={frameStyle}
      aria-label={ariaLabel}
    >
      <div className={styles.bar}>
        <span className={styles.fileName}>{fileName}</span>
        <span className={styles.paletteDots} aria-hidden="true">
          {dots.map((color, index) => (
            <span
              key={`${color}-${index}`}
              className={styles.paletteDot}
              style={{ "--preview-dot-color": color } as CSSProperties}
            />
          ))}
        </span>
      </div>
      <div className={cn(styles.codeWrap, isLightTheme && styles.codeWrapLight)}>
        <pre className={styles.code}>{children}</pre>
        {overlay ? <div className={styles.overlay}>{overlay}</div> : null}
      </div>
    </div>
  );
}
