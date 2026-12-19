import { useId, type ReactNode, type TextareaHTMLAttributes } from "react";
import { cn } from "@/shared/ui/cn";
import styles from "./TextAreaField.module.css";

export type TextAreaFieldProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "size"> & {
  label: ReactNode;
  hint?: ReactNode;
  hideLabel?: boolean;
  className?: string;
  textareaClassName?: string;
  labelClassName?: string;
};

export function TextAreaField({
  label,
  hint,
  hideLabel = false,
  className,
  textareaClassName,
  labelClassName,
  id,
  ...textareaProps
}: TextAreaFieldProps) {
  const reactId = useId();
  const generatedId = id ?? `huefy-textarea-${reactId}`;
  const hintId = generatedId && hint ? `${generatedId}-hint` : undefined;
  const autoAriaLabel =
    hideLabel && typeof label === "string" && !("aria-label" in textareaProps) ? label : undefined;

  return (
    <label className={cn(styles.field, className)} htmlFor={generatedId}>
      <span className={cn(styles.label, hideLabel && styles["label-hidden"], labelClassName)}>
        {label}
      </span>
      <textarea
        id={generatedId}
        className={cn(styles.textarea, textareaClassName)}
        aria-describedby={hintId}
        aria-label={autoAriaLabel}
        {...textareaProps}
      />
      {hint ? (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      ) : null}
    </label>
  );
}
