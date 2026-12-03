'use client';

export default function Footer() {
  return (
    <footer className="mt-auto border-t border-[#1E2530] bg-[#090B0E] py-4 text-xs text-[#8B949E]">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#E6EDF3]">TailGuard</span>
          <span>·</span>
          <span>
            Market & Solana DEX pool data powered by{' '}
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noreferrer"
              className="text-[#00E5A0] underline decoration-[#00E5A0]/40 underline-offset-2 hover:decoration-[#00E5A0]"
            >
              CoinGecko API
            </a>
          </span>
        </div>
        <div className="font-mono text-[11px]">
          Paper execution + Solana Devnet Memo attestations · Mainnet read-only inspection
        </div>
      </div>
    </footer>
  );
}
