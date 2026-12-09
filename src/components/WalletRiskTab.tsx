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
import { ArrowDown, ArrowUp, ArrowUpDown, Search, Wallet } from 'lucide-react';
import { MetricTooltip } from '@/components/MetricTooltip';
import { TokenAvatar } from '@/components/TokenAvatar';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Slider } from '@/components/ui/slider';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { fmtBps, fmtUsd } from '@/lib/format';
import { runStressScenario } from '@/lib/quant/portfolio';
import { HoldingRiskItem, PortfolioRiskMetrics } from '@/lib/quant/types';
import { cn } from '@/lib/utils';

const LIVE_WALLET_PRESETS = [
  {
    label: 'Whale desk (4GQe..zVqS)',
    address: '4GQeEya6ZTwvXre4Br6ZfDyfe2WQMkcDz2QbkJZazVqS',
  },
  {
    label: 'DeFi LSTs (CYSs..GN94)',
    address: 'CYSsQsbx2YVi1JKiZua1PQubt7QuAFtJ9HY7xYUKGN94',
  },
  {
    label: 'SOL core (8sLb..Lwxj)',
    address: '8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj',
  },
] as const;

const DEFAULT_LIVE_WALLET = LIVE_WALLET_PRESETS[0].address;

interface WalletApiResponse {
  mode: 'address' | 'benchmark';
  address: string | null;
  tier: string;
  empty: boolean;
  metrics: PortfolioRiskMetrics;
}

interface WalletRiskTabProps {
  connectedWallet: string | null;
}

export default function WalletRiskTab({ connectedWallet }: WalletRiskTabProps) {
  const initialAddr = connectedWallet || DEFAULT_LIVE_WALLET;
  const [addressInput, setAddressInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<WalletApiResponse | null>(null);
  const [sorting, setSorting] = useState<SortingState>([
    { id: 'valueUsd', desc: true },
  ]);

  const [solShockPct, setSolShockPct] = useState(-35);
  const [liquidityCrunchPct, setLiquidityCrunchPct] = useState(50);

  async function inspectPortfolio(address: string) {
    const trimmed = address.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/solana/wallet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'address', address: trimmed }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Wallet inspection failed');
      setData(json as WalletApiResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze portfolio');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch('/api/solana/wallet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'address', address: initialAddr }),
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Wallet inspection failed');
        return json;
      })
      .then((json) => {
        if (!cancelled) {
          setData(json as WalletApiResponse);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to analyze portfolio');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialAddr]);

  const stress = useMemo(() => {
    if (!data?.metrics) return null;
    return runStressScenario(data.metrics, solShockPct, liquidityCrunchPct);
  }, [data, solShockPct, liquidityCrunchPct]);

  const metrics = data?.metrics;

  const columns = useMemo<ColumnDef<HoldingRiskItem>[]>(
    () => [
      {
        accessorKey: 'symbol',
        header: 'Asset',
        enableSorting: false,
        cell: ({ row }) => {
          const h = row.original;
          return (
            <div className="flex items-center gap-2.5">
              <TokenAvatar symbol={h.symbol} imageUrl={h.imageUrl} size="md" />
              <div className="min-w-0">
                <div translate="no" className="text-xs font-semibold text-foreground">
                  {h.symbol}
                </div>
                <div
                  translate="no"
                  className="font-mono text-[10px] text-muted-foreground"
                >
                  {h.mint.slice(0, 5)}…{h.mint.slice(-4)}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'balance',
        header: 'Balance',
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs tabular-nums text-foreground">
            {row.original.balance.toLocaleString('en-US', {
              maximumFractionDigits: row.original.balance < 10 ? 3 : 0,
            })}
          </div>
        ),
      },
      {
        accessorKey: 'valueUsd',
        header: 'Live value',
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs tabular-nums text-foreground">
            {fmtUsd(row.original.valueUsd)}
          </div>
        ),
      },
      {
        accessorKey: 'weightPct',
        header: 'Weight',
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs tabular-nums text-muted-foreground">
            {row.original.weightPct.toFixed(1)}%
          </div>
        ),
      },
      {
        accessorKey: 'poolTvlUsd',
        header: 'Primary pool TVL',
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs tabular-nums text-foreground">
            {fmtUsd(row.original.poolTvlUsd, true)}
          </div>
        ),
      },
      {
        accessorKey: 'instantExitImpactPct',
        header: 'Exit impact',
        cell: ({ row }) => {
          const imp = row.original.instantExitImpactPct;
          return (
            <div
              className={cn(
                'text-right font-mono text-xs tabular-nums',
                imp <= 0.5
                  ? 'text-signal-pos'
                  : imp <= 2.5
                  ? 'text-signal-warn'
                  : 'text-signal-neg'
              )}
            >
              {imp < 1 ? fmtBps(imp * 100) : `${imp.toFixed(2)}%`}
            </div>
          );
        },
      },
      {
        accessorKey: 'instantExitHaircutUsd',
        header: 'Exit haircut',
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs tabular-nums text-signal-warn">
            -{fmtUsd(row.original.instantExitHaircutUsd)}
          </div>
        ),
      },
      {
        accessorKey: 'solBeta',
        header: 'SOL beta',
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs tabular-nums text-foreground">
            {row.original.solBeta.toFixed(2)}x
          </div>
        ),
      },
    ],
    []
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: metrics?.holdings || [],
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  function corrCellClass(val: number | null, isDiag: boolean): string {
    if (isDiag) return 'bg-secondary text-muted-foreground';
    if (val === null) return 'bg-muted/40 text-muted-foreground/60';
    if (val >= 0.75) return 'bg-signal-neg/15 text-signal-neg';
    if (val >= 0.45) return 'bg-signal-warn/15 text-signal-warn';
    if (val <= -0.2) return 'bg-secondary text-foreground';
    return 'bg-signal-pos/10 text-signal-pos';
  }

  return (
    <section aria-label="Wallet liquidity audit" className="flex flex-col gap-6">
      {/* Open-Canvas Live Solana Mainnet Address Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {LIVE_WALLET_PRESETS.map((preset) => {
            const active = data?.address === preset.address;
            return (
              <Button
                key={preset.address}
                type="button"
                variant={active ? 'default' : 'outline'}
                size="sm"
                disabled={loading}
                onClick={() => {
                  setAddressInput('');
                  inspectPortfolio(preset.address);
                }}
                className="h-8 rounded-lg font-mono text-xs font-medium"
              >
                {preset.label}
              </Button>
            );
          })}
          {connectedWallet ? (
            <Button
              type="button"
              variant={data?.address === connectedWallet ? 'default' : 'outline'}
              size="sm"
              disabled={loading}
              onClick={() => {
                setAddressInput('');
                inspectPortfolio(connectedWallet);
              }}
              className="h-8 gap-1.5 rounded-lg text-xs font-medium"
            >
              <Wallet className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              My wallet
            </Button>
          ) : null}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (addressInput.trim()) inspectPortfolio(addressInput.trim());
          }}
          className="flex flex-1 items-center gap-2 sm:max-w-md"
        >
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              strokeWidth={1.75}
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label="Solana mainnet wallet address"
              name="walletAddress"
              autoComplete="off"
              spellCheck={false}
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="Paste Solana mainnet address"
              className="h-8 rounded-lg border-border bg-card pl-8 font-mono text-xs placeholder:font-sans"
            />
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={loading || !addressInput.trim()}
            className="h-8 rounded-lg px-3.5 text-xs font-medium"
          >
            {loading ? 'Auditing' : 'Inspect'}
          </Button>
        </form>
      </div>

      {error ? (
        <Alert variant="destructive" className="rounded-xl">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {loading && !metrics ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-52 w-full rounded-xl" />
          <Skeleton className="h-60 w-full rounded-xl" />
        </div>
      ) : metrics ? (
        <>
          {/* Open Hairline 5-Metric Telemetry Ribbon */}
          <NumberFlowGroup>
            <div className="grid grid-cols-2 gap-y-4 border-y border-border py-4 lg:grid-cols-5 lg:divide-x lg:divide-border">
              <div className="flex flex-col gap-1 lg:pr-5">
                <span className="text-xs text-muted-foreground">Audited portfolio</span>
                <span className="font-mono text-2xl font-medium leading-none tracking-[-0.025em] tabular-nums text-foreground">
                  {fmtUsd(metrics.totalValueUsd, metrics.totalValueUsd >= 100_000)}
                </span>
                <span translate="no" className="truncate font-mono text-xs text-muted-foreground">
                  {data?.address
                    ? `${data.address.slice(0, 6)}..${data.address.slice(-4)}`
                    : 'Live Solana RPC'}
                </span>
              </div>

              <div className="flex flex-col gap-1 lg:px-5">
                <MetricTooltip
                  label="Instant exit haircut"
                  formula="Σ V_i × [V_i / (TVL_i/2 + V_i)]"
                  detail="Immediate AMM price-impact loss if every non-stable position were market-sold simultaneously."
                />
                <span className="font-mono text-2xl font-medium leading-none tracking-[-0.025em] tabular-nums text-signal-warn">
                  -{fmtUsd(metrics.totalExitHaircutUsd, metrics.totalExitHaircutUsd >= 100_000)}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  <NumberFlow
                    value={metrics.totalExitHaircutPct}
                    suffix="% of equity"
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  />
                </span>
              </div>

              <div className="flex flex-col gap-1 lg:px-5">
                <MetricTooltip
                  label="Daily 95% VaR / CVaR"
                  formula="CVaR₉₅ = E[−R_p | −R_p ≥ VaR₉₅]"
                  detail="Historical 30-day portfolio daily Value-at-Risk and Expected Shortfall."
                />
                <span className="font-mono text-2xl font-medium leading-none tracking-[-0.025em] tabular-nums text-signal-neg">
                  -{metrics.var95Pct.toFixed(2)}% / -{metrics.cvar95Pct.toFixed(2)}%
                </span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  99% tail -{metrics.cvar99Pct.toFixed(2)}%
                </span>
              </div>

              <div className="flex flex-col gap-1 lg:px-5">
                <MetricTooltip
                  label="Portfolio SOL beta"
                  formula="β = Cov(R_p, R_SOL) / Var(R_SOL)"
                  detail="Weighted sensitivity to SOL daily returns over the past 30 days."
                />
                <span className="font-mono text-2xl font-medium leading-none tracking-[-0.025em] tabular-nums text-foreground">
                  <NumberFlow
                    value={metrics.solBeta}
                    suffix="x"
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  />
                </span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  Ann. vol {metrics.annualizedVolPct.toFixed(1)}%
                </span>
              </div>

              <div className="flex flex-col gap-1 lg:pl-5">
                <MetricTooltip
                  label="Concentration (HHI)"
                  formula="HHI = Σ w_i²  (0 = dispersed, 1 = single asset)"
                  detail="Herfindahl-Hirschman Index measuring weight concentration risk."
                />
                <span className="font-mono text-2xl font-medium leading-none tracking-[-0.025em] tabular-nums text-foreground">
                  <NumberFlow
                    value={metrics.hhiConcentration}
                    format={{ minimumFractionDigits: 3, maximumFractionDigits: 3 }}
                  />
                </span>
                <span className="text-xs text-muted-foreground">
                  {metrics.hhiConcentration > 0.35 ? 'Concentrated book' : 'Balanced weights'}
                </span>
              </div>
            </div>
          </NumberFlowGroup>

          {/* Holdings and Liquidation Depth Card */}
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-5 py-3">
              <h2 className="text-xs font-medium text-foreground">
                Holdings and liquidation depth
              </h2>
              <span className="text-xs text-muted-foreground">
                Live Solana RPC balances / CoinGecko tokens and 30d history
              </span>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  {table.getHeaderGroups().map((hg) => (
                    <TableRow key={hg.id} className="hover:bg-transparent">
                      {hg.headers.map((header) => {
                        const canSort = header.column.getCanSort();
                        const sorted = header.column.getIsSorted();
                        const isRight = header.id !== 'symbol';
                        return (
                          <TableHead
                            key={header.id}
                            className={cn(
                              'h-8 px-4 text-[11px] font-medium text-muted-foreground',
                              isRight && 'text-right'
                            )}
                          >
                            {canSort ? (
                              <button
                                type="button"
                                onClick={header.column.getToggleSortingHandler()}
                                className={cn(
                                  'inline-flex items-center gap-1 transition-colors hover:text-foreground',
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
                                  <ArrowUpDown className="size-3 opacity-50" strokeWidth={1.75} aria-hidden="true" />
                                )}
                              </button>
                            ) : (
                              flexRender(
                                header.column.columnDef.header,
                                header.getContext()
                              )
                            )}
                          </TableHead>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={8}
                        className="py-8 text-center text-xs text-muted-foreground"
                      >
                        No priced SPL or SOL balances found for this wallet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    table.getRowModel().rows.map((row) => (
                      <TableRow key={row.id}>
                        {row.getVisibleCells().map((cell) => (
                          <TableCell key={cell.id} className="px-4 py-2">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Bottom Split: Spacious Rounded Cards */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 lg:col-span-7">
              <div className="flex items-center justify-between">
                <MetricTooltip
                  label="30-day pairwise return correlation"
                  formula="rho(X,Y) = Cov(R_x, R_y) / (sigma_x * sigma_y)"
                  detail="Computed across non-stable holdings with 30D CoinGecko price or pool OHLCV history."
                />
                <span className="text-[11px] text-muted-foreground">
                  Non-stable holdings with 30D history; &gt;0.75 flags overlap
                </span>
              </div>

              {metrics.correlation.symbols.length <= 1 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  At least 2 assets with return history are needed to compute correlation.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-separate border-spacing-1 text-center font-mono text-xs tabular-nums">
                    <thead>
                      <tr>
                        <th className="p-1.5 text-left text-[11px] font-medium text-muted-foreground">
                          Asset
                        </th>
                        {metrics.correlation.symbols.map((sym) => (
                          <th
                            key={sym}
                            translate="no"
                            className="p-1.5 text-[11px] font-medium text-muted-foreground"
                          >
                            {sym}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {metrics.correlation.symbols.map((rowSym, i) => (
                        <tr key={rowSym}>
                          <td
                            translate="no"
                            className="p-1.5 text-left text-[11px] font-semibold text-foreground"
                          >
                            {rowSym}
                          </td>
                          {metrics.correlation.matrix[i].map((val, j) => (
                            <td
                              key={`${rowSym}-${j}`}
                              className={cn(
                                'rounded-md px-2 py-2 font-medium',
                                corrCellClass(val, i === j)
                              )}
                            >
                              {val === null ? '--' : val.toFixed(2)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 lg:col-span-5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-medium text-foreground">
                  Joint drawdown and liquidity crunch stress test
                </h2>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Pullback (-20% / 25%)', sol: -20, tvl: 25 },
                  { label: 'Flash crash (-40% / 50%)', sol: -40, tvl: 50 },
                  { label: 'Black swan (-60% / 75%)', sol: -60, tvl: 75 },
                ].map((preset) => (
                  <Button
                    key={preset.label}
                    type="button"
                    variant={
                      solShockPct === preset.sol && liquidityCrunchPct === preset.tvl
                        ? 'default'
                        : 'outline'
                    }
                    size="sm"
                    className="h-7 rounded-lg px-2.5 text-[11px]"
                    onClick={() => {
                      setSolShockPct(preset.sol);
                      setLiquidityCrunchPct(preset.tvl);
                    }}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <Label htmlFor="sol-shock" className="text-xs text-muted-foreground">
                      SOL drawdown shock
                    </Label>
                    <span className="font-mono tabular-nums text-signal-neg">
                      {solShockPct}%
                    </span>
                  </div>
                  <Slider
                    id="sol-shock"
                    aria-label="SOL drawdown shock percentage"
                    min={-70}
                    max={0}
                    step={5}
                    value={[solShockPct]}
                    onValueChange={(v) => setSolShockPct(v[0])}
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <Label htmlFor="tvl-crunch" className="text-xs text-muted-foreground">
                      DEX pool TVL withdrawal crunch
                    </Label>
                    <span className="font-mono tabular-nums text-signal-warn">
                      {liquidityCrunchPct}%
                    </span>
                  </div>
                  <Slider
                    id="tvl-crunch"
                    aria-label="DEX pool liquidity withdrawal percentage"
                    min={0}
                    max={85}
                    step={5}
                    value={[liquidityCrunchPct]}
                    onValueChange={(v) => setLiquidityCrunchPct(v[0])}
                  />
                </div>
              </div>

              {stress ? (
                <div className="flex flex-col gap-2 border-t border-border pt-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Beta-adjusted market loss</span>
                    <span className="font-mono tabular-nums text-signal-neg">
                      -{fmtUsd(stress.projectedMarketLossUsd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Stressed exit slippage</span>
                    <span className="font-mono tabular-nums text-signal-warn">
                      -{fmtUsd(stress.projectedLiquidationHaircutUsd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-border pt-2 font-medium">
                    <span className="text-foreground">Combined tail loss</span>
                    <span className="font-mono tabular-nums text-signal-neg">
                      -{fmtUsd(stress.totalStressLossUsd)} (-
                      {stress.totalStressLossPct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Net stressed liquidation value</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {fmtUsd(stress.stressedValueUsd)}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
