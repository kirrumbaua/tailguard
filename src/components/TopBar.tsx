'use client';

import { ExternalLink, Search, Wallet } from 'lucide-react';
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
  apiTier: string;
  walletAddress: string | null;
  connecting: boolean;
  onConnectWallet: () => void;
  onDisconnectWallet: () => void;
}

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'scanner', label: 'Market Risk' },
  { key: 'sizer', label: 'Execution & Sizing' },
  { key: 'clmm', label: 'CLMM Backtest' },
  { key: 'wallet', label: 'Wallet Audit' },
];

export default function TopBar({
  activeTab,
  onSelectTab,
  onOpenCommand,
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
        {/* Brand + Inline Navigation */}
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex shrink-0 items-center gap-2">
            {/* Minimal geometric terminal mark (single stroke weight) */}
            <svg
              width="18"
              height="18"
              viewBox="0 0 18 18"
              fill="none"
              aria-hidden="true"
              className="text-foreground"
            >
              <rect
                x="1.5"
                y="1.5"
                width="15"
                height="15"
                rx="2.5"
                stroke="currentColor"
                strokeWidth="1.25"
              />
              <path
                d="M4.5 11.5L7.5 8.5L10 10.5L13.5 6"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span
              translate="no"
              className="text-sm font-semibold tracking-tight text-foreground"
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
                    'whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                    active
                      ? 'bg-secondary text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {tab.label}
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
            <kbd className="rounded border border-border bg-secondary px-1 font-mono text-[10px] text-muted-foreground">
              ⌘&nbsp;K
            </kbd>
          </Button>

          <div className="hidden items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 font-mono text-xs tabular-nums sm:flex">
            <span translate="no" className="text-muted-foreground">
              SOL
            </span>
            <span className="font-medium text-foreground">
              {solPriceUsd > 0 ? fmtUsd(solPriceUsd) : '—'}
            </span>
            {solPriceUsd > 0 ? (
              <span
                className={
                  solChange24hPct >= 0 ? 'text-emerald-400' : 'text-red-400'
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
            className="hidden items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-zinc-700 hover:text-foreground xl:inline-flex"
          >
            <span>CoinGecko</span>
            <span className="font-mono text-[10px] text-foreground">{apiTier}</span>
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>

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
              variant="outline"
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
