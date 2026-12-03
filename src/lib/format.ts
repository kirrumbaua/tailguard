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
  textClass: string;
  bgClass: string;
  borderClass: string;
} {
  switch (grade) {
    case 'LOW_RISK':
      return {
        label: 'LOW RISK',
        textClass: 'text-[#00E5A0]',
        bgClass: 'bg-[#00E5A0]/10',
        borderClass: 'border-[#00E5A0]/30',
      };
    case 'MODERATE':
      return {
        label: 'MODERATE',
        textClass: 'text-[#7DD3FC]',
        bgClass: 'bg-[#7DD3FC]/10',
        borderClass: 'border-[#7DD3FC]/30',
      };
    case 'ELEVATED':
      return {
        label: 'ELEVATED',
        textClass: 'text-[#F5A623]',
        bgClass: 'bg-[#F5A623]/10',
        borderClass: 'border-[#F5A623]/30',
      };
    case 'EXTREME_TAIL':
      return {
        label: 'EXTREME TAIL',
        textClass: 'text-[#FF4D6D]',
        bgClass: 'bg-[#FF4D6D]/10',
        borderClass: 'border-[#FF4D6D]/30',
      };
  }
}
