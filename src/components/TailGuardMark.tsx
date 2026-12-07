import { cn } from '@/lib/utils';

interface TailGuardMarkProps {
  size?: number;
  className?: string;
}

/**
 * Official TailGuard "Cutoff" monochrome brand mark generated via brand-identity kit (kit/A/logo/master-symbol.svg).
 * Two-piece architectural monolith sheared along a 75.5-degree cutoff plane into safe mass and stepped tail clip.
 * Pure monochrome currentColor: semantic colour is reserved strictly for live UI risk telemetry.
 */
export function TailGuardMark({ size = 20, className }: TailGuardMarkProps) {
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
      <path
        id="cutoff-safe-mass"
        d="M10 16L64 16L48 78L10 78Z"
        fill="currentColor"
      />
      <path
        id="cutoff-tail-clip"
        d="M74 22L90 22L90 84L58 84Z"
        fill="currentColor"
      />
    </svg>
  );
}

interface TailGuardLockupProps {
  markSize?: number;
  className?: string;
  wordmarkClassName?: string;
}

export function TailGuardLockup({
  markSize = 20,
  className,
  wordmarkClassName,
}: TailGuardLockupProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <TailGuardMark size={markSize} />
      <span
        translate="no"
        className={cn(
          'font-sans text-[15px] font-medium leading-none tracking-[-0.025em] text-foreground',
          wordmarkClassName
        )}
      >
        TailGuard
      </span>
    </span>
  );
}
