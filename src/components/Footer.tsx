'use client';

export default function Footer() {
  return (
    <footer className="mt-auto border-t border-border bg-background py-5 text-xs text-muted-foreground">
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <span translate="no" className="font-medium text-foreground">
            TailGuard
          </span>
          <span aria-hidden="true" className="text-border">
            /
          </span>
          <span>
            Market and Solana DEX data powered by{' '}
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noreferrer"
              className="text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
            >
              CoinGecko API
            </a>
          </span>
        </div>
        <div className="font-mono text-[11px] text-muted-foreground">
          Mainnet Jupiter Swap v1 routing and Solana RPC verification
        </div>
      </div>
    </footer>
  );
}
