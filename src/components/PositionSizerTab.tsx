'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Layers,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import CandlestickChart, { ChartPriceLine } from '@/components/CandlestickChart';
import { MetricTooltip } from '@/components/MetricTooltip';
import { PairAvatar } from '@/components/TokenAvatar';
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
import { Separator } from '@/components/ui/separator';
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
import { fmtPrice, fmtUsd, gradeMeta } from '@/lib/format';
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

  // Fetch OHLCV for realized ATR / vol + chart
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

  const scheduleKey = `${pool?.address ?? ''}:${effectiveInputMint}:${targetOrderUsd}`;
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
  const ladderRows = ladderEntry?.rows || [];
  const ladderError = ladderEntry?.error || null;
  const ladderLoading = Boolean(targetMint && !ladderEntry);

  // Fetch live 4-clip Jupiter Execution Impact Ladder ($1K / $5K / $10K / $25K)
  useEffect(() => {
    if (!targetMint) return;
    if (ladderByKey[ladderRequestKey]) return;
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

  const singleShotImpactPct = pool
    ? computeConstantProductImpact(targetOrderUsd, pool.reserveUsd) * 100
    : 0;

  // Build split-tranche execution schedule whenever target order exceeds safe single-clip cap
  const tranches = useMemo(() => {
    const cleanTarget = Math.max(25, targetOrderUsd);
    const count = gateTriggered
      ? Math.min(10, Math.max(2, Math.ceil(cleanTarget / safeClipUsd)))
      : 1;
    const perClip = cleanTarget / count;
    return Array.from({ length: count }, (_, idx) => {
      const saved = trancheResults[idx];
      if (saved) return saved;
      return {
        index: idx,
        clipUsd: perClip,
        status: 'PENDING' as const,
      };
    });
  }, [targetOrderUsd, safeClipUsd, gateTriggered, trancheResults]);

  const perTrancheImpactPct = pool && tranches.length > 0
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
        color: theme === 'dark' ? '#94a3b8' : '#64748b',
        title: 'Spot',
        style: 'solid',
      },
      {
        price: stopPrice,
        color: theme === 'dark' ? '#ef4444' : '#dc2626',
        title: `Stop (-${stopLossPct.toFixed(1)}%)`,
        style: 'dashed',
      },
    ];
  }, [pool, stopLossPct, theme]);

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
        )}) via ${built.routeLabels.slice(0, 2).join(' -> ') || 'Jupiter'} at ${built.priceImpactPct.toFixed(
          3
        )}% live impact.`,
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
          )}. Run Simulate Tranche below to verify live mainnet execution without spending funds.`,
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
          ? `Insufficient ${effectivePayLabel} balance in connected wallet. Click Simulate Tranche to inspect the live mainnet RPC route without spending funds.`
          : msg,
        notice: null,
      });
    } finally {
      setActiveTrancheBusy(null);
    }
  }

  if (!pool || !sizing) {
    return (
      <div className="flex h-64 items-center justify-center rounded-md border border-border bg-card text-xs text-muted-foreground">
        Loading live Solana pool universe from CoinGecko...
      </div>
    );
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-md border border-border bg-card">
      {/* Pool Context and Target Order Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-3">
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
              className="h-8 min-w-[240px] bg-background text-xs font-medium"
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

          <Badge
            variant="outline"
            className={cn(
              'rounded-sm px-2 py-0.5 font-mono text-[11px]',
              gradeMeta(pool.risk.grade).badgeClass
            )}
          >
            TailRisk {pool.risk.score}/100
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground">Pay with</span>
            <ToggleGroup
              type="single"
              value={effectivePayLabel}
              onValueChange={(v) => {
                if (v === 'USDC' || v === 'SOL') setPayAsset(v);
              }}
              size="sm"
              variant="outline"
            >
              <ToggleGroupItem value="USDC" className="h-7 px-2.5 font-mono text-xs">
                USDC
              </ToggleGroupItem>
              <ToggleGroupItem value="SOL" className="h-7 px-2.5 font-mono text-xs">
                SOL
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <div className="hidden items-center gap-3 font-mono text-xs tabular-nums text-muted-foreground md:flex">
            <span>
              Spot <strong className="font-medium text-foreground">{fmtPrice(pool.priceUsd)}</strong>
            </span>
            <span>
              TVL <strong className="font-medium text-foreground">{fmtUsd(pool.reserveUsd, true)}</strong>
            </span>
            <span>
              24h Vol <strong className="font-medium text-foreground">{fmtUsd(pool.volumeH24Usd, true)}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 divide-y divide-border lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Left Control Rail */}
        <div className="flex flex-col gap-5 p-4 lg:col-span-4">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="target-order" className="text-xs font-medium text-foreground">
                Target Order Size (USD)
              </Label>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                Safe clip: {fmtUsd(safeClipUsd)}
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
              className="h-9 bg-background font-mono text-sm font-semibold tabular-nums"
            />
            <div className="grid grid-cols-4 gap-1.5">
              {[1_000, 5_000, 10_000, 25_000].map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  variant={targetOrderUsd === preset ? 'default' : 'outline'}
                  size="sm"
                  className="h-7 font-mono text-[11px]"
                  onClick={() => setTargetOrderUsd(preset)}
                >
                  ${preset / 1000}K
                </Button>
              ))}
            </div>
          </div>

          {/* Gate Status Callout */}
          <div
            className={cn(
              'flex flex-col gap-2 rounded-md border p-3 text-xs',
              gateTriggered
                ? 'border-signal-warn/40 bg-signal-warn/10'
                : 'border-signal-pos/35 bg-signal-pos/10'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold',
                  gateTriggered ? 'text-signal-warn' : 'text-signal-pos'
                )}
              >
                {gateTriggered ? (
                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                )}
                {gateTriggered
                  ? `SPLIT RECOMMENDED (${tranches.length} TRANCHES)`
                  : 'SINGLE-CLIP SAFE'}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-foreground">
                {singleShotImpactPct.toFixed(2)}% single
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {gateTriggered
                ? `${fmtUsd(targetOrderUsd)} exceeds your ${fmtUsd(
                    safeClipUsd
                  )} ${sizing.bindingConstraint
                    .replace('_CAP', '')
                    .replace('_', ' ')
                    .toLowerCase()} limit. Splitting into ${tranches.length} x ${fmtUsd(
                    tranches[0]?.clipUsd ?? safeClipUsd
                  )} cuts single-pool worst-case impact from ${singleShotImpactPct.toFixed(
                    2
                  )}% down to ${perTrancheImpactPct.toFixed(2)}% per clip.`
                : `Your ${fmtUsd(targetOrderUsd)} order fits inside all 3 pre-trade limits and can execute cleanly in 1 mainnet clip.`}
            </p>
          </div>

          <Separator />

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="acct-equity" className="text-xs text-muted-foreground">
                Account Equity (USD)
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
                className="h-8 bg-background font-mono text-xs tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor="risk-pct" className="text-xs text-muted-foreground">
                  Max Loss per Trade
                </Label>
                <span className="font-mono font-medium tabular-nums text-foreground">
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
                  Stop-Loss Distance
                </Label>
                <span className="font-mono font-medium tabular-nums text-foreground">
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
                <button
                  type="button"
                  onClick={() =>
                    setStopLossPct(
                      Math.min(35, Math.max(3, Math.round(realizedAtrPct * 1.5 * 2) / 2))
                    )
                  }
                  className="flex cursor-pointer items-center justify-between rounded border border-border bg-background px-2.5 py-1.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                >
                  <span>Apply 1.5x Live 14H ATR</span>
                  <span className="font-mono tabular-nums text-foreground">
                    {(realizedAtrPct * 1.5).toFixed(1)}%
                  </span>
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor="max-impact-pct" className="text-xs text-muted-foreground">
                  Max Slippage Cap
                </Label>
                <span className="font-mono font-medium tabular-nums text-foreground">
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
              <div className="flex flex-col gap-1">
                <Label htmlFor="dex-fee" className="text-[11px] text-muted-foreground">
                  Pool Fee Tier
                </Label>
                <Select value={dexFeePct} onValueChange={setDexFeePct}>
                  <SelectTrigger id="dex-fee" className="h-8 bg-background font-mono text-xs">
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
              <div className="flex flex-col justify-between rounded border border-border bg-background px-2.5 py-1.5">
                <span className="text-[11px] text-muted-foreground">7D Ann. Vol</span>
                <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {ohlcvLoading ? 'Syncing...' : `${annualizedVolPct.toFixed(0)}%`}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Execution Workbench */}
        <div className="flex flex-col lg:col-span-8">
          {/* Safe Clip Cap + 3-Constraint Matrix */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
            <div className="flex flex-col gap-0.5">
              <MetricTooltip
                label="Safe Single-Clip Cap"
                formula="Size = min(RiskBudget, VolCap, LiquidityCap)"
                detail="Hard pre-trade clip ceiling enforced across account risk, realized volatility, and live pool depth."
              />
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="font-mono text-3xl font-bold leading-none tracking-tight tabular-nums text-foreground">
                  {fmtUsd(sizing.recommendedUsd)}
                </span>
                <Badge variant="secondary" className="rounded-sm font-mono text-[11px]">
                  Binding: {sizing.bindingConstraint.replace('_', ' ')}
                </Badge>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {walletAddress ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={activeTrancheBusy !== null || !nextPendingTranche}
                  onClick={() =>
                    nextPendingTranche && handleExecuteTranche(nextPendingTranche.index)
                  }
                  className="bg-signal-pos text-background hover:bg-signal-pos/90 font-semibold"
                >
                  <Wallet className="size-3.5" aria-hidden="true" />
                  {activeTrancheBusy !== null
                    ? 'Signing on Solana...'
                    : `Execute Tranche ${(nextPendingTranche?.index ?? 0) + 1} (${fmtUsd(
                        nextPendingTranche?.clipUsd ?? safeClipUsd
                      )})`}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={onConnectWallet}
                  className="font-semibold"
                >
                  <Wallet className="size-3.5" aria-hidden="true" />
                  Connect Wallet to Execute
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
              >
                {activeTrancheBusy !== null
                  ? 'Simulating...'
                  : `Simulate Tranche ${(nextPendingTranche?.index ?? 0) + 1}`}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 divide-y divide-border border-b border-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {[
              {
                key: 'RISK_BUDGET',
                title: 'Risk Budget Cap',
                val: sizing.riskBudgetMaxUsd,
                sub: `${riskPct}% risk / ${stopLossPct}% stop`,
              },
              {
                key: 'VOLATILITY_CAP',
                title: 'Volatility Cap',
                val: sizing.volScaledMaxUsd,
                sub: `Scaled to ${annualizedVolPct.toFixed(0)}% ann. vol`,
              },
              {
                key: 'POOL_LIQUIDITY',
                title: 'Pool Depth Cap',
                val: sizing.liquidityCapMaxUsd,
                sub: `Max ${maxImpactPct}% on ${fmtUsd(pool.reserveUsd, true)} TVL`,
              },
            ].map((c) => {
              const isBinding = sizing.bindingConstraint === c.key;
              return (
                <div
                  key={c.key}
                  className={cn(
                    'flex flex-col gap-0.5 px-4 py-3',
                    isBinding && 'bg-secondary/70'
                  )}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">{c.title}</span>
                    {isBinding ? (
                      <span className="font-mono text-[10px] font-semibold text-signal-warn">
                        ACTIVE CAP
                      </span>
                    ) : null}
                  </div>
                  <div className="font-mono text-base font-bold tabular-nums text-foreground">
                    {fmtUsd(c.val)}
                  </div>
                  <span className="text-[11px] text-muted-foreground">{c.sub}</span>
                </div>
              );
            })}
          </div>

          {/* Live 4-Clip Jupiter Execution Impact Ladder ($1K / $5K / $10K / $25K) */}
          <div className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-4 py-2">
              <div className="flex items-center gap-2">
                <Layers className="size-3.5 text-signal-pos" aria-hidden="true" />
                <h3 className="text-xs font-semibold text-foreground">
                  Live Jupiter Execution Impact Ladder ({effectivePayLabel} to {pool.baseSymbol})
                </h3>
              </div>
              <span className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                {ladderLoading ? (
                  <>
                    <RefreshCw className="size-3 animate-spin" aria-hidden="true" />
                    <span>Quoting 4 clip sizes...</span>
                  </>
                ) : (
                  <span>4 parallel mainnet quotes</span>
                )}
              </span>
            </div>

            {ladderError ? (
              <div className="px-4 py-3 text-xs text-signal-warn">{ladderError}</div>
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
                        'flex cursor-pointer flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-secondary/60',
                        isSelected && 'bg-secondary/75'
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-foreground">
                          ${(row.clipUsd / 1000).toFixed(0)}K clip
                        </span>
                        <span
                          className={cn(
                            'font-mono text-[10px] font-semibold',
                            imp === null
                              ? 'text-muted-foreground'
                              : exceedsCap
                              ? 'text-signal-neg'
                              : imp <= 0.5
                              ? 'text-signal-pos'
                              : 'text-signal-warn'
                          )}
                        >
                          {imp === null ? (ladderLoading ? '...' : 'N/A') : exceedsCap ? 'SPLIT' : 'SAFE'}
                        </span>
                      </div>

                      <div
                        className={cn(
                          'font-mono text-lg font-bold leading-none tabular-nums',
                          imp === null
                            ? 'text-muted-foreground'
                            : imp <= 0.5
                            ? 'text-signal-pos'
                            : imp <= maxImpactPct
                            ? 'text-signal-warn'
                            : 'text-signal-neg'
                        )}
                      >
                        {imp !== null ? `${imp.toFixed(3)}%` : row.error ? 'No route' : '--'}
                      </div>

                      <span className="truncate font-mono text-[10px] text-muted-foreground">
                        {row.routeLabels.length > 0
                          ? row.routeLabels.slice(0, 2).join(' + ')
                          : ladderLoading
                          ? 'Fetching Jupiter...'
                          : 'Click to load size'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 7D Hourly Candlestick Chart with Plotted Stop-Loss Level */}
          <div className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-4 py-1.5 text-[11px] text-muted-foreground">
              <span>7D Hourly Structure with Plotted Stop-Loss Level</span>
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <span>
                  Single-Pool Bound:{' '}
                  <strong className="font-medium text-foreground">
                    {sizing.entryImpactPct.toFixed(2)}%
                  </strong>
                </span>
                <span>
                  Stressed Exit:{' '}
                  <strong className="font-medium text-signal-warn">
                    {sizing.exitImpactPct.toFixed(2)}%
                  </strong>
                </span>
                <span>
                  Max Stop Loss:{' '}
                  <strong className="font-medium text-signal-neg">
                    {fmtUsd(sizing.maxLossAtStopWithSlippageUsd)}
                  </strong>
                </span>
              </div>
            </div>
            <CandlestickChart
              candles={candles}
              loading={ohlcvLoading}
              height={210}
              theme={theme}
              priceLines={priceLines}
            />
          </div>

          {/* Real Mainnet Jupiter Split-Tranche Execution Queue */}
          <div className="flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold text-foreground">
                  Mainnet Split-Tranche Execution Queue ({filledCount}/{tranches.length} filled)
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {fmtUsd(filledUsd)} / {fmtUsd(targetOrderUsd)}
                </span>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                Jupiter Swap v1 (v0 mainnet transactions)
              </span>
            </div>

            {execNotice ? (
              <div className="border-b border-border px-4 py-2.5">
                <Alert className="border-signal-pos/35 bg-signal-pos/10 py-2">
                  <AlertDescription className="text-xs text-signal-pos">
                    {execNotice}
                  </AlertDescription>
                </Alert>
              </div>
            ) : null}

            {execError ? (
              <div className="border-b border-border px-4 py-2.5">
                <Alert className="border-signal-warn/40 bg-signal-warn/10 py-2">
                  <AlertDescription className="text-xs text-signal-warn">
                    {execError}
                  </AlertDescription>
                </Alert>
              </div>
            ) : null}

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="h-8 px-4 text-[11px]">Tranche</TableHead>
                    <TableHead className="h-8 px-3 text-right text-[11px]">Clip Size</TableHead>
                    <TableHead className="h-8 px-3 text-right text-[11px]">Impact</TableHead>
                    <TableHead className="h-8 px-3 text-[11px]">Route / RPC Slot</TableHead>
                    <TableHead className="h-8 px-3 text-[11px]">Status</TableHead>
                    <TableHead className="h-8 px-4 text-right text-[11px]">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tranches.map((tranche) => {
                    const isBusy = activeTrancheBusy === tranche.index;
                    return (
                      <TableRow key={tranche.index}>
                        <TableCell className="px-4 py-2 font-mono text-xs font-medium text-foreground">
                          Tranche {tranche.index + 1} / {tranches.length}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right font-mono text-xs font-semibold tabular-nums text-foreground">
                          {fmtUsd(tranche.clipUsd)}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right font-mono text-xs tabular-nums">
                          {typeof tranche.priceImpactPct === 'number' ? (
                            <span className="text-signal-pos">
                              {tranche.priceImpactPct.toFixed(3)}% live
                            </span>
                          ) : (
                            <span className="text-muted-foreground">
                              ~{perTrancheImpactPct.toFixed(2)}% est
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                          {tranche.routeLabels && tranche.routeLabels.length > 0 ? (
                            <span className="text-foreground">
                              {tranche.routeLabels.slice(0, 2).join(' -> ')}
                              {tranche.simulationSlot
                                ? ` (Slot #${tranche.simulationSlot.toLocaleString()})`
                                : ''}
                            </span>
                          ) : (
                            <span>Queued for Jupiter v1</span>
                          )}
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          {tranche.status === 'FILLED' ? (
                            <Badge
                              variant="outline"
                              className="gap-1 rounded-sm border-signal-pos/40 bg-signal-pos/10 font-mono text-[10px] text-signal-pos"
                            >
                              <CheckCircle2 className="size-3" aria-hidden="true" />
                              FILLED
                            </Badge>
                          ) : tranche.status === 'SIMULATED' ? (
                            <Badge
                              variant="outline"
                              className="rounded-sm border-sky-500/40 bg-sky-500/10 font-mono text-[10px] text-sky-400"
                            >
                              VERIFIED
                            </Badge>
                          ) : (
                            <span className="font-mono text-[10px] text-muted-foreground">
                              READY
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="px-4 py-2 text-right">
                          {tranche.status === 'FILLED' && tranche.explorerUrl ? (
                            <a
                              href={tranche.explorerUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-xs text-signal-pos underline underline-offset-4"
                            >
                              {tranche.signature?.slice(0, 8)}
                              <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isBusy}
                                className="h-6 px-2 text-[11px]"
                                onClick={() => handleSimulateTranche(tranche.index)}
                              >
                                {isBusy ? '...' : 'Simulate'}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                disabled={isBusy}
                                className="h-6 px-2.5 text-[11px] font-semibold"
                                onClick={() => handleExecuteTranche(tranche.index)}
                              >
                                {walletAddress ? 'Execute' : 'Connect'}
                              </Button>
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
        </div>
      </div>
    </div>
  );
}
