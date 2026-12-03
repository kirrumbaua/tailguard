import { TailRiskGrade } from './quant/types';

export function fmtUsd(n: number, compact = false): string {
  if (!Number.isFinite(n)) return '$0.00';
  if (compact) {
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  }
  const abs = Math.abs(n);
  const maxDigits = abs > 0 && abs < 0.01 ? 6 : abs > 0 && abs < 1 ? 4 : 2;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDigits,
  }).format(n);
}

export function fmtPrice(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '$0.00';
  if (n >= 100) return `$${n.toFixed(2)}`;
  if (n >= 1) return `$${n.toFixed(3)}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(6)}`;
}

export function fmtPct(n: number, showPlus = false): string {
  if (!Number.isFinite(n)) return '0.00%';
  const sign = showPlus && n > 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}%`;
}

export function gradeMeta(grade: TailRiskGrade): {
  label: string;
  shortLabel: string;
  textClass: string;
  dotClass: string;
  badgeClass: string;
} {
  switch (grade) {
    case 'LOW_RISK':
      return {
        label: 'Low Risk',
        shortLabel: 'LOW',
        textClass: 'text-emerald-400',
        dotClass: 'bg-emerald-400',
        badgeClass: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400',
      };
    case 'MODERATE':
      return {
        label: 'Moderate',
        shortLabel: 'MOD',
        textClass: 'text-zinc-200',
        dotClass: 'bg-zinc-300',
        badgeClass: 'border-zinc-700 bg-zinc-800/80 text-zinc-200',
      };
    case 'ELEVATED':
      return {
        label: 'Elevated',
        shortLabel: 'ELEV',
        textClass: 'text-amber-400',
        dotClass: 'bg-amber-400',
        badgeClass: 'border-amber-500/25 bg-amber-500/10 text-amber-400',
      };
    case 'EXTREME_TAIL':
      return {
        label: 'Extreme Tail',
        shortLabel: 'TAIL',
        textClass: 'text-red-400',
        dotClass: 'bg-red-400',
        badgeClass: 'border-red-500/25 bg-red-500/10 text-red-400',
      };
  }
}
