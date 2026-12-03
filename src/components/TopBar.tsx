'use client';

import { ShieldAlert, Wallet, Activity, ExternalLink } from 'lucide-react';
import { fmtPct, fmtUsd } from '@/lib/format';

export type TabKey = 'scanner' | 'sizer' | 'clmm' | 'wallet';

interface TopBarProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  solPriceUsd: number;
  solChange24hPct: number;
  apiTier: string;
  walletAddress: string | null;
  hasWalletProvider: boolean;
  connecting: boolean;
  onConnectWallet: () => void;
  onDisconnectWallet: () => void;
}

const TABS: Array<{ key: TabKey; label: string; short: string }> = [
  { key: 'scanner', label: 'Long-Tail Scanner', short: 'Scanner' },
  { key: 'sizer', label: 'Position Sizer & Paper Desk', short: 'Position Sizer' },
  { key: 'clmm', label: 'CLMM LP Backtester', short: 'CLMM LP' },
  { key: 'wallet', label: 'Wallet Risk & Stress Test', short: 'Wallet Risk' },
];

export default function TopBar({
  activeTab,
  onSelectTab,
  solPriceUsd,
  solChange24hPct,
  apiTier,
  walletAddress,
  hasWalletProvider,
  connecting,
  onConnectWallet,
  onDisconnectWallet,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#1E2530] bg-[#090B0E]/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-[#00E5A0]/40 bg-[#00E5A0]/10 text-[#00E5A0]">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold tracking-tight text-[#E6EDF3]">
                TailGuard
              </span>
              <span className="rounded border border-[#1E2530] bg-[#11151C] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#8B949E]">
                Solana Risk Engine
              </span>
            </div>
            <p className="text-xs text-[#8B949E]">
              Slippage-capped sizing, CLMM IL & tail-risk control
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Live SOL Market Pill */}
          <div className="flex items-center gap-2 rounded-md border border-[#1E2530] bg-[#11151C] px-3 py-1.5 font-mono text-xs tabular-nums">
            <Activity className="h-3.5 w-3.5 text-[#00E5A0]" />
            <span className="text-[#8B949E]">SOL</span>
            <span className="font-semibold text-[#E6EDF3]">
              {solPriceUsd > 0 ? fmtUsd(solPriceUsd) : 'Loading...'}
            </span>
            {solPriceUsd > 0 && (
              <span
                className={
                  solChange24hPct >= 0 ? 'text-[#00E5A0]' : 'text-[#FF4D6D]'
                }
              >
                {fmtPct(solChange24hPct, true)}
              </span>
            )}
          </div>

          {/* CoinGecko Attribution Badge */}
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 rounded-md border border-[#1E2530] bg-[#11151C] px-2.5 py-1.5 text-xs text-[#8B949E] transition hover:border-[#00E5A0]/40 hover:text-[#E6EDF3] md:flex"
            title="Live data powered by CoinGecko API"
          >
            <span className="h-2 w-2 rounded-full bg-[#00E5A0]" />
            <span>CoinGecko API</span>
            <span className="rounded bg-[#161B24] px-1 py-0.5 font-mono text-[10px] text-[#E6EDF3]">
              {apiTier}
            </span>
            <ExternalLink className="h-3 w-3 opacity-70" />
          </a>

          {/* Solana Wallet Connect */}
          {walletAddress ? (
            <button
              onClick={onDisconnectWallet}
              className="flex items-center gap-2 rounded-md border border-[#00E5A0]/40 bg-[#00E5A0]/10 px-3 py-1.5 font-mono text-xs text-[#00E5A0] transition hover:bg-[#00E5A0]/20"
              title="Click to disconnect Solana wallet"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>
                {walletAddress.slice(0, 4)}...{walletAddress.slice(-4)}
              </span>
            </button>
          ) : (
            <button
              onClick={onConnectWallet}
              disabled={connecting}
              className="flex items-center gap-2 rounded-md border border-[#1E2530] bg-[#11151C] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition hover:border-[#00E5A0]/50 hover:text-[#00E5A0] disabled:opacity-50"
              title={
                hasWalletProvider
                  ? 'Connect Phantom or Solflare'
                  : 'No browser wallet detected — Devnet demo mode still active'
              }
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>{connecting ? 'Connecting...' : 'Connect Wallet'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="border-t border-[#1E2530]/80 bg-[#0D1015]">
        <nav className="mx-auto flex max-w-[1440px] gap-1 overflow-x-auto px-4 sm:px-6">
          {TABS.map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => onSelectTab(t.key)}
                className={`whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-medium transition sm:text-sm ${
                  active
                    ? 'border-[#00E5A0] text-[#00E5A0]'
                    : 'border-transparent text-[#8B949E] hover:text-[#E6EDF3]'
                }`}
              >
                <span className="hidden sm:inline">{t.label}</span>
                <span className="sm:hidden">{t.short}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
