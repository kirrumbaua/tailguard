'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Layers, Sparkles } from 'lucide-react';
import { ScoredPool } from '@/lib/coingecko';
import { fmtPrice, fmtUsd } from '@/lib/format';
import { simulateClmmPosition } from '@/lib/quant/clmm';
import { OhlcvCandle } from '@/lib/quant/types';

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
  const [feeRatePct, setFeeRatePct] = useState(0.25);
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

    fetch(`/api/pools/${encodeURIComponent(pool.address)}/ohlcv?timeframe=${tf}&limit=${limit}`)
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
      feeRate: feeRatePct / 100,
      poolTvlUsd: Math.max(depositUsd, pool.reserveUsd),
      isFullRange: isFull,
    });
  }, [pool, candles, depositUsd, rangePreset, feeRatePct]);

  const chartData = useMemo(() => {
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
      <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-8 text-center text-xs text-[#8B949E]">
        Select a pool in the Scanner to simulate CLMM LP performance.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-[#1E2530] bg-[#11151C] p-4">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wider text-[#8B949E]">
              Solana Pool
            </label>
            <select
              value={pool.address}
              onChange={(e) => {
                const next = pools.find((p) => p.address === e.target.value);
                if (next) onSelectPool(next);
              }}
              className="rounded-md border border-[#1E2530] bg-[#090B0E] px-2.5 py-1.5 text-[#E6EDF3]"
            >
              {pools.map((p) => (
                <option key={p.address} value={p.address}>
                  {p.name} ({p.dex} · TVL {fmtUsd(p.reserveUsd, true)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wider text-[#8B949E]">
              LP Deposit ($)
            </label>
            <input
              type="number"
              min={100}
              step={500}
              value={depositUsd}
              onChange={(e) => setDepositUsd(Math.max(100, Number(e.target.value) || 0))}
              className="w-28 rounded-md border border-[#1E2530] bg-[#090B0E] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wider text-[#8B949E]">
              Price Range Preset
            </label>
            <div className="flex gap-1">
              {(
                [
                  { id: '10', label: '±10%' },
                  { id: '25', label: '±25%' },
                  { id: '50', label: '±50%' },
                  { id: 'full', label: 'Full' },
                ] as const
              ).map((rp) => (
                <button
                  key={rp.id}
                  onClick={() => setRangePreset(rp.id)}
                  className={`rounded px-2.5 py-1.5 font-mono text-xs transition ${
                    rangePreset === rp.id
                      ? 'bg-[#00E5A0] font-semibold text-[#090B0E]'
                      : 'border border-[#1E2530] bg-[#090B0E] text-[#8B949E] hover:text-[#E6EDF3]'
                  }`}
                >
                  {rp.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wider text-[#8B949E]">
              Fee Tier
            </label>
            <select
              value={feeRatePct}
              onChange={(e) => setFeeRatePct(Number(e.target.value))}
              className="rounded-md border border-[#1E2530] bg-[#090B0E] px-2.5 py-1.5 font-mono text-[#E6EDF3]"
            >
              <option value={0.05}>0.05%</option>
              <option value={0.25}>0.25%</option>
              <option value={0.3}>0.30%</option>
              <option value={1.0}>1.00%</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] uppercase tracking-wider text-[#8B949E]">
              Window
            </label>
            <div className="flex gap-1">
              {(
                [
                  { id: '7d_hour', label: '7D Hourly' },
                  { id: '30d_day', label: '30D Daily' },
                ] as const
              ).map((lb) => (
                <button
                  key={lb.id}
                  onClick={() => setLookback(lb.id)}
                  className={`rounded px-2.5 py-1.5 text-xs transition ${
                    lookback === lb.id
                      ? 'border border-[#00E5A0]/50 bg-[#00E5A0]/10 text-[#00E5A0]'
                      : 'border border-[#1E2530] bg-[#090B0E] text-[#8B949E] hover:text-[#E6EDF3]'
                  }`}
                >
                  {lb.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {backtest && (
          <div className="font-mono text-xs text-[#8B949E]">
            Concentration: <span className="text-[#E6EDF3]">{backtest.concentrationMultiplier}x</span> · Range{' '}
            <span className="text-[#E6EDF3]">
              [{fmtPrice(backtest.lowerPrice)} – {fmtPrice(backtest.upperPrice)}]
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF4D6D]/40 bg-[#FF4D6D]/10 px-4 py-3 text-xs text-[#FF4D6D]">
          {error}
        </div>
      )}

      {loading && !backtest ? (
        <div className="rounded-lg border border-[#1E2530] bg-[#11151C] py-12 text-center text-xs text-[#8B949E]">
          Loading CoinGecko OHLCV history & simulating concentrated liquidity curve...
        </div>
      ) : backtest ? (
        <>
          {/* Verdict Banner */}
          <div
            className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${
              backtest.netVsHodlUsd >= 0
                ? 'border-[#00E5A0]/40 bg-[#00E5A0]/10 text-[#00E5A0]'
                : 'border-[#FF4D6D]/40 bg-[#FF4D6D]/10 text-[#FF4D6D]'
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>{backtest.verdict}</span>
          </div>

          {/* 5 KPI Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                Time In Range
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#E6EDF3]">
                {backtest.timeInRangePct.toFixed(1)}%
              </div>
              <div className="mt-0.5 text-[11px] text-[#8B949E]">
                {candles.length} candles checked
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                Est. Gross Fees
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#00E5A0]">
                +{fmtUsd(backtest.totalFeesUsd)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#8B949E]">
                Pool share {(backtest.poolShareUsed * 100).toFixed(2)}%
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                Impermanent Loss
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#FF4D6D]">
                {fmtUsd(backtest.finalIlUsd)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#8B949E]">
                {backtest.finalIlPct.toFixed(2)}% vs HODL
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                Net LP vs HODL
              </div>
              <div
                className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                  backtest.netVsHodlUsd >= 0 ? 'text-[#00E5A0]' : 'text-[#FF4D6D]'
                }`}
              >
                {backtest.netVsHodlUsd >= 0 ? '+' : ''}
                {fmtUsd(backtest.netVsHodlUsd)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#8B949E]">
                Final {fmtUsd(backtest.finalLpTotalUsd)} vs {fmtUsd(backtest.finalHodlUsd)}
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8B949E]">
                Max LP Drawdown
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F5A623]">
                -{backtest.maxDrawdownPct.toFixed(2)}%
              </div>
              <div className="mt-0.5 text-[11px] text-[#8B949E]">
                Net ROI {backtest.netReturnPct.toFixed(2)}%
              </div>
            </div>
          </div>

          {/* Dual Charts */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
                  <Layers className="h-3.5 w-3.5 text-[#00E5A0]" />
                  CLMM Net Equity vs 50/50 HODL
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[#8B949E]">
                  <span className="text-[#00E5A0]">— CLMM + Fees</span>
                  <span className="text-[#7DD3FC]">— HODL</span>
                  <span className="text-[#F5A623]">-- LP Ex-Fees</span>
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E2530" />
                    <XAxis
                      dataKey="label"
                      stroke="#8B949E"
                      fontSize={10}
                      minTickGap={24}
                    />
                    <YAxis
                      stroke="#8B949E"
                      fontSize={10}
                      domain={['auto', 'auto']}
                      tickFormatter={(v) => `$${Math.round(v)}`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#090B0E',
                        borderColor: '#1E2530',
                        fontSize: '12px',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="lpTotalUsd"
                      name="CLMM Net ($)"
                      stroke="#00E5A0"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="hodlUsd"
                      name="HODL ($)"
                      stroke="#7DD3FC"
                      strokeWidth={1.75}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="lpNoFeesUsd"
                      name="LP Ex-Fees ($)"
                      stroke="#F5A623"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2530] bg-[#11151C] p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
                  Spot Price vs Active Liquidity Band
                </div>
                <div className="text-[11px] text-[#00E5A0]">
                  Shaded = Earning Fees
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E2530" />
                    <XAxis
                      dataKey="label"
                      stroke="#8B949E"
                      fontSize={10}
                      minTickGap={24}
                    />
                    <YAxis
                      stroke="#8B949E"
                      fontSize={10}
                      domain={['auto', 'auto']}
                      tickFormatter={(v) =>
                        Number(v) < 0.01 ? Number(v).toFixed(5) : Number(v).toFixed(2)
                      }
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#090B0E',
                        borderColor: '#1E2530',
                        fontSize: '12px',
                      }}
                    />
                    {rangePreset !== 'full' && (
                      <ReferenceArea
                        y1={backtest.lowerPrice}
                        y2={backtest.upperPrice}
                        fill="#00E5A0"
                        fillOpacity={0.09}
                      />
                    )}
                    {rangePreset !== 'full' && (
                      <ReferenceLine
                        y={backtest.upperPrice}
                        stroke="#00E5A0"
                        strokeDasharray="3 3"
                        strokeOpacity={0.6}
                      />
                    )}
                    {rangePreset !== 'full' && (
                      <ReferenceLine
                        y={backtest.lowerPrice}
                        stroke="#00E5A0"
                        strokeDasharray="3 3"
                        strokeOpacity={0.6}
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="price"
                      name="Pool Price ($)"
                      stroke="#E6EDF3"
                      strokeWidth={2}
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
