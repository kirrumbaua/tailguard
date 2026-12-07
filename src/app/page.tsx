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
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { ScoredPool } from '@/lib/coingecko';
import { useSolanaWallet } from '@/lib/solanaWallet';

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<TabKey>('scanner');
  const [commandOpen, setCommandOpen] = useState(false);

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
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as TabKey)}
        className="flex min-h-screen flex-col gap-0"
      >
        <TopBar
          onSelectHome={() => setActiveTab('scanner')}
          onOpenCommand={() => setCommandOpen(true)}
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
          <div aria-live="polite" className="mx-auto mt-4 w-full max-w-[1360px] px-4 sm:px-6">
            <Alert className="rounded-xl border-border bg-card">
              <AlertDescription className="text-xs text-muted-foreground">
                {walletNotice}
              </AlertDescription>
            </Alert>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 sm:px-6 sm:py-8">
          <TabsContent value="scanner" className="mt-0">
            <ScannerTab
              pools={pools}
              loading={poolsLoading}
              error={poolsError}
              mode={mode}
              searchQuery={searchQuery}
              selectedPoolAddress={selectedPoolAddress}
              theme="dark"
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
          </TabsContent>

          <TabsContent value="sizer" className="mt-0">
            {activeTab === 'sizer' ? (
              <PositionSizerTab
                pools={pools}
                selectedPool={selectedPool}
                solPriceUsd={solPriceUsd}
                walletAddress={wallet.address}
                theme="dark"
                onSelectPool={(p) => setSelectedPoolAddress(p.address)}
                onConnectWallet={handleConnectWallet}
                onExecuteSwap={wallet.executeSwapTransaction}
              />
            ) : null}
          </TabsContent>

          <TabsContent value="clmm" className="mt-0">
            {activeTab === 'clmm' ? (
              <ClmmBacktesterTab
                pools={pools}
                selectedPool={selectedPool}
                theme="dark"
                onSelectPool={(p) => setSelectedPoolAddress(p.address)}
              />
            ) : null}
          </TabsContent>

          <TabsContent value="wallet" className="mt-0">
            {activeTab === 'wallet' ? (
              <WalletRiskTab connectedWallet={wallet.address} />
            ) : null}
          </TabsContent>
        </main>

        <Footer />
      </Tabs>
    </div>
  );
}
