'use client';

import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Trash2 } from 'lucide-react';
import CandlestickChart, { ChartPriceLine } from '@/components/CandlestickChart';
import { MetricTooltip } from '@/components/MetricTooltip';
import { PairAvatar } from '@/components/TokenAvatar';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ScoredPool } from '@/lib/coingecko';
import { fmtPrice, fmtUsd, gradeMeta } from '@/lib/format';
import { computePositionSizing } from '@/lib/quant/risk';
import { OhlcvCandle } from '@/lib/quant/types';
import { cn } from '@/lib/utils';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const STORAGE_KEY = 'tailguard_paper_trades_v1';

interface PaperTrade {
  id: string;
  createdAt: string;
  poolAddress: string;
  poolName: string;
  baseSymbol: string;
  entryPriceUsd: number;
  sizeUsd: number;
  stopLossPct: number;
  bindingConstraint: string;
  status: 'OPEN' | 'CLOSED';
  exitPriceUsd?: number;
}

interface JupiterQuoteState {
  loading: boolean;
  error: string | null;
  priceImpactPct?: number;
  routeLabels?: string[];
  outAmount?: string;
}

interface AttestState {
  loading: boolean;
  result?: {
    attestedOnChain: boolean;
    signature?: string;
    explorerUrl?: string;
    memoPayload: string;
    faucetRateLimited?: boolean;
    reason?: string;
  };
  error?: string;
}

interface PositionSizerTabProps {
  pools: ScoredPool[];
  selectedPool: ScoredPool | null;
  solPriceUsd: number;
  walletAddress: string | null;
  onSelectPool: (pool: ScoredPool) => void;
  onSignDevnetMemo: (
    memoPayload: string
  ) => Promise<{ signature: string; explorerUrl: string } | null>;
}

export default function PositionSizerTab({
  pools,
  selectedPool,
  solPriceUsd,
  walletAddress,
  onSelectPool,
  onSignDevnetMemo,
}: PositionSizerTabProps) {
  const pool = selectedPool || pools[0] || null;

  const [equityUsd, setEquityUsd] = useState(10_000);
  const [riskPct, setRiskPct] = useState(2.0);
  const [stopLossPct, setStopLossPct] = useState(12.0);
  const [maxImpactPct, setMaxImpactPct] = useState(1.5);
  const [dexFeePct, setDexFeePct] = useState('0.25');

  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [realizedAtrPct, setRealizedAtrPct] = useState<number | null>(null);
  const [annualizedVolPct, setAnnualizedVolPct] = useState<number>(120);
  const [loadedOhlcvAddr, setLoadedOhlcvAddr] = useState('');
  const ohlcvLoading = Boolean(pool && loadedOhlcvAddr !== pool.address);

  const [jupState, setJupState] = useState<JupiterQuoteState>({
    loading: false,
    error: null,
  });
  const [attestState, setAttestState] = useState<AttestState>({ loading: false });

  const [paperTrades, setPaperTrades] = useState<PaperTrade[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      return saved ? (JSON.parse(saved) as PaperTrade[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(paperTrades));
    } catch {
      // ignore storage errors
    }
  }, [paperTrades]);

  useEffect(() => {
    if (!pool) return;
    let cancelled = false;
    fetch(`/api/pools/${encodeURIComponent(pool.address)}/ohlcv?timeframe=hour&limit=168`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setCandles((data.candles || []) as OhlcvCandle[]);
        if (typeof data.atrPct === 'number') setRealizedAtrPct(data.atrPct);
        if (typeof data.annualizedVolPct === 'number') {
          setAnnualizedVolPct(data.annualizedVolPct);
        }
      })
      .catch(() => {
        // retain defaults
      })
      .finally(() => {
        if (!cancelled) setLoadedOhlcvAddr(pool.address);
      });
    return () => {
      cancelled = true;
    };
  }, [pool]);

  const sizing = useMemo(() => {
    if (!pool) return null;
    return computePositionSizing({
      equityUsd,
      riskPct: riskPct / 100,
      stopLossPct: stopLossPct / 100,
      maxImpactPct: maxImpactPct / 100,
      reserveUsd: pool.reserveUsd,
      dexFeePct: Number(dexFeePct) / 100,
      annualizedVolPct: annualizedVolPct / 100,
      targetAnnualVolPct: 0.45,
    });
  }, [pool, equityUsd, riskPct, stopLossPct, maxImpactPct, dexFeePct, annualizedVolPct]);

  const priceLines = useMemo<ChartPriceLine[]>(() => {
    if (!pool || pool.priceUsd <= 0) return [];
    const stopPrice = pool.priceUsd * (1 - stopLossPct / 100);
    return [
      {
        price: pool.priceUsd,
        color: '#a1a1aa',
        title: 'Spot',
        style: 'solid',
      },
      {
        price: stopPrice,
        color: '#ef4444',
        title: `Stop (-${stopLossPct.toFixed(1)}%)`,
        style: 'dashed',
      },
    ];
  }, [pool, stopLossPct]);

  async function verifyJupiterRoute() {
    if (!pool || !sizing) return;
    const targetMint =
      pool.baseMint && pool.baseMint !== SOL_MINT ? pool.baseMint : pool.quoteMint;
    if (!targetMint || targetMint === SOL_MINT) {
      setJupState({
        loading: false,
        error: 'Select a non-SOL pair to verify SOL → token Jupiter routing.',
      });
      return;
    }

    const solRef = solPriceUsd > 0 ? solPriceUsd : 66;
    const lamports = Math.max(
      1_000_000,
      Math.round((Math.max(10, sizing.recommendedUsd) / solRef) * 1e9)
    );
    setJupState({ loading: true, error: null });
    try {
      const res = await fetch(
        `/api/jupiter/quote?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(
          targetMint
        )}&amount=${lamports}&slippageBps=${Math.round(maxImpactPct * 100)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Jupiter quote failed');
      setJupState({
        loading: false,
        error: null,
        priceImpactPct: data.priceImpactPct,
        routeLabels: data.routeLabels,
        outAmount: data.outAmount,
      });
    } catch (err) {
      setJupState({
        loading: false,
        error: err instanceof Error ? err.message : 'Jupiter quote unavailable',
      });
    }
  }

  async function handleAttestDevnet() {
    if (!pool || !sizing) return;
    setAttestState({ loading: true });

    const payload = JSON.stringify({
      app: 'TailGuard',
      pool: pool.name,
      addr: pool.address.slice(0, 12),
      score: pool.risk.score,
      sizeUsd: sizing.recommendedUsd,
      maxImpactPct,
      cap: sizing.bindingConstraint,
      ts: new Date().toISOString(),
    });

    if (walletAddress) {
      try {
        const walletRes = await onSignDevnetMemo(payload);
        if (walletRes) {
          setAttestState({
            loading: false,
            result: {
              attestedOnChain: true,
              signature: walletRes.signature,
              explorerUrl: walletRes.explorerUrl,
              memoPayload: payload,
            },
          });
          return;
        }
      } catch {
        // Fallback to ephemeral Devnet signer
      }
    }

    try {
      const res = await fetch('/api/solana/devnet-attest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          poolName: pool.name,
          poolAddress: pool.address,
          recommendedUsd: sizing.recommendedUsd,
          maxImpactPct,
          tailRiskScore: pool.risk.score,
          bindingConstraint: sizing.bindingConstraint,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Attestation failed');
      setAttestState({ loading: false, result: data });
    } catch (err) {
      setAttestState({
        loading: false,
        error: err instanceof Error ? err.message : 'Attestation error',
      });
    }
  }

  function handleLogPaperTrade() {
    if (!pool || !sizing) return;
    const entry: PaperTrade = {
      id: `${Date.now()}`,
      createdAt: new Date().toISOString(),
      poolAddress: pool.address,
      poolName: pool.name,
      baseSymbol: pool.baseSymbol,
      entryPriceUsd: pool.priceUsd,
      sizeUsd: sizing.recommendedUsd,
      stopLossPct,
      bindingConstraint: sizing.bindingConstraint,
      status: 'OPEN',
    };
    setPaperTrades((prev) => [entry, ...prev]);
  }

  function closePaperTrade(id: string) {
    setPaperTrades((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const livePool = pools.find((p) => p.address === t.poolAddress);
        return {
          ...t,
          status: 'CLOSED',
          exitPriceUsd: livePool ? livePool.priceUsd : t.entryPriceUsd,
        };
      })
    );
  }

  function deletePaperTrade(id: string) {
    setPaperTrades((prev) => prev.filter((t) => t.id !== id));
  }

  if (!pool || !sizing) {
    return (
      <div className="border border-border bg-card p-8 text-center text-xs text-muted-foreground">
        Loading live Solana pools…
      </div>
    );
  }

  const gm = gradeMeta(pool.risk.grade);

  return (
    <div className="flex flex-col border border-border bg-card">
      <div className="grid grid-cols-1 divide-y divide-border lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Left Parameter Rail */}
        <div className="flex flex-col gap-5 p-4 lg:col-span-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="sizer-pool-select" className="text-xs text-muted-foreground">
              Target Execution Pool
            </Label>
            <Select
              value={pool.address}
              onValueChange={(addr) => {
                const next = pools.find((p) => p.address === addr);
                if (next) {
                  onSelectPool(next);
                  setJupState({ loading: false, error: null });
                }
              }}
            >
              <SelectTrigger id="sizer-pool-select" className="h-8 text-xs">
                <SelectValue placeholder="Choose Solana pool" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {pools.map((p) => (
                    <SelectItem key={p.address} value={p.address} className="text-xs">
                      {p.name} · {p.dex} · {fmtUsd(p.reserveUsd, true)} TVL
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2">
                <PairAvatar
                  baseSymbol={pool.baseSymbol}
                  quoteSymbol={pool.quoteSymbol}
                  baseImageUrl={pool.baseImageUrl}
                  quoteImageUrl={pool.quoteImageUrl}
                />
                <div className="font-mono text-xs tabular-nums">
                  <span className="text-foreground">{fmtPrice(pool.priceUsd)}</span>
                  <span className="ml-2 text-muted-foreground">
                    TVL {fmtUsd(pool.reserveUsd, true)}
                  </span>
                </div>
              </div>
              <Badge
                variant="outline"
                className={cn('rounded px-1.5 py-0 font-mono text-[10px]', gm.badgeClass)}
              >
                {pool.risk.score}/100
              </Badge>
            </div>
          </div>

          <Separator />

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="equity-usd" className="text-xs text-muted-foreground">
                  Account Equity (USD)
                </Label>
                <span className="font-mono text-xs tabular-nums text-foreground">
                  {fmtUsd(equityUsd)}
                </span>
              </div>
              <Input
                id="equity-usd"
                name="equityUsd"
                type="number"
                inputMode="decimal"
                min={100}
                step={500}
                value={equityUsd}
                onChange={(e) => setEquityUsd(Math.max(100, Number(e.target.value) || 0))}
                className="h-8 font-mono text-xs tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="risk-pct" className="text-xs text-muted-foreground">
                  Max Equity Risk per Trade
                </Label>
                <span className="font-mono text-xs tabular-nums text-foreground">
                  {riskPct.toFixed(2)}% ({fmtUsd((equityUsd * riskPct) / 100)})
                </span>
              </div>
              <Slider
                id="risk-pct"
                aria-label="Max equity risk percentage"
                min={0.5}
                max={5}
                step={0.25}
                value={[riskPct]}
                onValueChange={(v) => setRiskPct(v[0])}
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="stop-pct" className="text-xs text-muted-foreground">
                  Stop-Loss Distance
                </Label>
                <span className="font-mono text-xs tabular-nums text-foreground">
                  -{stopLossPct.toFixed(1)}% ({fmtPrice(pool.priceUsd * (1 - stopLossPct / 100))})
                </span>
              </div>
              <Slider
                id="stop-pct"
                aria-label="Stop-loss percentage"
                min={3}
                max={40}
                step={0.5}
                value={[stopLossPct]}
                onValueChange={(v) => setStopLossPct(v[0])}
              />
              {realizedAtrPct !== null ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 justify-between font-mono text-[11px]"
                  onClick={() =>
                    setStopLossPct(
                      Math.min(40, Math.max(3, Math.round(realizedAtrPct * 1.5 * 2) / 2))
                    )
                  }
                >
                  <span>Apply 1.5× Live 14H ATR</span>
                  <span className="text-muted-foreground">
                    {(realizedAtrPct * 1.5).toFixed(1)}%
                  </span>
                </Button>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="impact-cap" className="text-xs text-muted-foreground">
                  Max Entry Slippage Cap
                </Label>
                <span className="font-mono text-xs tabular-nums text-foreground">
                  {maxImpactPct.toFixed(2)}%
                </span>
              </div>
              <Slider
                id="impact-cap"
                aria-label="Maximum allowed price impact"
                min={0.25}
                max={5}
                step={0.25}
                value={[maxImpactPct]}
                onValueChange={(v) => setMaxImpactPct(v[0])}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fee-tier-select" className="text-xs text-muted-foreground">
                Assumed DEX Fee Tier
              </Label>
              <Select value={dexFeePct} onValueChange={setDexFeePct}>
                <SelectTrigger id="fee-tier-select" className="h-8 font-mono text-xs">
                  <SelectValue placeholder="Fee tier" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="0.05">0.05% (Tight CLMM)</SelectItem>
                    <SelectItem value="0.25">0.25% (Raydium / Orca Std)</SelectItem>
                    <SelectItem value="0.30">0.30% (CPMM)</SelectItem>
                    <SelectItem value="1.00">1.00% (Volatile Long-Tail)</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Separator />

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Realized 7D Annualized Vol</span>
            <span className="font-mono tabular-nums text-foreground">
              {ohlcvLoading ? 'Syncing…' : `${annualizedVolPct.toFixed(0)}%`}
            </span>
          </div>
        </div>

        {/* Right Execution Workbench */}
        <div className="flex flex-col lg:col-span-8">
          {/* Sizing Output Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
            <div className="flex flex-col gap-0.5">
              <MetricTooltip
                label="Recommended Safe Order Size"
                formula="Size = min(RiskBudget, VolCap, LiquidityCap)"
                detail="Enforces the tightest constraint across account risk, realized volatility, and pool depth."
              />
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {fmtUsd(sizing.recommendedUsd)}
                </span>
                <Badge variant="secondary" className="rounded font-mono text-[11px]">
                  Binding: {sizing.bindingConstraint.replace('_', ' ')}
                </Badge>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={handleLogPaperTrade}>
                Log Paper Trade
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={attestState.loading}
                onClick={handleAttestDevnet}
              >
                {attestState.loading ? 'Attesting…' : 'Attest on Solana Devnet'}
              </Button>
            </div>
          </div>

          {/* 3-Constraint Binding Matrix (Hairline Divided Cells) */}
          <div className="grid grid-cols-1 divide-y divide-border border-b border-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {[
              {
                key: 'RISK_BUDGET',
                title: 'Risk Budget Cap',
                val: sizing.riskBudgetMaxUsd,
                sub: `${riskPct}% risk ÷ ${stopLossPct}% stop`,
              },
              {
                key: 'VOLATILITY_CAP',
                title: 'Volatility Cap',
                val: sizing.volScaledMaxUsd,
                sub: `Scaled to ${annualizedVolPct.toFixed(0)}% ann. vol`,
              },
              {
                key: 'POOL_LIQUIDITY',
                title: 'Pool Depth Cap',
                val: sizing.liquidityCapMaxUsd,
                sub: `Max ${maxImpactPct}% on ${fmtUsd(pool.reserveUsd, true)} TVL`,
              },
            ].map((c) => {
              const isBinding = sizing.bindingConstraint === c.key;
              return (
                <div
                  key={c.key}
                  className={cn(
                    'flex flex-col gap-0.5 px-4 py-3',
                    isBinding && 'bg-accent/60'
                  )}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">{c.title}</span>
                    {isBinding ? (
                      <span className="font-mono text-[10px] font-medium text-foreground">
                        ACTIVE CAP
                      </span>
                    ) : null}
                  </div>
                  <div className="font-mono text-base font-semibold tabular-nums text-foreground">
                    {fmtUsd(c.val)}
                  </div>
                  <span className="text-[11px] text-muted-foreground">{c.sub}</span>
                </div>
              );
            })}
          </div>

          {/* TradingView Candlestick Chart with Live Entry & Stop-Loss Price Lines */}
          <div className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-background/40 px-4 py-1.5 text-[11px] text-muted-foreground">
              <span>7D Hourly Structure with Plotted Stop-Loss Level</span>
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <span>
                  Single-Pool Stress:{' '}
                  <strong className="font-medium text-foreground">
                    {sizing.entryImpactPct.toFixed(2)}%
                  </strong>
                </span>
                <span>
                  Stressed Exit:{' '}
                  <strong className="font-medium text-amber-400">
                    {sizing.exitImpactPct.toFixed(2)}%
                  </strong>
                </span>
                <span>
                  Max Stop Loss:{' '}
                  <strong className="font-medium text-red-400">
                    {fmtUsd(sizing.maxLossAtStopWithSlippageUsd)}
                  </strong>
                </span>
              </div>
            </div>
            <CandlestickChart
              candles={candles}
              loading={ohlcvLoading}
              height={230}
              priceLines={priceLines}
            />
          </div>

          {/* Honest Comparison: Live Jupiter Aggregated Route vs Single-Pool Tail Stress + Devnet Attestation */}
          <div className="grid grid-cols-1 divide-y divide-border border-b border-border md:grid-cols-2 md:divide-x md:divide-y-0">
            <div className="flex flex-col justify-between gap-3 p-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-medium text-foreground">
                    Jupiter Mainnet Route vs Tail Bound
                  </h3>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    Clip: {fmtUsd(Math.max(10, sizing.recommendedUsd))}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Compares live aggregated Solana DEX routing against the conservative
                  single-pool constant-product bound ({sizing.entryImpactPct.toFixed(2)}%).
                </p>

                {jupState.routeLabels ? (
                  <div className="mt-1 grid grid-cols-2 gap-2 rounded-md border border-border bg-background/60 p-2.5 text-xs">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-muted-foreground">
                        Live Jupiter Impact
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-emerald-400">
                        {(jupState.priceImpactPct || 0).toFixed(3)}%
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-muted-foreground">
                        Active DEX Venues
                      </span>
                      <span className="truncate font-mono text-foreground">
                        {jupState.routeLabels.slice(0, 3).join(' → ') || 'Direct'}
                      </span>
                    </div>
                  </div>
                ) : null}

                {jupState.error ? (
                  <Alert>
                    <AlertDescription className="text-xs text-amber-300">
                      {jupState.error}
                    </AlertDescription>
                  </Alert>
                ) : null}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={jupState.loading}
                onClick={verifyJupiterRoute}
                className="w-full"
              >
                {jupState.loading ? 'Querying Jupiter Mainnet…' : 'Verify Live Jupiter Route'}
              </Button>
            </div>

            <div className="flex flex-col justify-between gap-3 p-4">
              <div className="flex flex-col gap-1.5">
                <h3 className="text-xs font-medium text-foreground">
                  Solana Devnet Risk-Plan Receipt
                </h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Commits your position size, slippage cap, and TailRisk score to the Solana
                  Memo program on Devnet for verifiable discipline tracking.
                </p>

                {attestState.error ? (
                  <Alert variant="destructive">
                    <AlertDescription className="text-xs">{attestState.error}</AlertDescription>
                  </Alert>
                ) : attestState.result ? (
                  attestState.result.attestedOnChain && attestState.result.explorerUrl ? (
                    <div className="flex items-center justify-between rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs">
                      <span className="text-emerald-400">Devnet Memo Confirmed</span>
                      <a
                        href={attestState.result.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-foreground underline underline-offset-4"
                      >
                        {attestState.result.signature?.slice(0, 8)}…
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5 rounded-md border border-border bg-background/60 p-2.5 text-xs">
                      <span className="text-amber-300">
                        {attestState.result.reason} — connect Phantom on Devnet to sign directly:
                      </span>
                      <pre className="overflow-x-auto font-mono text-[10px] text-muted-foreground">
                        {attestState.result.memoPayload}
                      </pre>
                    </div>
                  )
                ) : (
                  <div className="rounded-md border border-dashed border-border px-3 py-2 font-mono text-[11px] text-muted-foreground">
                    Program: MemoSq4g…DLGmfcHr (Devnet)
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Paper Execution Ledger */}
          <div className="flex flex-col">
            <div className="flex items-center justify-between border-b border-border bg-background/40 px-4 py-2">
              <h3 className="text-xs font-medium text-foreground">
                Paper Execution Ledger ({paperTrades.length})
              </h3>
              <span className="text-[11px] text-muted-foreground">
                Marked to live CoinGecko pool prices
              </span>
            </div>

            {paperTrades.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                No paper trades logged yet. Use &ldquo;Log Paper Trade&rdquo; above to record an
                entry constrained by liquidity and volatility caps.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="h-8 px-4 text-[11px]">Pool</TableHead>
                      <TableHead className="h-8 px-3 text-right text-[11px]">Size</TableHead>
                      <TableHead className="h-8 px-3 text-right text-[11px]">Entry</TableHead>
                      <TableHead className="h-8 px-3 text-right text-[11px]">Mark</TableHead>
                      <TableHead className="h-8 px-3 text-right text-[11px]">PnL</TableHead>
                      <TableHead className="h-8 px-3 text-[11px]">Constraint</TableHead>
                      <TableHead className="h-8 px-4 text-right text-[11px]">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paperTrades.map((t) => {
                      const live = pools.find((p) => p.address === t.poolAddress);
                      const mark =
                        t.status === 'CLOSED'
                          ? t.exitPriceUsd ?? t.entryPriceUsd
                          : live?.priceUsd ?? t.entryPriceUsd;
                      const pnlPct =
                        t.entryPriceUsd > 0
                          ? ((mark - t.entryPriceUsd) / t.entryPriceUsd) * 100
                          : 0;
                      const pnlUsd = (t.sizeUsd * pnlPct) / 100;
                      return (
                        <TableRow key={t.id}>
                          <TableCell
                            translate="no"
                            className="px-4 py-2 text-xs font-medium text-foreground"
                          >
                            {t.poolName}
                          </TableCell>
                          <TableCell className="px-3 py-2 text-right font-mono text-xs tabular-nums">
                            {fmtUsd(t.sizeUsd)}
                          </TableCell>
                          <TableCell className="px-3 py-2 text-right font-mono text-xs tabular-nums">
                            {fmtPrice(t.entryPriceUsd)}
                          </TableCell>
                          <TableCell className="px-3 py-2 text-right font-mono text-xs tabular-nums">
                            {fmtPrice(mark)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              'px-3 py-2 text-right font-mono text-xs tabular-nums',
                              pnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                            )}
                          >
                            {pnlUsd >= 0 ? '+' : ''}
                            {fmtUsd(pnlUsd)} ({pnlPct.toFixed(2)}%)
                          </TableCell>
                          <TableCell className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                            {t.bindingConstraint}
                          </TableCell>
                          <TableCell className="px-4 py-2 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {t.status === 'OPEN' ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-6 px-2 text-[11px]"
                                  onClick={() => closePaperTrade(t.id)}
                                >
                                  Close
                                </Button>
                              ) : (
                                <span className="font-mono text-[10px] text-muted-foreground">
                                  CLOSED
                                </span>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Delete ${t.poolName} paper trade`}
                                className="size-6 p-0 text-muted-foreground hover:text-red-400"
                                onClick={() => deletePaperTrade(t.id)}
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
