'use client';

import { Search, Wallet } from 'lucide-react';
import { TailGuardLockup } from '@/components/TailGuardMark';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { fmtPct, fmtUsd } from '@/lib/format';
import { cn } from '@/lib/utils';

export type TabKey = 'scanner' | 'sizer' | 'clmm' | 'wallet';

interface TopBarProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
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
  activeTab,
  onSelectTab,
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
        {/* Left: Bespoke Brand Lockup + Clean Vercel/Parity Line Navigation */}
        <div className="flex min-w-0 items-center gap-6">
          <button
            type="button"
            onClick={() => onSelectTab('scanner')}
            className="shrink-0 cursor-pointer outline-none"
          >
            <TailGuardLockup markSize={20} />
          </button>

          <nav
            aria-label="Workspace modules"
            className="hidden h-14 items-center gap-1 md:flex"
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => onSelectTab(tab.key)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative inline-flex h-14 cursor-pointer items-center whitespace-nowrap px-3 text-[13px] font-medium transition-colors focus-visible:outline-none',
                    active
                      ? 'text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {tab.label}
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-3 bottom-0 h-[1.5px] bg-foreground"
                    />
                  ) : null}
                </button>
              );
            })}
          </nav>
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
            className="hidden h-8 gap-2 px-2.5 text-xs font-normal text-muted-foreground hover:bg-secondary hover:text-foreground sm:inline-flex"
          >
            <Search className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>Search</span>
            <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              ⌘K
            </kbd>
          </Button>

          {walletAddress ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onDisconnectWallet}
              className="h-8 gap-2 border-border bg-card px-3 font-mono text-xs font-normal text-foreground hover:bg-secondary"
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
              className="h-8 gap-1.5 bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Wallet className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>{connecting ? 'Connecting' : 'Connect wallet'}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Clean Mobile Tab Strip */}
      <div className="border-t border-border bg-background px-4 py-1.5 md:hidden">
        <nav aria-label="Mobile workspace modules" className="grid grid-cols-4 gap-1 rounded-lg bg-secondary p-0.5">
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSelectTab(tab.key)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'cursor-pointer whitespace-nowrap rounded-md px-1 py-1.5 text-center text-xs font-medium transition-colors',
                  active
                    ? 'bg-card text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {tab.shortLabel}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
