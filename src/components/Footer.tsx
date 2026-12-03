'use client';

export default function Footer() {
  return (
    <footer className="mt-auto border-t border-border bg-background py-3 text-xs text-muted-foreground">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4">
        <div className="flex flex-wrap items-center gap-2">
          <span translate="no" className="font-medium text-foreground">
            TailGuard
          </span>
          <span aria-hidden="true">/</span>
          <span>
            Market &amp; Solana DEX data powered by{' '}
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
          Paper execution &amp; Solana Devnet Memo attestations · Mainnet read-only RPC
        </div>
      </div>
    </footer>
  );
}
