import { computeConstantProductImpact } from './risk';
import {
  HoldingInput,
  HoldingRiskItem,
  PortfolioRiskMetrics,
  StressScenarioResult,
} from './types';

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function computeSimpleReturns(prices: number[]): number[] {
  if (!prices || prices.length < 2) return [];
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    const prev = prices[i - 1];
    const curr = prices[i];
    if (Number.isFinite(prev) && Number.isFinite(curr) && prev > 0) {
      returns.push((curr - prev) / prev);
    }
  }
  return returns;
}

export function computePearsonCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;

  const ax = xs.slice(-n);
  const ay = ys.slice(-n);

  const meanX = ax.reduce((a, b) => a + b, 0) / n;
  const meanY = ay.reduce((a, b) => a + b, 0) / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = ax[i] - meanX;
    const dy = ay[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }

  const denom = Math.sqrt(varX * varY);
  if (denom <= 1e-12) return 0;
  return clamp(cov / denom, -1, 1);
}

export function computeCorrelationMatrix(
  seriesMap: Record<string, number[]>
): { symbols: string[]; matrix: Array<Array<number | null>> } {
  const symbols = Object.keys(seriesMap);
  const matrix: Array<Array<number | null>> = symbols.map((symA, i) =>
    symbols.map((symB, j) => {
      if (i === j) return 1;
      const a = seriesMap[symA] || [];
      const b = seriesMap[symB] || [];
      // Never fabricate 0.00 when either asset lacks real return history
      if (a.length < 4 || b.length < 4) return null;
      const corr = computePearsonCorrelation(a, b);
      return Math.round(corr * 1000) / 1000;
    })
  );
  return { symbols, matrix };
}

function computeBeta(assetReturns: number[], marketReturns: number[]): number {
  const n = Math.min(assetReturns.length, marketReturns.length);
  if (n < 3) return 1;
  const a = assetReturns.slice(-n);
  const m = marketReturns.slice(-n);
  const meanA = a.reduce((acc, x) => acc + x, 0) / n;
  const meanM = m.reduce((acc, x) => acc + x, 0) / n;
  let cov = 0;
  let varM = 0;
  for (let i = 0; i < n; i++) {
    cov += (a[i] - meanA) * (m[i] - meanM);
    varM += (m[i] - meanM) ** 2;
  }
  if (varM <= 1e-12) return 0;
  return clamp(cov / varM, -3, 5);
}

function computeHistoricalVarAndCvar(
  returns: number[],
  confidence: number
): { varPct: number; cvarPct: number } {
  if (!returns || returns.length < 2) {
    return { varPct: 0, cvarPct: 0 };
  }
  const losses = returns.map((r) => -r).sort((a, b) => a - b); // ascending loss
  const idx = Math.min(
    losses.length - 1,
    Math.max(0, Math.floor(confidence * (losses.length - 1)))
  );
  const varLoss = Math.max(0, losses[idx]);
  const tail = losses.slice(idx);
  const cvarLoss = Math.max(
    varLoss,
    tail.reduce((a, b) => a + b, 0) / Math.max(1, tail.length)
  );
  return {
    varPct: Math.round(varLoss * 10_000) / 100,
    cvarPct: Math.round(cvarLoss * 10_000) / 100,
  };
}

export function computePortfolioRisk(
  holdings: HoldingInput[],
  solPrices: number[],
  periodsPerYear = 365
): PortfolioRiskMetrics {
  const valid = holdings.filter((h) => Number.isFinite(h.valueUsd) && h.valueUsd > 0);
  const totalValueUsd = valid.reduce((acc, h) => acc + h.valueUsd, 0);
  const solReturns = computeSimpleReturns(solPrices);

  const returnsBySymbol: Record<string, number[]> = {};
  const holdingItems: HoldingRiskItem[] = [];

  let totalExitHaircutUsd = 0;
  let hhiConcentration = 0;

  for (const h of valid) {
    const weight = totalValueUsd > 0 ? h.valueUsd / totalValueUsd : 0;
    hhiConcentration += weight * weight;

    const impactFrac =
      h.symbol.toUpperCase() === 'USDC' || h.symbol.toUpperCase() === 'USDT'
        ? 0.0005
        : computeConstantProductImpact(h.valueUsd, h.poolTvlUsd);
    const haircutUsd = h.valueUsd * impactFrac;
    totalExitHaircutUsd += haircutUsd;

    const rets = computeSimpleReturns(h.prices);
    returnsBySymbol[h.symbol] = rets;

    const mean = rets.length > 0 ? rets.reduce((a, b) => a + b, 0) / rets.length : 0;
    const variance =
      rets.length > 1
        ? rets.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (rets.length - 1)
        : 0;
    const annVol = Math.sqrt(Math.max(0, variance)) * Math.sqrt(periodsPerYear);

    const beta =
      h.symbol.toUpperCase() === 'SOL'
        ? 1
        : h.symbol.toUpperCase() === 'USDC' || h.symbol.toUpperCase() === 'USDT'
        ? 0
        : computeBeta(rets, solReturns);

    holdingItems.push({
      symbol: h.symbol,
      mint: h.mint,
      imageUrl: h.imageUrl,
      balance: h.balance,
      priceUsd: h.priceUsd,
      valueUsd: Math.round(h.valueUsd * 100) / 100,
      weightPct: Math.round(weight * 10_000) / 100,
      poolTvlUsd: h.poolTvlUsd,
      poolAddress: h.poolAddress,
      instantExitImpactPct: Math.round(impactFrac * 10_000) / 100,
      instantExitHaircutUsd: Math.round(haircutUsd * 100) / 100,
      solBeta: Math.round(beta * 100) / 100,
      annualizedVolPct: Math.round(annVol * 10_000) / 100,
    });
  }

  // Construct weighted historical portfolio return series from holdings with real return history (>= 3 returns)
  const activeForHistory = holdingItems.filter(
    (item) => (returnsBySymbol[item.symbol]?.length || 0) >= 3
  );
  const minLen = activeForHistory.reduce(
    (min, item) => Math.min(min, returnsBySymbol[item.symbol].length),
    Infinity
  );
  const activeWeightSum = activeForHistory.reduce((acc, item) => acc + item.weightPct, 0);

  const portReturns: number[] = [];
  if (Number.isFinite(minLen) && minLen >= 3 && activeWeightSum > 0) {
    for (let t = 0; t < minLen; t++) {
      let rSum = 0;
      for (const item of activeForHistory) {
        const rets = returnsBySymbol[item.symbol];
        const offset = rets.length - minLen;
        rSum += (item.weightPct / activeWeightSum) * rets[offset + t];
      }
      portReturns.push(rSum);
    }
  }

  const pMean =
    portReturns.length > 0
      ? portReturns.reduce((a, b) => a + b, 0) / portReturns.length
      : 0;
  const pVar =
    portReturns.length > 1
      ? portReturns.reduce((acc, r) => acc + (r - pMean) ** 2, 0) / (portReturns.length - 1)
      : 0;
  const annualizedVolPct = Math.sqrt(Math.max(0, pVar)) * Math.sqrt(periodsPerYear) * 100;

  const weightedBeta = holdingItems.reduce(
    (acc, item) => acc + (item.weightPct / 100) * item.solBeta,
    0
  );

  const var95 = computeHistoricalVarAndCvar(portReturns, 0.95);
  const var99 = computeHistoricalVarAndCvar(portReturns, 0.99);

  const STABLE_SYMBOLS = new Set(['USDC', 'USDT', 'USDG', 'PYUSD', 'USDS', 'DAI', 'FDUSD', 'USDE']);
  const correlationReturnsBySymbol: Record<string, number[]> = {};
  for (const item of holdingItems) {
    if (STABLE_SYMBOLS.has(item.symbol.toUpperCase())) continue;
    const series = returnsBySymbol[item.symbol] || [];
    if (series.length >= 4) {
      correlationReturnsBySymbol[item.symbol] = series;
    }
  }
  const correlation = computeCorrelationMatrix(correlationReturnsBySymbol);

  return {
    totalValueUsd: Math.round(totalValueUsd * 100) / 100,
    totalExitHaircutUsd: Math.round(totalExitHaircutUsd * 100) / 100,
    totalExitHaircutPct:
      totalValueUsd > 0 ? Math.round((totalExitHaircutUsd / totalValueUsd) * 10_000) / 100 : 0,
    annualizedVolPct: Math.round(annualizedVolPct * 100) / 100,
    solBeta: Math.round(weightedBeta * 100) / 100,
    var95Pct: var95.varPct,
    cvar95Pct: var95.cvarPct,
    var99Pct: var99.varPct,
    cvar99Pct: var99.cvarPct,
    hhiConcentration: Math.round(hhiConcentration * 1000) / 1000,
    holdings: holdingItems.sort((a, b) => b.valueUsd - a.valueUsd),
    correlation,
  };
}

/**
 * Simulates a joint SOL drawdown + DEX pool TVL withdrawal stress event.
 */
export function runStressScenario(
  metrics: PortfolioRiskMetrics,
  solShockPct: number, // negative e.g. -30
  liquidityCrunchPct: number // positive e.g. 50 means 50% TVL withdrawn
): StressScenarioResult {
  const solShock = clamp(solShockPct / 100, -0.95, 2.0);
  const crunchKeep = clamp(1 - liquidityCrunchPct / 100, 0.05, 1);

  let projectedMarketLossUsd = 0;
  let projectedLiquidationHaircutUsd = 0;

  for (const h of metrics.holdings) {
    const isStable = h.symbol.toUpperCase() === 'USDC' || h.symbol.toUpperCase() === 'USDT';
    const assetShock = isStable ? 0 : clamp(h.solBeta * solShock, -0.95, 2.0);
    const stressedPositionUsd = Math.max(0, h.valueUsd * (1 + assetShock));
    projectedMarketLossUsd += h.valueUsd - stressedPositionUsd;

    const stressedTvlUsd = Math.max(100, h.poolTvlUsd * crunchKeep);
    const stressedImpact = isStable
      ? 0.001
      : computeConstantProductImpact(stressedPositionUsd, stressedTvlUsd);
    projectedLiquidationHaircutUsd += stressedPositionUsd * stressedImpact;
  }

  const totalStressLossUsd = projectedMarketLossUsd + projectedLiquidationHaircutUsd;
  const stressedValueUsd = Math.max(0, metrics.totalValueUsd - totalStressLossUsd);
  const totalStressLossPct =
    metrics.totalValueUsd > 0 ? (totalStressLossUsd / metrics.totalValueUsd) * 100 : 0;

  return {
    solShockPct,
    liquidityCrunchPct,
    projectedMarketLossUsd: Math.round(projectedMarketLossUsd * 100) / 100,
    projectedLiquidationHaircutUsd: Math.round(projectedLiquidationHaircutUsd * 100) / 100,
    totalStressLossUsd: Math.round(totalStressLossUsd * 100) / 100,
    totalStressLossPct: Math.round(totalStressLossPct * 100) / 100,
    stressedValueUsd: Math.round(stressedValueUsd * 100) / 100,
  };
}
