import type { ReactNode } from "react";
import { Button } from "@/shared/ui/Button";
import { GlassPanel } from "@/shared/ui/GlassPanel";
import { cn } from "@/shared/ui/cn";
import styles from "./StatePanel.module.css";

export type StatePanelTone = "loading" | "empty" | "error" | "info" | "success";

export type StatePanelAction = {
  label: string;
  href?: string;
  onClick?: () => void;
};

export type StatePanelProps = {
  tone?: StatePanelTone;
  eyebrow: string;
  title: string;
  description?: string;
  action?: StatePanelAction;
  className?: string;
  children?: ReactNode;
};

export function StatePanel({
  tone = "info",
  eyebrow,
  title,
  description,
  action,
  className,
  children,
}: StatePanelProps) {
  const role = tone === "error" ? "alert" : "status";
  const ariaLive = tone === "error" ? "assertive" : "polite";
  const actionTone =
    tone === "error" ? "danger" : tone === "loading" || tone === "success" ? "accent" : "neutral";

  return (
    <GlassPanel
      variant="soft"
      size="md"
      className={cn(styles.panel, styles[tone], className)}
      role={role}
      aria-live={ariaLive}
    >
      <div className={styles.eyebrow}>{eyebrow}</div>
      <h2 className={styles.title}>{title}</h2>
      {description && <p className={styles.description}>{description}</p>}
      {children && <div className={styles.body}>{children}</div>}
      {action && (
        <div className={styles.action}>
          <Button
            href={action.href}
            onClick={action.onClick}
            variant={tone === "error" ? "primary" : "secondary"}
            tone={actionTone}
          >
            {action.label}
          </Button>
        </div>
      )}
    </GlassPanel>
  );
}
