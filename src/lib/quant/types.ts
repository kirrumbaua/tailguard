export type BiprGrade = 'LOW_RISK' | 'MODERATE' | 'ELEVATED' | 'EXTREME_TAIL';

export type BasisDirection = 'LONG_SPOT_SHORT_PERP' | 'SHORT_SPOT_LONG_PERP' | 'NEUTRAL';

export interface PerpVenueQuote {
  venue: 'Hyperliquid' | 'Binance' | 'Bybit';
  contractSymbol: string;
  unitPriceUsd: number;
  fundingRatePct: number;
  fundingAprPct: number;
  openInterestUsd: number;
  volume24hUsd: number;
}

export interface PerpBasisSnapshot {
  symbol: string;
  bestVenue: 'Hyperliquid' | 'Binance' | 'Bybit';
  perpPriceUsd: number;
  dexPriceUsd: number;
  rawBasisBps: number;
  dexEntryDragBps: number;
  netExecutableEdgeBps: number;
  fundingRatePct: number;
  fundingAprPct: number;
  carryPaybackDays: number | null;
  openInterestUsd: number;
  venuesCount: number;
  direction: BasisDirection;
  venues: PerpVenueQuote[];
}

export interface PoolMetrics {
  address: string;
  name: string;
  dex: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseMint: string;
  quoteMint: string;
  baseImageUrl?: string;
  quoteImageUrl?: string;
  priceUsd: number;
  priceChangeH1Pct: number;
  priceChangeH6Pct: number;
  priceChangeH24Pct: number;
  reserveUsd: number;
  fdvUsd: number;
  volumeH1Usd: number;
  volumeH24Usd: number;
  buysH24: number;
  sellsH24: number;
  uniqueTradersH24: number;
  poolCreatedAt: string;
}

export interface BiprSubScores {
  reserveDepth: number; // 0..25
  slippageImpact: number; // 0..25
  orderflowBalance: number; // 0..20
  maturityAndFdv: number; // 0..15
  volatilityStability: number; // 0..15
}

export interface BiprBreakdown {
  score: number; // 0..100 (higher = safer)
  grade: BiprGrade;
  subScores: BiprSubScores;
  impact5kPct: number;
  volToTvlRatio: number;
  fdvToTvlRatio: number;
  ageHours: number;
  flags: string[];
}

export interface OhlcvCandle {
  timestamp: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

export type BindingConstraint = 'RISK_BUDGET' | 'VOLATILITY_CAP' | 'POOL_LIQUIDITY';

export interface PositionSizeInput {
  equityUsd: number;
  riskPct: number; // e.g. 0.02 for 2%
  stopLossPct: number; // e.g. 0.12 for 12%
  maxImpactPct: number; // e.g. 0.015 for 1.5%
  reserveUsd: number;
  dexFeePct?: number; // e.g. 0.0025 for 0.25%
  annualizedVolPct?: number; // e.g. 1.1 for 110%
  targetAnnualVolPct?: number; // e.g. 0.45 for 45%
}

export interface SlippageRung {
  orderUsd: number;
  impactPct: number;
  roundTripCostUsd: number;
}

export interface PositionSizeResult {
  recommendedUsd: number;
  riskBudgetMaxUsd: number;
  volScaledMaxUsd: number;
  liquidityCapMaxUsd: number;
  bindingConstraint: BindingConstraint;
  entryImpactPct: number;
  exitImpactPct: number;
  modeledRoundTripDragUsd: number;
  maxLossAtStopWithSlippageUsd: number;
  slippageLadder: SlippageRung[];
}

export interface ClmmParams {
  depositUsd: number;
  lowerPrice: number;
  upperPrice: number;
  feeRate: number; // e.g. 0.0025
  poolTvlUsd: number;
  isFullRange?: boolean;
}

export interface ClmmPoint {
  timestamp: number;
  price: number;
  lpTotalUsd: number;
  lpNoFeesUsd: number;
  hodlUsd: number;
  cumulativeFeesUsd: number;
  inRange: boolean;
}

export interface ClmmBacktestResult {
  entryPrice: number;
  exitPrice: number;
  lowerPrice: number;
  upperPrice: number;
  concentrationMultiplier: number;
  poolShareUsed: number;
  timeInRangePct: number;
  totalFeesUsd: number;
  finalLpTotalUsd: number;
  finalLpNoFeesUsd: number;
  finalHodlUsd: number;
  finalIlUsd: number; // <= 0 when entryPrice in (lower, upper)
  finalIlPct: number;
  netVsHodlUsd: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  verdict: string;
  series: ClmmPoint[];
}

export interface HoldingInput {
  symbol: string;
  mint: string;
  imageUrl?: string;
  balance: number;
  priceUsd: number;
  valueUsd: number;
  poolTvlUsd: number;
  poolAddress?: string;
  prices: number[]; // aligned chronologically ascending
}

export interface HoldingRiskItem {
  symbol: string;
  mint: string;
  imageUrl?: string;
  balance: number;
  priceUsd: number;
  valueUsd: number;
  weightPct: number;
  poolTvlUsd: number;
  poolAddress?: string;
  instantExitImpactPct: number;
  instantExitHaircutUsd: number;
  solBeta: number;
  annualizedVolPct: number;
}

export interface PortfolioRiskMetrics {
  totalValueUsd: number;
  totalExitHaircutUsd: number;
  totalExitHaircutPct: number;
  annualizedVolPct: number;
  solBeta: number;
  var95Pct: number;
  cvar95Pct: number;
  var99Pct: number;
  cvar99Pct: number;
  hhiConcentration: number;
  holdings: HoldingRiskItem[];
  correlation: {
    symbols: string[];
    matrix: Array<Array<number | null>>;
  };
}

export interface StressScenarioResult {
  solShockPct: number;
  liquidityCrunchPct: number;
  projectedMarketLossUsd: number;
  projectedLiquidationHaircutUsd: number;
  totalStressLossUsd: number;
  totalStressLossPct: number;
  stressedValueUsd: number;
}
