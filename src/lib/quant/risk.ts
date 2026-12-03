import {
  BindingConstraint,
  OhlcvCandle,
  PoolMetrics,
  PositionSizeInput,
  PositionSizeResult,
  SlippageRung,
  TailRiskBreakdown,
  TailRiskGrade,
} from './types';

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Constant-product AMM price impact fraction (0..1) for an order of `orderUsd`
 * against total pool liquidity `reserveUsd` (assuming 50/50 quote+base TVL).
 */
export function computeConstantProductImpact(orderUsd: number, reserveUsd: number): number {
  if (!Number.isFinite(orderUsd) || orderUsd <= 0) return 0;
  if (!Number.isFinite(reserveUsd) || reserveUsd <= 0) return 1;
  const halfReserve = reserveUsd / 2;
  return orderUsd / (halfReserve + orderUsd);
}

/**
 * Exact inverse of `computeConstantProductImpact`:
 * Maximum USD order size whose modeled constant-product slippage <= `maxImpactFrac`.
 */
export function computeMaxOrderForImpact(reserveUsd: number, maxImpactFrac: number): number {
  if (!Number.isFinite(reserveUsd) || reserveUsd <= 0) return 0;
  if (!Number.isFinite(maxImpactFrac) || maxImpactFrac <= 0) return 0;
  if (maxImpactFrac >= 0.9999) return (reserveUsd / 2) * 9999;
  const halfReserve = reserveUsd / 2;
  return halfReserve * (maxImpactFrac / (1 - maxImpactFrac));
}

/**
 * Computes normalized 14-period Average True Range (%) and annualized volatility (%)
 * from OHLCV candles (sorted chronologically internally).
 */
export function computeRealizedAtrPct(
  rawCandles: OhlcvCandle[],
  period = 14,
  periodsPerYear = 24 * 365
): { atrPct: number; annualizedVolPct: number } {
  if (!rawCandles || rawCandles.length < 2) {
    return { atrPct: 0.08, annualizedVolPct: 1.2 };
  }

  const candles = [...rawCandles]
    .filter((c) => Number.isFinite(c.close) && c.close > 0 && Number.isFinite(c.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp);

  if (candles.length < 2) {
    return { atrPct: 0.08, annualizedVolPct: 1.2 };
  }

  const trPcts: number[] = [];
  const logReturns: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];
    const curr = candles[i];
    const high = Math.max(curr.high, curr.close, prev.close);
    const low = Math.min(curr.low, curr.close, prev.close);
    const tr = Math.max(high - low, Math.abs(curr.high - prev.close), Math.abs(curr.low - prev.close));
    trPcts.push(tr / prev.close);

    if (prev.close > 0 && curr.close > 0) {
      logReturns.push(Math.log(curr.close / prev.close));
    }
  }

  const slice = trPcts.slice(-Math.max(1, period));
  const atrPct = slice.length > 0 ? slice.reduce((a, b) => a + b, 0) / slice.length : 0.08;

  let annualizedVolPct = 1.2;
  if (logReturns.length >= 2) {
    const mean = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
    const variance =
      logReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (logReturns.length - 1);
    annualizedVolPct = Math.sqrt(Math.max(0, variance)) * Math.sqrt(periodsPerYear);
  }

  return {
    atrPct: clamp(atrPct, 0.005, 0.95),
    annualizedVolPct: clamp(annualizedVolPct, 0.1, 8.0),
  };
}

/**
 * Transparent 0-100 liquidity & tail-risk score (higher = safer)
 * tailored for long-tail Solana DEX pools.
 */
export function computeTailRiskScore(
  pool: PoolMetrics,
  nowMs: number = Date.now()
): TailRiskBreakdown {
  const flags: string[] = [];
  const reserveUsd = Math.max(0, pool.reserveUsd || 0);
  const fdvUsd = Math.max(0, pool.fdvUsd || 0);
  const volume24 = Math.max(0, pool.volumeH24Usd || 0);

  // 1. Reserve Depth (0..25): $5k -> ~4, $25k -> ~10, $100k -> ~16, $500k -> ~22, $2M+ -> 25
  const reserveScore =
    reserveUsd <= 0
      ? 0
      : clamp(((Math.log10(Math.max(reserveUsd, 1000)) - 3) / 3.3) * 25, 0, 25);

  if (reserveUsd < 25_000) {
    flags.push('Thin liquidity (<$25k TVL): high exit-trap risk');
  } else if (reserveUsd < 75_000) {
    flags.push('Shallow pool (<$75k TVL): cap order size strictly');
  }

  // 2. Slippage Impact for a $5,000 clip (0..25)
  const impact5k = computeConstantProductImpact(5_000, reserveUsd);
  const impact5kPct = impact5k * 100;
  // 0.25% -> 25, 2% -> 18, 5% -> 11, 15% -> 2, 25%+ -> 0
  const slippageScore = clamp(25 * Math.exp(-impact5k * 14), 0, 25);
  if (impact5kPct > 5) {
    flags.push(`Severe $5k entry/exit slippage (${impact5kPct.toFixed(1)}%)`);
  }

  // 3. Orderflow Balance & Turnover (0..20)
  const buys = Math.max(0, pool.buysH24 || 0);
  const sells = Math.max(0, pool.sellsH24 || 0);
  const totalTx = buys + sells;
  const buyRatio = totalTx > 0 ? buys / totalTx : 0.5;
  // Balanced flow (0.35..0.65) gets top marks; extreme 1-sided (>0.88 or <0.12) loses points
  const imbalance = Math.abs(buyRatio - 0.5) * 2; // 0..1
  const balancePart = clamp((1 - imbalance * 1.15) * 10, 0, 10);

  const traders = Math.max(0, pool.uniqueTradersH24 || 0);
  const traderPart = clamp((Math.log10(Math.max(traders, 1)) / 3) * 5, 0, 5);

  const volToTvlRatio = reserveUsd > 0 ? volume24 / reserveUsd : 0;
  let turnoverPart = 5;
  if (volToTvlRatio < 0.05) {
    turnoverPart = 1;
    flags.push('Dormant 24h volume (<0.05x TVL)');
  } else if (volToTvlRatio > 25) {
    turnoverPart = 1.5;
    flags.push(`Extreme churn / wash risk (${volToTvlRatio.toFixed(1)}x Vol/TVL)`);
  } else if (volToTvlRatio > 10) {
    turnoverPart = 3;
  }

  if (totalTx >= 20 && (buyRatio > 0.85 || buyRatio < 0.15)) {
    flags.push(
      buyRatio > 0.85
        ? `One-sided buy skew (${(buyRatio * 100).toFixed(0)}% buys)`
        : `Heavy sell pressure (${((1 - buyRatio) * 100).toFixed(0)}% sells)`
    );
  }

  const orderflowScore = clamp(balancePart + traderPart + turnoverPart, 0, 20);

  // 4. Pool Maturity & FDV/TVL Dilution Risk (0..15)
  const createdMs = Date.parse(pool.poolCreatedAt || '');
  const ageHours = Number.isFinite(createdMs) ? Math.max(0, (nowMs - createdMs) / 3_600_000) : 720;
  let agePart = 8;
  if (ageHours < 6) {
    agePart = 1;
    flags.push(`Fresh launch (${ageHours.toFixed(1)}h old): high rug/unlock variance`);
  } else if (ageHours < 48) {
    agePart = 3.5;
    flags.push(`Young pool (${ageHours.toFixed(0)}h old)`);
  } else if (ageHours < 168) {
    agePart = 6;
  }

  const fdvToTvlRatio = reserveUsd > 0 && fdvUsd > 0 ? fdvUsd / reserveUsd : 0;
  let fdvPart = 7;
  if (fdvToTvlRatio > 40) {
    fdvPart = 1;
    flags.push(`High FDV/TVL overhang (${fdvToTvlRatio.toFixed(1)}x)`);
  } else if (fdvToTvlRatio > 15) {
    fdvPart = 3.5;
  } else if (fdvToTvlRatio === 0) {
    fdvPart = 4;
  }
  const maturityScore = clamp(agePart + fdvPart, 0, 15);

  // 5. Volatility Stability (0..15)
  const absH24 = Math.abs(pool.priceChangeH24Pct || 0);
  const absH1 = Math.abs(pool.priceChangeH1Pct || 0);
  const volPenalty = absH24 / 18 + absH1 / 6;
  const volatilityScore = clamp(15 - volPenalty, 0, 15);
  if (absH24 > 100 || absH1 > 30) {
    flags.push(
      `Extreme momentum (${pool.priceChangeH24Pct >= 0 ? '+' : ''}${pool.priceChangeH24Pct.toFixed(0)}% 24h)`
    );
  }

  const roundedSub = {
    reserveDepth: Math.round(reserveScore * 10) / 10,
    slippageImpact: Math.round(slippageScore * 10) / 10,
    orderflowBalance: Math.round(orderflowScore * 10) / 10,
    maturityAndFdv: Math.round(maturityScore * 10) / 10,
    volatilityStability: Math.round(volatilityScore * 10) / 10,
  };

  const score = Math.round(
    clamp(
      roundedSub.reserveDepth +
        roundedSub.slippageImpact +
        roundedSub.orderflowBalance +
        roundedSub.maturityAndFdv +
        roundedSub.volatilityStability,
      0,
      100
    )
  );

  let grade: TailRiskGrade = 'LOW_RISK';
  if (score < 35) grade = 'EXTREME_TAIL';
  else if (score < 55) grade = 'ELEVATED';
  else if (score < 75) grade = 'MODERATE';

  return {
    score,
    grade,
    subScores: roundedSub,
    impact5kPct: Math.round(impact5kPct * 100) / 100,
    volToTvlRatio: Math.round(volToTvlRatio * 100) / 100,
    fdvToTvlRatio: Math.round(fdvToTvlRatio * 100) / 100,
    ageHours: Math.round(ageHours * 10) / 10,
    flags,
  };
}

/**
 * Liquidity-aware, volatility-scaled position sizer.
 * Combines 3 hard constraints: Risk Budget, Volatility Scaling, and Pool Depth Cap.
 */
export function computePositionSizing(input: PositionSizeInput): PositionSizeResult {
  const equityUsd = Math.max(0, input.equityUsd || 0);
  const riskPct = clamp(input.riskPct, 0.001, 0.5);
  const stopLossPct = clamp(input.stopLossPct, 0.01, 0.95);
  const maxImpactPct = clamp(input.maxImpactPct, 0.001, 0.5);
  const reserveUsd = Math.max(0, input.reserveUsd || 0);
  const dexFeePct = clamp(input.dexFeePct ?? 0.0025, 0, 0.05);
  const annualizedVolPct = clamp(input.annualizedVolPct ?? 1.2, 0.15, 8.0);
  const targetAnnualVolPct = clamp(input.targetAnnualVolPct ?? 0.45, 0.05, 2.0);

  const riskBudgetMaxUsd = (equityUsd * riskPct) / stopLossPct;

  // Volatility scaling caps single-position weight proportionally to inverse annualized vol
  const volWeightCap = clamp((targetAnnualVolPct / annualizedVolPct) * 0.45, 0.03, 0.35);
  const volScaledMaxUsd = equityUsd * volWeightCap;

  const liquidityCapMaxUsd = computeMaxOrderForImpact(reserveUsd, maxImpactPct);

  const recommendedUsd = Math.max(
    0,
    Math.min(riskBudgetMaxUsd, volScaledMaxUsd, liquidityCapMaxUsd)
  );

  let bindingConstraint: BindingConstraint = 'RISK_BUDGET';
  if (
    liquidityCapMaxUsd <= riskBudgetMaxUsd &&
    liquidityCapMaxUsd <= volScaledMaxUsd
  ) {
    bindingConstraint = 'POOL_LIQUIDITY';
  } else if (
    volScaledMaxUsd <= riskBudgetMaxUsd &&
    volScaledMaxUsd <= liquidityCapMaxUsd
  ) {
    bindingConstraint = 'VOLATILITY_CAP';
  }

  const entryImpact = computeConstantProductImpact(recommendedUsd, reserveUsd);
  // Stop-out often occurs when pool TVL is stressed (~25% shallower)
  const exitImpact = computeConstantProductImpact(recommendedUsd, reserveUsd * 0.85);
  const modeledRoundTripDragUsd = recommendedUsd * (entryImpact + exitImpact + 2 * dexFeePct);
  const maxLossAtStopWithSlippageUsd =
    recommendedUsd * stopLossPct + modeledRoundTripDragUsd;

  const ladderSizes = [1_000, 5_000, 25_000, 100_000];
  const slippageLadder: SlippageRung[] = ladderSizes.map((orderUsd) => {
    const impact = computeConstantProductImpact(orderUsd, reserveUsd);
    return {
      orderUsd,
      impactPct: Math.round(impact * 10_000) / 100,
      roundTripCostUsd: Math.round(orderUsd * (impact * 2 + 2 * dexFeePct) * 100) / 100,
    };
  });

  return {
    recommendedUsd: Math.round(recommendedUsd * 100) / 100,
    riskBudgetMaxUsd: Math.round(riskBudgetMaxUsd * 100) / 100,
    volScaledMaxUsd: Math.round(volScaledMaxUsd * 100) / 100,
    liquidityCapMaxUsd: Math.round(liquidityCapMaxUsd * 100) / 100,
    bindingConstraint,
    entryImpactPct: Math.round(entryImpact * 10_000) / 100,
    exitImpactPct: Math.round(exitImpact * 10_000) / 100,
    modeledRoundTripDragUsd: Math.round(modeledRoundTripDragUsd * 100) / 100,
    maxLossAtStopWithSlippageUsd: Math.round(maxLossAtStopWithSlippageUsd * 100) / 100,
    slippageLadder,
  };
}
