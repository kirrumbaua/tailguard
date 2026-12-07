'use client';

import { useEffect } from 'react';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command';
import { TokenAvatar } from '@/components/TokenAvatar';
import { ScoredPool } from '@/lib/coingecko';
import { fmtPrice, fmtUsd } from '@/lib/format';
import type { TabKey } from '@/components/TopBar';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pools: ScoredPool[];
  onSelectPool: (pool: ScoredPool, tab?: TabKey) => void;
  onSwitchTab: (tab: TabKey) => void;
}

export default function CommandPalette({
  open,
  onOpenChange,
  pools,
  onSelectPool,
  onSwitchTab,
}: CommandPaletteProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Search Pools and Views"
      description="Jump to any live Solana DEX pool or switch workbench modules."
    >
      <Command>
        <CommandInput placeholder="Search Solana pool, token, DEX, or workspace view…" />
        <CommandList>
          <CommandEmpty>No matching Solana pool or view.</CommandEmpty>
          <CommandGroup heading="Workspace Views">
            <CommandItem
              value="market risk scanner"
              onSelect={() => {
                onSwitchTab('scanner');
                onOpenChange(false);
              }}
            >
              <span>Market Risk Scanner</span>
              <CommandShortcut>1</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="execution desk split tranche jupiter"
              onSelect={() => {
                onSwitchTab('sizer');
                onOpenChange(false);
              }}
            >
              <span>Execution Desk and Split-Tranche Router</span>
              <CommandShortcut>2</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="clmm lp backtester impermanent loss"
              onSelect={() => {
                onSwitchTab('clmm');
                onOpenChange(false);
              }}
            >
              <span>CLMM LP Backtester</span>
              <CommandShortcut>3</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="wallet risk stress test var correlation"
              onSelect={() => {
                onSwitchTab('wallet');
                onOpenChange(false);
              }}
            >
              <span>Wallet Audit and Stress Test</span>
              <CommandShortcut>4</CommandShortcut>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="Live Solana Pools">
            {pools.slice(0, 15).map((pool) => (
              <CommandItem
                key={pool.address}
                value={`${pool.name} ${pool.dex} ${pool.baseMint} ${pool.address}`}
                onSelect={() => {
                  onSelectPool(pool, 'sizer');
                  onOpenChange(false);
                }}
                className="flex items-center justify-between gap-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <TokenAvatar
                    symbol={pool.baseSymbol}
                    imageUrl={pool.baseImageUrl}
                    size="sm"
                  />
                  <span translate="no" className="truncate font-medium">
                    {pool.name}
                  </span>
                  <span className="text-xs text-muted-foreground">{pool.dex}</span>
                </div>
                <div className="flex shrink-0 items-center gap-3 font-mono text-xs tabular-nums text-muted-foreground">
                  <span>{fmtPrice(pool.priceUsd)}</span>
                  <span>TVL {fmtUsd(pool.reserveUsd, true)}</span>
                  <span className="text-foreground">{pool.risk.score}</span>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
