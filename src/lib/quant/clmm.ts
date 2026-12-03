import { ClmmBacktestResult, ClmmParams, ClmmPoint, OhlcvCandle } from './types';

function computeTokenAmounts(
  L: number,
  price: number,
  pa: number,
  pb: number
): { x: number; y: number } {
  const sqrtPa = Math.sqrt(pa);
  const sqrtPb = Math.sqrt(pb);
  if (price <= pa) {
    return {
      x: L * (1 / sqrtPa - 1 / sqrtPb),
      y: 0,
    };
  }
  if (price >= pb) {
    return {
      x: 0,
      y: L * (sqrtPb - sqrtPa),
    };
  }
  const sqrtP = Math.sqrt(price);
  return {
    x: L * (1 / sqrtP - 1 / sqrtPb),
    y: L * (sqrtP - sqrtPa),
  };
}

function solveLiquidity(
  depositUsd: number,
  p0: number,
  pa: number,
  pb: number
): { L: number; x0: number; y0: number } {
  const sqrtPa = Math.sqrt(pa);
  const sqrtPb = Math.sqrt(pb);

  if (p0 <= pa) {
    const x0 = depositUsd / p0;
    const denom = 1 / sqrtPa - 1 / sqrtPb;
    const L = denom > 0 ? x0 / denom : 0;
    return { L, x0, y0: 0 };
  }
  if (p0 >= pb) {
    const y0 = depositUsd;
    const denom = sqrtPb - sqrtPa;
    const L = denom > 0 ? y0 / denom : 0;
    return { L, x0: 0, y0 };
  }

  const sqrtP0 = Math.sqrt(p0);
  // V(p0) = L * (2*sqrt(p0) - p0/sqrt(pb) - sqrt(pa))
  const unitValue = 2 * sqrtP0 - p0 / sqrtPb - sqrtPa;
  const L = unitValue > 0 ? depositUsd / unitValue : 0;
  const { x, y } = computeTokenAmounts(L, p0, pa, pb);
  return { L, x0: x, y0: y };
}

/**
 * Exact Uniswap v3 / Concentrated Liquidity AMM backtester on historical OHLCV candles.
 * Sorts candles chronologically ascending and deduplicates timestamps before simulation.
 */
export function simulateClmmPosition(
  rawCandles: OhlcvCandle[],
  params: ClmmParams
): ClmmBacktestResult {
  const depositUsd = Math.max(1, params.depositUsd || 1000);
  const feeRate = Math.max(0, Math.min(0.05, params.feeRate || 0.0025));
  const poolTvlUsd = Math.max(depositUsd, params.poolTvlUsd || 100_000);

  // Deduplicate by timestamp and sort ascending
  const byTs = new Map<number, OhlcvCandle>();
  for (const c of rawCandles || []) {
    if (
      Number.isFinite(c.timestamp) &&
      Number.isFinite(c.close) &&
      c.close > 0 &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.high)
    ) {
      byTs.set(c.timestamp, c);
    }
  }
  const candles = Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);

  if (candles.length === 0) {
    throw new Error('At least one valid OHLCV candle is required for CLMM simulation.');
  }

  const entryPrice = candles[0].close;
  const rawLower = Math.min(params.lowerPrice, params.upperPrice);
  const rawUpper = Math.max(params.lowerPrice, params.upperPrice);
  const lowerPrice = Math.max(entryPrice * 1e-6, rawLower);
  const upperPrice = Math.max(lowerPrice * 1.005, rawUpper);

  const ratioSqrt = Math.sqrt(lowerPrice / upperPrice);
  const concentrationMultiplier = params.isFullRange
    ? 1
    : Math.min(8, Math.max(1, 1 / Math.max(0.01, 1 - ratioSqrt)));
  const poolShareUsed = Math.min(0.35, depositUsd / Math.max(poolTvlUsd, depositUsd));

  const { L, x0, y0 } = solveLiquidity(depositUsd, entryPrice, lowerPrice, upperPrice);

  let cumulativeFeesUsd = 0;
  let inRangeCount = 0;
  let peakValue = depositUsd;
  let maxDrawdownPct = 0;

  const series: ClmmPoint[] = candles.map((candle, idx) => {
    const price = candle.close;
    const candleLow = Math.min(candle.low, candle.high, price);
    const candleHigh = Math.max(candle.low, candle.high, price);

    const overlapsRange = candleHigh >= lowerPrice && candleLow <= upperPrice;
    const closeInRange = price >= lowerPrice && price <= upperPrice;

    if (closeInRange) {
      inRangeCount += 1;
    }

    // Candle 0 represents entry close; fees accrue on subsequent candles
    if (idx > 0 && overlapsRange && candle.volumeUsd > 0) {
      const candleSpan = candleHigh - candleLow;
      const overlapLow = Math.max(candleLow, lowerPrice);
      const overlapHigh = Math.min(candleHigh, upperPrice);
      const overlapSpan = Math.max(0, overlapHigh - overlapLow);
      const overlapFrac =
        candleSpan > 0 ? Math.min(1, overlapSpan / candleSpan) : closeInRange ? 1 : 0;

      const candleFees =
        candle.volumeUsd * feeRate * poolShareUsed * concentrationMultiplier * overlapFrac;
      cumulativeFeesUsd += candleFees;
    }

    const { x, y } = computeTokenAmounts(L, price, lowerPrice, upperPrice);
    const lpNoFeesUsd = x * price + y;
    const hodlUsd = x0 * price + y0;
    const lpTotalUsd = lpNoFeesUsd + cumulativeFeesUsd;

    if (lpTotalUsd > peakValue) {
      peakValue = lpTotalUsd;
    }
    const dd = peakValue > 0 ? ((peakValue - lpTotalUsd) / peakValue) * 100 : 0;
    if (dd > maxDrawdownPct) {
      maxDrawdownPct = dd;
    }

    return {
      timestamp: candle.timestamp,
      price,
      lpTotalUsd: Math.round(lpTotalUsd * 100) / 100,
      lpNoFeesUsd: Math.round(lpNoFeesUsd * 100) / 100,
      hodlUsd: Math.round(hodlUsd * 100) / 100,
      cumulativeFeesUsd: Math.round(cumulativeFeesUsd * 100) / 100,
      inRange: closeInRange,
    };
  });

  const last = series[series.length - 1];
  const timeInRangePct = (inRangeCount / series.length) * 100;
  const finalIlUsd = Math.round((last.lpNoFeesUsd - last.hodlUsd) * 100) / 100;
  const finalIlPct = last.hodlUsd > 0 ? (finalIlUsd / last.hodlUsd) * 100 : 0;
  const netVsHodlUsd = Math.round((last.lpTotalUsd - last.hodlUsd) * 100) / 100;
  const netReturnPct = ((last.lpTotalUsd - depositUsd) / depositUsd) * 100;

  let verdict = '';
  if (netVsHodlUsd >= 0 && timeInRangePct >= 65) {
    verdict = `Fee-positive LP (+$${netVsHodlUsd.toFixed(2)} vs HODL): fees outweighed $${Math.abs(finalIlUsd).toFixed(2)} IL with ${timeInRangePct.toFixed(0)}% time in range.`;
  } else if (netVsHodlUsd >= 0) {
    verdict = `Net beat HODL by +$${netVsHodlUsd.toFixed(2)}, but only ${timeInRangePct.toFixed(0)}% time in range — widen range to reduce rebalance drag.`;
  } else {
    verdict = `IL trap (-$${Math.abs(netVsHodlUsd).toFixed(2)} vs HODL): $${Math.abs(finalIlUsd).toFixed(2)} IL exceeded $${cumulativeFeesUsd.toFixed(2)} fees (${timeInRangePct.toFixed(0)}% in range).`;
  }

  return {
    entryPrice,
    exitPrice: last.price,
    lowerPrice,
    upperPrice,
    concentrationMultiplier: Math.round(concentrationMultiplier * 100) / 100,
    poolShareUsed: Math.round(poolShareUsed * 10_000) / 10_000,
    timeInRangePct: Math.round(timeInRangePct * 10) / 10,
    totalFeesUsd: Math.round(cumulativeFeesUsd * 100) / 100,
    finalLpTotalUsd: last.lpTotalUsd,
    finalLpNoFeesUsd: last.lpNoFeesUsd,
    finalHodlUsd: last.hodlUsd,
    finalIlUsd,
    finalIlPct: Math.round(finalIlPct * 100) / 100,
    netVsHodlUsd,
    netReturnPct: Math.round(netReturnPct * 100) / 100,
    maxDrawdownPct: Math.round(maxDrawdownPct * 100) / 100,
    verdict,
    series,
  };
}

export interface ClmmFrontierPoint {
  label: string;
  presetKey: '5' | '10' | '15' | '25' | '40' | '60' | 'full';
  widthPct: number | null;
  isFullRange: boolean;
  timeInRangePct: number;
  totalFeesUsd: number;
  finalIlUsd: number;
  netVsHodlUsd: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  isOptimal: boolean;
}

/**
 * Sweeps 7 concentrated-liquidity band widths across historical OHLCV candles
 * to locate the optimal fee-vs-IL frontier for a given Solana pool.
 */
export function computeClmmRangeFrontier(
  rawCandles: OhlcvCandle[],
  params: { depositUsd: number; feeRate: number; poolTvlUsd: number }
): ClmmFrontierPoint[] {
  const valid = (rawCandles || [])
    .filter((c) => Number.isFinite(c.timestamp) && Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp);

  if (valid.length < 2) return [];
  const p0 = valid[0].close;

  const presets: Array<{
    label: string;
    presetKey: ClmmFrontierPoint['presetKey'];
    widthPct: number | null;
    lower: number;
    upper: number;
    isFullRange: boolean;
  }> = [
    { label: '±5%', presetKey: '5', widthPct: 5, lower: p0 * 0.95, upper: p0 * 1.05, isFullRange: false },
    { label: '±10%', presetKey: '10', widthPct: 10, lower: p0 * 0.9, upper: p0 * 1.1, isFullRange: false },
    { label: '±15%', presetKey: '15', widthPct: 15, lower: p0 * 0.85, upper: p0 * 1.15, isFullRange: false },
    { label: '±25%', presetKey: '25', widthPct: 25, lower: p0 * 0.75, upper: p0 * 1.25, isFullRange: false },
    { label: '±40%', presetKey: '40', widthPct: 40, lower: p0 * 0.6, upper: p0 * 1.4, isFullRange: false },
    { label: '±60%', presetKey: '60', widthPct: 60, lower: p0 * 0.4, upper: p0 * 1.6, isFullRange: false },
    { label: 'Full', presetKey: 'full', widthPct: null, lower: p0 * 0.05, upper: p0 * 20, isFullRange: true },
  ];

  const rows: ClmmFrontierPoint[] = presets.map((pr) => {
    const res = simulateClmmPosition(valid, {
      depositUsd: params.depositUsd,
      lowerPrice: pr.lower,
      upperPrice: pr.upper,
      feeRate: params.feeRate,
      poolTvlUsd: params.poolTvlUsd,
      isFullRange: pr.isFullRange,
    });
    return {
      label: pr.label,
      presetKey: pr.presetKey,
      widthPct: pr.widthPct,
      isFullRange: pr.isFullRange,
      timeInRangePct: res.timeInRangePct,
      totalFeesUsd: res.totalFeesUsd,
      finalIlUsd: res.finalIlUsd,
      netVsHodlUsd: res.netVsHodlUsd,
      netReturnPct: res.netReturnPct,
      maxDrawdownPct: res.maxDrawdownPct,
      isOptimal: false,
    };
  });

  let bestIdx = 0;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].netVsHodlUsd > rows[bestIdx].netVsHodlUsd) {
      bestIdx = i;
    }
  }
  if (rows[bestIdx]) {
    rows[bestIdx].isOptimal = true;
  }
  return rows;
}
