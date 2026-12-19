type BrandMarkProps = {
  className?: string;
  size?: number;
};

export function BrandMark({ className, size = 18 }: BrandMarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7.25" stroke="currentColor" strokeWidth="1.75" />
      <path d="M10 4.5a5.5 5.5 0 0 1 0 11" fill="currentColor" opacity="0.28" />
    </svg>
  );
}
