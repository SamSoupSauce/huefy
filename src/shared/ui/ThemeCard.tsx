import type { ReactNode } from "react";
import { PaletteStrip } from "@/shared/ui/PaletteStrip";
import { cn } from "@/shared/ui/cn";
import styles from "./ThemeCard.module.css";

export type ThemeCardProps = {
  themeId?: string;
  title: string;
  accentColor?: string;
  author?: ReactNode;
  badges?: ReactNode;
  paletteColors?: string[];
  preview: ReactNode;
  likeControl?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
};

export function ThemeCard({
  themeId,
  title,
  author,
  badges,
  paletteColors,
  preview,
  likeControl,
  actions,
  className,
  children,
}: ThemeCardProps) {
  return (
    <article className={cn(styles.card, className)} data-theme-id={themeId}>
      <div className={styles.previewSlot}>{preview}</div>
      {paletteColors && paletteColors.length > 0 ? (
        <PaletteStrip colors={paletteColors} size="md" aria-label={`${title} palette`} />
      ) : null}
      <div className={styles.identity}>
        <div className={styles.titleBlock}>
          <h2 className={styles.title}>{title}</h2>
          {author ? <div className={styles.author}>{author}</div> : null}
          {badges ? <div className={styles.badges}>{badges}</div> : null}
        </div>
        {likeControl ? <div className={styles.like}>{likeControl}</div> : null}
      </div>
      {children}
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </article>
  );
}
