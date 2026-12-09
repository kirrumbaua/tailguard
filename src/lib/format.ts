import { BiprGrade } from './quant/types';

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

export function fmtBps(bps: number, showPlus = false, decimals = 1): string {
  if (!Number.isFinite(bps)) return '0 bps';
  const sign = showPlus && bps > 0 ? '+' : '';
  const val = Math.abs(bps) >= 100 && decimals > 0 ? Math.round(bps) : Number(bps.toFixed(decimals));
  return `${sign}${val.toLocaleString('en-US')} bps`;
}

export function gradeMeta(grade: BiprGrade): {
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
        textClass: 'text-signal-pos',
        dotClass: 'bg-signal-pos',
        badgeClass: 'border-signal-pos/30 bg-signal-pos/10 text-signal-pos',
      };
    case 'MODERATE':
      return {
        label: 'Moderate',
        shortLabel: 'MOD',
        textClass: 'text-foreground',
        dotClass: 'bg-foreground/70',
        badgeClass: 'border-border bg-secondary text-foreground',
      };
    case 'ELEVATED':
      return {
        label: 'Elevated',
        shortLabel: 'ELEV',
        textClass: 'text-signal-warn',
        dotClass: 'bg-signal-warn',
        badgeClass: 'border-signal-warn/35 bg-signal-warn/10 text-signal-warn',
      };
    case 'EXTREME_TAIL':
      return {
        label: 'Extreme Tail',
        shortLabel: 'TAIL',
        textClass: 'text-signal-neg',
        dotClass: 'bg-signal-neg',
        badgeClass: 'border-signal-neg/35 bg-signal-neg/10 text-signal-neg',
      };
  }
}
