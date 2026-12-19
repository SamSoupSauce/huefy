import { useState, type ReactNode } from "react";
import { cn } from "@/shared/ui/cn";
import styles from "./Disclosure.module.css";

type DisclosureProps = {
  title: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  bodyClassName?: string;
};

export const Disclosure = ({
  title,
  children,
  open = false,
  onOpenChange,
  className,
  bodyClassName,
}: DisclosureProps) => {
  const [isOpen, setIsOpen] = useState(open);
  const isControlled = onOpenChange !== undefined;
  const resolvedOpen = isControlled ? open : isOpen;

  const toggleOpen = () => {
    const nextOpen = !resolvedOpen;
    if (!isControlled) {
      setIsOpen(nextOpen);
    }
    onOpenChange?.(nextOpen);
  };

  return (
    <div className={className} data-open={resolvedOpen ? "true" : "false"}>
      <button
        type="button"
        className={styles.trigger}
        aria-expanded={resolvedOpen}
        onClick={toggleOpen}
      >
        <span>{title}</span>
        <span className={styles.indicator} aria-hidden="true" />
      </button>
      <div className={cn(bodyClassName)} hidden={!resolvedOpen}>
        {children}
      </div>
    </div>
  );
};
