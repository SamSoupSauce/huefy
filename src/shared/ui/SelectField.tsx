import { useId, type ReactNode, type SelectHTMLAttributes } from "react";
import { cn } from "@/shared/ui/cn";
import styles from "./SelectField.module.css";

export type SelectFieldProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & {
  label: ReactNode;
  hint?: ReactNode;
  hideLabel?: boolean;
  className?: string;
  selectClassName?: string;
  labelClassName?: string;
  children: ReactNode;
};

export function SelectField({
  label,
  hint,
  hideLabel = false,
  className,
  selectClassName,
  labelClassName,
  id,
  children,
  ...selectProps
}: SelectFieldProps) {
  const reactId = useId();
  const generatedId = id ?? `huefy-select-${reactId}`;
  const hintId = generatedId && hint ? `${generatedId}-hint` : undefined;

  return (
    <label className={cn(styles.field, className)} htmlFor={generatedId}>
      <span className={cn(styles.label, hideLabel && styles["label-hidden"], labelClassName)}>
        {label}
      </span>
      <select
        id={generatedId}
        className={cn(styles.select, selectClassName)}
        aria-describedby={hintId}
        {...selectProps}
      >
        {children}
      </select>
      {hint ? (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      ) : null}
    </label>
  );
}
