'use client';

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

interface MetricTooltipProps {
  label: string;
  formula: string;
  detail?: string;
}

export function MetricTooltip({ label, formula, detail }: MetricTooltipProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="w-fit self-start cursor-help border-b border-dotted border-muted-foreground/35 text-left text-xs text-muted-foreground transition-colors hover:border-foreground/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          {label}
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        className="max-w-xs border border-border bg-popover px-3 py-2 text-popover-foreground"
      >
        <div className="flex flex-col gap-1">
          <code className="font-mono text-[11px] text-foreground">{formula}</code>
          {detail ? (
            <p className="text-[11px] leading-snug text-muted-foreground">{detail}</p>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
