'use client';

import { useEffect, useMemo, useState } from 'react';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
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
import { fmtPct, fmtPrice, fmtUsd, gradeMeta } from '@/lib/format';
import { computeConstantProductImpact } from '@/lib/quant/risk';
import { OhlcvCandle } from '@/lib/quant/types';
import { cn } from '@/lib/utils';

export type PoolFeedMode = 'trending' | 'top' | 'new' | 'xstocks';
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
      return { avgScore: 0, shallowCount: 0, medianImpact5k: 0, totalVol24: 0 };
    }
    const avgScore = Math.round(
      pools.reduce((acc, p) => acc + p.risk.score, 0) / pools.length
    );
    const shallowCount = pools.filter((p) => p.reserveUsd < 50_000).length;
    const impacts = [...pools.map((p) => p.risk.impact5kPct)].sort((a, b) => a - b);
    const medianImpact5k = impacts[Math.floor(impacts.length / 2)] || 0;
    const totalVol24 = pools.reduce((acc, p) => acc + p.volumeH24Usd, 0);
    return { avgScore, shallowCount, medianImpact5k, totalVol24 };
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
            <div className="flex min-w-0 items-center gap-2.5">
              <PairAvatar
                baseSymbol={p.baseSymbol}
                quoteSymbol={p.quoteSymbol}
                baseImageUrl={p.baseImageUrl}
                quoteImageUrl={p.quoteImageUrl}
              />
              <div className="min-w-0">
                <div
                  translate="no"
                  className="truncate text-xs font-semibold text-foreground"
                >
                  {p.name}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="truncate">{p.dex}</span>
                  <span aria-hidden="true" className="text-border">
                    |
                  </span>
                  <span translate="no" className="font-mono text-[10px]">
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
        header: 'Price / 24h',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="text-right font-mono tabular-nums">
              <div className="text-xs font-medium text-foreground">
                {fmtPrice(p.priceUsd)}
              </div>
              <div
                className={cn(
                  'text-[11px]',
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
        header: 'Reserve TVL',
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs tabular-nums text-foreground">
            {fmtUsd(row.original.reserveUsd, true)}
          </div>
        ),
      },
      {
        accessorKey: 'volumeH24Usd',
        header: '24h Vol',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="text-right font-mono tabular-nums">
              <div className="text-xs text-foreground">{fmtUsd(p.volumeH24Usd, true)}</div>
              <div className="text-[11px] text-muted-foreground">
                {p.risk.volToTvlRatio.toFixed(1)}× TVL
              </div>
            </div>
          );
        },
      },
      {
        id: 'impact5kPct',
        accessorFn: (row) => row.risk.impact5kPct,
        header: '$5K Stress',
        cell: ({ row }) => {
          const imp = row.original.risk.impact5kPct;
          return (
            <div
              className={cn(
                'text-right font-mono text-xs font-medium tabular-nums',
                imp <= 1
                  ? 'text-signal-pos'
                  : imp <= 5
                  ? 'text-signal-warn'
                  : 'text-signal-neg'
              )}
            >
              {imp.toFixed(2)}%
            </div>
          );
        },
      },
      {
        id: 'score',
        accessorFn: (row) => row.risk.score,
        header: 'TailRisk',
        cell: ({ row }) => {
          const r = row.original.risk;
          const gm = gradeMeta(r.grade);
          return (
            <div className="flex justify-end">
              <Badge
                variant="outline"
                className={cn(
                  'rounded-sm px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
                  gm.badgeClass
                )}
              >
                <span>{r.score}</span>
              </Badge>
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
                variant="secondary"
                size="sm"
                className="h-6 px-2 text-[11px]"
                onClick={() => onGoToSizer(p)}
              >
                Execute
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => onGoToClmm(p)}
              >
                LP
              </Button>
            </div>
          );
        },
      },
    ],
    [onGoToSizer, onGoToClmm]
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
    <div className="flex flex-col border border-border bg-card">
      {/* Hairline Telemetry Ribbon */}
      <div className="grid grid-cols-2 divide-x divide-y divide-border border-b border-border md:grid-cols-4 md:divide-y-0">
        <div className="flex flex-col gap-0.5 px-4 py-3">
          <span className="text-xs text-muted-foreground">
            {mode === 'xstocks' ? 'Tokenized Equities (xStocks)' : 'Scanned Solana Pools'}
          </span>
          <div className="flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-2xl font-bold leading-none tracking-tight text-foreground">
              {pools.length}
            </span>
            <span className="text-xs text-muted-foreground">
              {fmtUsd(summary.totalVol24, true)} 24h vol
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-0.5 px-4 py-3">
          <MetricTooltip
            label="Mean TailRisk Score"
            formula="Score = Depth(25) + Slip(25) + Flow(20) + Age/FDV(15) + Vol(15)"
            detail="Higher score reflects deeper pool reserves and balanced flow; lower flags long-tail exit traps."
          />
          <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-2xl font-bold leading-none tracking-tight text-foreground">
              {summary.avgScore}
            </span>
            <span className="text-xs text-muted-foreground">/ 100</span>
          </div>
        </div>
        <div className="flex flex-col gap-0.5 px-4 py-3">
          <span className="text-xs text-muted-foreground">Shallow Pools (&lt;$50K TVL)</span>
          <div className="flex items-baseline gap-2 font-mono tabular-nums">
            <span
              className={cn(
                'text-2xl font-bold leading-none tracking-tight',
                summary.shallowCount > 0 ? 'text-signal-neg' : 'text-foreground'
              )}
            >
              {summary.shallowCount}
            </span>
            <span className="text-xs text-muted-foreground">strict size caps</span>
          </div>
        </div>
        <div className="flex flex-col gap-0.5 px-4 py-3">
          <MetricTooltip
            label="Median $5K Tail Stress"
            formula="Impact = S / (TVL/2 + S)"
            detail="Worst-case single-pool constant-product impact bound when concentrated ticks thin out."
          />
          <div className="flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-2xl font-bold leading-none tracking-tight text-signal-warn">
              {summary.medianImpact5k.toFixed(2)}%
            </span>
            <span className="text-xs text-muted-foreground">single-pool bound</span>
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToggleGroup
            type="single"
            value={searchQuery ? '' : mode}
            onValueChange={(v) => {
              if (v === 'trending' || v === 'top' || v === 'new' || v === 'xstocks') {
                onChangeMode(v);
              }
            }}
            size="sm"
            variant="outline"
          >
            <ToggleGroupItem value="trending" className="h-7 px-2.5 text-xs">
              Trending
            </ToggleGroupItem>
            <ToggleGroupItem value="top" className="h-7 px-2.5 text-xs">
              Top 24h Vol
            </ToggleGroupItem>
            <ToggleGroupItem value="new" className="h-7 px-2.5 text-xs">
              New Launches
            </ToggleGroupItem>
            <ToggleGroupItem value="xstocks" className="h-7 px-2.5 text-xs">
              xStocks
            </ToggleGroupItem>
          </ToggleGroup>

          <Separator orientation="vertical" className="hidden h-4 sm:block" />

          <ToggleGroup
            type="single"
            value={riskFilter}
            onValueChange={(v) => {
              if (v === 'all' || v === 'extreme' || v === 'elevated' || v === 'healthy') {
                setRiskFilter(v);
              }
            }}
            size="sm"
            variant="outline"
          >
            <ToggleGroupItem value="all" className="h-7 px-2 text-xs">
              All
            </ToggleGroupItem>
            <ToggleGroupItem value="extreme" className="h-7 px-2 text-xs">
              Tail &lt;45
            </ToggleGroupItem>
            <ToggleGroupItem value="elevated" className="h-7 px-2 text-xs">
              45–64
            </ToggleGroupItem>
            <ToggleGroupItem value="healthy" className="h-7 px-2 text-xs">
              65+
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(draftQuery);
          }}
          className="flex flex-1 items-center gap-1.5 sm:max-w-md"
        >
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label="Paste any Solana token CA, pool address, or ticker"
              name="pool-search"
              autoComplete="off"
              spellCheck={false}
              value={draftQuery}
              onChange={(e) => setDraftQuery(e.target.value)}
              placeholder="Paste any Solana CA, pool, or ticker..."
              className="h-7 bg-background pl-8 font-mono text-xs"
            />
          </div>
          <Button type="submit" variant="secondary" size="sm" className="h-7 px-3 text-xs font-medium">
            Audit CA
          </Button>
          {searchQuery ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => {
                setDraftQuery('');
                onSearchSubmit('');
              }}
            >
              Clear
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Refresh Solana pool feed"
            disabled={loading}
            onClick={onRefresh}
            className="size-7 p-0"
          >
            <RefreshCw
              aria-hidden="true"
              className={cn('size-3.5', loading && 'animate-spin')}
            />
          </Button>
        </form>
      </div>

      {error ? (
        <div className="border-b border-border p-3">
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      {/* Split-Pane Workbench */}
      <div className="grid grid-cols-1 divide-y divide-border xl:grid-cols-12 xl:divide-x xl:divide-y-0">
        <div className="overflow-x-auto xl:col-span-7">
          <Table>
            <TableHeader className="bg-muted/30">
              {table.getHeaderGroups().map((hg) => (
                <TableRow key={hg.id} className="hover:bg-transparent">
                  {hg.headers.map((header) => {
                    const canSort = header.column.getCanSort();
                    const sorted = header.column.getIsSorted();
                    const isRight = header.id !== 'name';
                    return (
                      <TableHead
                        key={header.id}
                        className={cn(
                          'h-8 px-3 text-[11px] font-medium text-muted-foreground',
                          isRight && 'text-right'
                        )}
                      >
                        {canSort ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className={cn(
                              'inline-flex items-center gap-1 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                              isRight && 'justify-end'
                            )}
                          >
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )}
                            {sorted === 'asc' ? (
                              <ArrowUp className="size-3" aria-hidden="true" />
                            ) : sorted === 'desc' ? (
                              <ArrowDown className="size-3" aria-hidden="true" />
                            ) : (
                              <ArrowUpDown className="size-3 opacity-50" aria-hidden="true" />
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
                    <TableCell colSpan={7} className="px-3 py-2.5">
                      <Skeleton className="h-5 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : table.getRowModel().rows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="py-10 text-center text-xs text-muted-foreground"
                  >
                    No Solana pools match this risk filter. Try switching to All or clearing search.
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
                        'cursor-pointer transition-colors',
                        isSelected ? 'bg-secondary' : 'hover:bg-muted/50'
                      )}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id} className="px-3 py-2">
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

        {/* Right Editorial Ledger Inspector */}
        <div className="flex flex-col xl:col-span-5">
          {selectedPool ? (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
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
                        className="truncate text-base font-bold leading-none tracking-tight text-foreground"
                      >
                        {selectedPool.name}
                      </h2>
                      <Badge
                        variant="outline"
                        className={cn(
                          'rounded-sm px-1.5 py-0 font-mono text-[10px]',
                          gradeMeta(selectedPool.risk.grade).badgeClass
                        )}
                      >
                        {selectedPool.risk.score}/100 ({gradeMeta(selectedPool.risk.grade).label})
                      </Badge>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {fmtPrice(selectedPool.priceUsd)}
                      </span>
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
                        |
                      </span>
                      <span>{selectedPool.dex}</span>
                      <span aria-hidden="true" className="text-border">
                        |
                      </span>
                      <span>
                        Age{' '}
                        {selectedPool.risk.ageHours >= 48
                          ? `${(selectedPool.risk.ageHours / 24).toFixed(0)}d`
                          : `${selectedPool.risk.ageHours.toFixed(1)}h`}
                      </span>
                      {selectedPool.risk.fdvToTvlRatio > 0 ? (
                        <>
                          <span aria-hidden="true" className="text-border">
                            |
                          </span>
                          <span>FDV/TVL {selectedPool.risk.fdvToTvlRatio.toFixed(1)}x</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="size-7 shrink-0 p-0"
                >
                  <a
                    href={`https://www.geckoterminal.com/solana/pools/${selectedPool.address}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Inspect ${selectedPool.name} on GeckoTerminal`}
                  >
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                </Button>
              </div>

              <div className="border-b border-border">
                <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-4 py-1.5 text-[11px] text-muted-foreground">
                  <span>96H Spot Candles and Volume (CoinGecko OHLCV)</span>
                  <span className="font-mono">1H Interval</span>
                </div>
                <CandlestickChart
                  candles={selectedCandles}
                  loading={candlesLoading}
                  height={210}
                  theme={theme}
                />
              </div>

              <div className="flex flex-col gap-4 p-4">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-foreground">
                      TailRisk Decomposition
                    </h3>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      24h Flow: {selectedPool.buysH24.toLocaleString()}B /{' '}
                      {selectedPool.sellsH24.toLocaleString()}S
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {[
                      {
                        label: 'Reserve Depth',
                        val: selectedPool.risk.subScores.reserveDepth,
                        max: 25,
                      },
                      {
                        label: 'Slippage Resilience ($5K)',
                        val: selectedPool.risk.subScores.slippageImpact,
                        max: 25,
                      },
                      {
                        label: 'Orderflow Balance and Traders',
                        val: selectedPool.risk.subScores.orderflowBalance,
                        max: 20,
                      },
                      {
                        label: 'Pool Maturity and FDV Ratio',
                        val: selectedPool.risk.subScores.maturityAndFdv,
                        max: 15,
                      },
                      {
                        label: 'Volatility Stability',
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
                        <div key={row.label} className="flex flex-col gap-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">{row.label}</span>
                            <span className="font-mono tabular-nums text-foreground">
                              {row.val.toFixed(1)} / {row.max}
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden bg-secondary">
                            <div
                              className={cn('h-full', barClass)}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {selectedPool.risk.flags.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    <h3 className="text-xs font-semibold text-foreground">Risk Diagnostics</h3>
                    <div className="flex flex-col gap-1.5">
                      {selectedPool.risk.flags.map((flag) => (
                        <div
                          key={flag}
                          className="rounded-sm border border-signal-warn/35 bg-signal-warn/10 px-2.5 py-1.5 text-xs text-signal-warn"
                        >
                          {flag}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-sm border border-signal-pos/30 bg-signal-pos/10 px-3 py-2 text-xs text-signal-pos">
                    No structural liquidity or flow anomalies flagged at current depth.
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <MetricTooltip
                    label="Single-Pool Tail Slippage Bound"
                    formula="Impact = S / (TVL/2 + S)"
                    detail="Conservative single-pool worst-case impact. Compare against live Jupiter aggregated routing in Execution Desk."
                  />
                  <div className="grid grid-cols-4 divide-x divide-border rounded-sm border border-border bg-background/60">
                    {[1_000, 5_000, 25_000, 100_000].map((size) => {
                      const imp =
                        computeConstantProductImpact(size, selectedPool.reserveUsd) * 100;
                      return (
                        <div key={size} className="flex flex-col items-center py-2">
                          <span className="font-mono text-[10px] text-muted-foreground">
                            ${size / 1000}K
                          </span>
                          <span
                            className={cn(
                              'font-mono text-xs font-medium tabular-nums',
                              imp <= 1
                                ? 'text-signal-pos'
                                : imp <= 5
                                ? 'text-signal-warn'
                                : 'text-signal-neg'
                            )}
                          >
                            {imp.toFixed(2)}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => onGoToSizer(selectedPool)}
                  >
                    Open Execution Desk
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onGoToClmm(selectedPool)}
                  >
                    Solve CLMM Frontier
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">
              Select any pool row to inspect candlesticks, risk decomposition, and slippage bounds.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
