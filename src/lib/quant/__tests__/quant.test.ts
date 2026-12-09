import { describe, expect, it } from 'vitest';
import {
  computeBiprScore,
  computeConstantProductImpact,
  computeMaxOrderForImpact,
  computePositionSizing,
} from '../risk';
import {
  computeExecutableBasis,
  normalizePerpContractBase,
} from '../basis';
import { computeClmmRangeFrontier, simulateClmmPosition } from '../clmm';
import {
  computeCorrelationMatrix,
  computePearsonCorrelation,
  computePortfolioRisk,
  runStressScenario,
} from '../portfolio';
import { fmtUsd } from '../../format';
import { OhlcvCandle, PoolMetrics } from '../types';

describe('Constant-Product Liquidity & Bipr Score Engine', () => {
  it('inverts computeMaxOrderForImpact accurately back to maxImpactFrac', () => {
    const reserveUsd = 40_000;
    const targetImpact = 0.02; // 2%
    const maxOrder = computeMaxOrderForImpact(reserveUsd, targetImpact);
    const actualImpact = computeConstantProductImpact(maxOrder, reserveUsd);
    expect(actualImpact).toBeCloseTo(targetImpact, 9);
  });

  it('handles zero reserve safely without NaN', () => {
    expect(computeConstantProductImpact(5000, 0)).toBe(1);
    expect(computeMaxOrderForImpact(0, 0.02)).toBe(0);
  });

  it('scores thin turbulent pool lower than deep mature pool and sums subscores', () => {
    const now = Date.UTC(2026, 11, 4, 0, 0, 0);
    const deepPool: PoolMetrics = {
      address: 'deep1',
      name: 'SOL / USDC',
      dex: 'raydium',
      baseSymbol: 'SOL',
      quoteSymbol: 'USDC',
      baseMint: 'So11111111111111111111111111111111111111112',
      quoteMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      priceUsd: 66.5,
      priceChangeH1Pct: 0.4,
      priceChangeH6Pct: 1.2,
      priceChangeH24Pct: -3.1,
      reserveUsd: 5_000_000,
      fdvUsd: 35_000_000,
      volumeH1Usd: 250_000,
      volumeH24Usd: 4_500_000,
      buysH24: 4200,
      sellsH24: 4100,
      uniqueTradersH24: 1850,
      poolCreatedAt: '2025-01-01T00:00:00Z',
    };

    const thinPool: PoolMetrics = {
      address: 'thin1',
      name: 'MICRO / SOL',
      dex: 'pumpfun',
      baseSymbol: 'MICRO',
      quoteSymbol: 'SOL',
      baseMint: 'MicroMint111',
      quoteMint: 'So11111111111111111111111111111111111111112',
      priceUsd: 0.001,
      priceChangeH1Pct: 42,
      priceChangeH6Pct: 110,
      priceChangeH24Pct: 280,
      reserveUsd: 12_000,
      fdvUsd: 900_000,
      volumeH1Usd: 20_000,
      volumeH24Usd: 420_000,
      buysH24: 950,
      sellsH24: 80,
      uniqueTradersH24: 60,
      poolCreatedAt: new Date(now - 2 * 3_600_000).toISOString(),
    };

    const deepScore = computeBiprScore(deepPool, now);
    const thinScore = computeBiprScore(thinPool, now);

    expect(deepScore.score).toBeGreaterThan(75);
    expect(thinScore.score).toBeLessThan(35);
    expect(deepScore.score).toBeGreaterThan(thinScore.score);
    expect(thinScore.grade).toBe('EXTREME_TAIL');
    expect(thinScore.flags.length).toBeGreaterThanOrEqual(3);

    const sumDeep =
      deepScore.subScores.reserveDepth +
      deepScore.subScores.slippageImpact +
      deepScore.subScores.orderflowBalance +
      deepScore.subScores.maturityAndFdv +
      deepScore.subScores.volatilityStability;
    expect(deepScore.score).toBe(Math.round(sumDeep));
  });

  it('caps position size by POOL_LIQUIDITY when pool TVL is shallow', () => {
    const res = computePositionSizing({
      equityUsd: 100_000,
      riskPct: 0.02, // $2,000 risk budget -> $20,000 notional @ 10% stop
      stopLossPct: 0.1,
      maxImpactPct: 0.015, // 1.5% max impact
      reserveUsd: 40_000, // max order ~ $304.57
      annualizedVolPct: 1.0,
    });

    expect(res.bindingConstraint).toBe('POOL_LIQUIDITY');
    expect(res.recommendedUsd).toBeCloseTo(res.liquidityCapMaxUsd, 2);
    expect(res.recommendedUsd).toBeLessThan(400);
    expect(res.entryImpactPct).toBeCloseTo(1.5, 1);
  });
});

describe('CLMM Concentrated Liquidity Backtester', () => {
  it('has zero IL at entry price, non-positive IL off-entry, zero out-of-range fees, and sorts unsorted candles', () => {
    // Unsorted (newest-first) like raw GeckoTerminal responses
    const candles: OhlcvCandle[] = [
      { timestamp: 1700007200, open: 100, high: 105, low: 95, close: 100, volumeUsd: 100_000 },
      { timestamp: 1700003600, open: 100, high: 120, low: 98, close: 118, volumeUsd: 250_000 },
      { timestamp: 1700000000, open: 99, high: 101, low: 98, close: 100, volumeUsd: 150_000 },
    ];

    const res = simulateClmmPosition(candles, {
      depositUsd: 1_000,
      lowerPrice: 85,
      upperPrice: 115,
      feeRate: 0.0025,
      poolTvlUsd: 100_000,
    });

    expect(res.series[0].timestamp).toBe(1700000000);
    expect(res.series[2].timestamp).toBe(1700007200);
    // At entry candle (price 100), LP value ex fees === HODL === 1000
    expect(res.series[0].lpNoFeesUsd).toBeCloseTo(1000, 2);
    expect(res.series[0].hodlUsd).toBeCloseTo(1000, 2);
    // Midpoint moved out of [85, 115] to 118 -> IL must be strictly <= 0
    expect(res.series[1].lpNoFeesUsd - res.series[1].hodlUsd).toBeLessThan(0);
    expect(res.timeInRangePct).toBeCloseTo((2 / 3) * 100, 1);
    expect(res.totalFeesUsd).toBeGreaterThan(0);
  });

  it('accrues zero fees when all subsequent candles are completely outside range', () => {
    const candles: OhlcvCandle[] = [
      { timestamp: 1, open: 100, high: 100, low: 100, close: 100, volumeUsd: 50_000 },
      { timestamp: 2, open: 150, high: 160, low: 140, close: 155, volumeUsd: 500_000 },
      { timestamp: 3, open: 155, high: 170, low: 150, close: 165, volumeUsd: 500_000 },
    ];

    const res = simulateClmmPosition(candles, {
      depositUsd: 1_000,
      lowerPrice: 80,
      upperPrice: 120,
      feeRate: 0.003,
      poolTvlUsd: 50_000,
    });

    expect(res.totalFeesUsd).toBe(0);
    expect(res.finalIlUsd).toBeLessThan(0);
  });

  it('computes 7-band CLMM frontier and flags exactly one optimal range', () => {
    const candles: OhlcvCandle[] = [
      { timestamp: 1, open: 100, high: 102, low: 98, close: 100, volumeUsd: 100_000 },
      { timestamp: 2, open: 100, high: 108, low: 94, close: 106, volumeUsd: 350_000 },
      { timestamp: 3, open: 106, high: 112, low: 97, close: 99, volumeUsd: 400_000 },
      { timestamp: 4, open: 99, high: 104, low: 95, close: 102, volumeUsd: 300_000 },
    ];
    const frontier = computeClmmRangeFrontier(candles, {
      depositUsd: 5_000,
      feeRate: 0.0025,
      poolTvlUsd: 150_000,
    });
    expect(frontier).toHaveLength(7);
    const optimalRows = frontier.filter((r) => r.isOptimal);
    expect(optimalRows).toHaveLength(1);
    const maxNet = Math.max(...frontier.map((r) => r.netVsHodlUsd));
    expect(optimalRows[0].netVsHodlUsd).toBe(maxNet);
    for (const row of frontier) {
      expect(row.finalIlUsd).toBeLessThanOrEqual(0);
    }
  });
});

describe('Portfolio Correlation, VaR/CVaR & Stress Engine', () => {
  it('produces symmetric [-1, 1] correlation matrix with 1.0 diagonal and CVaR >= VaR >= 0', () => {
    const corrSelf = computePearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8]);
    expect(corrSelf).toBeCloseTo(1, 6);

    const { symbols, matrix } = computeCorrelationMatrix({
      A: [0.01, -0.02, 0.03, -0.01, 0.02],
      B: [0.02, -0.04, 0.05, -0.02, 0.03],
      C: [-0.01, 0.02, -0.03, 0.01, -0.02],
      SHORT: [0.01],
    });
    expect(symbols).toEqual(['A', 'B', 'C', 'SHORT']);
    for (let i = 0; i < 3; i++) {
      expect(matrix[i][i]).toBe(1);
      for (let j = 0; j < 3; j++) {
        expect(matrix[i][j]).toBe(matrix[j][i]);
        expect(matrix[i][j]).not.toBeNull();
        expect(matrix[i][j] as number).toBeGreaterThanOrEqual(-1);
        expect(matrix[i][j] as number).toBeLessThanOrEqual(1);
      }
    }
    // Insufficient history asset must yield null (never fabricate 0.00)
    expect(matrix[0][3]).toBeNull();
    expect(matrix[3][0]).toBeNull();
    expect(matrix[3][3]).toBe(1);

    const solPrices = [100, 102, 95, 90, 96, 88, 92, 85, 89, 82, 84, 80, 86, 78, 81, 75, 79, 77, 83, 81];
    const tokenPrices = solPrices.map((p, idx) => p * (0.5 + idx * 0.002));

    const port = computePortfolioRisk(
      [
        {
          symbol: 'SOL',
          mint: 'So111',
          balance: 50,
          priceUsd: 81,
          valueUsd: 4050,
          poolTvlUsd: 8_000_000,
          prices: solPrices,
        },
        {
          symbol: 'MICRO',
          mint: 'Micro111',
          balance: 100000,
          priceUsd: 0.05,
          valueUsd: 5000,
          poolTvlUsd: 30_000,
          prices: tokenPrices,
        },
      ],
      solPrices,
      365
    );

    expect(port.cvar95Pct).toBeGreaterThanOrEqual(port.var95Pct);
    expect(port.var95Pct).toBeGreaterThanOrEqual(0);
    expect(port.totalExitHaircutUsd).toBeGreaterThan(1000); // thin $30k pool vs $5k position

    const stress = runStressScenario(port, -35, 50);
    expect(stress.totalStressLossUsd).toBeGreaterThan(stress.projectedMarketLossUsd);
    expect(stress.stressedValueUsd).toBeLessThan(port.totalValueUsd);

    // Regression: fmtUsd handles sub-dollar values without Intl RangeError
    expect(fmtUsd(0.15)).toBe('$0.15');
    expect(fmtUsd(0.0025)).toBe('$0.0025');
    expect(fmtUsd(0)).toBe('$0.00');

    // Regression: fallback 2-point asset does not zero out portfolio VaR/volatility
    const portWithFallback = computePortfolioRisk(
      [
        {
          symbol: 'SOL',
          mint: 'So111',
          balance: 50,
          priceUsd: 81,
          valueUsd: 4050,
          poolTvlUsd: 8_000_000,
          prices: solPrices,
        },
        {
          symbol: 'FALLBACK',
          mint: 'Fb111',
          balance: 100,
          priceUsd: 1,
          valueUsd: 100,
          poolTvlUsd: 100_000,
          prices: [1, 1],
        },
      ],
      solPrices,
      365
    );
    expect(portWithFallback.annualizedVolPct).toBeGreaterThan(10);
    expect(portWithFallback.var95Pct).toBeGreaterThan(0);

    // Regression: computePortfolioRisk omits zero-variance stablecoins and short <4-return holdings
    const portNoMissing = computePortfolioRisk(
      [
        {
          symbol: 'USDC',
          mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          balance: 1000,
          priceUsd: 1,
          valueUsd: 1000,
          poolTvlUsd: 10_000_000,
          prices: Array.from({ length: 20 }, () => 1),
        },
        {
          symbol: 'SOL',
          mint: 'So111',
          balance: 50,
          priceUsd: 81,
          valueUsd: 4050,
          poolTvlUsd: 8_000_000,
          prices: solPrices,
        },
        {
          symbol: 'MICRO',
          mint: 'Micro111',
          balance: 100000,
          priceUsd: 0.05,
          valueUsd: 5000,
          poolTvlUsd: 30_000,
          prices: tokenPrices,
        },
        {
          symbol: 'SHORT',
          mint: 'Short111',
          balance: 100,
          priceUsd: 1,
          valueUsd: 100,
          poolTvlUsd: 100_000,
          prices: [1, 1.1],
        },
      ],
      solPrices,
      365
    );
    expect(portNoMissing.correlation.symbols).toEqual(['SOL', 'MICRO']);
    for (const row of portNoMissing.correlation.matrix) {
      for (const cell of row) {
        expect(cell).not.toBeNull();
      }
    }
  });
});

describe('Perp-DEX Executable Basis (bps) Engine', () => {
  it('normalizes 1000/1000000/K perp contract prefixes cleanly', () => {
    expect(normalizePerpContractBase('1000BONK')).toEqual({ symbol: 'BONK', scale: 1000 });
    expect(normalizePerpContractBase('1000000MOG')).toEqual({ symbol: 'MOG', scale: 1_000_000 });
    expect(normalizePerpContractBase('KBONK')).toEqual({ symbol: 'BONK', scale: 1000 });
    expect(normalizePerpContractBase('SOL')).toEqual({ symbol: 'SOL', scale: 1 });
  });

  it('computes raw basis bps, net executable edge after DEX drag, direction, and funding APR cadence', () => {
    const res = computeExecutableBasis({
      symbol: 'ARC',
      dexPriceUsd: 0.02989,
      dexImpactPct: 0.35,
      dexFeePct: 0.25,
      venues: [
        {
          venue: 'Binance',
          contractSymbol: 'ARCUSDT',
          unitPriceUsd: 0.02966,
          fundingRatePct: 0.005,
          fundingAprPct: 5.475,
          openInterestUsd: 4_600_000,
          volume24hUsd: 8_200_000,
        },
        {
          venue: 'Hyperliquid',
          contractSymbol: 'ARC',
          unitPriceUsd: 0.0297,
          fundingRatePct: 0.001,
          fundingAprPct: 8.76,
          openInterestUsd: 1_200_000,
          volume24hUsd: 2_100_000,
        },
      ],
    });

    expect(res).not.toBeNull();
    expect(res!.bestVenue).toBe('Binance');
    expect(res!.rawBasisBps).toBeCloseTo(((0.02966 - 0.02989) / 0.02989) * 10_000, 1);
    expect(res!.dexEntryDragBps).toBeCloseTo(60, 1);
    expect(res!.netExecutableEdgeBps).toBeCloseTo(Math.abs(res!.rawBasisBps) - 60, 1);
    expect(res!.direction).toBe('SHORT_SPOT_LONG_PERP');
    expect(res!.fundingAprPct).toBeCloseTo(0.005 * 3 * 365, 2);
    expect(res!.carryPaybackDays).not.toBeNull();
    expect(res!.carryPaybackDays!).toBeGreaterThan(0);
  });

  it('rejects CEX ticker collisions exceeding the 15% (1500 bps) price-sanity guard', () => {
    const res = computeExecutableBasis({
      symbol: 'AVA',
      dexPriceUsd: 0.007974,
      dexImpactPct: 0.4,
      dexFeePct: 0.25,
      venues: [
        {
          venue: 'Binance',
          contractSymbol: 'AVAUSDT',
          unitPriceUsd: 0.02217,
          fundingRatePct: 0.005,
          fundingAprPct: 5.475,
          openInterestUsd: 3_900_000,
          volume24hUsd: 6_000_000,
        },
      ],
    });

    expect(res).toBeNull();
  });
});
