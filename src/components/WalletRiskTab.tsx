'use client';

import { useEffect, useMemo, useState } from 'react';
import { Activity, AlertOctagon, Flame, Search, Wallet } from 'lucide-react';
import { fmtUsd } from '@/lib/format';
import { runStressScenario } from '@/lib/quant/portfolio';
import { PortfolioRiskMetrics } from '@/lib/quant/types';

const SAMPLE_LIVE_WALLET = 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg';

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
  const [addressInput, setAddressInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<WalletApiResponse | null>(null);

  const [solShockPct, setSolShockPct] = useState(-35);
  const [liquidityCrunchPct, setLiquidityCrunchPct] = useState(50);

  async function inspectPortfolio(mode: 'benchmark' | 'address', address?: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/solana/wallet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, address }),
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
      body: JSON.stringify({ mode: 'benchmark' }),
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
  }, []);

  const stress = useMemo(() => {
    if (!data?.metrics) return null;
    return runStressScenario(data.metrics, solShockPct, liquidityCrunchPct);
  }, [data, solShockPct, liquidityCrunchPct]);

  function corrColor(val: number, isDiag: boolean): string {
    if (isDiag) return 'bg-[#161B24] text-[#8B949E]';
    if (val >= 0.75) return 'bg-[#FF4D6D]/30 text-[#FF4D6D]';
    if (val >= 0.45) return 'bg-[#F5A623]/25 text-[#F5A623]';
    if (val <= -0.2) return 'bg-[#7DD3FC]/20 text-[#7DD3FC]';
    return 'bg-[#00E5A0]/15 text-[#00E5A0]';
  }

  const metrics = data?.metrics;

  return (
    <div className="space-y-4">
      {/* Wallet Search & Preset Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => inspectPortfolio('benchmark')}
            disabled={loading}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
              data?.mode === 'benchmark'
                ? 'bg-[#00E5A0] text-[#090B0E]'
                : 'border border-[#1E2530] bg-[#161B24] text-[#E6EDF3] hover:border-[#00E5A0]/50'
            }`}
          >
            6-Asset Solana Benchmark (Live)
          </button>
          <button
            onClick={() => {
              setAddressInput(SAMPLE_LIVE_WALLET);
              inspectPortfolio('address', SAMPLE_LIVE_WALLET);
            }}
            disabled={loading}
            className="rounded-md border border-[#1E2530] bg-[#161B24] px-3 py-1.5 font-mono text-xs text-[#E6EDF3] hover:border-[#00E5A0]/50"
          >
            Live Wallet (vines1..KPTg)
          </button>
          {connectedWallet && (
            <button
              onClick={() => {
                setAddressInput(connectedWallet);
                inspectPortfolio('address', connectedWallet);
              }}
              disabled={loading}
              className="flex items-center gap-1.5 rounded-md border border-[#00E5A0]/40 bg-[#00E5A0]/10 px-3 py-1.5 font-mono text-xs text-[#00E5A0]"
            >
              <Wallet className="h-3.5 w-3.5" />
              My Wallet
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (addressInput.trim()) inspectPortfolio('address', addressInput.trim());
          }}
          className="flex flex-1 items-center gap-2 sm:max-w-md"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8B949E]" />
            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="Paste any Solana mainnet address (base58)..."
              className="w-full rounded-md border border-[#1E2530] bg-[#090B0E] py-1.5 pl-8 pr-3 font-mono text-xs text-[#E6EDF3] placeholder:text-[#8B949E]/70 focus:border-[#00E5A0] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !addressInput.trim()}
            className="rounded-md bg-[#00E5A0] px-3 py-1.5 text-xs font-semibold text-[#090B0E] disabled:opacity-50"
          >
            {loading ? 'Auditing...' : 'Inspect'}
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF4D6D]/40 bg-[#FF4D6D]/10 px-4 py-3 text-xs text-[#FF4D6D]">
          {error}
        </div>
      )}

      {loading && !metrics ? (
        <div className="rounded-lg border border-[#1E2530] bg-[#11151C] py-12 text-center text-xs text-[#8B949E]">
          Fetching Solana RPC balances, CoinGecko token prices & 30d historical returns...
        </div>
      ) : metrics ? (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                Audited Portfolio Value
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#E6EDF3]">
                {fmtUsd(metrics.totalValueUsd)}
              </div>
              <div className="mt-0.5 truncate font-mono text-[11px] text-[#8B949E]">
                {data?.address}
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                Instant Exit Haircut
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F5A623]">
                -{fmtUsd(metrics.totalExitHaircutUsd)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#8B949E]">
                {metrics.totalExitHaircutPct.toFixed(2)}% instant AMM slippage
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                Daily 95% VaR / CVaR
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#FF4D6D]">
                -{metrics.var95Pct.toFixed(2)}% / -{metrics.cvar95Pct.toFixed(2)}%
              </div>
              <div className="mt-0.5 text-[11px] text-[#8B949E]">
                99% Tail: -{metrics.cvar99Pct.toFixed(2)}%
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                Portfolio SOL Beta
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#E6EDF3]">
                {metrics.solBeta.toFixed(2)}x
              </div>
              <div className="mt-0.5 text-[11px] text-[#8B949E]">
                Ann. Vol {metrics.annualizedVolPct.toFixed(1)}%
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                Concentration (HHI)
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#E6EDF3]">
                {metrics.hhiConcentration.toFixed(3)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#8B949E]">
                {metrics.hhiConcentration > 0.35
                  ? 'Concentrated exposure'
                  : 'Well-distributed weights'}
              </div>
            </div>
          </div>

          {/* Holdings Table */}
          <div className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C]">
            <div className="flex items-center justify-between border-b border-[#1E2530] px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
                <Activity className="h-3.5 w-3.5 text-[#00E5A0]" />
                Holdings & Liquidation Depth Analysis
              </div>
              <span className="text-[11px] text-[#8B949E]">
                Priced live via CoinGecko tokens/multi + top pool TVLs
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#1E2530] bg-[#0D1015] text-[11px] uppercase tracking-wider text-[#8B949E]">
                    <th className="px-4 py-2.5">Asset</th>
                    <th className="px-4 py-2.5 text-right">Balance</th>
                    <th className="px-4 py-2.5 text-right">Live Value</th>
                    <th className="px-4 py-2.5 text-right">Weight</th>
                    <th className="px-4 py-2.5 text-right">Top Pool TVL</th>
                    <th className="px-4 py-2.5 text-right">Exit Impact</th>
                    <th className="px-4 py-2.5 text-right">Exit Haircut</th>
                    <th className="px-4 py-2.5 text-right">SOL Beta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2530]/70">
                  {metrics.holdings.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-[#8B949E]">
                        No priced SPL or SOL balances found in this address.
                      </td>
                    </tr>
                  ) : (
                    metrics.holdings.map((h) => (
                      <tr key={h.mint} className="hover:bg-[#161B24]/50">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-[#E6EDF3]">{h.symbol}</div>
                          <div className="font-mono text-[10px] text-[#8B949E]">
                            {h.mint.slice(0, 5)}..{h.mint.slice(-4)}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#E6EDF3]">
                          {h.balance.toLocaleString('en-US', {
                            maximumFractionDigits: h.balance < 10 ? 3 : 0,
                          })}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#E6EDF3]">
                          {fmtUsd(h.valueUsd)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#8B949E]">
                          {h.weightPct.toFixed(1)}%
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#E6EDF3]">
                          {fmtUsd(h.poolTvlUsd, true)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono tabular-nums ${
                            h.instantExitImpactPct <= 0.5
                              ? 'text-[#00E5A0]'
                              : h.instantExitImpactPct <= 2.5
                              ? 'text-[#F5A623]'
                              : 'text-[#FF4D6D]'
                          }`}
                        >
                          {h.instantExitImpactPct.toFixed(2)}%
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F5A623]">
                          -{fmtUsd(h.instantExitHaircutUsd)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#E6EDF3]">
                          {h.solBeta.toFixed(2)}x
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Correlation Matrix + Interactive Stress Simulator */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Correlation Heatmap */}
            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-4 lg:col-span-7">
              <div className="mb-3 flex items-center justify-between">
                <div className="text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
                  Pairwise Return Correlation Matrix (30D)
                </div>
                <span className="text-[11px] text-[#8B949E]">
                  High &gt;0.75 flags hidden beta overlap
                </span>
              </div>
              {metrics.correlation.symbols.length <= 1 ? (
                <div className="py-8 text-center text-xs text-[#8B949E]">
                  At least 2 assets with price history needed for correlation matrix.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-separate border-spacing-1 text-center font-mono text-xs tabular-nums">
                    <thead>
                      <tr>
                        <th className="p-1.5 text-left text-[11px] text-[#8B949E]">Asset</th>
                        {metrics.correlation.symbols.map((sym) => (
                          <th key={sym} className="p-1.5 text-[11px] text-[#8B949E]">
                            {sym}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {metrics.correlation.symbols.map((rowSym, i) => (
                        <tr key={rowSym}>
                          <td className="p-1.5 text-left text-[11px] font-semibold text-[#E6EDF3]">
                            {rowSym}
                          </td>
                          {metrics.correlation.matrix[i].map((val, j) => (
                            <td
                              key={`${rowSym}-${j}`}
                              className={`rounded p-2 font-medium ${corrColor(val, i === j)}`}
                            >
                              {val.toFixed(2)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Stress-Test Simulator */}
            <div className="space-y-4 rounded-lg border border-[#1E2530] bg-[#11151C] p-4 lg:col-span-5">
              <div className="flex items-center justify-between border-b border-[#1E2530] pb-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
                  <Flame className="h-3.5 w-3.5 text-[#FF4D6D]" />
                  Tail Stress-Test Simulator
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Pullback (-20% / 25%)', sol: -20, tvl: 25 },
                  { label: 'Flash Crash (-40% / 50%)', sol: -40, tvl: 50 },
                  { label: 'Black Swan (-60% / 75%)', sol: -60, tvl: 75 },
                ].map((p) => (
                  <button
                    key={p.label}
                    onClick={() => {
                      setSolShockPct(p.sol);
                      setLiquidityCrunchPct(p.tvl);
                    }}
                    className="rounded border border-[#1E2530] bg-[#090B0E] px-2 py-1 text-[11px] text-[#8B949E] hover:border-[#FF4D6D]/50 hover:text-[#E6EDF3]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="space-y-3 text-xs">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[#8B949E]">
                    <span>SOL Drawdown Shock</span>
                    <span className="font-mono text-[#FF4D6D]">{solShockPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={-70}
                    max={0}
                    step={5}
                    value={solShockPct}
                    onChange={(e) => setSolShockPct(Number(e.target.value))}
                    className="w-full accent-[#FF4D6D]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#8B949E]">
                    <span>DEX Pool TVL Withdrawal Crunch</span>
                    <span className="font-mono text-[#F5A623]">{liquidityCrunchPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={85}
                    step={5}
                    value={liquidityCrunchPct}
                    onChange={(e) => setLiquidityCrunchPct(Number(e.target.value))}
                    className="w-full accent-[#F5A623]"
                  />
                </label>
              </div>

              {stress && (
                <div className="space-y-2 rounded-md border border-[#FF4D6D]/30 bg-[#090B0E] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#8B949E]">Mark-to-Market Beta Loss</span>
                    <span className="font-mono text-[#FF4D6D]">
                      -{fmtUsd(stress.projectedMarketLossUsd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#8B949E]">Stressed Exit Slippage Haircut</span>
                    <span className="font-mono text-[#F5A623]">
                      -{fmtUsd(stress.projectedLiquidationHaircutUsd)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[#1E2530] pt-2 font-semibold">
                    <span className="flex items-center gap-1.5 text-[#E6EDF3]">
                      <AlertOctagon className="h-3.5 w-3.5 text-[#FF4D6D]" />
                      Total Combined Stress Loss
                    </span>
                    <span className="font-mono text-[#FF4D6D]">
                      -{fmtUsd(stress.totalStressLossUsd)} (-{stress.totalStressLossPct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] text-[#8B949E]">
                    <span>Net Stressed Liquidation Value</span>
                    <span className="font-mono text-[#E6EDF3]">
                      {fmtUsd(stress.stressedValueUsd)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
