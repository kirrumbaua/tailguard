# TailGuard — Solana Long-Tail Liquidity, Position Sizing & CLMM Risk Terminal

> Built for the **Superteam × CoinGecko Long Tail Hackathon** (*Trading & Financial Markets* track).  
> Live market and Solana DEX pool data powered by **CoinGecko API**.

TailGuard answers the four quantitative questions traders and LPs get wrong in long-tail Solana markets:
1. **Can I actually exit this token without a massive slippage haircut?** (`Long-Tail Scanner`)
2. **What is the safe order size once risk budget, realized volatility, and pool depth all bind?** (`Position Sizer & Paper Desk`)
3. **Did concentrated LP fees actually beat 50/50 HODL after impermanent loss?** (`CLMM LP Backtester`)
4. **What is my wallet's true instant-liquidation haircut, hidden SOL correlation, 95%/99% VaR/CVaR, and crash survival?** (`Wallet Risk & Stress Test`)

---

## Screenshots

| Long-Tail Liquidity Scanner | 3-Constraint Position Sizer & Paper Desk |
|---|---|
| ![Long-Tail Scanner](docs/screenshots/01_scanner.png) | ![Position Sizer](docs/screenshots/02_position_sizer.png) |

| Concentrated Liquidity (CLMM) IL Backtester | Solana Wallet Risk & Stress Simulator |
|---|---|
| ![CLMM Backtester](docs/screenshots/03_clmm_backtester.png) | ![Wallet Risk](docs/screenshots/04_wallet_risk.png) |

---

## How CoinGecko API is Used

All market prices, historical candles, and Solana DEX pool metrics run server-side through [src/lib/coingecko.ts](src/lib/coingecko.ts) backed by an in-memory TTL + stale-if-error cache ([src/lib/cache.ts](src/lib/cache.ts)).

TailGuard supports three automatic authentication tiers via environment variables:
- **CoinGecko Analyst / Pro (`COINGECKO_API_KEY`):** Uses `https://pro-api.coingecko.com/api/v3` and `https://pro-api.coingecko.com/api/v3/onchain/...` (`x-cg-pro-api-key`) with automatic public fallback if needed.
- **CoinGecko Demo (`COINGECKO_DEMO_API_KEY`):** Uses `x-cg-demo-api-key` for core spot/market-chart calls paired with onchain pool endpoints.
- **Public Zero-Key Fallback:** Works out of the box with zero API keys using CoinGecko public REST + GeckoTerminal v2 endpoints.

| Feature | CoinGecko Endpoint Used | Purpose in TailGuard |
|---|---|---|
| Live SOL Benchmark | `/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true` | Header market feed & Jupiter lamport conversion |
| 30D SOL Return Series | `/coins/solana/market_chart?vs_currency=usd&days=30` | Daily portfolio beta, correlation & stress baseline |
| Pool Discovery & Search | `/onchain/networks/solana/{trending_pools,pools,new_pools}` & `/search/pools?network=solana` | Feeds the 5-factor `TailRisk` scanner & slippage ladder |
| Realized Volatility & Backtest | `/onchain/networks/solana/pools/{address}/ohlcv/{hour,day}` | Computes 14-period ATR stop distance, annualized vol, VaR & CLMM simulation |
| Multi-Mint Wallet Pricing | `/onchain/networks/solana/tokens/multi/{mints}` & `/pools/multi/{pools}` | Batch-prices SPL wallet holdings & fetches each asset's primary pool TVL |

---

## How Solana is Used

1. **Solana Mainnet Wallet Audit (`/api/solana/wallet`):** Validates any base58 `PublicKey` via `@solana/web3.js` (`Connection.getBalance` + `getParsedTokenAccountsByOwner` for `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`), batch-prices all SPL holdings with CoinGecko, and computes per-asset AMM exit haircuts, 30D pairwise correlation, Historical 95%/99% VaR & CVaR, and SOL crash + TVL crunch stress scenarios.
2. **Wallet Connect (`src/lib/solanaWallet.ts`):** Native browser detection for Phantom / Solflare (`window.phantom?.solana`, `window.solflare`, `window.solana`) to inspect your own wallet or sign Devnet transactions directly.
3. **Live Jupiter Mainnet Route Verification (`/api/jupiter/quote`):** Cross-checks TailGuard's single-pool constant-product impact model against live Solana aggregated DEX routing (`lite-api.jup.ag/swap/v1/quote`) showing exact DEX venues (`Meteora DLMM`, `Raydium`, `Orca`, etc.).
4. **Solana Devnet Memo Risk Attestation (`/api/solana/devnet-attest`):** Builds and sends a verifiable JSON risk-plan payload to the Solana Memo program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) on `https://api.devnet.solana.com` (via connected wallet or ephemeral Devnet airdrop signer, gracefully displaying the exact verifiable memo payload if public Devnet faucet rate-limits trigger).

---

## Quant Methodology & Verification

All quantitative logic lives in pure, framework-free TypeScript modules under `src/lib/quant/`:

- **Constant-Product Slippage & Liquidity Cap (`src/lib/quant/risk.ts`):**
  - Modeled price impact: `impact(S) = S / (TVL / 2 + S)`
  - Exact inverse liquidity cap: `S_max = (TVL / 2) * (maxImpact / (1 - maxImpact))`
- **3-Constraint Position Sizer (`computePositionSizing`):**
  - `Recommended Size = min(Risk Budget Cap, Volatility-Scaled Cap, Pool Liquidity Cap)` and explicitly surfaces the binding constraint + modeled round-trip slippage drag.
- **5-Factor TailRisk Score (`0–100`):** Combines Reserve Depth (`0–25`), `$5K` Slippage Resilience (`0–25`), Orderflow Balance & Unique Traders (`0–20`), Pool Age & FDV/TVL Overhang (`0–15`), and Price Stability (`0–15`).
- **Concentrated Liquidity (CLMM) Backtester (`src/lib/quant/clmm.ts`):**
  - Chronologically sorts and deduplicates CoinGecko OHLCV candles, solves exact Uniswap v3 liquidity `L` on `[Pa, Pb]` around entry close `P_0`, compares `LP + Fees` vs `50/50 HODL` vs `LP Ex-Fees`, guarantees `IL <= 0` off entry, accrues `0` fees on out-of-range candles, and tracks peak-to-trough max drawdown.
- **Portfolio Risk & Stress Engine (`src/lib/quant/portfolio.ts`):**
  - Computes Historical `95% / 99%` VaR & CVaR (Expected Shortfall), SOL beta, HHI concentration, pairwise 30D Pearson correlation matrix, and interactive joint SOL drawdown + DEX pool TVL withdrawal stress shocks.

Run the deterministic `vitest` suite anytime:
```bash
npm test
```

---

## Local Setup

```bash
git clone <repo-url>
cd tailguard
npm install
cp .env.example .env.local   # Optional: add COINGECKO_API_KEY
npm test                     # Verify 7/7 quant unit tests pass
npm run dev                  # Start at http://localhost:3000
```

Production checks:
```bash
npm run lint
npm run build
```

---

## Disclaimer & Attribution
- Paper trading desk & Solana Devnet Memo attestations only; no mainnet funds are moved by TailGuard.
- Market & DEX data powered by [CoinGecko API](https://www.coingecko.com/en/api).
