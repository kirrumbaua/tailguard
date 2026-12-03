'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  ExternalLink,
  Flame,
  PlusCircle,
  Route,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ScoredPool } from '@/lib/coingecko';
import { fmtPrice, fmtUsd, gradeMeta } from '@/lib/format';
import {
  computeConstantProductImpact,
  computePositionSizing,
} from '@/lib/quant/risk';

const SOL_MINT = 'So11111111111111111111111111111111111111112';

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

const STORAGE_KEY = 'tailguard_paper_trades_v1';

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
  const [dexFeePct, setDexFeePct] = useState(0.25);

  const [realizedAtrPct, setRealizedAtrPct] = useState<number | null>(null);
  const [annualizedVolPct, setAnnualizedVolPct] = useState<number>(120);
  const [loadedOhlcvAddr, setLoadedOhlcvAddr] = useState<string>('');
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

  // Fetch pool hourly OHLCV for realized ATR & volatility scaling
  useEffect(() => {
    if (!pool) return;
    let cancelled = false;
    fetch(`/api/pools/${encodeURIComponent(pool.address)}/ohlcv?timeframe=hour&limit=168`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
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
      dexFeePct: dexFeePct / 100,
      annualizedVolPct: annualizedVolPct / 100,
      targetAnnualVolPct: 0.45,
    });
  }, [pool, equityUsd, riskPct, stopLossPct, maxImpactPct, dexFeePct, annualizedVolPct]);

  const impactChartData = useMemo(() => {
    if (!pool) return [];
    const sizes = [500, 1000, 2500, 5000, 10000, 25000, 50000];
    return sizes.map((s) => {
      const impact = computeConstantProductImpact(s, pool.reserveUsd) * 100;
      return {
        label: s >= 1000 ? `$${s / 1000}K` : `$${s}`,
        orderUsd: s,
        impactPct: Number(impact.toFixed(2)),
      };
    });
  }, [pool]);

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
        // Fallback cleanly to server Devnet signer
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
      <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-8 text-center text-xs text-[#8B949E]">
        Loading live Solana pool data...
      </div>
    );
  }

  const gm = gradeMeta(pool.risk.grade);

  return (
    <div className="space-y-4">
      {/* Pool Selector Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
              Target Execution Pool
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <span className="text-sm font-semibold text-[#E6EDF3]">{pool.name}</span>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${gm.textClass} ${gm.bgClass} ${gm.borderClass}`}
              >
                TailRisk {pool.risk.score}/100
              </span>
              <span className="font-mono text-xs text-[#8B949E]">
                TVL {fmtUsd(pool.reserveUsd, true)} · {fmtPrice(pool.priceUsd)}
              </span>
            </div>
          </div>
        </div>

        <select
          value={pool.address}
          onChange={(e) => {
            const next = pools.find((p) => p.address === e.target.value);
            if (next) onSelectPool(next);
          }}
          className="rounded-md border border-[#1E2530] bg-[#090B0E] px-3 py-1.5 text-xs text-[#E6EDF3] focus:border-[#00E5A0] focus:outline-none"
        >
          {pools.map((p) => (
            <option key={p.address} value={p.address}>
              {p.name} ({p.dex} · TVL {fmtUsd(p.reserveUsd, true)} · Score {p.risk.score})
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Controls */}
        <div className="space-y-4 rounded-lg border border-[#1E2530] bg-[#11151C] p-4 lg:col-span-4">
          <div className="flex items-center justify-between border-b border-[#1E2530] pb-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
              3-Constraint Risk Parameters
            </h3>
            <span className="font-mono text-[11px] text-[#8B949E]">
              {ohlcvLoading ? 'Syncing ATR...' : `Ann. Vol ${annualizedVolPct.toFixed(0)}%`}
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <div className="flex justify-between text-[#8B949E]">
                <span>Account Equity (USD)</span>
                <span className="font-mono text-[#E6EDF3]">{fmtUsd(equityUsd)}</span>
              </div>
              <input
                type="number"
                min={100}
                step={500}
                value={equityUsd}
                onChange={(e) => setEquityUsd(Math.max(100, Number(e.target.value) || 0))}
                className="w-full rounded border border-[#1E2530] bg-[#090B0E] px-2.5 py-1.5 font-mono text-[#E6EDF3] focus:border-[#00E5A0] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[#8B949E]">
                <span>Risk Per Trade (% of Equity)</span>
                <span className="font-mono text-[#E6EDF3]">{riskPct.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={5}
                step={0.25}
                value={riskPct}
                onChange={(e) => setRiskPct(Number(e.target.value))}
                className="w-full accent-[#00E5A0]"
              />
            </label>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[#8B949E]">
                <span>Stop-Loss Distance (%)</span>
                <span className="font-mono text-[#E6EDF3]">{stopLossPct.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={3}
                max={40}
                step={0.5}
                value={stopLossPct}
                onChange={(e) => setStopLossPct(Number(e.target.value))}
                className="w-full accent-[#00E5A0]"
              />
              {realizedAtrPct !== null && (
                <button
                  type="button"
                  onClick={() =>
                    setStopLossPct(
                      Math.min(40, Math.max(3, Math.round(realizedAtrPct * 1.5 * 2) / 2))
                    )
                  }
                  className="mt-1 rounded border border-[#1E2530] bg-[#161B24] px-2 py-1 font-mono text-[10px] text-[#00E5A0] hover:border-[#00E5A0]/50"
                >
                  Use 1.5× Live Hourly ATR ({(realizedAtrPct * 1.5).toFixed(1)}%)
                </button>
              )}
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-[#8B949E]">
                <span>Max Entry Price Impact Cap (%)</span>
                <span className="font-mono text-[#E6EDF3]">{maxImpactPct.toFixed(2)}%</span>
              </div>
              <input
                type="range"
                min={0.25}
                max={5}
                step={0.25}
                value={maxImpactPct}
                onChange={(e) => setMaxImpactPct(Number(e.target.value))}
                className="w-full accent-[#F5A623]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[#8B949E]">
                <span>Assumed DEX Fee Tier (%)</span>
                <span className="font-mono text-[#E6EDF3]">{dexFeePct.toFixed(2)}%</span>
              </div>
              <select
                value={dexFeePct}
                onChange={(e) => setDexFeePct(Number(e.target.value))}
                className="w-full rounded border border-[#1E2530] bg-[#090B0E] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
              >
                <option value={0.05}>0.05% (Tight CLMM)</option>
                <option value={0.25}>0.25% (Raydium / Orca Std)</option>
                <option value={0.3}>0.30% (CPMM)</option>
                <option value={1.0}>1.00% (Volatile / Meme)</option>
              </select>
            </label>
          </div>
        </div>

        {/* Right Output: Safe Size Hero, 3 Constraint Cards, Chart, Jupiter & Devnet */}
        <div className="space-y-4 lg:col-span-8">
          {/* Hero Recommendation + 3 Constraints */}
          <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2530] pb-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                  Recommended Safe Position Size
                </div>
                <div className="mt-1 flex items-baseline gap-3">
                  <span className="font-mono text-3xl font-bold tabular-nums text-[#00E5A0]">
                    {fmtUsd(sizing.recommendedUsd)}
                  </span>
                  <span className="rounded border border-[#F5A623]/40 bg-[#F5A623]/10 px-2 py-0.5 font-mono text-[11px] text-[#F5A623]">
                    Binding Cap: {sizing.bindingConstraint.replace('_', ' ')}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleLogPaperTrade}
                  className="flex items-center gap-1.5 rounded-md bg-[#00E5A0] px-3 py-2 text-xs font-semibold text-[#090B0E] hover:bg-[#00E5A0]/90"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Log Paper Trade
                </button>
                <button
                  onClick={handleAttestDevnet}
                  disabled={attestState.loading}
                  className="flex items-center gap-1.5 rounded-md border border-[#1E2530] bg-[#161B24] px-3 py-2 text-xs font-medium text-[#E6EDF3] hover:border-[#00E5A0]/50 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#00E5A0]" />
                  {attestState.loading ? 'Attesting...' : 'Attest on Solana Devnet'}
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                {
                  key: 'RISK_BUDGET',
                  title: '1. Risk Budget Cap',
                  val: sizing.riskBudgetMaxUsd,
                  sub: `${riskPct}% risk ÷ ${stopLossPct}% stop`,
                },
                {
                  key: 'VOLATILITY_CAP',
                  title: '2. Volatility Cap',
                  val: sizing.volScaledMaxUsd,
                  sub: `Scaled to ${annualizedVolPct.toFixed(0)}% ann. vol`,
                },
                {
                  key: 'POOL_LIQUIDITY',
                  title: '3. Pool Depth Cap',
                  val: sizing.liquidityCapMaxUsd,
                  sub: `Max ${maxImpactPct}% impact on ${fmtUsd(pool.reserveUsd, true)} TVL`,
                },
              ].map((c) => {
                const isBinding = sizing.bindingConstraint === c.key;
                return (
                  <div
                    key={c.key}
                    className={`rounded-md border p-3 ${
                      isBinding
                        ? 'border-[#00E5A0]/60 bg-[#00E5A0]/5'
                        : 'border-[#1E2530] bg-[#090B0E]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#8B949E]">
                      <span>{c.title}</span>
                      {isBinding && (
                        <span className="font-mono text-[10px] font-semibold text-[#00E5A0]">
                          BINDING
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E6EDF3]">
                      {fmtUsd(c.val)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#8B949E]">{c.sub}</div>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-[#1E2530] pt-3 text-xs sm:grid-cols-4">
              <div>
                <span className="text-[#8B949E]">Entry Impact: </span>
                <span className="font-mono text-[#E6EDF3]">
                  {sizing.entryImpactPct.toFixed(2)}%
                </span>
              </div>
              <div>
                <span className="text-[#8B949E]">Stressed Exit: </span>
                <span className="font-mono text-[#F5A623]">
                  {sizing.exitImpactPct.toFixed(2)}%
                </span>
              </div>
              <div>
                <span className="text-[#8B949E]">Round-Trip Drag: </span>
                <span className="font-mono text-[#E6EDF3]">
                  {fmtUsd(sizing.modeledRoundTripDragUsd)}
                </span>
              </div>
              <div>
                <span className="text-[#8B949E]">Stop + Slippage Loss: </span>
                <span className="font-mono text-[#FF4D6D]">
                  {fmtUsd(sizing.maxLossAtStopWithSlippageUsd)}
                </span>
              </div>
            </div>

            {/* Devnet Attestation Output */}
            {(attestState.result || attestState.error) && (
              <div className="mt-3 rounded-md border border-[#1E2530] bg-[#090B0E] p-3 text-xs">
                {attestState.error ? (
                  <span className="text-[#FF4D6D]">{attestState.error}</span>
                ) : attestState.result?.attestedOnChain && attestState.result.explorerUrl ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[#00E5A0]">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Solana Devnet Memo Confirmed</span>
                    </div>
                    <a
                      href={attestState.result.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[#00E5A0] underline"
                    >
                      View Tx ({attestState.result.signature?.slice(0, 8)}...)
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="text-[#F5A623]">
                      Public Devnet faucet temporarily rate-limited ({attestState.result?.reason}).
                      Connect Phantom on Devnet to sign directly, or verify memo payload:
                    </div>
                    <pre className="overflow-x-auto rounded bg-[#11151C] p-2 font-mono text-[11px] text-[#E6EDF3]">
                      {attestState.result?.memoPayload}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Chart + Live Jupiter Verification */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-4 md:col-span-7">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
                Order Size vs Price Impact (%)
              </div>
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={impactChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E2530" />
                    <XAxis
                      dataKey="label"
                      stroke="#8B949E"
                      fontSize={11}
                      tickLine={false}
                    />
                    <YAxis
                      stroke="#8B949E"
                      fontSize={11}
                      tickLine={false}
                      unit="%"
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#090B0E',
                        borderColor: '#1E2530',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="impactPct" radius={[3, 3, 0, 0]}>
                      {impactChartData.map((entry) => (
                        <Cell
                          key={entry.label}
                          fill={
                            entry.impactPct <= maxImpactPct
                              ? '#00E5A0'
                              : entry.impactPct <= 5
                              ? '#F5A623'
                              : '#FF4D6D'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-[#1E2530] bg-[#11151C] p-4 md:col-span-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
                    <Route className="h-3.5 w-3.5 text-[#00E5A0]" />
                    Live Jupiter Route Check
                  </div>
                </div>
                <p className="text-xs text-[#8B949E]">
                  Cross-check modeled single-pool impact ({sizing.entryImpactPct.toFixed(2)}%)
                  against live Solana aggregated liquidity for{' '}
                  <span className="font-mono text-[#E6EDF3]">
                    {fmtUsd(Math.max(10, sizing.recommendedUsd))}
                  </span>
                  .
                </p>

                {jupState.routeLabels && (
                  <div className="space-y-1.5 rounded border border-[#1E2530] bg-[#090B0E] p-2.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#8B949E]">Jupiter Impact:</span>
                      <span className="font-mono font-semibold text-[#00E5A0]">
                        {(jupState.priceImpactPct || 0).toFixed(3)}%
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8B949E]">DEX Venues:</span>
                      <span className="font-mono text-right text-[#E6EDF3]">
                        {jupState.routeLabels.slice(0, 3).join(' → ') || 'Direct'}
                      </span>
                    </div>
                  </div>
                )}

                {jupState.error && (
                  <div className="rounded border border-[#F5A623]/30 bg-[#F5A623]/10 p-2 text-xs text-[#F5A623]">
                    {jupState.error}
                  </div>
                )}
              </div>

              <button
                onClick={verifyJupiterRoute}
                disabled={jupState.loading}
                className="mt-3 w-full rounded-md border border-[#00E5A0]/40 bg-[#00E5A0]/10 px-3 py-2 text-xs font-semibold text-[#00E5A0] hover:bg-[#00E5A0]/20 disabled:opacity-50"
              >
                {jupState.loading ? 'Querying Jupiter Mainnet...' : 'Verify Live Jupiter Quote'}
              </button>
            </div>
          </div>

          {/* Paper Trading Risk Ledger */}
          <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
                <Flame className="h-3.5 w-3.5 text-[#F5A623]" />
                Paper Execution Ledger ({paperTrades.length})
              </div>
              <span className="text-[11px] text-[#8B949E]">
                Saved locally · Marked to live CoinGecko pool prices
              </span>
            </div>

            {paperTrades.length === 0 ? (
              <div className="rounded border border-dashed border-[#1E2530] py-6 text-center text-xs text-[#8B949E]">
                No paper trades logged yet. Click &ldquo;Log Paper Trade&rdquo; above to track
                discipline under liquidity caps.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1E2530] text-[11px] text-[#8B949E]">
                      <th className="py-2 pr-3">Pool</th>
                      <th className="py-2 pr-3 text-right">Size</th>
                      <th className="py-2 pr-3 text-right">Entry</th>
                      <th className="py-2 pr-3 text-right">Mark / Exit</th>
                      <th className="py-2 pr-3 text-right">PnL</th>
                      <th className="py-2 pr-3">Cap</th>
                      <th className="py-2 text-right">Manage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E2530]/60">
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
                        <tr key={t.id}>
                          <td className="py-2 pr-3 font-medium text-[#E6EDF3]">
                            {t.poolName}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono tabular-nums">
                            {fmtUsd(t.sizeUsd)}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono tabular-nums">
                            {fmtPrice(t.entryPriceUsd)}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono tabular-nums">
                            {fmtPrice(mark)}
                          </td>
                          <td
                            className={`py-2 pr-3 text-right font-mono tabular-nums ${
                              pnlUsd >= 0 ? 'text-[#00E5A0]' : 'text-[#FF4D6D]'
                            }`}
                          >
                            {pnlUsd >= 0 ? '+' : ''}
                            {fmtUsd(pnlUsd)} ({pnlPct.toFixed(2)}%)
                          </td>
                          <td className="py-2 pr-3 font-mono text-[10px] text-[#8B949E]">
                            {t.bindingConstraint}
                          </td>
                          <td className="py-2 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {t.status === 'OPEN' ? (
                                <button
                                  onClick={() => closePaperTrade(t.id)}
                                  className="rounded border border-[#1E2530] bg-[#090B0E] px-2 py-0.5 text-[11px] text-[#E6EDF3] hover:border-[#00E5A0]"
                                >
                                  Close
                                </button>
                              ) : (
                                <span className="font-mono text-[10px] text-[#8B949E]">
                                  CLOSED
                                </span>
                              )}
                              <button
                                onClick={() => deletePaperTrade(t.id)}
                                className="text-[#8B949E] hover:text-[#FF4D6D]"
                                title="Remove paper trade"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
