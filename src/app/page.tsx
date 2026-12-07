'use client';

import { useCallback, useEffect, useState } from 'react';
import ClmmBacktesterTab from '@/components/ClmmBacktesterTab';
import CommandPalette from '@/components/CommandPalette';
import Footer from '@/components/Footer';
import PositionSizerTab from '@/components/PositionSizerTab';
import ScannerTab, { PoolFeedMode } from '@/components/ScannerTab';
import TopBar, { TabKey } from '@/components/TopBar';
import WalletRiskTab from '@/components/WalletRiskTab';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ScoredPool } from '@/lib/coingecko';
import { useSolanaWallet } from '@/lib/solanaWallet';

const THEME_STORAGE_KEY = 'tailguard_theme_v4';

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<TabKey>('scanner');
  const [commandOpen, setCommandOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');

  const [solPriceUsd, setSolPriceUsd] = useState(0);
  const [solChange24hPct, setSolChange24hPct] = useState(0);

  const [mode, setMode] = useState<PoolFeedMode>('trending');
  const [searchQuery, setSearchQuery] = useState('');
  const [pools, setPools] = useState<ScoredPool[]>([]);
  const [poolsLoading, setPoolsLoading] = useState(true);
  const [poolsError, setPoolsError] = useState<string | null>(null);
  const [selectedPoolAddress, setSelectedPoolAddress] = useState('');

  const [walletNotice, setWalletNotice] = useState<string | null>(null);
  const wallet = useSolanaWallet();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.classList.toggle('light', theme === 'light');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    fetch('/api/market/overview')
      .then((r) => r.json())
      .then((d) => {
        if (typeof d.solPriceUsd === 'number') setSolPriceUsd(d.solPriceUsd);
        if (typeof d.solChange24hPct === 'number') setSolChange24hPct(d.solChange24hPct);
      })
      .catch(() => {
        // non-fatal
      });
  }, []);

  const loadPools = useCallback(async (nextMode: PoolFeedMode, nextQuery: string) => {
    setPoolsLoading(true);
    setPoolsError(null);
    try {
      const qs = new URLSearchParams({ mode: nextMode });
      if (nextQuery.trim()) qs.set('q', nextQuery.trim());
      const res = await fetch(`/api/pools?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load pools');
      const loaded = (json.pools || []) as ScoredPool[];
      setPools(loaded);
      if (loaded.length > 0) {
        setSelectedPoolAddress((prev) =>
          loaded.some((p) => p.address === prev) ? prev : loaded[0].address
        );
      }
    } catch (err) {
      setPoolsError(err instanceof Error ? err.message : 'Unable to fetch Solana pools');
    } finally {
      setPoolsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams({ mode });
    if (searchQuery.trim()) qs.set('q', searchQuery.trim());
    fetch(`/api/pools?${qs.toString()}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Failed to load pools');
        return json;
      })
      .then((json) => {
        if (cancelled) return;
        const loaded = (json.pools || []) as ScoredPool[];
        setPools(loaded);
        setPoolsError(null);
        if (loaded.length > 0) {
          setSelectedPoolAddress((prev) =>
            loaded.some((p) => p.address === prev) ? prev : loaded[0].address
          );
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPoolsError(err instanceof Error ? err.message : 'Unable to fetch Solana pools');
        }
      })
      .finally(() => {
        if (!cancelled) setPoolsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, searchQuery]);

  const selectedPool =
    pools.find((p) => p.address === selectedPoolAddress) || pools[0] || null;

  async function handleConnectWallet() {
    const res = await wallet.connect();
    if (!res.ok) {
      setWalletNotice(
        `${res.reason}. You can still audit any Solana contract, inspect the live Jupiter impact ladder, and run mainnet swap simulations.`
      );
      setTimeout(() => setWalletNotice(null), 5000);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenCommand={() => setCommandOpen(true)}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        solPriceUsd={solPriceUsd}
        solChange24hPct={solChange24hPct}
        walletAddress={wallet.address}
        connecting={wallet.connecting}
        onConnectWallet={handleConnectWallet}
        onDisconnectWallet={wallet.disconnect}
      />

      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        pools={pools}
        onSelectPool={(pool, targetTab) => {
          setSelectedPoolAddress(pool.address);
          if (targetTab) setActiveTab(targetTab);
        }}
        onSwitchTab={setActiveTab}
      />

      {walletNotice ? (
        <div
          aria-live="polite"
          className="mx-auto mt-3 w-full max-w-[1600px] px-4"
        >
          <Alert>
            <AlertDescription className="text-xs text-signal-warn">
              {walletNotice}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-4">
        {activeTab === 'scanner' ? (
          <ScannerTab
            pools={pools}
            loading={poolsLoading}
            error={poolsError}
            mode={mode}
            searchQuery={searchQuery}
            selectedPoolAddress={selectedPoolAddress}
            theme={theme}
            onChangeMode={(m) => {
              setSearchQuery('');
              setMode(m);
            }}
            onSearchSubmit={(q) => setSearchQuery(q)}
            onRefresh={() => loadPools(mode, searchQuery)}
            onSelectPool={(p) => setSelectedPoolAddress(p.address)}
            onGoToSizer={(p) => {
              setSelectedPoolAddress(p.address);
              setActiveTab('sizer');
            }}
            onGoToClmm={(p) => {
              setSelectedPoolAddress(p.address);
              setActiveTab('clmm');
            }}
          />
        ) : null}

        {activeTab === 'sizer' ? (
          <PositionSizerTab
            pools={pools}
            selectedPool={selectedPool}
            solPriceUsd={solPriceUsd}
            walletAddress={wallet.address}
            theme={theme}
            onSelectPool={(p) => setSelectedPoolAddress(p.address)}
            onConnectWallet={handleConnectWallet}
            onExecuteSwap={wallet.executeSwapTransaction}
          />
        ) : null}

        {activeTab === 'clmm' ? (
          <ClmmBacktesterTab
            pools={pools}
            selectedPool={selectedPool}
            theme={theme}
            onSelectPool={(p) => setSelectedPoolAddress(p.address)}
          />
        ) : null}

        {activeTab === 'wallet' ? (
          <WalletRiskTab connectedWallet={wallet.address} />
        ) : null}
      </main>

      <Footer />
    </div>
  );
}
