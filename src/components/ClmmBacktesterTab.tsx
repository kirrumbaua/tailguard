'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import CandlestickChart, { ChartPriceLine } from '@/components/CandlestickChart';
import { MetricTooltip } from '@/components/MetricTooltip';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ScoredPool } from '@/lib/coingecko';
import { fmtPrice, fmtUsd } from '@/lib/format';
import { simulateClmmPosition } from '@/lib/quant/clmm';
import { OhlcvCandle } from '@/lib/quant/types';
import { cn } from '@/lib/utils';

type RangePreset = '10' | '25' | '50' | 'full';
type LookbackMode = '7d_hour' | '30d_day';

interface ClmmBacktesterTabProps {
  pools: ScoredPool[];
  selectedPool: ScoredPool | null;
  onSelectPool: (pool: ScoredPool) => void;
}

export default function ClmmBacktesterTab({
  pools,
  selectedPool,
  onSelectPool,
}: ClmmBacktesterTabProps) {
  const pool = selectedPool || pools[0] || null;

  const [depositUsd, setDepositUsd] = useState(5_000);
  const [rangePreset, setRangePreset] = useState<RangePreset>('25');
  const [feeRatePct, setFeeRatePct] = useState('0.25');
  const [lookback, setLookback] = useState<LookbackMode>('7d_hour');

  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const currentKey = pool ? `${pool.address}:${lookback}` : '';
  const loading = Boolean(pool && loadedKey !== currentKey);

  useEffect(() => {
    if (!pool) return;
    let cancelled = false;

    const tf = lookback === '30d_day' ? 'day' : 'hour';
    const limit = lookback === '30d_day' ? 30 : 168;
    const targetKey = `${pool.address}:${lookback}`;

    fetch(
      `/api/pools/${encodeURIComponent(pool.address)}/ohlcv?timeframe=${tf}&limit=${limit}`
    )
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Failed to fetch pool OHLCV');
        return d;
      })
      .then((data) => {
        if (!cancelled) {
          setCandles((data.candles || []) as OhlcvCandle[]);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load candles');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadedKey(targetKey);
      });

    return () => {
      cancelled = true;
    };
  }, [pool, lookback]);

  const backtest = useMemo(() => {
    if (!pool || candles.length < 2) return null;
    const p0 = candles[0].close;
    let lower = p0 * 0.75;
    let upper = p0 * 1.25;
    const isFull = rangePreset === 'full';

    if (rangePreset === '10') {
      lower = p0 * 0.9;
      upper = p0 * 1.1;
    } else if (rangePreset === '25') {
      lower = p0 * 0.75;
      upper = p0 * 1.25;
    } else if (rangePreset === '50') {
      lower = p0 * 0.5;
      upper = p0 * 1.5;
    } else {
      lower = p0 * 0.05;
      upper = p0 * 20;
    }

    return simulateClmmPosition(candles, {
      depositUsd,
      lowerPrice: lower,
      upperPrice: upper,
      feeRate: Number(feeRatePct) / 100,
      poolTvlUsd: Math.max(depositUsd, pool.reserveUsd),
      isFullRange: isFull,
    });
  }, [pool, candles, depositUsd, rangePreset, feeRatePct]);

  const rangeLines = useMemo<ChartPriceLine[]>(() => {
    if (!backtest || rangePreset === 'full') return [];
    return [
      {
        price: backtest.upperPrice,
        color: '#22c55e',
        title: 'Upper Pb',
        style: 'dashed',
      },
      {
        price: backtest.lowerPrice,
        color: '#22c55e',
        title: 'Lower Pa',
        style: 'dashed',
      },
    ];
  }, [backtest, rangePreset]);

  const equityData = useMemo(() => {
    if (!backtest) return [];
    return backtest.series.map((pt) => {
      const d = new Date(pt.timestamp * 1000);
      const label =
        lookback === '30d_day'
          ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}`
          : `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}h`;
      return {
        ...pt,
        label,
      };
    });
  }, [backtest, lookback]);

  if (!pool) {
    return (
      <div className="border border-border bg-card p-8 text-center text-xs text-muted-foreground">
        Select a Solana pool in Market Risk to simulate concentrated LP performance.
      </div>
    );
  }

  return (
    <div className="flex flex-col border border-border bg-card">
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border bg-background/40 px-4 py-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="clmm-pool-select" className="text-[11px] text-muted-foreground">
              Solana Pool
            </Label>
            <Select
              value={pool.address}
              onValueChange={(addr) => {
                const next = pools.find((p) => p.address === addr);
                if (next) onSelectPool(next);
              }}
            >
              <SelectTrigger id="clmm-pool-select" className="h-8 min-w-[230px] text-xs">
                <SelectValue placeholder="Choose pool" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {pools.map((p) => (
                    <SelectItem key={p.address} value={p.address} className="text-xs">
                      {p.name} ({p.dex} · {fmtUsd(p.reserveUsd, true)})
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="clmm-deposit" className="text-[11px] text-muted-foreground">
              Deposit (USD)
            </Label>
            <Input
              id="clmm-deposit"
              name="depositUsd"
              type="number"
              inputMode="decimal"
              min={100}
              step={500}
              value={depositUsd}
              onChange={(e) => setDepositUsd(Math.max(100, Number(e.target.value) || 0))}
              className="h-8 w-28 font-mono text-xs tabular-nums"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">Price Band</span>
            <ToggleGroup
              type="single"
              value={rangePreset}
              onValueChange={(v) => {
                if (v === '10' || v === '25' || v === '50' || v === 'full') {
                  setRangePreset(v);
                }
              }}
              size="sm"
              variant="outline"
            >
              <ToggleGroupItem value="10" className="h-8 px-2.5 font-mono text-xs">
                ±10%
              </ToggleGroupItem>
              <ToggleGroupItem value="25" className="h-8 px-2.5 font-mono text-xs">
                ±25%
              </ToggleGroupItem>
              <ToggleGroupItem value="50" className="h-8 px-2.5 font-mono text-xs">
                ±50%
              </ToggleGroupItem>
              <ToggleGroupItem value="full" className="h-8 px-2.5 font-mono text-xs">
                Full
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="clmm-fee-select" className="text-[11px] text-muted-foreground">
              Fee Tier
            </Label>
            <Select value={feeRatePct} onValueChange={setFeeRatePct}>
              <SelectTrigger id="clmm-fee-select" className="h-8 w-24 font-mono text-xs">
                <SelectValue placeholder="Fee" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="0.05">0.05%</SelectItem>
                  <SelectItem value="0.25">0.25%</SelectItem>
                  <SelectItem value="0.30">0.30%</SelectItem>
                  <SelectItem value="1.00">1.00%</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">Replay Window</span>
            <ToggleGroup
              type="single"
              value={lookback}
              onValueChange={(v) => {
                if (v === '7d_hour' || v === '30d_day') setLookback(v);
              }}
              size="sm"
              variant="outline"
            >
              <ToggleGroupItem value="7d_hour" className="h-8 px-2.5 text-xs">
                7D Hourly
              </ToggleGroupItem>
              <ToggleGroupItem value="30d_day" className="h-8 px-2.5 text-xs">
                30D Daily
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>

        {backtest ? (
          <div className="font-mono text-xs tabular-nums text-muted-foreground">
            Concentration{' '}
            <span className="text-foreground">{backtest.concentrationMultiplier}×</span> ·
            Bounds{' '}
            <span className="text-foreground">
              [{fmtPrice(backtest.lowerPrice)} – {fmtPrice(backtest.upperPrice)}]
            </span>
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="border-b border-border p-3">
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      {loading && !backtest ? (
        <div className="flex flex-col gap-3 p-4">
          <Skeleton className="h-10 w-full" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Skeleton className="h-72 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        </div>
      ) : backtest ? (
        <>
          {/* Direct Quantitative Verdict Strip */}
          <div
            className={cn(
              'border-b border-border px-4 py-2.5 text-xs font-medium',
              backtest.netVsHodlUsd >= 0
                ? 'bg-emerald-500/5 text-emerald-400'
                : 'bg-red-500/5 text-red-400'
            )}
          >
            {backtest.verdict}
          </div>

          {/* 5-Metric Hairline Telemetry Ribbon */}
          <div className="grid grid-cols-2 divide-x divide-y divide-border border-b border-border lg:grid-cols-5 lg:divide-y-0">
            <div className="flex flex-col gap-0.5 px-4 py-3">
              <span className="text-xs text-muted-foreground">Time In Range</span>
              <span className="font-mono text-lg font-semibold tabular-nums text-foreground">
                {backtest.timeInRangePct.toFixed(1)}%
              </span>
              <span className="text-[11px] text-muted-foreground">
                {candles.length} CoinGecko candles
              </span>
            </div>

            <div className="flex flex-col gap-0.5 px-4 py-3">
              <MetricTooltip
                label="Estimated Gross Fees"
                formula="Σ Vol_t × Fee × PoolShare × ConcMult × Overlap_t"
                detail="Accrues strictly on candles overlapping [Pa, Pb]; concentration multiplier capped at 8×."
              />
              <span className="font-mono text-lg font-semibold tabular-nums text-emerald-400">
                +{fmtUsd(backtest.totalFeesUsd)}
              </span>
              <span className="text-[11px] text-muted-foreground">
                Share {(backtest.poolShareUsed * 100).toFixed(2)}% of TVL
              </span>
            </div>

            <div className="flex flex-col gap-0.5 px-4 py-3">
              <MetricTooltip
                label="Impermanent Loss"
                formula="IL = V_LP_exFees(P) − (x₀·P + y₀)"
                detail="Exact Uniswap v3 concentrated liquidity divergence against holding entry composition (always <= 0)."
              />
              <span className="font-mono text-lg font-semibold tabular-nums text-red-400">
                {fmtUsd(backtest.finalIlUsd)}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {backtest.finalIlPct.toFixed(2)}% vs HODL
              </span>
            </div>

            <div className="flex flex-col gap-0.5 px-4 py-3">
              <span className="text-xs text-muted-foreground">Net LP vs HODL</span>
              <span
                className={cn(
                  'font-mono text-lg font-semibold tabular-nums',
                  backtest.netVsHodlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                )}
              >
                {backtest.netVsHodlUsd >= 0 ? '+' : ''}
                {fmtUsd(backtest.netVsHodlUsd)}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {fmtUsd(backtest.finalLpTotalUsd)} vs {fmtUsd(backtest.finalHodlUsd)}
              </span>
            </div>

            <div className="flex flex-col gap-0.5 px-4 py-3">
              <span className="text-xs text-muted-foreground">Max LP Drawdown</span>
              <span className="font-mono text-lg font-semibold tabular-nums text-amber-400">
                -{backtest.maxDrawdownPct.toFixed(2)}%
              </span>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                Net ROI {backtest.netReturnPct.toFixed(2)}%
              </span>
            </div>
          </div>

          {/* Dual Charts: TradingView Candlesticks with [Pa, Pb] Lines + Equity Curve */}
          <div className="grid grid-cols-1 divide-y divide-border lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            <div className="flex flex-col">
              <div className="flex items-center justify-between border-b border-border/60 bg-background/40 px-4 py-2 text-[11px] text-muted-foreground">
                <span>Spot OHLCV &amp; Active CLMM Bounds</span>
                <span className="font-mono text-emerald-400">
                  {rangePreset === 'full' ? 'Full Range [0, ∞)' : 'Dashed = Earning Band'}
                </span>
              </div>
              <CandlestickChart
                candles={candles}
                loading={loading}
                height={300}
                priceLines={rangeLines}
              />
            </div>

            <div className="flex flex-col">
              <div className="flex items-center justify-between border-b border-border/60 bg-background/40 px-4 py-2 text-[11px] text-muted-foreground">
                <span>Portfolio Value: CLMM vs 50/50 HODL</span>
                <div className="flex items-center gap-3 font-mono">
                  <span className="text-emerald-400">— LP + Fees</span>
                  <span className="text-zinc-300">— HODL</span>
                  <span className="text-amber-400">-- LP Ex-Fees</span>
                </div>
              </div>
              <div className="h-[300px] w-full p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={equityData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1d1d22" />
                    <XAxis
                      dataKey="label"
                      stroke="#8c8c96"
                      fontSize={10}
                      minTickGap={28}
                      tickLine={false}
                    />
                    <YAxis
                      stroke="#8c8c96"
                      fontSize={10}
                      domain={['auto', 'auto']}
                      tickLine={false}
                      tickFormatter={(v) => `$${Math.round(v)}`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141417',
                        borderColor: '#232329',
                        fontSize: '12px',
                        fontFamily: 'var(--font-ibm-plex-mono), monospace',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="lpTotalUsd"
                      name="CLMM + Fees ($)"
                      stroke="#22c55e"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="hodlUsd"
                      name="50/50 HODL ($)"
                      stroke="#d4d4d8"
                      strokeWidth={1.5}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="lpNoFeesUsd"
                      name="LP Ex-Fees ($)"
                      stroke="#eab308"
                      strokeDasharray="4 4"
                      strokeWidth={1.25}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
