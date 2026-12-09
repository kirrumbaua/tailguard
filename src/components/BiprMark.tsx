import { cn } from '@/lib/utils';

interface BiprMarkProps {
  size?: number;
  className?: string;
}

/**
 * Pure monochrome geometric stepped basis-point mark ("Bipr").
 * Zero shields, badges, or decorative glows: color stays locked to currentColor.
 */
export function BiprMark({ size = 20, className }: BiprMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('shrink-0 text-foreground', className)}
    >
      <rect x="14" y="18" width="44" height="24" rx="2" fill="currentColor" />
      <rect x="14" y="54" width="72" height="28" rx="2" fill="currentColor" />
      <rect x="66" y="18" width="20" height="24" rx="2" fill="currentColor" fillOpacity="0.42" />
    </svg>
  );
}

interface BiprLockupProps {
  markSize?: number;
  className?: string;
  wordmarkClassName?: string;
}

export function BiprLockup({
  markSize = 20,
  className,
  wordmarkClassName,
}: BiprLockupProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <BiprMark size={markSize} />
      <span
        translate="no"
        className={cn(
          'font-sans text-[15px] font-medium leading-none tracking-[-0.025em] text-foreground',
          wordmarkClassName
        )}
      >
        Bipr
      </span>
    </span>
  );
}
