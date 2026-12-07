'use client';

import { Search, Wallet } from 'lucide-react';
import { TailGuardLockup } from '@/components/TailGuardMark';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fmtPct, fmtUsd } from '@/lib/format';
import { cn } from '@/lib/utils';

export type TabKey = 'scanner' | 'sizer' | 'clmm' | 'wallet';

interface TopBarProps {
  onSelectHome: () => void;
  onOpenCommand: () => void;
  solPriceUsd: number;
  solChange24hPct: number;
  walletAddress: string | null;
  connecting: boolean;
  onConnectWallet: () => void;
  onDisconnectWallet: () => void;
}

const TABS: Array<{ key: TabKey; label: string; shortLabel: string }> = [
  { key: 'scanner', label: 'Market risk', shortLabel: 'Pools' },
  { key: 'sizer', label: 'Execution desk', shortLabel: 'Execute' },
  { key: 'clmm', label: 'CLMM frontier', shortLabel: 'CLMM' },
  { key: 'wallet', label: 'Wallet audit', shortLabel: 'Wallet' },
];

export default function TopBar({
  onSelectHome,
  onOpenCommand,
  solPriceUsd,
  solChange24hPct,
  walletAddress,
  connecting,
  onConnectWallet,
  onDisconnectWallet,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-3 px-4 sm:px-6">
        {/* Left: Official Cutoff Monochrome Lockup + Official shadcn Line Tabs */}
        <div className="flex min-w-0 items-center gap-6">
          <button
            type="button"
            onClick={onSelectHome}
            className="shrink-0 cursor-pointer outline-none"
          >
            <TailGuardLockup markSize={20} />
          </button>

          <TabsList
            variant="line"
            className="hidden h-14 items-center gap-1 bg-transparent p-0 md:inline-flex"
          >
            {TABS.map((tab) => (
              <TabsTrigger
                key={tab.key}
                value={tab.key}
                className="h-14 cursor-pointer rounded-none border-0 px-3 text-[13px] font-medium text-muted-foreground after:bottom-0 after:h-[1.5px] data-active:bg-transparent data-active:text-foreground dark:data-active:bg-transparent"
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {/* Right: Quiet Live Readout + Command Keycap + Single Primary CTA */}
        <div className="flex shrink-0 items-center gap-3">
          <div className="hidden items-center gap-2 text-xs tabular-nums text-muted-foreground lg:flex">
            <span translate="no">SOL</span>
            <span className="font-mono font-medium text-foreground">
              {solPriceUsd > 0 ? fmtUsd(solPriceUsd) : '--'}
            </span>
            {solPriceUsd > 0 ? (
              <span
                className={cn(
                  'font-mono',
                  solChange24hPct >= 0 ? 'text-signal-pos' : 'text-signal-neg'
                )}
              >
                {fmtPct(solChange24hPct, true)}
              </span>
            ) : null}
          </div>

          <Separator orientation="vertical" className="hidden h-4 lg:block" />

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onOpenCommand}
            aria-label="Jump to pool or contract address"
            className="hidden h-8 gap-2 rounded-lg px-2.5 text-xs font-normal text-muted-foreground hover:bg-secondary hover:text-foreground sm:inline-flex"
          >
            <Search className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>Search</span>
            <kbd className="rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              ⌘K
            </kbd>
          </Button>

          {walletAddress ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onDisconnectWallet}
              className="h-8 gap-2 rounded-lg border-border bg-card px-3 font-mono text-xs font-normal text-foreground hover:bg-secondary"
            >
              <span className="size-1.5 rounded-full bg-signal-pos" aria-hidden="true" />
              <span translate="no">
                {walletAddress.slice(0, 4)}..{walletAddress.slice(-4)}
              </span>
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={connecting}
              onClick={onConnectWallet}
              className="h-8 gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Wallet className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>{connecting ? 'Connecting' : 'Connect wallet'}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Mobile Official shadcn Tabs Strip */}
      <div className="border-t border-border bg-background px-4 py-1.5 md:hidden">
        <TabsList className="grid h-8 w-full grid-cols-4 rounded-lg bg-card p-0.5">
          {TABS.map((tab) => (
            <TabsTrigger
              key={tab.key}
              value={tab.key}
              className="rounded-md px-1.5 text-xs font-medium"
            >
              {tab.shortLabel}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
    </header>
  );
}
