'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import CandlestickChart, { ChartPriceLine } from '@/components/CandlestickChart';
import { MetricTooltip } from '@/components/MetricTooltip';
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
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ScoredPool } from '@/lib/coingecko';
import { fmtPrice, fmtUsd } from '@/lib/format';
import {
  ClmmFrontierPoint,
  computeClmmRangeFrontier,
  simulateClmmPosition,
} from '@/lib/quant/clmm';
import { OhlcvCandle } from '@/lib/quant/types';
import { cn } from '@/lib/utils';

type RangePreset = ClmmFrontierPoint['presetKey'];
type LookbackMode = '7d_hour' | '30d_day';

interface ClmmBacktesterTabProps {
  pools: ScoredPool[];
  selectedPool: ScoredPool | null;
  theme: 'light' | 'dark';
  onSelectPool: (pool: ScoredPool) => void;
}

export default function ClmmBacktesterTab({
  pools,
  selectedPool,
  theme,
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

  const frontier = useMemo(() => {
    if (!pool || candles.length < 2) return [];
    return computeClmmRangeFrontier(candles, {
      depositUsd,
      feeRate: Number(feeRatePct) / 100,
      poolTvlUsd: Math.max(depositUsd, pool.reserveUsd),
    });
  }, [pool, candles, depositUsd, feeRatePct]);

  const optimalBand = useMemo(
    () => frontier.find((r) => r.isOptimal) || null,
    [frontier]
  );

  const backtest = useMemo(() => {
    if (!pool || candles.length < 2) return null;
    const p0 = candles[0].close;
    const isFull = rangePreset === 'full';
    const widthMap: Record<Exclude<RangePreset, 'full'>, number> = {
      '5': 0.05,
      '10': 0.1,
      '15': 0.15,
      '25': 0.25,
      '40': 0.4,
      '60': 0.6,
    };
    const w = isFull ? 0 : widthMap[rangePreset];
    const lower = isFull ? p0 * 0.05 : p0 * (1 - w);
    const upper = isFull ? p0 * 20 : p0 * (1 + w);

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
    const bandColor = theme === 'dark' ? '#22c55e' : '#0b6e47';
    return [
      {
        price: backtest.upperPrice,
        color: bandColor,
        title: 'Upper Pb',
        style: 'dashed',
      },
      {
        price: backtest.lowerPrice,
        color: bandColor,
        title: 'Lower Pa',
        style: 'dashed',
      },
    ];
  }, [backtest, rangePreset, theme]);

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
        Select a Solana pool in Market Risk to solve the CLMM range frontier.
      </div>
    );
  }

  const isDark = theme === 'dark';
  const gridStroke = isDark ? '#22201d' : '#e5e0d5';
  const axisStroke = isDark ? '#9a958b' : '#5c5852';
  const tooltipStyle = {
    backgroundColor: isDark ? '#171715' : '#ffffff',
    borderColor: isDark ? '#2a2824' : '#d8d2c5',
    color: isDark ? '#f3efe6' : '#141311',
    fontSize: '12px',
    fontFamily: 'var(--font-ibm-plex-mono), monospace',
  };

  return (
    <div className="flex flex-col border border-border bg-card">
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border bg-muted/40 px-4 py-3">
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
              <SelectTrigger
                id="clmm-pool-select"
                className="h-8 min-w-[220px] bg-card text-xs"
              >
                <SelectValue placeholder="Choose pool" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {pools.map((p) => (
                    <SelectItem key={p.address} value={p.address} className="text-xs">
                      {p.name} ({p.dex}, {fmtUsd(p.reserveUsd, true)})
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
              className="h-8 w-24 bg-card font-mono text-xs tabular-nums"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">Active Band</span>
            <ToggleGroup
              type="single"
              value={rangePreset}
              onValueChange={(v) => {
                if (
                  v === '5' ||
                  v === '10' ||
                  v === '15' ||
                  v === '25' ||
                  v === '40' ||
                  v === '60' ||
                  v === 'full'
                ) {
                  setRangePreset(v);
                }
              }}
              size="sm"
              variant="outline"
            >
              {(['5', '10', '15', '25', '40', '60', 'full'] as const).map((k) => (
                <ToggleGroupItem key={k} value={k} className="h-8 px-2 font-mono text-xs">
                  {k === 'full' ? 'Full' : `±${k}%`}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="clmm-fee-select" className="text-[11px] text-muted-foreground">
              Fee Tier
            </Label>
            <Select value={feeRatePct} onValueChange={setFeeRatePct}>
              <SelectTrigger id="clmm-fee-select" className="h-8 w-20 bg-card font-mono text-xs">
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
            <span className="text-[11px] text-muted-foreground">Window</span>
            <ToggleGroup
              type="single"
              value={lookback}
              onValueChange={(v) => {
                if (v === '7d_hour' || v === '30d_day') setLookback(v);
              }}
              size="sm"
              variant="outline"
            >
              <ToggleGroupItem value="7d_hour" className="h-8 px-2 text-xs">
                7D 1H
              </ToggleGroupItem>
              <ToggleGroupItem value="30d_day" className="h-8 px-2 text-xs">
                30D 1D
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>

        {optimalBand ? (
          <Button
            type="button"
            size="sm"
            className="h-8 font-mono text-xs"
            onClick={() => setRangePreset(optimalBand.presetKey)}
          >
            Apply Optimal Band ({optimalBand.label})
          </Button>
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
              'flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5 text-xs font-medium',
              backtest.netVsHodlUsd >= 0
                ? 'bg-signal-pos/10 text-signal-pos'
                : 'bg-signal-neg/10 text-signal-neg'
            )}
          >
            <span>{backtest.verdict}</span>
            <span className="font-mono text-[11px] text-foreground">
              Concentration {backtest.concentrationMultiplier}x | Bounds [
              {fmtPrice(backtest.lowerPrice)} to {fmtPrice(backtest.upperPrice)}]
            </span>
          </div>

          {/* 5-Metric Hairline Telemetry Ribbon */}
          <div className="grid grid-cols-2 divide-x divide-y divide-border border-b border-border lg:grid-cols-5 lg:divide-y-0">
            <div className="flex flex-col gap-0.5 px-4 py-3">
              <span className="text-xs text-muted-foreground">Time In Range</span>
              <span className="font-mono text-2xl font-bold leading-none tracking-tight tabular-nums text-foreground">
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
              <span className="font-mono text-2xl font-bold leading-none tracking-tight tabular-nums text-signal-pos">
                +{fmtUsd(backtest.totalFeesUsd)}
              </span>
              <span className="text-[11px] text-muted-foreground">
                Share {(backtest.poolShareUsed * 100).toFixed(2)}% of TVL
              </span>
            </div>

            <div className="flex flex-col gap-0.5 px-4 py-3">
              <MetricTooltip
                label="Impermanent Loss"
                formula="IL = V_LP_exFees(P) - (x0*P + y0)"
                detail="Exact Uniswap v3 divergence against holding initial entry composition (always <= 0)."
              />
              <span className="font-mono text-2xl font-bold leading-none tracking-tight tabular-nums text-signal-neg">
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
                  'font-mono text-2xl font-bold leading-none tracking-tight tabular-nums',
                  backtest.netVsHodlUsd >= 0 ? 'text-signal-pos' : 'text-signal-neg'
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
              <span className="font-mono text-2xl font-bold leading-none tracking-tight tabular-nums text-signal-warn">
                -{backtest.maxDrawdownPct.toFixed(2)}%
              </span>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                Net ROI {backtest.netReturnPct.toFixed(2)}%
              </span>
            </div>
          </div>

          {/* Top Split: TradingView OHLCV with Active Bounds + Equity Curve */}
          <div className="grid grid-cols-1 divide-y divide-border border-b border-border lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            <div className="flex flex-col">
              <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
                <span>Spot OHLCV and Active CLMM Bounds</span>
                <span className="font-mono text-signal-pos">
                  {rangePreset === 'full' ? 'Full Range [0, inf)' : 'Dashed = Earning Band'}
                </span>
              </div>
              <CandlestickChart
                candles={candles}
                loading={loading}
                height={270}
                theme={theme}
                priceLines={rangeLines}
              />
            </div>

            <div className="flex flex-col">
              <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
                <span>Portfolio Value: CLMM vs 50/50 HODL</span>
                <div className="flex items-center gap-3 font-mono">
                  <span className="text-signal-pos">LP + Fees</span>
                  <span className="text-foreground">HODL</span>
                  <span className="text-signal-warn">LP Ex-Fees</span>
                </div>
              </div>
              <div className="h-[270px] w-full p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={equityData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis
                      dataKey="label"
                      stroke={axisStroke}
                      fontSize={10}
                      minTickGap={28}
                      tickLine={false}
                    />
                    <YAxis
                      stroke={axisStroke}
                      fontSize={10}
                      domain={['auto', 'auto']}
                      tickLine={false}
                      tickFormatter={(v) => `$${Math.round(v)}`}
                    />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Line
                      type="monotone"
                      dataKey="lpTotalUsd"
                      name="CLMM + Fees ($)"
                      stroke={isDark ? '#22c55e' : '#0b6e47'}
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="hodlUsd"
                      name="50/50 HODL ($)"
                      stroke={isDark ? '#f3efe6' : '#141311'}
                      strokeWidth={1.5}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="lpNoFeesUsd"
                      name="LP Ex-Fees ($)"
                      stroke={isDark ? '#eab308' : '#9a5508'}
                      strokeDasharray="4 4"
                      strokeWidth={1.25}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Bottom Split: 7-Band Optimal-Range Frontier Solver */}
          <div className="grid grid-cols-1 divide-y divide-border lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            <div className="flex flex-col lg:col-span-5">
              <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
                <span>7-Band Net LP vs HODL Frontier ($)</span>
                <span className="font-mono">Click table row to apply</span>
              </div>
              <div className="h-[220px] w-full p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={frontier}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis
                      dataKey="label"
                      stroke={axisStroke}
                      fontSize={10}
                      tickLine={false}
                    />
                    <YAxis
                      stroke={axisStroke}
                      fontSize={10}
                      tickLine={false}
                      tickFormatter={(v) => `$${Math.round(v)}`}
                    />
                    <ReferenceLine y={0} stroke={axisStroke} strokeOpacity={0.6} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Bar dataKey="netVsHodlUsd" name="Net vs HODL ($)" radius={[2, 2, 0, 0]}>
                      {frontier.map((entry) => (
                        <Cell
                          key={entry.label}
                          fill={
                            entry.netVsHodlUsd >= 0
                              ? isDark
                                ? '#22c55e'
                                : '#0b6e47'
                              : isDark
                              ? '#f05246'
                              : '#c92a1d'
                          }
                          fillOpacity={entry.presetKey === rangePreset ? 1 : 0.55}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="flex flex-col lg:col-span-7">
              <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
                <span>Optimal-Range Sweep Table (Fee Yield vs Impermanent Loss)</span>
                {optimalBand ? (
                  <span className="font-mono text-foreground">
                    Best: {optimalBand.label} ({optimalBand.netVsHodlUsd >= 0 ? '+' : ''}
                    {fmtUsd(optimalBand.netVsHodlUsd)})
                  </span>
                ) : null}
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="h-8 px-4 text-[11px]">Band</TableHead>
                      <TableHead className="h-8 px-3 text-right text-[11px]">In Range</TableHead>
                      <TableHead className="h-8 px-3 text-right text-[11px]">Est. Fees</TableHead>
                      <TableHead className="h-8 px-3 text-right text-[11px]">IL ($)</TableHead>
                      <TableHead className="h-8 px-3 text-right text-[11px]">Net vs HODL</TableHead>
                      <TableHead className="h-8 px-4 text-right text-[11px]">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {frontier.map((row) => {
                      const active = row.presetKey === rangePreset;
                      return (
                        <TableRow
                          key={row.label}
                          onClick={() => setRangePreset(row.presetKey)}
                          className={cn(
                            'cursor-pointer transition-colors',
                            active ? 'bg-secondary' : 'hover:bg-muted/50'
                          )}
                        >
                          <TableCell className="px-4 py-1.5 font-mono text-xs font-medium text-foreground">
                            {row.label}
                          </TableCell>
                          <TableCell className="px-3 py-1.5 text-right font-mono text-xs tabular-nums text-muted-foreground">
                            {row.timeInRangePct.toFixed(1)}%
                          </TableCell>
                          <TableCell className="px-3 py-1.5 text-right font-mono text-xs tabular-nums text-signal-pos">
                            +{fmtUsd(row.totalFeesUsd)}
                          </TableCell>
                          <TableCell className="px-3 py-1.5 text-right font-mono text-xs tabular-nums text-signal-neg">
                            {fmtUsd(row.finalIlUsd)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              'px-3 py-1.5 text-right font-mono text-xs font-medium tabular-nums',
                              row.netVsHodlUsd >= 0 ? 'text-signal-pos' : 'text-signal-neg'
                            )}
                          >
                            {row.netVsHodlUsd >= 0 ? '+' : ''}
                            {fmtUsd(row.netVsHodlUsd)}
                          </TableCell>
                          <TableCell className="px-4 py-1.5 text-right">
                            {row.isOptimal ? (
                              <Badge
                                variant="outline"
                                className="rounded-sm border-signal-pos/40 bg-signal-pos/10 font-mono text-[10px] text-signal-pos"
                              >
                                OPTIMAL
                              </Badge>
                            ) : active ? (
                              <span className="font-mono text-[10px] text-foreground">
                                SELECTED
                              </span>
                            ) : (
                              <span className="font-mono text-[10px] text-muted-foreground">
                                --
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
