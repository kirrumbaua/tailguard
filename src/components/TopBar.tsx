'use client';

import { Moon, Search, Shield, Sun, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { fmtPct, fmtUsd } from '@/lib/format';
import { cn } from '@/lib/utils';

export type TabKey = 'scanner' | 'sizer' | 'clmm' | 'wallet';

interface TopBarProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  onOpenCommand: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  solPriceUsd: number;
  solChange24hPct: number;
  walletAddress: string | null;
  connecting: boolean;
  onConnectWallet: () => void;
  onDisconnectWallet: () => void;
}

const TABS: Array<{ key: TabKey; label: string; shortLabel: string }> = [
  { key: 'scanner', label: 'Market Risk', shortLabel: 'Pools' },
  { key: 'sizer', label: 'Execution Desk', shortLabel: 'Execute' },
  { key: 'clmm', label: 'CLMM Frontier', shortLabel: 'CLMM' },
  { key: 'wallet', label: 'Wallet Audit', shortLabel: 'Wallet' },
];

export default function TopBar({
  activeTab,
  onSelectTab,
  onOpenCommand,
  theme,
  onToggleTheme,
  solPriceUsd,
  solChange24hPct,
  walletAddress,
  connecting,
  onConnectWallet,
  onDisconnectWallet,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-md">
      <div className="mx-auto flex h-12 max-w-[1600px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={() => onSelectTab('scanner')}
            className="flex shrink-0 cursor-pointer items-center gap-2 outline-none"
          >
            <span className="flex size-6 items-center justify-center rounded-md border border-signal-pos/35 bg-signal-pos/10 text-signal-pos">
              <Shield className="size-3.5" aria-hidden="true" />
            </span>
            <span
              translate="no"
              className="text-[15px] font-bold tracking-[-0.03em] text-foreground sm:text-base"
            >
              TailGuard
            </span>
          </button>

          <Separator orientation="vertical" className="hidden h-4 md:block" />

          <nav
            aria-label="Workspace modules"
            className="flex min-w-0 items-center gap-0.5 overflow-x-auto sm:gap-1"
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
                    'relative cursor-pointer whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:px-2.5 sm:py-1.5 sm:text-xs',
                    active
                      ? 'bg-secondary text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenCommand}
            className="hidden h-8 gap-2 border-border bg-card px-2.5 text-xs text-muted-foreground hover:text-foreground lg:inline-flex"
          >
            <Search data-icon="inline-start" aria-hidden="true" />
            <span>Jump to pool or CA</span>
            <kbd className="rounded border border-border bg-secondary px-1 font-mono text-[10px] text-muted-foreground">
              K
            </kbd>
          </Button>

          <div className="hidden items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 font-mono text-xs tabular-nums md:flex">
            <span translate="no" className="text-muted-foreground">
              SOL
            </span>
            <span className="font-medium text-foreground">
              {solPriceUsd > 0 ? fmtUsd(solPriceUsd) : '--'}
            </span>
            {solPriceUsd > 0 ? (
              <span
                className={
                  solChange24hPct >= 0 ? 'text-signal-pos' : 'text-signal-neg'
                }
              >
                {fmtPct(solChange24hPct, true)}
              </span>
            ) : null}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={
              theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
            }
            onClick={onToggleTheme}
            className="hidden h-8 w-8 border-border bg-card p-0 text-muted-foreground hover:text-foreground sm:inline-flex"
          >
            {theme === 'dark' ? (
              <Sun className="size-3.5" aria-hidden="true" />
            ) : (
              <Moon className="size-3.5" aria-hidden="true" />
            )}
          </Button>

          {walletAddress ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onDisconnectWallet}
              className="h-8 gap-1.5 border border-signal-pos/30 bg-signal-pos/10 px-2.5 font-mono text-[11px] text-signal-pos hover:bg-signal-pos/15 sm:text-xs"
            >
              <Wallet className="size-3.5" aria-hidden="true" />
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
              className="h-8 gap-1.5 px-2.5 text-[11px] font-semibold sm:px-3 sm:text-xs"
            >
              <Wallet className="size-3.5" aria-hidden="true" />
              <span className="sm:hidden">{connecting ? '...' : 'Wallet'}</span>
              <span className="hidden sm:inline">
                {connecting ? 'Connecting...' : 'Connect Wallet'}
              </span>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
