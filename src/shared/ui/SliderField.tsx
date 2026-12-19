import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/shared/ui/cn";
import styles from "./SliderField.module.css";

export type SliderFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "size" | "onChange"
> & {
  label: ReactNode;
  displayValue?: ReactNode;
  onValueChange: (value: number) => void;
  onCommit?: () => void;
  className?: string;
  inputClassName?: string;
  labelClassName?: string;
};

export function SliderField({
  label,
  displayValue,
  onValueChange,
  onCommit,
  className,
  inputClassName,
  labelClassName,
  id,
  min,
  max,
  step,
  value,
  ...rest
}: SliderFieldProps) {
  const numericValue = typeof value === "number" ? value : Number(value ?? 0);
  const numericMin = typeof min === "number" ? min : Number(min ?? 0);
  const numericMax = typeof max === "number" ? max : Number(max ?? 100);
  const reactId = useId();
  const generatedId = id ?? `huefy-slider-${reactId}`;
  const valueText =
    typeof label === "string" && displayValue ? `${label} ${displayValue}` : undefined;

  return (
    <label className={cn(styles.field, className)} htmlFor={generatedId}>
      <span className={cn(styles.label, labelClassName)}>
        {label}
        {displayValue != null ? <var className={styles.value}>{displayValue}</var> : null}
      </span>
      <input
        {...rest}
        id={generatedId}
        type="range"
        className={cn(styles.slider, inputClassName)}
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuemin={numericMin}
        aria-valuemax={numericMax}
        aria-valuenow={numericValue}
        aria-valuetext={valueText}
        onChange={(event) => onValueChange(Number(event.target.value))}
        onPointerUp={onCommit}
        onPointerCancel={onCommit}
        onKeyUp={onCommit}
        onBlur={onCommit}
      />
    </label>
  );
}
