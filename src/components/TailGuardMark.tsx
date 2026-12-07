import { cn } from '@/lib/utils';

interface TailGuardMarkProps {
  className?: string;
  size?: number;
}

/**
 * Bespoke geometric brand mark: three stepped liquidity-depth bars with the
 * oversized fat tail sliced cleanly by a precision horizontal risk-gate bar.
 */
export function TailGuardMark({ className, size = 22 }: TailGuardMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      {/* Left bar: base depth */}
      <rect x="10" y="56" width="20" height="36" rx="3" fill="#ededed" />
      {/* Center bar: healthy clip */}
      <rect x="39" y="38" width="20" height="54" rx="3" fill="#ededed" />
      {/* Right bar lower: capped execution inside limit */}
      <rect x="68" y="38" width="20" height="54" rx="3" fill="#ededed" />
      {/* Right bar upper: truncated fat tail above the gate */}
      <rect x="68" y="8" width="20" height="17" rx="3" fill="#ededed" fillOpacity="0.3" />
      {/* Precision horizontal gate slicing the tail */}
      <rect x="8" y="29" width="84" height="5" rx="2.5" fill="#4cc38a" />
    </svg>
  );
}

interface TailGuardLockupProps {
  className?: string;
  markSize?: number;
}

export function TailGuardLockup({
  className,
  markSize = 21,
}: TailGuardLockupProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <TailGuardMark size={markSize} />
      <span
        translate="no"
        className="font-sans text-[16px] font-semibold leading-none tracking-[-0.025em] text-foreground"
      >
        TailGuard
      </span>
    </span>
  );
}
