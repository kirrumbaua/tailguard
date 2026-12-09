'use client';

import { useEffect, useMemo, useState } from 'react';
import NumberFlow, { NumberFlowGroup } from '@number-flow/react';
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type ColumnDef,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react';
import CandlestickChart from '@/components/CandlestickChart';
import { MetricTooltip } from '@/components/MetricTooltip';
import { PairAvatar } from '@/components/TokenAvatar';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import { fmtBps, fmtPct, fmtPrice, fmtUsd, gradeMeta } from '@/lib/format';
import { computeConstantProductImpact } from '@/lib/quant/risk';
import { OhlcvCandle } from '@/lib/quant/types';
import { cn } from '@/lib/utils';

export type PoolFeedMode = 'trending' | 'top' | 'new' | 'xstocks' | 'basis';
type RiskFilter = 'all' | 'extreme' | 'elevated' | 'healthy';

interface ScannerTabProps {
  pools: ScoredPool[];
  loading: boolean;
  error: string | null;
  mode: PoolFeedMode;
  searchQuery: string;
  selectedPoolAddress: string;
  theme: 'light' | 'dark';
  onChangeMode: (mode: PoolFeedMode) => void;
  onSearchSubmit: (q: string) => void;
  onRefresh: () => void;
  onSelectPool: (pool: ScoredPool) => void;
  onGoToSizer: (pool: ScoredPool) => void;
  onGoToClmm: (pool: ScoredPool) => void;
}

const MODE_OPTIONS: Array<{ value: PoolFeedMode; label: string }> = [
  { value: 'trending', label: 'Trending' },
  { value: 'top', label: 'Top 24h volume' },
  { value: 'new', label: 'New launches' },
  { value: 'xstocks', label: 'xStocks' },
  { value: 'basis', label: 'Perp basis' },
];

const RISK_OPTIONS: Array<{ value: RiskFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'extreme', label: 'Below 45' },
  { value: 'elevated', label: '45 to 64' },
  { value: 'healthy', label: '65+' },
];

export default function ScannerTab({
  pools,
  loading,
  error,
  mode,
  searchQuery,
  selectedPoolAddress,
  theme,
  onChangeMode,
  onSearchSubmit,
  onRefresh,
  onSelectPool,
  onGoToSizer,
  onGoToClmm,
}: ScannerTabProps) {
  const [draftQuery, setDraftQuery] = useState(searchQuery);
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');
  const [sorting, setSorting] = useState<SortingState>([
    { id: 'volumeH24Usd', desc: true },
  ]);

  const [candlesByPool, setCandlesByPool] = useState<Record<string, OhlcvCandle[]>>({});
  const [loadedCandleAddr, setLoadedCandleAddr] = useState('');

  const filteredPools = useMemo(() => {
    return pools.filter((p) => {
      if (riskFilter === 'extreme') return p.risk.score < 45;
      if (riskFilter === 'elevated') return p.risk.score >= 45 && p.risk.score < 65;
      if (riskFilter === 'healthy') return p.risk.score >= 65;
      return true;
    });
  }, [pools, riskFilter]);

  const selectedPool = useMemo(
    () =>
      pools.find((p) => p.address === selectedPoolAddress) ||
      filteredPools[0] ||
      pools[0] ||
      null,
    [pools, filteredPools, selectedPoolAddress]
  );

  useEffect(() => {
    if (!selectedPool) return;
    const addr = selectedPool.address;
    if (candlesByPool[addr]) return;

    let cancelled = false;
    fetch(`/api/pools/${encodeURIComponent(addr)}/ohlcv?timeframe=hour&limit=96`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        const list = (json.candles || []) as OhlcvCandle[];
        setCandlesByPool((prev) => ({ ...prev, [addr]: list }));
      })
      .catch(() => {
        if (!cancelled) {
          setCandlesByPool((prev) => ({ ...prev, [addr]: [] }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadedCandleAddr(addr);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedPool, candlesByPool]);

  const selectedCandles = selectedPool ? candlesByPool[selectedPool.address] || [] : [];
  const candlesLoading = Boolean(
    selectedPool &&
      !candlesByPool[selectedPool.address] &&
      loadedCandleAddr !== selectedPool.address
  );

  const summary = useMemo(() => {
    if (pools.length === 0) {
      return {
        avgScore: 0,
        shallowCount: 0,
        medianImpact5k: 0,
        totalVol24: 0,
        widestBasisBps: 0,
        topCarryAprPct: 0,
        topCarryVenue: '',
      };
    }
    const avgScore = Math.round(
      pools.reduce((acc, p) => acc + p.risk.score, 0) / pools.length
    );
    const shallowCount = pools.filter((p) => p.reserveUsd < 50_000).length;
    const impacts = [...pools.map((p) => p.risk.impact5kPct)].sort((a, b) => a - b);
    const medianImpact5k = impacts[Math.floor(impacts.length / 2)] || 0;
    const totalVol24 = pools.reduce((acc, p) => acc + p.volumeH24Usd, 0);
    let widestBasisBps = 0;
    let topCarryAprPct = 0;
    let topCarryVenue = '';
    for (const p of pools) {
      if (p.perpBasis) {
        if (Math.abs(p.perpBasis.rawBasisBps) > Math.abs(widestBasisBps)) {
          widestBasisBps = p.perpBasis.rawBasisBps;
        }
        if (Math.abs(p.perpBasis.fundingAprPct) > Math.abs(topCarryAprPct)) {
          topCarryAprPct = p.perpBasis.fundingAprPct;
          topCarryVenue = p.perpBasis.bestVenue;
        }
      }
    }
    return {
      avgScore,
      shallowCount,
      medianImpact5k,
      totalVol24,
      widestBasisBps,
      topCarryAprPct,
      topCarryVenue,
    };
  }, [pools]);

  const columns = useMemo<ColumnDef<ScoredPool>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Pool',
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex min-w-0 items-center gap-3">
              <PairAvatar
                baseSymbol={p.baseSymbol}
                quoteSymbol={p.quoteSymbol}
                baseImageUrl={p.baseImageUrl}
                quoteImageUrl={p.quoteImageUrl}
              />
              <div className="min-w-0">
                <div
                  translate="no"
                  className="truncate text-[13px] font-medium text-foreground"
                >
                  {p.name}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="truncate">{p.dex}</span>
                  <span aria-hidden="true" className="text-border">
                    /
                  </span>
                  <span translate="no" className="font-mono text-[11px]">
                    {p.address.slice(0, 4)}..{p.address.slice(-4)}
                  </span>
                </div>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'priceUsd',
        header: 'Price',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="text-right font-mono tabular-nums">
              <div className="text-xs text-foreground">{fmtPrice(p.priceUsd)}</div>
              <div
                className={cn(
                  'mt-0.5 text-[11px]',
                  p.priceChangeH24Pct >= 0 ? 'text-signal-pos' : 'text-signal-neg'
                )}
              >
                {fmtPct(p.priceChangeH24Pct, true)}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'reserveUsd',
        header: 'Liquidity',
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs tabular-nums text-foreground">
            {fmtUsd(row.original.reserveUsd, true)}
          </div>
        ),
      },
      {
        id: 'volOrBasis',
        accessorFn: (row) =>
          mode === 'basis' ? Math.abs(row.perpBasis?.rawBasisBps ?? 0) : row.volumeH24Usd,
        header: mode === 'basis' ? 'Perp basis' : '24h vol',
        cell: ({ row }) => {
          const p = row.original;
          if (mode === 'basis' && p.perpBasis) {
            const b = p.perpBasis;
            return (
              <div className="text-right font-mono tabular-nums">
                <div
                  className={cn(
                    'text-xs font-medium',
                    Math.abs(b.rawBasisBps) >= 40
                      ? 'text-signal-warn'
                      : b.rawBasisBps >= 0
                      ? 'text-signal-pos'
                      : 'text-signal-neg'
                  )}
                >
                  {fmtBps(b.rawBasisBps, true)}
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  {b.fundingAprPct >= 0 ? '+' : ''}
                  {b.fundingAprPct.toFixed(1)}% {b.bestVenue}
                </div>
              </div>
            );
          }
          return (
            <div className="text-right font-mono tabular-nums">
              <div className="text-xs text-foreground">{fmtUsd(p.volumeH24Usd, true)}</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                {p.risk.volToTvlRatio.toFixed(1)}x TVL
              </div>
            </div>
          );
        },
      },
      {
        id: 'impact5kPct',
        accessorFn: (row) => row.risk.impact5kPct,
        header: '$5K impact',
        cell: ({ row }) => {
          const imp = row.original.risk.impact5kPct;
          const bps = imp * 100;
          return (
            <div
              className={cn(
                'text-right font-mono text-xs tabular-nums',
                imp <= 1
                  ? 'text-signal-pos'
                  : imp <= 5
                  ? 'text-signal-warn'
                  : 'text-signal-neg'
              )}
            >
              {fmtBps(bps, false, bps < 100 ? 1 : 0)}
            </div>
          );
        },
      },
      {
        id: 'score',
        accessorFn: (row) => row.risk.score,
        header: 'Score',
        cell: ({ row }) => {
          const r = row.original.risk;
          const gm = gradeMeta(r.grade);
          return (
            <div className="text-right font-mono text-xs font-medium tabular-nums">
              <span className={gm.textClass}>{r.score}</span>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div
              className="flex items-center justify-end gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 rounded-lg px-2.5 text-xs font-medium text-foreground hover:bg-secondary"
                onClick={() => onGoToSizer(p)}
              >
                Execute
              </Button>
            </div>
          );
        },
      },
    ],
    [onGoToSizer, mode]
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: filteredPools,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <section aria-label="Solana liquidity risk scanner" className="flex flex-col gap-6">
      {/* Open-Canvas Header + Instant Contract Audit Input */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[24px] font-medium leading-tight tracking-[-0.025em] text-foreground sm:text-[28px]">
            Solana liquidity risk
          </h1>
          <p className="text-sm text-muted-foreground">
            Scan live CoinGecko DEX pools or paste any Solana token contract address to audit depth and slippage before sizing an order.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(draftQuery);
          }}
          className="flex w-full items-center gap-2 lg:w-[440px]"
        >
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              strokeWidth={1.75}
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label="Paste any Solana token contract address, pool, or ticker"
              name="pool-search"
              autoComplete="off"
              spellCheck={false}
              value={draftQuery}
              onChange={(e) => setDraftQuery(e.target.value)}
              placeholder="Paste Solana CA, pool, or ticker"
              className="h-9 rounded-lg border-border bg-card pl-9 font-mono text-xs placeholder:font-sans"
            />
          </div>
          <Button
            type="submit"
            size="sm"
            className="h-9 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            Audit CA
          </Button>
          {searchQuery ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                setDraftQuery('');
                onSearchSubmit('');
              }}
            >
              Clear
            </Button>
          ) : null}
        </form>
      </div>

      {/* Hairline-Divided Supporting Figures (Open Canvas, Zero Boxed KPI Grid) */}
      <NumberFlowGroup>
        <div className="grid grid-cols-2 gap-y-4 border-y border-border py-4 sm:grid-cols-4 sm:divide-x sm:divide-border">
          <div className="flex flex-col gap-1 sm:pr-6">
            <span className="text-xs text-muted-foreground">
              {mode === 'xstocks'
                ? 'Tokenized stocks'
                : mode === 'basis'
                ? 'Perp-matched pools'
                : 'Audited pools'}
            </span>
            <div className="flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-medium tracking-[-0.025em] text-foreground">
                <NumberFlow value={pools.length} />
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {fmtUsd(summary.totalVol24, true)} vol
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1 sm:px-6">
            <MetricTooltip
              label="Mean Bipr score"
              formula="Score = Depth(25) + Slip(25) + Flow(20) + Age/FDV(15) + Vol(15)"
              detail="Higher score reflects deeper pool reserves and balanced flow; lower flags thin exit traps."
            />
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-2xl font-medium tracking-[-0.025em] text-foreground">
                <NumberFlow value={summary.avgScore} />
              </span>
              <span className="text-xs text-muted-foreground">/ 100</span>
            </div>
          </div>

          {mode === 'basis' ? (
            <>
              <div className="flex flex-col gap-1 sm:px-6">
                <MetricTooltip
                  label="Widest basis spread"
                  formula="Basis = ((Perp Mark - DEX Spot) / DEX Spot) x 10,000 bps"
                  detail="Peak price divergence between Hyperliquid/Binance/Bybit perpetuals and Solana DEX spot."
                />
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-medium tracking-[-0.025em] text-signal-warn">
                    {fmtBps(summary.widestBasisBps, true)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1 sm:pl-6">
                <MetricTooltip
                  label="Peak funding carry"
                  formula="Carry APR = Funding Rate x Periods/Day x 365"
                  detail="Annualized perpetual funding rate on the highest-carry Solana market. Positive = longs pay shorts (short-perp carry); negative = shorts pay longs."
                />
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span
                    className={cn(
                      'text-2xl font-medium tracking-[-0.025em]',
                      summary.topCarryAprPct >= 0 ? 'text-signal-pos' : 'text-signal-neg'
                    )}
                  >
                    {summary.topCarryAprPct >= 0 ? '+' : ''}
                    {summary.topCarryAprPct.toFixed(1)}%
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {summary.topCarryAprPct < 0 ? 'Shorts pay' : 'Longs pay'}
                    {summary.topCarryVenue ? ` · ${summary.topCarryVenue}` : ''}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1 sm:px-6">
                <span className="text-xs text-muted-foreground">Thin pools below $50K</span>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span
                    className={cn(
                      'text-2xl font-medium tracking-[-0.025em]',
                      summary.shallowCount > 0 ? 'text-signal-neg' : 'text-foreground'
                    )}
                  >
                    <NumberFlow value={summary.shallowCount} />
                  </span>
                  <span className="text-xs text-muted-foreground">require split clips</span>
                </div>
              </div>

              <div className="flex flex-col gap-1 sm:pl-6">
                <MetricTooltip
                  label="Median $5K slippage bound"
                  formula="Impact = S / (TVL/2 + S) in bps"
                  detail="Single-pool worst-case slippage when concentrated liquidity ticks thin out."
                />
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-medium tracking-[-0.025em] text-signal-warn">
                    {fmtBps(summary.medianImpact5k * 100, false, 0)}
                  </span>
                  <span className="text-xs text-muted-foreground">single-pool worst case</span>
                </div>
              </div>
            </>
          )}
        </div>
      </NumberFlowGroup>

      {/* Quiet Official shadcn ToggleGroup Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            value={searchQuery ? '' : mode}
            onValueChange={(val) => {
              if (
                val === 'trending' ||
                val === 'top' ||
                val === 'new' ||
                val === 'xstocks' ||
                val === 'basis'
              ) {
                onChangeMode(val);
              }
            }}
            spacing={0}
            className="max-w-full flex-nowrap overflow-x-auto rounded-lg border border-border bg-card p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            aria-label="Solana pool feed mode"
          >
            {MODE_OPTIONS.map((opt) => (
              <ToggleGroupItem
                key={opt.value}
                value={opt.value}
                size="sm"
                className="h-7 shrink-0 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-normal text-muted-foreground data-[state=on]:bg-secondary data-[state=on]:font-medium data-[state=on]:text-foreground"
              >
                {opt.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <ToggleGroup
            type="single"
            value={riskFilter}
            onValueChange={(val) => {
              if (val === 'all' || val === 'extreme' || val === 'elevated' || val === 'healthy') {
                setRiskFilter(val);
              }
            }}
            spacing={0}
            className="max-w-full flex-wrap rounded-lg border border-border bg-card p-1"
            aria-label="Filter pools by Bipr score"
          >
            {RISK_OPTIONS.map((opt) => (
              <ToggleGroupItem
                key={opt.value}
                value={opt.value}
                size="sm"
                className="h-7 cursor-pointer rounded-md px-2.5 text-xs font-normal text-muted-foreground data-[state=on]:bg-secondary data-[state=on]:font-medium data-[state=on]:text-foreground"
              >
                {opt.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={loading}
          onClick={onRefresh}
          className="h-8 gap-1.5 rounded-lg text-xs text-muted-foreground hover:text-foreground"
        >
          <RefreshCw
            aria-hidden="true"
            strokeWidth={1.75}
            className={cn('size-3.5', loading && 'animate-spin')}
          />
          <span>Refresh feed</span>
        </Button>
      </div>

      {error ? (
        <Alert variant="destructive" className="rounded-xl">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {/* Spacious Split Workbench */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_440px]">
        {/* Left Pool Table */}
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((hg) => (
                  <TableRow key={hg.id} className="border-b border-border hover:bg-transparent">
                    {hg.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      const sorted = header.column.getIsSorted();
                      const isRight = header.id !== 'name';
                      return (
                        <TableHead
                          key={header.id}
                          className={cn(
                            'h-10 px-2.5 text-xs font-normal text-muted-foreground first:pl-4 last:pr-4',
                            isRight && 'text-right'
                          )}
                        >
                          {canSort ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className={cn(
                                'inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-foreground focus-visible:outline-none',
                                isRight && 'justify-end'
                              )}
                            >
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext()
                              )}
                              {sorted === 'asc' ? (
                                <ArrowUp className="size-3" strokeWidth={1.75} aria-hidden="true" />
                              ) : sorted === 'desc' ? (
                                <ArrowDown className="size-3" strokeWidth={1.75} aria-hidden="true" />
                              ) : (
                                <ArrowUpDown className="size-3 opacity-40" strokeWidth={1.75} aria-hidden="true" />
                              )}
                            </button>
                          ) : (
                            flexRender(header.column.columnDef.header, header.getContext())
                          )}
                        </TableHead>
                      );
                    })}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {loading && pools.length === 0 ? (
                  Array.from({ length: 8 }).map((_, idx) => (
                    <TableRow key={`skel-${idx}`}>
                      <TableCell colSpan={7} className="px-4 py-3">
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : table.getRowModel().rows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="py-12 text-center text-xs text-muted-foreground"
                    >
                      No Solana pools match this filter. Try switching to All or clearing search.
                    </TableCell>
                  </TableRow>
                ) : (
                  table.getRowModel().rows.map((row) => {
                    const isSelected = selectedPool?.address === row.original.address;
                    return (
                      <TableRow
                        key={row.id}
                        onClick={() => onSelectPool(row.original)}
                        className={cn(
                          'cursor-pointer border-b border-border/60 transition-colors last:border-0',
                          isSelected ? 'bg-white/[0.045]' : 'hover:bg-white/[0.02]'
                        )}
                      >
                        {row.getVisibleCells().map((cell) => (
                          <TableCell key={cell.id} className="px-2.5 py-3 first:pl-4 last:pr-4">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>

        {/* Right Live Pool Dossier */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-card">
          {selectedPool ? (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-border p-5">
                <div className="flex min-w-0 items-center gap-3">
                  <PairAvatar
                    baseSymbol={selectedPool.baseSymbol}
                    quoteSymbol={selectedPool.quoteSymbol}
                    baseImageUrl={selectedPool.baseImageUrl}
                    quoteImageUrl={selectedPool.quoteImageUrl}
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        translate="no"
                        className="truncate text-base font-medium leading-none tracking-[-0.015em] text-foreground"
                      >
                        {selectedPool.name}
                      </h2>
                      <span
                        className={cn(
                          'font-mono text-xs font-medium tabular-nums',
                          gradeMeta(selectedPool.risk.grade).textClass
                        )}
                      >
                        {selectedPool.risk.score}/100
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-muted-foreground">
                      <span className="text-foreground">{fmtPrice(selectedPool.priceUsd)}</span>
                      <span
                        className={
                          selectedPool.priceChangeH24Pct >= 0
                            ? 'text-signal-pos'
                            : 'text-signal-neg'
                        }
                      >
                        {fmtPct(selectedPool.priceChangeH24Pct, true)}
                      </span>
                      <span aria-hidden="true" className="text-border">
                        /
                      </span>
                      <span className="font-sans">{selectedPool.dex}</span>
                      <span aria-hidden="true" className="text-border">
                        /
                      </span>
                      <span>
                        {selectedPool.risk.ageHours >= 48
                          ? `${(selectedPool.risk.ageHours / 24).toFixed(0)}d old`
                          : `${selectedPool.risk.ageHours.toFixed(0)}h old`}
                      </span>
                    </div>
                  </div>
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  asChild
                  className="size-8 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                >
                  <a
                    href={`https://www.geckoterminal.com/solana/pools/${selectedPool.address}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Inspect ${selectedPool.name} on GeckoTerminal`}
                  >
                    <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </a>
                </Button>
              </div>

              {/* 96H Candlestick Moment */}
              <div className="border-b border-border">
                <div className="flex items-center justify-between px-5 py-2.5 text-xs text-muted-foreground">
                  <span>96-hour price and volume</span>
                  <span className="font-mono text-[11px]">CoinGecko 1h OHLCV</span>
                </div>
                <CandlestickChart
                  candles={selectedCandles}
                  loading={candlesLoading}
                  height={220}
                  theme={theme}
                />
              </div>

              <div className="flex flex-col gap-5 p-5">
                {/* Score Decomposition */}
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-medium text-foreground">Bipr breakdown</h3>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {selectedPool.buysH24.toLocaleString()} buys /{' '}
                      {selectedPool.sellsH24.toLocaleString()} sells
                    </span>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {[
                      {
                        label: 'Reserve depth',
                        val: selectedPool.risk.subScores.reserveDepth,
                        max: 25,
                      },
                      {
                        label: '$5K slippage resilience',
                        val: selectedPool.risk.subScores.slippageImpact,
                        max: 25,
                      },
                      {
                        label: 'Orderflow balance',
                        val: selectedPool.risk.subScores.orderflowBalance,
                        max: 20,
                      },
                      {
                        label: 'Pool maturity and FDV',
                        val: selectedPool.risk.subScores.maturityAndFdv,
                        max: 15,
                      },
                      {
                        label: 'Volatility stability',
                        val: selectedPool.risk.subScores.volatilityStability,
                        max: 15,
                      },
                    ].map((row) => {
                      const pct = Math.min(100, (row.val / row.max) * 100);
                      const barClass =
                        pct >= 70
                          ? 'bg-signal-pos'
                          : pct >= 45
                          ? 'bg-signal-warn'
                          : 'bg-signal-neg';
                      return (
                        <div key={row.label} className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">{row.label}</span>
                            <span className="font-mono tabular-nums text-foreground">
                              {row.val.toFixed(1)} / {row.max}
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-secondary">
                            <div
                              className={cn('h-full rounded-full', barClass)}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Quiet Risk Flags List (Zero Stacked Neon Boxes) */}
                <div className="flex flex-col gap-2 border-t border-border pt-4">
                  <h3 className="text-xs font-medium text-foreground">Diagnostics</h3>
                  {selectedPool.risk.flags.length > 0 ? (
                    <ul className="flex flex-col gap-1.5">
                      {selectedPool.risk.flags.map((flag) => (
                        <li
                          key={flag}
                          className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-1.5 size-1.5 shrink-0 rounded-full bg-signal-warn"
                          />
                          <span>{flag}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-signal-pos">
                      No structural liquidity or flow anomalies flagged at current depth.
                    </p>
                  )}
                </div>

                {/* Cross-Venue Perp Basis (CoinGecko Derivatives vs DEX Spot) */}
                {selectedPool.perpBasis ? (
                  <div className="flex flex-col gap-2.5 border-t border-border pt-4">
                    <div className="flex items-center justify-between text-xs">
                      <h3 className="font-medium text-foreground">Perp basis and carry</h3>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {selectedPool.perpBasis.bestVenue} ({fmtUsd(selectedPool.perpBasis.openInterestUsd, true)} OI)
                      </span>
                    </div>
                    <div className="grid grid-cols-3 divide-x divide-border border-y border-border py-2 font-mono text-xs tabular-nums">
                      <div className="flex flex-col gap-0.5 pr-3">
                        <span className="font-sans text-[11px] text-muted-foreground">Raw basis</span>
                        <span
                          className={cn(
                            'font-medium',
                            Math.abs(selectedPool.perpBasis.rawBasisBps) >= 40
                              ? 'text-signal-warn'
                              : 'text-foreground'
                          )}
                        >
                          {fmtBps(selectedPool.perpBasis.rawBasisBps, true)}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5 px-3">
                        <span className="font-sans text-[11px] text-muted-foreground">Net $5K edge</span>
                        <span
                          className={cn(
                            'font-medium',
                            selectedPool.perpBasis.netExecutableEdgeBps > 0
                              ? 'text-signal-pos'
                              : 'text-muted-foreground'
                          )}
                        >
                          {fmtBps(selectedPool.perpBasis.netExecutableEdgeBps, true)}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5 pl-3">
                        <span className="font-sans text-[11px] text-muted-foreground">Funding APR</span>
                        <span
                          className={cn(
                            'font-medium',
                            selectedPool.perpBasis.fundingAprPct >= 0
                              ? 'text-signal-pos'
                              : 'text-signal-neg'
                          )}
                        >
                          {selectedPool.perpBasis.fundingAprPct >= 0 ? '+' : ''}
                          {selectedPool.perpBasis.fundingAprPct.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* Single-Pool Tail Stress Preview */}
                <div className="flex flex-col gap-2 border-t border-border pt-4">
                  <MetricTooltip
                    label="Single-pool worst-case slippage"
                    formula="Impact = S / (TVL/2 + S) in bps"
                    detail="Conservative single-pool bound. Open Execution desk for live 4-clip Jupiter aggregated routing."
                  />
                  <div className="grid grid-cols-4 divide-x divide-border border-y border-border">
                    {[1_000, 5_000, 25_000, 100_000].map((size) => {
                      const imp =
                        computeConstantProductImpact(size, selectedPool.reserveUsd) * 100;
                      const bps = imp * 100;
                      return (
                        <div key={size} className="flex flex-col items-center py-2">
                          <span className="font-mono text-[11px] text-muted-foreground">
                            ${size / 1000}K
                          </span>
                          <span
                            className={cn(
                              'mt-0.5 font-mono text-xs font-medium tabular-nums',
                              imp <= 1
                                ? 'text-signal-pos'
                                : imp <= 5
                                ? 'text-signal-warn'
                                : 'text-signal-neg'
                            )}
                          >
                            {fmtBps(bps, false, bps < 100 ? 1 : 0)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => onGoToSizer(selectedPool)}
                    className="h-9 rounded-lg bg-primary text-xs font-medium text-primary-foreground hover:bg-primary/90"
                  >
                    Open execution desk
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onGoToClmm(selectedPool)}
                    className="h-9 rounded-lg border-border bg-transparent text-xs font-medium text-foreground hover:bg-secondary"
                  >
                    Solve CLMM range
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex h-64 items-center justify-center p-6 text-xs text-muted-foreground">
              Select a pool row to inspect candlesticks, score breakdown, and impact bounds.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
