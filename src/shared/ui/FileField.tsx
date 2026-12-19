import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/shared/ui/cn";
import styles from "./FileField.module.css";

export type FileFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "size"> & {
  label: ReactNode;
  hint?: ReactNode;
  hideLabel?: boolean;
  className?: string;
  inputClassName?: string;
  labelClassName?: string;
};

export function FileField({
  label,
  hint,
  hideLabel = false,
  className,
  inputClassName,
  labelClassName,
  id,
  ...inputProps
}: FileFieldProps) {
  const reactId = useId();
  const generatedId = id ?? `huefy-file-${reactId}`;
  const hintId = generatedId && hint ? `${generatedId}-hint` : undefined;

  return (
    <label className={cn(styles.field, className)} htmlFor={generatedId}>
      <span className={cn(styles.label, hideLabel && styles["label-hidden"], labelClassName)}>
        {label}
      </span>
      <input
        id={generatedId}
        type="file"
        className={cn(styles.input, inputClassName)}
        aria-describedby={hintId}
        {...inputProps}
      />
      {hint ? (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      ) : null}
    </label>
  );
}
