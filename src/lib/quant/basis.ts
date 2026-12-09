import {
  BasisDirection,
  PerpBasisSnapshot,
  PerpVenueQuote,
} from './types';

export const CANONICAL_SOLANA_PERP_MINTS: ReadonlyArray<{
  symbol: string;
  mint: string;
}> = [
  { symbol: 'SOL', mint: 'So11111111111111111111111111111111111111112' },
  { symbol: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  { symbol: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm' },
  { symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  { symbol: 'JTO', mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL' },
  { symbol: 'PYTH', mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3' },
  { symbol: 'TRUMP', mint: '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN' },
  { symbol: 'FARTCOIN', mint: '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump' },
  { symbol: 'POPCAT', mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr' },
  { symbol: 'BOME', mint: 'ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82' },
  { symbol: 'PNUT', mint: '2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump' },
  { symbol: 'GRASS', mint: 'Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs' },
  { symbol: 'ARC', mint: '61V8vBaqAGMpgDQi4JcAwo1dmBGHsyhzodcPqnEVpump' },
  { symbol: 'JELLYJELLY', mint: 'FeR8VBqNRSUD5NtXAj2n3j1dAHkZHfyDktKuLXD4pump' },
  { symbol: 'PIPPIN', mint: 'Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump' },
  { symbol: 'ZEREBRO', mint: '8x5VqbHA8D7NkD52uNuS5nnt3PwA8pLD34ymskeSo2Wn' },
];

export const CANONICAL_SYMBOL_BY_MINT: ReadonlyMap<string, string> = new Map(
  CANONICAL_SOLANA_PERP_MINTS.map((item) => [item.mint, item.symbol])
);

const K_PREFIX_TOKENS = new Set(['KBONK', 'KPEPE', 'KSHIB', 'KFLOKI', 'KMOG']);

/**
 * Strips CEX multiplier prefixes (1000BONK, 1000000MOG, KBONK) to canonical symbol + unit scale.
 */
export function normalizePerpContractBase(rawBase: string): {
  symbol: string;
  scale: number;
} {
  const upper = rawBase.trim().toUpperCase();
  if (upper.startsWith('1000000') && upper.length > 7) {
    return { symbol: upper.slice(7), scale: 1_000_000 };
  }
  if (upper.startsWith('1000') && upper.length > 4) {
    return { symbol: upper.slice(4), scale: 1_000 };
  }
  if (K_PREFIX_TOKENS.has(upper)) {
    return { symbol: upper.slice(1), scale: 1_000 };
  }
  return { symbol: upper, scale: 1 };
}

/**
 * Annualizes venue funding rate (%) using venue settlement cadence:
 * Hyperliquid settles hourly (24x365); Binance Futures & Bybit settle every 8h (3x365).
 */
export function computeFundingAprPct(
  fundingRatePct: number,
  venue: PerpVenueQuote['venue']
): number {
  if (!Number.isFinite(fundingRatePct)) return 0;
  const periodsPerDay = venue === 'Hyperliquid' ? 24 : 3;
  return Number((fundingRatePct * periodsPerDay * 365).toFixed(2));
}

export interface ExecutableBasisInput {
  symbol: string;
  dexPriceUsd: number;
  dexImpactPct: number;
  dexFeePct?: number;
  venues: PerpVenueQuote[];
  maxSanityDivergencePct?: number;
}

/**
 * Computes Perp-vs-Solana-DEX basis (in bps) net of DEX slippage & fee drag,
 * enforcing a 15% (1500 bps) price-sanity guard against CEX ticker collisions.
 */
export function computeExecutableBasis(
  input: ExecutableBasisInput
): PerpBasisSnapshot | null {
  if (!Number.isFinite(input.dexPriceUsd) || input.dexPriceUsd <= 0) return null;
  if (!input.venues || input.venues.length === 0) return null;

  const maxDivFrac = (input.maxSanityDivergencePct ?? 15) / 100;
  const saneVenues = input.venues.filter((v) => {
    if (!Number.isFinite(v.unitPriceUsd) || v.unitPriceUsd <= 0) return false;
    const relDiff = Math.abs(v.unitPriceUsd - input.dexPriceUsd) / input.dexPriceUsd;
    return relDiff <= maxDivFrac;
  });

  if (saneVenues.length === 0) return null;

  const sortedVenues = [...saneVenues].sort(
    (a, b) => b.openInterestUsd - a.openInterestUsd
  );
  const primary = sortedVenues[0];

  const rawBasisBps =
    ((primary.unitPriceUsd - input.dexPriceUsd) / input.dexPriceUsd) * 10_000;
  const dexFeePct = Number.isFinite(input.dexFeePct) ? (input.dexFeePct as number) : 0.25;
  const dexImpactPct = Number.isFinite(input.dexImpactPct)
    ? Math.max(0, input.dexImpactPct)
    : 0;
  const dexEntryDragBps = (dexImpactPct + dexFeePct) * 100;
  const netExecutableEdgeBps = Math.abs(rawBasisBps) - dexEntryDragBps;

  const direction: BasisDirection =
    rawBasisBps >= 5
      ? 'LONG_SPOT_SHORT_PERP'
      : rawBasisBps <= -5
      ? 'SHORT_SPOT_LONG_PERP'
      : 'NEUTRAL';

  const fundingAprPct = computeFundingAprPct(primary.fundingRatePct, primary.venue);
  const dailyCarryBps = (Math.abs(fundingAprPct) / 365) * 100;
  const carryPaybackDays =
    dailyCarryBps > 0.05 ? Number((dexEntryDragBps / dailyCarryBps).toFixed(1)) : null;

  return {
    symbol: input.symbol,
    bestVenue: primary.venue,
    perpPriceUsd: primary.unitPriceUsd,
    dexPriceUsd: input.dexPriceUsd,
    rawBasisBps: Number(rawBasisBps.toFixed(1)),
    dexEntryDragBps: Number(dexEntryDragBps.toFixed(1)),
    netExecutableEdgeBps: Number(netExecutableEdgeBps.toFixed(1)),
    fundingRatePct: primary.fundingRatePct,
    fundingAprPct,
    carryPaybackDays,
    openInterestUsd: primary.openInterestUsd,
    venuesCount: sortedVenues.length,
    direction,
    venues: sortedVenues,
  };
}
