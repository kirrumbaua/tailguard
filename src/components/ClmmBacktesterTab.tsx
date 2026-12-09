'use client';

import { useEffect, useMemo, useState } from 'react';
import NumberFlow, { NumberFlowGroup } from '@number-flow/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts';
import CandlestickChart, { ChartPriceLine } from '@/components/CandlestickChart';
import { MetricTooltip } from '@/components/MetricTooltip';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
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
    const bandColor = '#4cc38a';
    return [
      {
        price: backtest.upperPrice,
        color: bandColor,
        title: 'Upper Pb',
        style: 'dashed',
        axisLabelVisible: false,
      },
      {
        price: backtest.lowerPrice,
        color: bandColor,
        title: 'Lower Pa',
        style: 'dashed',
        axisLabelVisible: false,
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
        Select a Solana pool in Market Risk to solve the CLMM range frontier.
      </div>
    );
  }

  const gridStroke = 'rgba(237, 237, 237, 0.06)';
  const axisStroke = '#8a8a93';

  const equityChartConfig: ChartConfig = {
    lpTotalUsd: { label: 'CLMM + fees', color: '#4cc38a' },
    hodlUsd: { label: '50/50 HODL', color: '#ededed' },
    lpNoFeesUsd: { label: 'LP ex-fees', color: '#d99b43' },
  };

  const frontierChartConfig: ChartConfig = {
    netVsHodlUsd: { label: 'Net vs HODL ($)', color: '#4cc38a' },
  };

  return (
    <section aria-label="CLMM range frontier" className="flex flex-col gap-5">
      {/* Open-Canvas Header + Control Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="clmm-pool-select" className="text-xs text-muted-foreground">
              Solana pool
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
                className="h-8 min-w-[220px] rounded-lg bg-card text-xs"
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
              className="h-8 w-24 rounded-lg bg-card font-mono text-xs tabular-nums"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">Active band</span>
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
              className="max-w-full flex-wrap rounded-lg"
            >
              {(['5', '10', '15', '25', '40', '60', 'full'] as const).map((k) => (
                <ToggleGroupItem key={k} value={k} className="h-8 cursor-pointer px-2 font-mono text-xs">
                  {k === 'full' ? 'Full' : `±${k}%`}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="clmm-fee-select" className="text-[11px] text-muted-foreground">
              Fee tier
            </Label>
            <Select value={feeRatePct} onValueChange={setFeeRatePct}>
              <SelectTrigger id="clmm-fee-select" className="h-8 w-20 rounded-lg bg-card font-mono text-xs">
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
              className="max-w-full flex-wrap rounded-lg"
            >
              <ToggleGroupItem value="7d_hour" className="h-8 cursor-pointer px-2 text-xs">
                7D 1H
              </ToggleGroupItem>
              <ToggleGroupItem value="30d_day" className="h-8 cursor-pointer px-2 text-xs">
                30D 1D
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>

        {optimalBand ? (
          <Button
            type="button"
            size="sm"
            className="h-8 rounded-lg text-xs font-medium"
            onClick={() => setRangePreset(optimalBand.presetKey)}
          >
            Apply optimal band ({optimalBand.label})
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
          {/* Quiet Verdict Summary + Hairline Stat Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span
              className={cn(
                'font-medium',
                backtest.netVsHodlUsd >= 0 ? 'text-signal-pos' : 'text-signal-neg'
              )}
            >
              {backtest.verdict}
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              Concentration {backtest.concentrationMultiplier}x / Bounds [
              {fmtPrice(backtest.lowerPrice)} to {fmtPrice(backtest.upperPrice)}]
            </span>
          </div>

          <NumberFlowGroup>
            <div className="grid grid-cols-2 gap-y-4 border-y border-border py-4 lg:grid-cols-5 lg:divide-x lg:divide-border">
              <div className="flex flex-col gap-1 lg:pr-5">
                <span className="text-xs text-muted-foreground">Time in range</span>
                <span className="font-mono text-2xl font-medium leading-none tracking-[-0.025em] tabular-nums text-foreground">
                  <NumberFlow
                    value={backtest.timeInRangePct}
                    suffix="%"
                    format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                  />
                </span>
                <span className="text-xs text-muted-foreground">
                  {candles.length} CoinGecko candles
                </span>
              </div>

              <div className="flex flex-col gap-1 lg:px-5">
                <MetricTooltip
                  label="Estimated gross fees"
                  formula="Σ Vol_t × Fee × PoolShare × ConcMult × Overlap_t"
                  detail="Accrues strictly on candles overlapping [Pa, Pb]; concentration multiplier capped at 8x."
                />
                <span className="font-mono text-2xl font-medium leading-none tracking-[-0.025em] tabular-nums text-signal-pos">
                  <NumberFlow
                    value={backtest.totalFeesUsd}
                    prefix="+$"
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  />
                </span>
                <span className="text-xs text-muted-foreground">
                  Share {(backtest.poolShareUsed * 100).toFixed(2)}% of TVL
                </span>
              </div>

              <div className="flex flex-col gap-1 lg:px-5">
                <MetricTooltip
                  label="Impermanent loss"
                  formula="IL = V_LP_exFees(P) - (x0*P + y0)"
                  detail="Exact Uniswap v3 divergence against holding initial entry composition (always <= 0)."
                />
                <span className="font-mono text-2xl font-medium leading-none tracking-[-0.025em] tabular-nums text-signal-neg">
                  <NumberFlow
                    value={Math.abs(backtest.finalIlUsd)}
                    prefix="-$"
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  />
                </span>
                <span className="text-xs text-muted-foreground">
                  {backtest.finalIlPct.toFixed(2)}% vs HODL
                </span>
              </div>

              <div className="flex flex-col gap-1 lg:px-5">
                <span className="text-xs text-muted-foreground">Net LP vs HODL</span>
                <span
                  className={cn(
                    'font-mono text-2xl font-medium leading-none tracking-[-0.025em] tabular-nums',
                    backtest.netVsHodlUsd >= 0 ? 'text-signal-pos' : 'text-signal-neg'
                  )}
                >
                  <NumberFlow
                    value={Math.abs(backtest.netVsHodlUsd)}
                    prefix={backtest.netVsHodlUsd >= 0 ? '+$' : '-$'}
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  />
                </span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {fmtUsd(backtest.finalLpTotalUsd)} vs {fmtUsd(backtest.finalHodlUsd)}
                </span>
              </div>

              <div className="flex flex-col gap-1 lg:pl-5">
                <span className="text-xs text-muted-foreground">Max LP drawdown</span>
                <span className="font-mono text-2xl font-medium leading-none tracking-[-0.025em] tabular-nums text-signal-warn">
                  <NumberFlow
                    value={backtest.maxDrawdownPct}
                    prefix="-"
                    suffix="%"
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  />
                </span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  Net ROI {backtest.netReturnPct.toFixed(2)}%
                </span>
              </div>
            </div>
          </NumberFlowGroup>

          {/* Top Split: Spacious Rounded Cards */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-2.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Spot OHLCV and active CLMM bounds</span>
                <span className="font-mono text-[11px] tabular-nums text-signal-pos">
                  {rangePreset === 'full'
                    ? 'Full range [0, inf)'
                    : `Dashed band [${fmtPrice(backtest.lowerPrice)} to ${fmtPrice(backtest.upperPrice)}]`}
                </span>
              </div>
              <CandlestickChart
                candles={candles}
                loading={loading}
                height={216}
                theme={theme}
                priceLines={rangeLines}
              />
            </div>

            <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-card">
              <div className="flex items-center justify-between border-b border-border px-5 py-2.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Portfolio value: CLMM vs 50/50 HODL</span>
                <div className="flex items-center gap-3 font-mono text-[11px]">
                  <span className="text-signal-pos">LP + fees</span>
                  <span className="text-foreground">HODL</span>
                  <span className="text-signal-warn">Ex-fees</span>
                </div>
              </div>
              <div className="h-[216px] w-full p-3.5">
                <ChartContainer config={equityChartConfig} className="aspect-auto h-full w-full">
                  <LineChart
                    data={equityData}
                    margin={{ top: 8, right: 8, left: -4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke={axisStroke}
                      fontSize={10}
                      minTickGap={28}
                      tickLine={false}
                      axisLine={false}
                      tickMargin={6}
                    />
                    <YAxis
                      stroke={axisStroke}
                      fontSize={10}
                      domain={['auto', 'auto']}
                      tickLine={false}
                      axisLine={false}
                      width={48}
                      tickFormatter={(v) => `$${Math.round(v)}`}
                    />
                    <ChartTooltip
                      content={
                        <ChartTooltipContent
                          className="border-border bg-popover font-mono text-xs"
                        />
                      }
                    />
                    <Line
                      type="monotone"
                      dataKey="lpTotalUsd"
                      name="CLMM + fees ($)"
                      stroke="#4cc38a"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="hodlUsd"
                      name="50/50 HODL ($)"
                      stroke="#ededed"
                      strokeWidth={1.5}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="lpNoFeesUsd"
                      name="LP ex-fees ($)"
                      stroke="#d99b43"
                      strokeDasharray="4 4"
                      strokeWidth={1.25}
                      dot={false}
                    />
                  </LineChart>
                </ChartContainer>
              </div>
            </div>
          </div>

          {/* Bottom Split: 7-Band Optimal-Range Frontier Solver */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-card lg:col-span-5">
              <div className="flex items-center justify-between border-b border-border px-5 py-2.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">7-band net LP vs HODL frontier ($)</span>
                <span className="font-mono text-[11px]">Click bar or row to apply</span>
              </div>
              <div className="h-[212px] w-full px-4 pt-3 pb-2">
                <ChartContainer config={frontierChartConfig} className="aspect-auto h-full w-full">
                  <BarChart
                    data={frontier}
                    margin={{ top: 8, right: 8, left: -6, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke={axisStroke}
                      fontSize={11}
                      interval={0}
                      tickLine={false}
                      axisLine={false}
                      tickMargin={10}
                    />
                    <YAxis
                      stroke={axisStroke}
                      fontSize={10}
                      tickLine={false}
                      axisLine={false}
                      width={48}
                      tickFormatter={(v) => `$${Math.round(v)}`}
                    />
                    <ReferenceLine y={0} stroke={axisStroke} strokeOpacity={0.5} />
                    <ChartTooltip
                      cursor={{ fill: 'rgba(237, 237, 237, 0.04)' }}
                      content={
                        <ChartTooltipContent
                          className="border-border bg-popover font-mono text-xs"
                        />
                      }
                    />
                    <Bar
                      dataKey="netVsHodlUsd"
                      name="Net vs HODL ($)"
                      radius={[4, 4, 0, 0]}
                      className="cursor-pointer"
                      onClick={(entry) => {
                        const payload = entry?.payload as ClmmFrontierPoint | undefined;
                        if (payload?.presetKey) setRangePreset(payload.presetKey);
                      }}
                    >
                      {frontier.map((entry) => (
                        <Cell
                          key={entry.label}
                          fill={entry.netVsHodlUsd >= 0 ? '#4cc38a' : '#e5484d'}
                          fillOpacity={entry.presetKey === rangePreset ? 1 : 0.45}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ChartContainer>
              </div>
            </div>

            <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-card lg:col-span-7">
              <div className="flex items-center justify-between border-b border-border px-5 py-3 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Optimal-range sweep table</span>
                {optimalBand ? (
                  <span className="font-mono text-xs text-foreground">
                    Best: {optimalBand.label} ({optimalBand.netVsHodlUsd >= 0 ? '+' : ''}
                    {fmtUsd(optimalBand.netVsHodlUsd)})
                  </span>
                ) : null}
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border-b border-border hover:bg-transparent">
                      <TableHead className="h-9 px-5 text-xs font-normal text-muted-foreground">Band</TableHead>
                      <TableHead className="h-9 px-3 text-right text-xs font-normal text-muted-foreground">In range</TableHead>
                      <TableHead className="h-9 px-3 text-right text-xs font-normal text-muted-foreground">Est. fees</TableHead>
                      <TableHead className="h-9 px-3 text-right text-xs font-normal text-muted-foreground">IL ($)</TableHead>
                      <TableHead className="h-9 px-3 text-right text-xs font-normal text-muted-foreground">Net vs HODL</TableHead>
                      <TableHead className="h-9 px-5 text-right text-xs font-normal text-muted-foreground">Status</TableHead>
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
                            'cursor-pointer border-b border-border/60 transition-colors last:border-0',
                            active ? 'bg-white/[0.045]' : 'hover:bg-white/[0.02]'
                          )}
                        >
                          <TableCell className="px-5 py-2.5 font-mono text-xs font-medium text-foreground">
                            {row.label}
                          </TableCell>
                          <TableCell className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-muted-foreground">
                            {row.timeInRangePct.toFixed(1)}%
                          </TableCell>
                          <TableCell className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-signal-pos">
                            +{fmtUsd(row.totalFeesUsd)}
                          </TableCell>
                          <TableCell className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-signal-neg">
                            {fmtUsd(row.finalIlUsd)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              'px-3 py-2.5 text-right font-mono text-xs font-medium tabular-nums',
                              row.netVsHodlUsd >= 0 ? 'text-signal-pos' : 'text-signal-neg'
                            )}
                          >
                            {row.netVsHodlUsd >= 0 ? '+' : ''}
                            {fmtUsd(row.netVsHodlUsd)}
                          </TableCell>
                          <TableCell className="px-5 py-2.5 text-right text-xs">
                            {row.isOptimal ? (
                              <span className="font-medium text-signal-pos">Optimal</span>
                            ) : active ? (
                              <span className="text-foreground">Selected</span>
                            ) : (
                              <span className="text-muted-foreground">--</span>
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
    </section>
  );
}
