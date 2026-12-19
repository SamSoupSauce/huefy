import { cn } from "@/shared/ui/cn";
import styles from "./PaletteStrip.module.css";

export type PaletteStripProps = {
  colors: string[];
  size?: "sm" | "md" | "lg";
  className?: string;
  "aria-label"?: string;
};

export function PaletteStrip({
  colors,
  size = "md",
  className,
  "aria-label": ariaLabel,
}: PaletteStripProps) {
  return (
    <div
      className={cn(styles.strip, styles[size], className)}
      aria-label={ariaLabel ?? "Palette colors"}
    >
      {colors.map((color, index) => (
        <span
          key={`${color}-${index}`}
          className={styles.swatch}
          style={{ backgroundColor: color }}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}
