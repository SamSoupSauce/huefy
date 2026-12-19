import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/shared/ui/cn";
import styles from "./GlassPanel.module.css";

export type GlassPanelProps = HTMLAttributes<HTMLDivElement> & {
  variant?: "soft" | "elevated" | "solid" | "control" | "tint";
  size?: "sm" | "md" | "lg" | "none";
  className?: string;
  children: ReactNode;
};

export function GlassPanel({
  variant = "soft",
  size = "md",
  className,
  children,
  ...props
}: GlassPanelProps) {
  return (
    <div className={cn(styles.panel, styles[variant], styles[size], className)} {...props}>
      {children}
    </div>
  );
}
