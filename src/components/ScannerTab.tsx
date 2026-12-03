'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { ScoredPool } from '@/lib/coingecko';
import { fmtPct, fmtPrice, fmtUsd, gradeMeta } from '@/lib/format';
import { computeConstantProductImpact } from '@/lib/quant/risk';

export type PoolFeedMode = 'trending' | 'top' | 'new';
type RiskFilter = 'all' | 'extreme' | 'elevated' | 'healthy';
type SortField = 'score' | 'reserveUsd' | 'volumeH24Usd' | 'impact5kPct';

interface ScannerTabProps {
  pools: ScoredPool[];
  loading: boolean;
  error: string | null;
  mode: PoolFeedMode;
  searchQuery: string;
  selectedPoolAddress: string;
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
  onChangeMode,
  onSearchSubmit,
  onRefresh,
  onSelectPool,
  onGoToSizer,
  onGoToClmm,
}: ScannerTabProps) {
  const [draftQuery, setDraftQuery] = useState(searchQuery);
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');
  const [sortField, setSortField] = useState<SortField>('volumeH24Usd');
  const [sortAsc, setSortAsc] = useState(false);

  const filteredPools = useMemo(() => {
    const list = pools.filter((p) => {
      if (riskFilter === 'extreme') return p.risk.score < 45;
      if (riskFilter === 'elevated') return p.risk.score >= 45 && p.risk.score < 65;
      if (riskFilter === 'healthy') return p.risk.score >= 65;
      return true;
    });

    list.sort((a, b) => {
      const av =
        sortField === 'score'
          ? a.risk.score
          : sortField === 'impact5kPct'
          ? a.risk.impact5kPct
          : a[sortField];
      const bv =
        sortField === 'score'
          ? b.risk.score
          : sortField === 'impact5kPct'
          ? b.risk.impact5kPct
          : b[sortField];
      return sortAsc ? av - bv : bv - av;
    });

    return list;
  }, [pools, riskFilter, sortField, sortAsc]);

  const selectedPool = useMemo(
    () =>
      pools.find((p) => p.address === selectedPoolAddress) ||
      filteredPools[0] ||
      pools[0] ||
      null,
    [pools, filteredPools, selectedPoolAddress]
  );

  const summary = useMemo(() => {
    if (pools.length === 0) {
      return { avgScore: 0, shallowCount: 0, medianImpact5k: 0 };
    }
    const avgScore = Math.round(
      pools.reduce((acc, p) => acc + p.risk.score, 0) / pools.length
    );
    const shallowCount = pools.filter((p) => p.reserveUsd < 50_000).length;
    const impacts = [...pools.map((p) => p.risk.impact5kPct)].sort((a, b) => a - b);
    const medianImpact5k = impacts[Math.floor(impacts.length / 2)] || 0;
    return { avgScore, shallowCount, medianImpact5k };
  }, [pools]);

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === 'impact5kPct');
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI Overview Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
            Live Solana Pools
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#E6EDF3]">
            {pools.length}
          </div>
          <div className="mt-0.5 text-xs text-[#8B949E]">
            Mode: <span className="text-[#E6EDF3]">{mode.toUpperCase()}</span>
          </div>
        </div>
        <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
            Mean TailRisk Score
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#E6EDF3]">
            {summary.avgScore}{' '}
            <span className="text-xs font-normal text-[#8B949E]">/ 100</span>
          </div>
          <div className="mt-0.5 text-xs text-[#8B949E]">Higher = safer liquidity</div>
        </div>
        <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
            Exit-Trap Pools (&lt;$50K TVL)
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#FF4D6D]">
            {summary.shallowCount}
          </div>
          <div className="mt-0.5 text-xs text-[#8B949E]">Require strict slippage caps</div>
        </div>
        <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
          <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
            Median $5K Order Impact
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F5A623]">
            {summary.medianImpact5k.toFixed(2)}%
          </div>
          <div className="mt-0.5 text-xs text-[#8B949E]">Constant-product AMM model</div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E2530] bg-[#11151C] p-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'trending', label: 'Trending Pools' },
              { id: 'top', label: 'Top 24h Volume' },
              { id: 'new', label: 'New Launches' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              onClick={() => onChangeMode(m.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                mode === m.id && !searchQuery
                  ? 'bg-[#00E5A0] text-[#090B0E]'
                  : 'border border-[#1E2530] bg-[#161B24] text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              {m.label}
            </button>
          ))}

          <div className="mx-1 hidden h-5 w-px bg-[#1E2530] sm:block" />

          {(
            [
              { id: 'all', label: 'All Risk' },
              { id: 'extreme', label: 'Tail <45' },
              { id: 'elevated', label: 'Elevated 45-64' },
              { id: 'healthy', label: 'Healthier 65+' },
            ] as const
          ).map((rf) => (
            <button
              key={rf.id}
              onClick={() => setRiskFilter(rf.id)}
              className={`rounded-md px-2.5 py-1 text-xs transition ${
                riskFilter === rf.id
                  ? 'border border-[#00E5A0]/50 bg-[#00E5A0]/10 text-[#00E5A0]'
                  : 'border border-[#1E2530] bg-[#090B0E] text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              {rf.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(draftQuery);
          }}
          className="flex flex-1 items-center gap-2 sm:max-w-sm"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8B949E]" />
            <input
              type="text"
              value={draftQuery}
              onChange={(e) => setDraftQuery(e.target.value)}
              placeholder="Search token, mint, or pool (e.g. JUP, BONK)..."
              className="w-full rounded-md border border-[#1E2530] bg-[#090B0E] py-1.5 pl-8 pr-3 text-xs text-[#E6EDF3] placeholder:text-[#8B949E]/70 focus:border-[#00E5A0] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-md border border-[#1E2530] bg-[#161B24] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] hover:border-[#00E5A0]/50"
          >
            Search
          </button>
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setDraftQuery('');
                onSearchSubmit('');
              }}
              className="rounded-md border border-[#1E2530] bg-[#090B0E] px-2.5 py-1.5 text-xs text-[#8B949E] hover:text-[#E6EDF3]"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="rounded-md border border-[#1E2530] bg-[#161B24] p-1.5 text-[#8B949E] hover:text-[#00E5A0] disabled:opacity-50"
            title="Refresh live CoinGecko pool feed"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF4D6D]/40 bg-[#FF4D6D]/10 px-4 py-3 text-xs text-[#FF4D6D]">
          {error}
        </div>
      )}

      {/* Main Split: Pool Table + Selected Risk Breakdown Drawer */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Table */}
        <div className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C] xl:col-span-8">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#1E2530] bg-[#0D1015] text-[11px] uppercase tracking-wider text-[#8B949E]">
                  <th className="px-3 py-2.5 font-medium">Pool / DEX</th>
                  <th className="px-3 py-2.5 text-right font-medium">Price / 24h</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    <button
                      onClick={() => toggleSort('reserveUsd')}
                      className="inline-flex items-center gap-1 hover:text-[#E6EDF3]"
                    >
                      TVL <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    <button
                      onClick={() => toggleSort('volumeH24Usd')}
                      className="inline-flex items-center gap-1 hover:text-[#E6EDF3]"
                    >
                      24h Vol <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    <button
                      onClick={() => toggleSort('impact5kPct')}
                      className="inline-flex items-center gap-1 hover:text-[#E6EDF3]"
                    >
                      $5K Impact <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    <button
                      onClick={() => toggleSort('score')}
                      className="inline-flex items-center gap-1 hover:text-[#E6EDF3]"
                    >
                      TailRisk <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2530]/70">
                {loading && pools.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-[#8B949E]">
                      Fetching live Solana DEX pools from CoinGecko...
                    </td>
                  </tr>
                ) : filteredPools.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-[#8B949E]">
                      No pools matched the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredPools.map((pool) => {
                    const isSelected = selectedPool?.address === pool.address;
                    const gm = gradeMeta(pool.risk.grade);
                    const impactColor =
                      pool.risk.impact5kPct <= 1
                        ? 'text-[#00E5A0]'
                        : pool.risk.impact5kPct <= 5
                        ? 'text-[#F5A623]'
                        : 'text-[#FF4D6D]';

                    return (
                      <tr
                        key={pool.address}
                        onClick={() => onSelectPool(pool)}
                        className={`cursor-pointer transition ${
                          isSelected
                            ? 'bg-[#161B24]'
                            : 'hover:bg-[#161B24]/60'
                        }`}
                      >
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-[#E6EDF3]">{pool.name}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#8B949E]">
                            <span className="rounded bg-[#090B0E] px-1.5 py-0.5 font-mono text-[10px]">
                              {pool.dex}
                            </span>
                            <span className="font-mono">
                              {pool.address.slice(0, 4)}..{pool.address.slice(-4)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          <div className="text-[#E6EDF3]">{fmtPrice(pool.priceUsd)}</div>
                          <div
                            className={`text-[11px] ${
                              pool.priceChangeH24Pct >= 0
                                ? 'text-[#00E5A0]'
                                : 'text-[#FF4D6D]'
                            }`}
                          >
                            {fmtPct(pool.priceChangeH24Pct, true)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#E6EDF3]">
                          {fmtUsd(pool.reserveUsd, true)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          <div className="text-[#E6EDF3]">
                            {fmtUsd(pool.volumeH24Usd, true)}
                          </div>
                          <div className="text-[11px] text-[#8B949E]">
                            {pool.risk.volToTvlRatio.toFixed(2)}x TVL
                          </div>
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-medium tabular-nums ${impactColor}`}
                        >
                          {pool.risk.impact5kPct.toFixed(2)}%
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${gm.textClass} ${gm.bgClass} ${gm.borderClass}`}
                          >
                            <span>{pool.risk.score}</span>
                            <span className="text-[10px] opacity-80">
                              {gm.label.split(' ')[0]}
                            </span>
                          </span>
                        </td>
                        <td
                          className="px-3 py-2.5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1 whitespace-nowrap">
                            <button
                              onClick={() => onGoToSizer(pool)}
                              className="whitespace-nowrap rounded border border-[#00E5A0]/40 bg-[#00E5A0]/10 px-2 py-1 text-[11px] font-medium text-[#00E5A0] hover:bg-[#00E5A0]/20"
                            >
                              Size →
                            </button>
                            <button
                              onClick={() => onGoToClmm(pool)}
                              className="whitespace-nowrap rounded border border-[#1E2530] bg-[#090B0E] px-2 py-1 text-[11px] text-[#E6EDF3] hover:border-[#8B949E]"
                            >
                              CLMM →
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Pool Inspector Drawer */}
        <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-4 xl:col-span-4">
          {selectedPool ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 border-b border-[#1E2530] pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#E6EDF3]">
                      {selectedPool.name}
                    </h3>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        gradeMeta(selectedPool.risk.grade).textClass
                      } ${gradeMeta(selectedPool.risk.grade).bgClass} ${
                        gradeMeta(selectedPool.risk.grade).borderClass
                      }`}
                    >
                      {selectedPool.risk.score}/100 ·{' '}
                      {gradeMeta(selectedPool.risk.grade).label}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 font-mono text-[11px] text-[#8B949E]">
                    <span>{selectedPool.dex}</span>
                    <span>·</span>
                    <span>
                      Age:{' '}
                      {selectedPool.risk.ageHours >= 48
                        ? `${(selectedPool.risk.ageHours / 24).toFixed(0)}d`
                        : `${selectedPool.risk.ageHours.toFixed(1)}h`}
                    </span>
                    {selectedPool.risk.fdvToTvlRatio > 0 && (
                      <>
                        <span>·</span>
                        <span>FDV/TVL: {selectedPool.risk.fdvToTvlRatio.toFixed(1)}x</span>
                      </>
                    )}
                  </div>
                </div>
                <a
                  href={`https://www.geckoterminal.com/solana/pools/${selectedPool.address}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded border border-[#1E2530] bg-[#090B0E] p-1.5 text-[#8B949E] hover:text-[#00E5A0]"
                  title="Open pool on GeckoTerminal"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>

              {/* 5 Sub-Score Bars */}
              <div className="space-y-2.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#8B949E]">
                  Risk Component Breakdown
                </div>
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
                    label: 'Orderflow Balance & Traders',
                    val: selectedPool.risk.subScores.orderflowBalance,
                    max: 20,
                  },
                  {
                    label: 'Pool Maturity & FDV Ratio',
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
                  const barColor =
                    pct >= 70
                      ? 'bg-[#00E5A0]'
                      : pct >= 45
                      ? 'bg-[#F5A623]'
                      : 'bg-[#FF4D6D]';
                  return (
                    <div key={row.label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[#8B949E]">{row.label}</span>
                        <span className="font-mono tabular-nums text-[#E6EDF3]">
                          {row.val.toFixed(1)} / {row.max}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#090B0E]">
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Flags */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#8B949E]">
                  Tail-Risk Diagnostics
                </div>
                {selectedPool.risk.flags.length === 0 ? (
                  <div className="flex items-center gap-2 rounded border border-[#00E5A0]/30 bg-[#00E5A0]/10 px-3 py-2 text-xs text-[#00E5A0]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>No critical liquidity or flow anomalies flagged.</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {selectedPool.risk.flags.map((flag) => (
                      <div
                        key={flag}
                        className="flex items-start gap-2 rounded border border-[#F5A623]/30 bg-[#F5A623]/10 px-2.5 py-1.5 text-xs text-[#F5A623]"
                      >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{flag}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Slippage Ladder */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#8B949E]">
                  Modeled Exit Slippage Ladder
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[1_000, 5_000, 25_000, 100_000].map((size) => {
                    const imp =
                      computeConstantProductImpact(size, selectedPool.reserveUsd) * 100;
                    return (
                      <div
                        key={size}
                        className="rounded border border-[#1E2530] bg-[#090B0E] p-2 text-center"
                      >
                        <div className="text-[10px] text-[#8B949E]">
                          ${size >= 1000 ? `${size / 1000}K` : size}
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${
                            imp <= 1
                              ? 'text-[#00E5A0]'
                              : imp <= 5
                              ? 'text-[#F5A623]'
                              : 'text-[#FF4D6D]'
                          }`}
                        >
                          {imp.toFixed(2)}%
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Quick Actions */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => onGoToSizer(selectedPool)}
                  className="flex items-center justify-center gap-1.5 rounded-md bg-[#00E5A0] px-3 py-2 text-xs font-semibold text-[#090B0E] transition hover:bg-[#00E5A0]/90"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Size Safe Trade
                </button>
                <button
                  onClick={() => onGoToClmm(selectedPool)}
                  className="flex items-center justify-center gap-1.5 rounded-md border border-[#1E2530] bg-[#161B24] px-3 py-2 text-xs font-medium text-[#E6EDF3] transition hover:border-[#00E5A0]/50"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  Backtest CLMM LP
                </button>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-[#8B949E]">
              Select any pool to inspect liquidity depth & tail-risk breakdown.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
