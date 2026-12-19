type ToastProps = {
  message: string;
  visible: boolean;
  className?: string;
};

export function Toast({ message, visible, className }: ToastProps) {
  if (!visible) {
    return null;
  }

  return (
    <div className={className} role="status" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}
