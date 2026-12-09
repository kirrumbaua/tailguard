'use client';

import { useEffect, useMemo, useState } from 'react';
import NumberFlow, { NumberFlowGroup } from '@number-flow/react';
import {
  Check,
  ChevronDown,
  ExternalLink,
  RefreshCw,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import CandlestickChart, { ChartPriceLine } from '@/components/CandlestickChart';
import { PairAvatar } from '@/components/TokenAvatar';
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
import { Slider } from '@/components/ui/slider';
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
import { fmtBps, fmtPrice, fmtUsd, gradeMeta } from '@/lib/format';
import { computeExecutableBasis } from '@/lib/quant/basis';
import {
  computeConstantProductImpact,
  computePositionSizing,
} from '@/lib/quant/risk';
import { OhlcvCandle } from '@/lib/quant/types';
import { cn } from '@/lib/utils';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

interface LadderRow {
  clipUsd: number;
  priceImpactPct: number | null;
  outAmount: string | null;
  routeLabels: string[];
  error: string | null;
}

interface SwapBuildResult {
  quoted: boolean;
  txBuilt: boolean;
  priceImpactPct: number;
  routeLabels: string[];
  outAmount?: string;
  txBytes?: number;
  computeUnitLimit?: number | null;
  prioritizationFeeLamports?: number | null;
  simulationSlot?: number | null;
  transactionVersion?: string | number;
  simulationError?: unknown;
  simulatedFor?: string;
  swapTransaction?: string;
}

interface TrancheExecution {
  index: number;
  clipUsd: number;
  status: 'PENDING' | 'SIMULATED' | 'FILLED';
  signature?: string;
  explorerUrl?: string;
  routeLabels?: string[];
  priceImpactPct?: number;
  simulationSlot?: number | null;
  txBytes?: number;
  computeUnitLimit?: number | null;
}

interface PositionSizerTabProps {
  pools: ScoredPool[];
  selectedPool: ScoredPool | null;
  solPriceUsd: number;
  walletAddress: string | null;
  theme: 'light' | 'dark';
  onSelectPool: (pool: ScoredPool) => void;
  onConnectWallet: () => void;
  onExecuteSwap: (
    swapTransactionBase64: string
  ) => Promise<{ signature: string; explorerUrl: string }>;
}

function bindingLabel(constraint: string): string {
  if (constraint === 'POOL_LIQUIDITY') return 'pool liquidity';
  if (constraint === 'VOLATILITY_CAP') return '7-day volatility';
  return 'risk budget';
}

export default function PositionSizerTab({
  pools,
  selectedPool,
  solPriceUsd,
  walletAddress,
  theme,
  onSelectPool,
  onConnectWallet,
  onExecuteSwap,
}: PositionSizerTabProps) {
  const pool = selectedPool || pools[0] || null;

  const [payAsset, setPayAsset] = useState<'USDC' | 'SOL'>('USDC');
  const [equityUsd, setEquityUsd] = useState(25_000);
  const [riskPct, setRiskPct] = useState(2.0);
  const [stopLossPct, setStopLossPct] = useState(12.0);
  const [maxImpactPct, setMaxImpactPct] = useState(1.0);
  const [dexFeePct, setDexFeePct] = useState('0.25');
  const [targetOrderUsd, setTargetOrderUsd] = useState(10_000);
  const [showRiskParams, setShowRiskParams] = useState(false);

  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [realizedAtrPct, setRealizedAtrPct] = useState<number | null>(null);
  const [annualizedVolPct, setAnnualizedVolPct] = useState<number>(120);
  const [loadedOhlcvAddr, setLoadedOhlcvAddr] = useState('');
  const ohlcvLoading = Boolean(pool && loadedOhlcvAddr !== pool.address);

  const [ladderByKey, setLadderByKey] = useState<
    Record<string, { rows: LadderRow[]; error: string | null }>
  >({});
  const [trancheResultsByKey, setTrancheResultsByKey] = useState<
    Record<string, Record<number, TrancheExecution>>
  >({});
  const [activeTrancheBusy, setActiveTrancheBusy] = useState<number | null>(null);
  const [execFeedback, setExecFeedback] = useState<{
    key: string;
    error: string | null;
    notice: string | null;
  } | null>(null);

  const targetMint = useMemo(() => {
    if (!pool) return '';
    const payMint = payAsset === 'SOL' ? SOL_MINT : USDC_MINT;
    if (pool.baseMint && pool.baseMint !== payMint) return pool.baseMint;
    if (pool.quoteMint && pool.quoteMint !== payMint) return pool.quoteMint;
    return pool.baseMint || '';
  }, [pool, payAsset]);

  const effectiveInputMint = useMemo(() => {
    const preferred = payAsset === 'SOL' ? SOL_MINT : USDC_MINT;
    if (targetMint && targetMint === preferred) {
      return preferred === USDC_MINT ? SOL_MINT : USDC_MINT;
    }
    return preferred;
  }, [payAsset, targetMint]);

  const effectivePayLabel = effectiveInputMint === SOL_MINT ? 'SOL' : 'USDC';

  useEffect(() => {
    if (!pool) return;
    let cancelled = false;
    fetch(`/api/pools/${encodeURIComponent(pool.address)}/ohlcv?timeframe=hour&limit=168`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setCandles((data.candles || []) as OhlcvCandle[]);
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
      dexFeePct: Number(dexFeePct) / 100,
      annualizedVolPct: annualizedVolPct / 100,
      targetAnnualVolPct: 0.45,
    });
  }, [pool, equityUsd, riskPct, stopLossPct, maxImpactPct, dexFeePct, annualizedVolPct]);

  const safeClipUsd = Math.max(25, sizing?.recommendedUsd ?? 1_000);
  const gateTriggered = Boolean(sizing && targetOrderUsd > safeClipUsd * 1.01);
  const cleanTarget = Math.max(25, targetOrderUsd);
  const trancheCount = gateTriggered
    ? Math.min(10, Math.max(2, Math.ceil(cleanTarget / safeClipUsd)))
    : 1;

  const scheduleKey = `${pool?.address ?? ''}:${effectiveInputMint}:${targetOrderUsd}:${trancheCount}`;
  const trancheResults = useMemo(
    () => trancheResultsByKey[scheduleKey] || {},
    [trancheResultsByKey, scheduleKey]
  );
  const execError = execFeedback?.key === scheduleKey ? execFeedback.error : null;
  const execNotice = execFeedback?.key === scheduleKey ? execFeedback.notice : null;

  const ladderRequestKey = `${targetMint}:${effectivePayLabel}:${Math.max(
    50,
    Math.round(maxImpactPct * 150)
  )}`;
  const ladderEntry = ladderByKey[ladderRequestKey];
  const ladderRows = useMemo(() => ladderEntry?.rows || [], [ladderEntry]);
  const ladderError = ladderEntry?.error || null;
  const ladderLoading = Boolean(targetMint && !ladderEntry);

  useEffect(() => {
    if (!targetMint || ladderByKey[ladderRequestKey]) return;
    let cancelled = false;
    const qs = new URLSearchParams({
      outputMint: targetMint,
      payAsset: effectivePayLabel,
      solPriceUsd: String(solPriceUsd > 1 ? solPriceUsd : 100),
      slippageBps: String(Math.max(50, Math.round(maxImpactPct * 150))),
    });
    fetch(`/api/jupiter/ladder?${qs.toString()}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Impact ladder unavailable');
        return json;
      })
      .then((json) => {
        if (!cancelled) {
          setLadderByKey((prev) => ({
            ...prev,
            [ladderRequestKey]: {
              rows: (json.rows || []) as LadderRow[],
              error: null,
            },
          }));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLadderByKey((prev) => ({
            ...prev,
            [ladderRequestKey]: {
              rows: [],
              error: err instanceof Error ? err.message : 'Unable to fetch impact ladder',
            },
          }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [targetMint, effectivePayLabel, solPriceUsd, maxImpactPct, ladderRequestKey, ladderByKey]);

  const singleShotImpactPct = pool
    ? computeConstantProductImpact(targetOrderUsd, pool.reserveUsd) * 100
    : 0;

  const matchingLadderRow = useMemo(() => {
    if (ladderRows.length === 0) return null;
    const exact = ladderRows.find((r) => r.clipUsd === targetOrderUsd && r.priceImpactPct !== null);
    if (exact) return exact;
    const sorted = [...ladderRows]
      .filter((r) => r.priceImpactPct !== null)
      .sort((a, b) => Math.abs(a.clipUsd - targetOrderUsd) - Math.abs(b.clipUsd - targetOrderUsd));
    return sorted[0] || null;
  }, [ladderRows, targetOrderUsd]);

  const liveBasisComparison = useMemo(() => {
    if (!pool?.perpBasis) return null;
    const liveImpactPct =
      matchingLadderRow?.priceImpactPct !== null && matchingLadderRow?.priceImpactPct !== undefined
        ? matchingLadderRow.priceImpactPct
        : pool.risk.impact5kPct;
    return computeExecutableBasis({
      symbol: pool.perpBasis.symbol,
      dexPriceUsd: pool.priceUsd,
      dexImpactPct: liveImpactPct,
      dexFeePct: Number(dexFeePct) || 0.25,
      venues: pool.perpBasis.venues,
      maxSanityDivergencePct: 25,
    });
  }, [pool, matchingLadderRow, dexFeePct]);

  const tranches = useMemo(() => {
    const perClip = cleanTarget / trancheCount;
    return Array.from({ length: trancheCount }, (_, idx) => {
      const saved = trancheResults[idx];
      if (saved && Math.abs(saved.clipUsd - perClip) < 0.01) return saved;
      return {
        index: idx,
        clipUsd: perClip,
        status: 'PENDING' as const,
      };
    });
  }, [cleanTarget, trancheCount, trancheResults]);

  const perTrancheImpactPct =
    pool && tranches.length > 0
      ? computeConstantProductImpact(tranches[0].clipUsd, pool.reserveUsd) * 100
      : 0;

  const filledCount = tranches.filter((t) => t.status === 'FILLED').length;
  const filledUsd = tranches
    .filter((t) => t.status === 'FILLED')
    .reduce((acc, t) => acc + t.clipUsd, 0);
  const nextPendingTranche =
    tranches.find((t) => t.status !== 'FILLED') || tranches[tranches.length - 1];

  const priceLines = useMemo<ChartPriceLine[]>(() => {
    if (!pool || pool.priceUsd <= 0) return [];
    const stopPrice = pool.priceUsd * (1 - stopLossPct / 100);
    return [
      {
        price: pool.priceUsd,
        color: '#8a8a93',
        title: 'Spot',
        style: 'solid',
      },
      {
        price: stopPrice,
        color: '#e5484d',
        title: `Stop (-${stopLossPct.toFixed(1)}%)`,
        style: 'dashed',
      },
    ];
  }, [pool, stopLossPct]);

  async function requestTrancheBuild(
    clipUsd: number,
    includeUserWallet: boolean
  ): Promise<SwapBuildResult> {
    if (!targetMint || targetMint === effectiveInputMint) {
      throw new Error('Select a token pair distinct from the settlement asset.');
    }
    const solRef = solPriceUsd > 1 ? solPriceUsd : 100;
    const rawAmount =
      effectiveInputMint === SOL_MINT
        ? Math.max(1_000_000, Math.round((clipUsd / solRef) * 1e9))
        : Math.max(100_000, Math.round(clipUsd * 1e6));

    const res = await fetch('/api/jupiter/swap-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inputMint: effectiveInputMint,
        outputMint: targetMint,
        amountLamports: rawAmount,
        slippageBps: Math.max(50, Math.round(maxImpactPct * 150)),
        userPublicKey: includeUserWallet && walletAddress ? walletAddress : undefined,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Jupiter route builder unavailable');
    return json as SwapBuildResult;
  }

  async function handleSimulateTranche(trancheIdx: number) {
    const tranche = tranches[trancheIdx];
    if (!tranche) return;
    setActiveTrancheBusy(trancheIdx);
    setExecFeedback({ key: scheduleKey, error: null, notice: null });
    try {
      const built = await requestTrancheBuild(tranche.clipUsd, false);
      setTrancheResultsByKey((prev) => {
        const current = prev[scheduleKey] || {};
        return {
          ...prev,
          [scheduleKey]: {
            ...current,
            [trancheIdx]: {
              index: trancheIdx,
              clipUsd: tranche.clipUsd,
              status: current[trancheIdx]?.status === 'FILLED' ? 'FILLED' : 'SIMULATED',
              signature: current[trancheIdx]?.signature,
              explorerUrl: current[trancheIdx]?.explorerUrl,
              routeLabels: built.routeLabels,
              priceImpactPct: built.priceImpactPct,
              simulationSlot: built.simulationSlot,
              txBytes: built.txBytes,
              computeUnitLimit: built.computeUnitLimit,
            },
          },
        };
      });
      setExecFeedback({
        key: scheduleKey,
        error: null,
        notice: `Mainnet RPC verified Tranche ${trancheIdx + 1}/${tranches.length} (${fmtUsd(
          tranche.clipUsd
        )}) via ${built.routeLabels.slice(0, 2).join(' -> ') || 'Jupiter'} at ${fmtBps(
          built.priceImpactPct * 100
        )} live impact.`,
      });
    } catch (err) {
      setExecFeedback({
        key: scheduleKey,
        error: err instanceof Error ? err.message : 'Mainnet simulation failed',
        notice: null,
      });
    } finally {
      setActiveTrancheBusy(null);
    }
  }

  async function handleExecuteTranche(trancheIdx: number) {
    const tranche = tranches[trancheIdx];
    if (!tranche) return;
    if (!walletAddress) {
      onConnectWallet();
      return;
    }
    setActiveTrancheBusy(trancheIdx);
    setExecFeedback({ key: scheduleKey, error: null, notice: null });
    try {
      const built = await requestTrancheBuild(tranche.clipUsd, true);
      if (!built.txBuilt || !built.swapTransaction) {
        setTrancheResultsByKey((prev) => ({
          ...prev,
          [scheduleKey]: {
            ...(prev[scheduleKey] || {}),
            [trancheIdx]: {
              index: trancheIdx,
              clipUsd: tranche.clipUsd,
              status: 'SIMULATED',
              routeLabels: built.routeLabels,
              priceImpactPct: built.priceImpactPct,
              simulationSlot: built.simulationSlot,
              txBytes: built.txBytes,
              computeUnitLimit: built.computeUnitLimit,
            },
          },
        }));
        setExecFeedback({
          key: scheduleKey,
          error: `Connected wallet lacks sufficient ${effectivePayLabel} balance for ${fmtUsd(
            tranche.clipUsd
          )}. Run Simulate below to verify live mainnet execution without spending funds.`,
          notice: null,
        });
        return;
      }

      const tx = await onExecuteSwap(built.swapTransaction);
      setTrancheResultsByKey((prev) => ({
        ...prev,
        [scheduleKey]: {
          ...(prev[scheduleKey] || {}),
          [trancheIdx]: {
            index: trancheIdx,
            clipUsd: tranche.clipUsd,
            status: 'FILLED',
            signature: tx.signature,
            explorerUrl: tx.explorerUrl,
            routeLabels: built.routeLabels,
            priceImpactPct: built.priceImpactPct,
            simulationSlot: built.simulationSlot,
            txBytes: built.txBytes,
            computeUnitLimit: built.computeUnitLimit,
          },
        },
      }));
      setExecFeedback({
        key: scheduleKey,
        error: null,
        notice: `Tranche ${trancheIdx + 1}/${tranches.length} confirmed on Solana Mainnet.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Swap execution rejected';
      setExecFeedback({
        key: scheduleKey,
        error: /insufficient|funds|lamports|0x1/i.test(msg)
          ? `Insufficient ${effectivePayLabel} balance in connected wallet. Click Simulate to inspect the live mainnet RPC route without spending funds.`
          : msg,
        notice: null,
      });
    } finally {
      setActiveTrancheBusy(null);
    }
  }

  if (!pool || !sizing) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-border bg-card text-xs text-muted-foreground">
        Loading live Solana pool universe from CoinGecko...
      </div>
    );
  }

  return (
    <section aria-label="Split-tranche execution desk" className="flex flex-col gap-6">
      {/* Open-Canvas Pool Context + Hero Safe Clip Figure */}
      <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <PairAvatar
              baseSymbol={pool.baseSymbol}
              quoteSymbol={pool.quoteSymbol}
              baseImageUrl={pool.baseImageUrl}
              quoteImageUrl={pool.quoteImageUrl}
            />
            <Select
              value={pool.address}
              onValueChange={(addr) => {
                const found = pools.find((p) => p.address === addr);
                if (found) onSelectPool(found);
              }}
            >
              <SelectTrigger
                aria-label="Target Solana pool"
                className="h-9 min-w-[240px] rounded-lg border-border bg-card text-xs font-medium"
              >
                <SelectValue placeholder="Choose pool" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {pools.map((p) => (
                    <SelectItem key={p.address} value={p.address} className="text-xs">
                      {p.name} ({p.dex}, {fmtUsd(p.reserveUsd, true)} TVL)
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <span
              className={cn(
                'font-mono text-xs font-medium tabular-nums',
                gradeMeta(pool.risk.grade).textClass
              )}
            >
              Bipr {pool.risk.score}/100
            </span>

            <ToggleGroup
              type="single"
              value={effectivePayLabel}
              onValueChange={(val) => {
                if (val === 'USDC' || val === 'SOL') setPayAsset(val);
              }}
              spacing={0}
              className="rounded-lg border border-border bg-card p-0.5"
              aria-label="Settlement currency"
            >
              {(['USDC', 'SOL'] as const).map((asset) => (
                <ToggleGroupItem
                  key={asset}
                  value={asset}
                  size="sm"
                  className="h-7 cursor-pointer rounded-md px-2.5 font-mono text-xs font-normal text-muted-foreground data-[state=on]:bg-secondary data-[state=on]:font-medium data-[state=on]:text-foreground"
                >
                  {asset}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          <NumberFlowGroup>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Safe single-clip cap</span>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="text-[36px] font-medium leading-none tracking-[-0.03em] tabular-nums text-foreground sm:text-[42px]">
                  <NumberFlow
                    value={sizing.recommendedUsd}
                    prefix="$"
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  />
                </span>
                <span className="text-sm text-muted-foreground">
                  limited by {bindingLabel(sizing.bindingConstraint)}
                </span>
              </div>
            </div>
          </NumberFlowGroup>
        </div>

        {/* Single Primary + Single Secondary Action */}
        <div className="flex flex-wrap items-center gap-2.5">
          {walletAddress ? (
            <Button
              type="button"
              size="sm"
              disabled={activeTrancheBusy !== null || !nextPendingTranche}
              onClick={() =>
                nextPendingTranche && handleExecuteTranche(nextPendingTranche.index)
              }
              className="h-9 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Wallet className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              {activeTrancheBusy !== null
                ? 'Signing on Solana'
                : `Execute tranche ${(nextPendingTranche?.index ?? 0) + 1} (${fmtUsd(
                    nextPendingTranche?.clipUsd ?? safeClipUsd
                  )})`}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              onClick={onConnectWallet}
              className="h-9 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Wallet className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              Connect wallet to execute
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={activeTrancheBusy !== null || !nextPendingTranche}
            onClick={() =>
              nextPendingTranche && handleSimulateTranche(nextPendingTranche.index)
            }
            className="h-9 rounded-lg border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-secondary"
          >
            {activeTrancheBusy !== null
              ? 'Simulating'
              : `Simulate Tranche ${(nextPendingTranche?.index ?? 0) + 1}`}
          </Button>
        </div>
      </div>

      {/* Hairline-Divided 3-Constraint Matrix */}
      <div className="grid grid-cols-1 gap-y-4 border-y border-border py-4 sm:grid-cols-3 sm:divide-x sm:divide-border">
        {[
          {
            key: 'RISK_BUDGET',
            title: 'Risk budget cap',
            val: sizing.riskBudgetMaxUsd,
            sub: `${riskPct}% max loss across ${stopLossPct}% stop`,
          },
          {
            key: 'VOLATILITY_CAP',
            title: 'Volatility cap',
            val: sizing.volScaledMaxUsd,
            sub: `Scaled to ${annualizedVolPct.toFixed(0)}% 7-day annualized vol`,
          },
          {
            key: 'POOL_LIQUIDITY',
            title: 'Pool depth cap',
            val: sizing.liquidityCapMaxUsd,
            sub: `${maxImpactPct}% max impact on ${fmtUsd(pool.reserveUsd, true)} TVL`,
          },
        ].map((c, idx) => {
          const isBinding = sizing.bindingConstraint === c.key;
          return (
            <div
              key={c.key}
              className={cn(
                'flex flex-col gap-1',
                idx === 0 ? 'sm:pr-6' : idx === 1 ? 'sm:px-6' : 'sm:pl-6'
              )}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">{c.title}</span>
                {isBinding ? (
                  <span className="text-[11px] font-medium text-signal-warn">Active limit</span>
                ) : null}
              </div>
              <div className="font-mono text-xl font-medium tabular-nums text-foreground">
                {fmtUsd(c.val)}
              </div>
              <span className="text-xs text-muted-foreground">{c.sub}</span>
            </div>
          );
        })}
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Parameter Rail (Primary Order Sizing + Collapsible Risk Parameters) */}
        <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 lg:col-span-4">
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="target-order" className="text-xs font-medium text-foreground">
                Target order size (USD)
              </Label>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                Spot {fmtPrice(pool.priceUsd)}
              </span>
            </div>
            <Input
              id="target-order"
              name="targetOrderUsd"
              type="number"
              inputMode="decimal"
              min={50}
              step={500}
              value={targetOrderUsd}
              onChange={(e) => setTargetOrderUsd(Math.max(50, Number(e.target.value) || 0))}
              className="h-10 rounded-lg border-border bg-background font-mono text-sm font-medium tabular-nums"
            />
            <ToggleGroup
              type="single"
              value={[1_000, 5_000, 10_000, 25_000].includes(targetOrderUsd) ? String(targetOrderUsd) : ''}
              onValueChange={(val) => {
                const n = Number(val);
                if (n > 0) setTargetOrderUsd(n);
              }}
              spacing={1}
              className="grid w-full grid-cols-4 gap-1.5"
              aria-label="Target order size presets"
            >
              {[1_000, 5_000, 10_000, 25_000].map((preset) => (
                <ToggleGroupItem
                  key={preset}
                  value={String(preset)}
                  variant="outline"
                  size="sm"
                  className="h-8 cursor-pointer rounded-lg border-border bg-background/50 font-mono text-xs text-muted-foreground data-[state=on]:border-foreground/30 data-[state=on]:bg-secondary data-[state=on]:text-foreground"
                >
                  ${preset / 1000}K
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          {/* Order Plan + Explicit Jupiter Multi-Pool vs Single-Pool Stress Reconciliation */}
          <div className="flex flex-col gap-3 border-t border-border pt-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  'font-medium',
                  gateTriggered ? 'text-signal-warn' : 'text-signal-pos'
                )}
              >
                {gateTriggered
                  ? `Split into ${tranches.length} tranches (${fmtUsd(tranches[0]?.clipUsd ?? safeClipUsd)} each)`
                  : 'Fits in one clip'}
              </span>
            </div>

            <div className="grid grid-cols-2 divide-x divide-border border-y border-border py-2.5 font-mono text-[11px] tabular-nums">
              <div className="flex flex-col gap-0.5 pr-3">
                <span className="font-sans text-[11px] text-muted-foreground">
                  Jupiter multi-pool
                </span>
                <span
                  className={cn(
                    'text-xs font-medium',
                    matchingLadderRow && matchingLadderRow.priceImpactPct !== null
                      ? matchingLadderRow.priceImpactPct <= 0.5
                        ? 'text-signal-pos'
                        : matchingLadderRow.priceImpactPct <= maxImpactPct
                        ? 'text-signal-warn'
                        : 'text-signal-neg'
                      : 'text-muted-foreground'
                  )}
                >
                  {matchingLadderRow && matchingLadderRow.priceImpactPct !== null
                    ? `${fmtBps(matchingLadderRow.priceImpactPct * 100)} live`
                    : ladderLoading
                    ? 'Quoting'
                    : '--'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 pl-3">
                <span className="font-sans text-[11px] text-muted-foreground">
                  Single-pool bound
                </span>
                <span className="text-xs font-medium text-foreground">
                  {fmtBps(singleShotImpactPct * 100)} stress
                </span>
              </div>
            </div>

            <p className="leading-relaxed text-muted-foreground">
              {gateTriggered
                ? `Exceeds ${fmtUsd(safeClipUsd)} ${bindingLabel(
                    sizing.bindingConstraint
                  )} cap; ${tranches.length} clips hold ${pool.dex} stress to ${fmtBps(
                    perTrancheImpactPct * 100,
                    false,
                    0
                  )} per clip.`
                : `Fits all 3 constraints; clears in a single Jupiter v0 swap.`}
            </p>
          </div>

          {/* Compact Collapsible Secondary Risk Parameters */}
          <button
            type="button"
            aria-expanded={showRiskParams}
            onClick={() => setShowRiskParams((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between border-t border-border pt-3.5 text-left transition-colors hover:text-foreground"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                <SlidersHorizontal className="size-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
                Risk parameters
              </span>
              <span className="truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                {fmtUsd(equityUsd, true)} eq, {riskPct.toFixed(1)}% risk, -{stopLossPct.toFixed(0)}% stop, {Math.round(maxImpactPct * 100)} bps cap
              </span>
            </div>
            <ChevronDown
              className={cn(
                'size-3.5 shrink-0 text-muted-foreground transition-transform',
                showRiskParams && 'rotate-180'
              )}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>

          {showRiskParams ? (
            <div className="flex flex-col gap-4 pt-1">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="acct-equity" className="text-xs text-muted-foreground">
                  Account equity (USD)
                </Label>
                <Input
                  id="acct-equity"
                  name="equityUsd"
                  type="number"
                  inputMode="decimal"
                  min={500}
                  step={1000}
                  value={equityUsd}
                  onChange={(e) => setEquityUsd(Math.max(500, Number(e.target.value) || 0))}
                  className="h-9 rounded-lg border-border bg-background font-mono text-xs tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="risk-pct" className="text-xs text-muted-foreground">
                    Max loss per trade
                  </Label>
                  <span className="font-mono tabular-nums text-foreground">
                    {riskPct.toFixed(1)}% ({fmtUsd((equityUsd * riskPct) / 100)})
                  </span>
                </div>
                <Slider
                  id="risk-pct"
                  aria-label="Max loss per trade percentage"
                  min={0.25}
                  max={5}
                  step={0.25}
                  value={[riskPct]}
                  onValueChange={(v) => setRiskPct(v[0] ?? 2)}
                />
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="stop-loss-pct" className="text-xs text-muted-foreground">
                    Stop-loss distance
                  </Label>
                  <span className="font-mono tabular-nums text-foreground">
                    -{stopLossPct.toFixed(1)}%
                  </span>
                </div>
                <Slider
                  id="stop-loss-pct"
                  aria-label="Stop-loss distance percentage"
                  min={3}
                  max={35}
                  step={0.5}
                  value={[stopLossPct]}
                  onValueChange={(v) => setStopLossPct(v[0] ?? 12)}
                />
                {realizedAtrPct !== null && realizedAtrPct > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setStopLossPct(
                        Math.min(35, Math.max(3, Math.round(realizedAtrPct * 1.5 * 2) / 2))
                      )
                    }
                    className="h-8 w-full justify-between rounded-lg border-border bg-background/60 px-3 text-xs font-normal text-muted-foreground hover:text-foreground"
                  >
                    <span>Apply 1.5x live 14h ATR</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {(realizedAtrPct * 1.5).toFixed(1)}%
                    </span>
                  </Button>
                ) : null}
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="max-impact-pct" className="text-xs text-muted-foreground">
                    Max slippage cap
                  </Label>
                  <span className="font-mono tabular-nums text-foreground">
                    {maxImpactPct.toFixed(2)}%
                  </span>
                </div>
                <Slider
                  id="max-impact-pct"
                  aria-label="Max slippage impact percentage"
                  min={0.25}
                  max={5}
                  step={0.25}
                  value={[maxImpactPct]}
                  onValueChange={(v) => setMaxImpactPct(v[0] ?? 1.0)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="dex-fee" className="text-xs text-muted-foreground">
                    Pool fee tier
                  </Label>
                  <Select value={dexFeePct} onValueChange={setDexFeePct}>
                    <SelectTrigger
                      id="dex-fee"
                      className="h-9 rounded-lg border-border bg-background font-mono text-xs"
                    >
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
                <div className="flex flex-col justify-between border-l border-border pl-3 py-1">
                  <span className="text-[11px] text-muted-foreground">7d annualized vol</span>
                  <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                    {ohlcvLoading ? 'Syncing' : `${annualizedVolPct.toFixed(0)}%`}
                  </span>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Right Execution Stack: Ladder + Split-Tranche Queue BOTH Above the Fold, Chart Below */}
        <div className="flex flex-col gap-5 lg:col-span-8">
          {/* Live Perp Basis vs Jupiter Execution Drag (only for perp-matched tokens) */}
          {liveBasisComparison ? (
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-2.5 text-xs">
                <span className="font-medium text-foreground">
                  Executable basis check ({liveBasisComparison.symbol} DEX vs {liveBasisComparison.bestVenue} perp)
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {fmtUsd(liveBasisComparison.openInterestUsd, true)} OI across {liveBasisComparison.venuesCount} venues
                </span>
              </div>
              <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-4 sm:divide-y-0">
                <div className="flex flex-col gap-0.5 px-5 py-3 font-mono tabular-nums">
                  <span className="font-sans text-[11px] text-muted-foreground">Perp vs DEX basis</span>
                  <span
                    className={cn(
                      'text-sm font-medium',
                      Math.abs(liveBasisComparison.rawBasisBps) >= 35
                        ? 'text-signal-warn'
                        : 'text-foreground'
                    )}
                  >
                    {fmtBps(liveBasisComparison.rawBasisBps, true)}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Perp {fmtPrice(liveBasisComparison.perpPriceUsd)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 px-5 py-3 font-mono tabular-nums">
                  <span className="font-sans text-[11px] text-muted-foreground">Live DEX drag</span>
                  <span className="text-sm font-medium text-foreground">
                    {fmtBps(liveBasisComparison.dexEntryDragBps)}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {matchingLadderRow ? fmtUsd(matchingLadderRow.clipUsd, true) : '$5K'} clip + {dexFeePct}% fee
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 px-5 py-3 font-mono tabular-nums">
                  <span className="font-sans text-[11px] text-muted-foreground">Net executable edge</span>
                  <span
                    className={cn(
                      'text-sm font-medium',
                      liveBasisComparison.netExecutableEdgeBps > 0
                        ? 'text-signal-pos'
                        : 'text-signal-neg'
                    )}
                  >
                    {fmtBps(liveBasisComparison.netExecutableEdgeBps, true)}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {liveBasisComparison.netExecutableEdgeBps > 0 ? 'Clears drag' : 'Eaten by slippage'}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 px-5 py-3 font-mono tabular-nums">
                  <span className="font-sans text-[11px] text-muted-foreground">Funding carry APR</span>
                  <span
                    className={cn(
                      'text-sm font-medium',
                      liveBasisComparison.fundingAprPct >= 0 ? 'text-signal-pos' : 'text-signal-neg'
                    )}
                  >
                    {liveBasisComparison.fundingAprPct >= 0 ? '+' : ''}
                    {liveBasisComparison.fundingAprPct.toFixed(1)}%
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {liveBasisComparison.carryPaybackDays !== null
                      ? `${liveBasisComparison.carryPaybackDays}d payback`
                      : 'Flat funding'}
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          {/* Card 1: Live 4-Clip Jupiter Execution Impact Ladder */}
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
              <h2 className="text-xs font-medium text-foreground">
                Live Jupiter execution impact ladder ({effectivePayLabel} to {pool.baseSymbol})
              </h2>
              <span className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                {ladderLoading ? (
                  <>
                    <RefreshCw className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                    <span>Quoting 4 clips</span>
                  </>
                ) : (
                  <span>4 parallel mainnet quotes</span>
                )}
              </span>
            </div>

            {ladderError ? (
              <div className="px-5 py-4 text-xs text-signal-warn">{ladderError}</div>
            ) : (
              <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-4 sm:divide-y-0">
                {(ladderRows.length > 0
                  ? ladderRows
                  : [1_000, 5_000, 10_000, 25_000].map((clipUsd) => ({
                      clipUsd,
                      priceImpactPct: null,
                      outAmount: null,
                      routeLabels: [],
                      error: null,
                    }))
                ).map((row) => {
                  const imp = row.priceImpactPct;
                  const isSelected = targetOrderUsd === row.clipUsd;
                  const exceedsCap = imp !== null && imp > maxImpactPct;
                  return (
                    <button
                      key={row.clipUsd}
                      type="button"
                      onClick={() => setTargetOrderUsd(row.clipUsd)}
                      className={cn(
                        'flex cursor-pointer flex-col gap-1.5 px-5 py-3.5 text-left transition-colors hover:bg-white/[0.025]',
                        isSelected && 'bg-white/[0.045]'
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs text-muted-foreground">
                          ${(row.clipUsd / 1000).toFixed(0)}K clip
                        </span>
                        <span
                          className={cn(
                            'text-[11px] font-medium',
                            imp === null
                              ? 'text-muted-foreground'
                              : exceedsCap
                              ? 'text-signal-neg'
                              : imp <= 0.5
                              ? 'text-signal-pos'
                              : 'text-signal-warn'
                          )}
                        >
                          {imp === null ? (ladderLoading ? '...' : '--') : exceedsCap ? 'Split' : 'Safe'}
                        </span>
                      </div>

                      <div
                        className={cn(
                          'font-mono text-xl font-medium leading-none tabular-nums',
                          imp === null
                            ? 'text-muted-foreground'
                            : imp <= 0.5
                            ? 'text-signal-pos'
                            : imp <= maxImpactPct
                            ? 'text-signal-warn'
                            : 'text-signal-neg'
                        )}
                      >
                        {imp !== null ? fmtBps(imp * 100) : row.error ? 'No route' : '--'}
                      </div>

                      <span className="truncate font-mono text-[11px] text-muted-foreground">
                        {row.routeLabels.length > 0
                          ? row.routeLabels.slice(0, 2).join(' + ')
                          : ladderLoading
                          ? 'Fetching'
                          : 'Select clip'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Card 2: Mainnet Split-Tranche Execution Queue (Directly Under Ladder, Above the Fold) */}
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
              <div className="flex items-center gap-2.5">
                <h2 className="text-xs font-medium text-foreground">
                  Mainnet split-tranche queue
                </h2>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {filledCount}/{tranches.length} filled ({fmtUsd(filledUsd)} / {fmtUsd(targetOrderUsd)})
                </span>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                Jupiter Swap v1 (v0)
              </span>
            </div>

            {execNotice ? (
              <div className="border-b border-border px-5 py-2.5">
                <p className="text-xs text-signal-pos">{execNotice}</p>
              </div>
            ) : null}

            {execError ? (
              <div className="border-b border-border px-5 py-2.5">
                <p className="text-xs text-signal-warn">{execError}</p>
              </div>
            ) : null}

            <div className="max-h-[296px] overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-border hover:bg-transparent">
                    <TableHead className="h-9 pl-4 pr-2 text-xs font-normal text-muted-foreground">Tranche</TableHead>
                    <TableHead className="h-9 px-2 text-right text-xs font-normal text-muted-foreground">Clip size</TableHead>
                    <TableHead className="h-9 px-2 text-right text-xs font-normal text-muted-foreground">Impact</TableHead>
                    <TableHead className="h-9 px-2 text-xs font-normal text-muted-foreground">Route / slot</TableHead>
                    <TableHead className="h-9 px-2 text-xs font-normal text-muted-foreground">Status</TableHead>
                    <TableHead className="h-9 pl-2 pr-4 text-right text-xs font-normal text-muted-foreground">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tranches.map((tranche) => {
                    const isBusy = activeTrancheBusy === tranche.index;
                    const isNextTranche = tranche.index === nextPendingTranche?.index;
                    return (
                      <TableRow key={tranche.index} className="border-b border-border/60 last:border-0">
                        <TableCell className="pl-4 pr-2 py-2.5 font-mono text-xs text-foreground">
                          Tranche {tranche.index + 1} / {tranches.length}
                        </TableCell>
                        <TableCell className="px-2 py-2.5 text-right font-mono text-xs font-medium tabular-nums text-foreground">
                          {fmtUsd(tranche.clipUsd)}
                        </TableCell>
                        <TableCell className="px-2 py-2.5 text-right font-mono text-xs tabular-nums">
                          {typeof tranche.priceImpactPct === 'number' ? (
                            <span className="text-signal-pos">
                              {fmtBps(tranche.priceImpactPct * 100)} live
                            </span>
                          ) : (
                            <span className="text-muted-foreground">
                              ~{fmtBps(perTrancheImpactPct * 100, false, 0)} pool
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="px-2 py-2.5 font-mono text-xs text-muted-foreground">
                          {tranche.routeLabels && tranche.routeLabels.length > 0 ? (
                            <span className="text-foreground">
                              {tranche.routeLabels.slice(0, 2).join(' -> ')}
                              {tranche.simulationSlot
                                ? ` (#${tranche.simulationSlot.toLocaleString()})`
                                : ''}
                            </span>
                          ) : (
                            <span>Queued for Jupiter v1</span>
                          )}
                        </TableCell>
                        <TableCell className="px-2 py-2.5 text-xs">
                          {tranche.status === 'FILLED' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-signal-pos">
                              <Check className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                              Filled
                            </span>
                          ) : tranche.status === 'SIMULATED' ? (
                            <span className="font-medium text-signal-pos">Verified</span>
                          ) : (
                            <span className="text-muted-foreground">Ready</span>
                          )}
                        </TableCell>
                        <TableCell className="pl-2 pr-4 py-2.5 text-right">
                          {tranche.status === 'FILLED' && tranche.explorerUrl ? (
                            <a
                              href={tranche.explorerUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-xs text-signal-pos underline underline-offset-4"
                            >
                              {tranche.signature?.slice(0, 8)}
                              <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                            </a>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={isBusy}
                                className="h-7 rounded-lg px-2.5 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground"
                                onClick={() => handleSimulateTranche(tranche.index)}
                              >
                                {isBusy ? '...' : 'Simulate'}
                              </Button>
                              {walletAddress && isNextTranche ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={isBusy}
                                  className="h-7 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                                  onClick={() => handleExecuteTranche(tranche.index)}
                                >
                                  Execute
                                </Button>
                              ) : walletAddress ? (
                                <span className="px-2 font-mono text-[11px] text-muted-foreground">
                                  Queued
                                </span>
                              ) : null}
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Card 3: 7D Hourly Candlestick Chart with Stop-Loss Level */}
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3 text-xs text-muted-foreground">
              <span>7-day hourly structure with stop-loss level</span>
              <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] tabular-nums">
                <span>
                  Single-pool bound <strong className="font-medium text-foreground">{sizing.entryImpactPct.toFixed(2)}%</strong>
                </span>
                <span>
                  Stressed exit <strong className="font-medium text-signal-warn">{sizing.exitImpactPct.toFixed(2)}%</strong>
                </span>
                <span>
                  Max stop loss <strong className="font-medium text-signal-neg">{fmtUsd(sizing.maxLossAtStopWithSlippageUsd)}</strong>
                </span>
              </div>
            </div>
            <CandlestickChart
              candles={candles}
              loading={ohlcvLoading}
              height={220}
              theme={theme}
              priceLines={priceLines}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
