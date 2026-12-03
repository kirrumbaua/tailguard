'use client';

import { ExternalLink, Moon, Search, Sun, Wallet } from 'lucide-react';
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
  apiTier: string;
  walletAddress: string | null;
  connecting: boolean;
  onConnectWallet: () => void;
  onDisconnectWallet: () => void;
}

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'scanner', label: 'Market Risk' },
  { key: 'sizer', label: 'Execution & Gate' },
  { key: 'clmm', label: 'CLMM Frontier' },
  { key: 'wallet', label: 'Wallet Audit' },
];

export default function TopBar({
  activeTab,
  onSelectTab,
  onOpenCommand,
  theme,
  onToggleTheme,
  solPriceUsd,
  solChange24hPct,
  apiTier,
  walletAddress,
  connecting,
  onConnectWallet,
  onDisconnectWallet,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-12 max-w-[1600px] items-center justify-between gap-4 px-4">
        {/* Swiss Editorial Masthead + Inline Navigation */}
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex shrink-0 items-center gap-2">
            {/* Vermilion Swiss registration mark */}
            <span
              aria-hidden="true"
              className="size-2.5 bg-signal-vermilion"
            />
            <span
              translate="no"
              className="font-serif text-xl leading-none tracking-tight text-foreground"
            >
              TailGuard
            </span>
          </div>

          <Separator orientation="vertical" className="hidden h-4 md:block" />

          <nav
            aria-label="Workspace modules"
            className="flex items-center gap-1 overflow-x-auto"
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
                    'relative whitespace-nowrap px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                    active
                      ? 'text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {tab.label}
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-2 -bottom-[9px] h-[2px] bg-signal-vermilion"
                    />
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Right Utility Cluster */}
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenCommand}
            className="hidden h-7 gap-2 px-2.5 text-xs text-muted-foreground lg:inline-flex"
          >
            <Search data-icon="inline-start" aria-hidden="true" />
            <span>Jump to pool…</span>
            <kbd className="rounded-sm border border-border bg-secondary px-1 font-mono text-[10px] text-muted-foreground">
              ⌘&nbsp;K
            </kbd>
          </Button>

          <div className="hidden items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 py-1 font-mono text-xs tabular-nums sm:flex">
            <span translate="no" className="text-muted-foreground">
              SOL
            </span>
            <span className="font-medium text-foreground">
              {solPriceUsd > 0 ? fmtUsd(solPriceUsd) : '—'}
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

          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 rounded-sm border border-border bg-card px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground xl:inline-flex"
          >
            <span>CoinGecko</span>
            <span className="font-mono text-[10px] text-foreground">{apiTier}</span>
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>

          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={
              theme === 'light' ? 'Switch to dark ink mode' : 'Switch to archival paper mode'
            }
            onClick={onToggleTheme}
            className="h-7 gap-1.5 px-2 text-xs"
          >
            {theme === 'light' ? (
              <Moon data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Sun data-icon="inline-start" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {theme === 'light' ? 'Ink' : 'Paper'}
            </span>
          </Button>

          {walletAddress ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onDisconnectWallet}
              className="h-7 font-mono text-xs"
            >
              <Wallet data-icon="inline-start" aria-hidden="true" />
              <span translate="no">
                {walletAddress.slice(0, 4)}…{walletAddress.slice(-4)}
              </span>
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={connecting}
              onClick={onConnectWallet}
              className="h-7 text-xs"
            >
              <Wallet data-icon="inline-start" aria-hidden="true" />
              <span>{connecting ? 'Connecting…' : 'Connect Wallet'}</span>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
