# TailGuard — Solana Liquidity, Sizing & CLMM Risk Terminal

> Built for the **Superteam × CoinGecko Long Tail Hackathon** (*Trading & Financial Markets* track).  
> Live market, historical candle, token metadata, and Solana DEX pool data powered by **CoinGecko API**.

TailGuard is a quantitative risk workbench for Solana's long-tail DEX markets, designed around four core trader & LP risk questions:
1. **Can I exit this pool without taking a severe slippage haircut?** (*Market Risk* — `@tanstack/react-table` + live TradingView 96H candlesticks + 5-factor TailRisk breakdown)
2. **What is the safe order size once risk budget, realized volatility, and pool depth all bind?** (*Execution & Sizing* — TradingView chart with plotted Spot & Stop-Loss lines + live Jupiter Mainnet aggregated route vs single-pool tail bound + Paper Execution Ledger + Solana Devnet Memo attestation)
3. **Did concentrated LP fees actually beat 50/50 HODL after impermanent loss?** (*CLMM Backtest* — exact Uniswap v3 math replayed on CoinGecko OHLCV with TradingView `[Pa, Pb]` range bounds + LP-vs-HODL equity curve)
4. **What is my wallet's true instant liquidation haircut, hidden SOL correlation, 95%/99% VaR/CVaR, and crash drawdown?** (*Wallet Audit* — Solana Mainnet RPC wallet inspection + 30D CoinGecko correlation matrix + joint SOL shock & TVL crunch stress simulator)

---

## Screenshots

| Market Risk (`@tanstack/react-table` + TradingView Candles) | Execution & Position Sizing (Plotted Stop + Jupiter Quote) |
|---|---|
| ![Market Risk](docs/screenshots/01_scanner.png) | ![Execution and Sizing](docs/screenshots/02_position_sizer.png) |

| CLMM LP Backtester (`[Pa, Pb]` Range + IL vs HODL) | Wallet Audit (Real 30D Correlation + Stress Simulator) |
|---|---|
| ![CLMM Backtester](docs/screenshots/03_clmm_backtester.png) | ![Wallet Audit](docs/screenshots/04_wallet_risk.png) |

---

## Tech Stack & Craft
- **Framework:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4)
- **UI Primitives & Grid:** `shadcn/ui` (Radix Nova: `Command` `⌘K` palette, `Tooltip` formula definitions, `Select`, `Slider`, `ToggleGroup`, `Avatar`, `Table`, `Skeleton`, `Alert`) + `@tanstack/react-table`
- **Financial Charting:** TradingView `lightweight-charts` v5 (interactive OHLCV candlesticks, volume histograms, horizontal Stop-Loss & CLMM `[Pa, Pb]` range price lines) + Recharts (CLMM vs HODL equity curves)
- **Typography:** `Inter` + `IBM Plex Mono` (`tabular-nums`) on a restrained monochrome zinc/obsidian palette
- **Solana & Testing:** `@solana/web3.js`, Jupiter Quote API, `vitest`

---

## How CoinGecko API is Used

All market prices, token logos, historical candles, and Solana DEX metrics route server-side through [src/lib/coingecko.ts](src/lib/coingecko.ts) backed by an in-memory TTL + request-dedup + stale-if-error cache ([src/lib/cache.ts](src/lib/cache.ts)).

Three automatic authentication tiers are supported via `.env.local`:
- **CoinGecko Analyst / Pro (`COINGECKO_API_KEY`):** Uses `https://pro-api.coingecko.com/api/v3` and `/onchain/networks/solana/...` (`x-cg-pro-api-key`) with automatic public fallback.
- **CoinGecko Demo (`COINGECKO_DEMO_API_KEY`):** Uses `x-cg-demo-api-key` for core spot/market-chart endpoints paired with onchain pool endpoints.
- **Public Zero-Key Fallback:** Works immediately out of the box with zero API keys.

| Feature | CoinGecko Endpoint Used | Role in TailGuard |
|---|---|---|
| Live SOL Benchmark | `/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true` | Header market feed & Jupiter lamport sizing |
| 30D Historical Return Series | `/coins/{id}/market_chart?vs_currency=usd&days=30` | Daily portfolio beta, 30D Pearson correlation matrix & VaR/CVaR |
| Pool Discovery, Search & Logos | `/onchain/networks/solana/{trending_pools,pools,new_pools}` & `/search/pools?network=solana` | Feeds the 5-factor `TailRisk` scanner, slippage ladder, and real token `image_url` avatars |
| Realized Volatility & CLMM Replay | `/onchain/networks/solana/pools/{address}/ohlcv/{hour,day}` | Powers TradingView candlesticks, 14H ATR stop sizing, annualized vol & CLMM simulation |
| Multi-Mint Wallet Pricing | `/onchain/networks/solana/tokens/multi/{mints}` & `/pools/multi/{pools}` | Batch-prices SPL wallet holdings, fetches real logos & maps primary pool TVL for exit haircuts |

---

## How Solana is Used

1. **Solana Mainnet Wallet Audit (`/api/solana/wallet`):** Validates any base58 `PublicKey` via `@solana/web3.js` (`Connection.getBalance` + `getParsedTokenAccountsByOwner` for `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`), batch-prices all SPL holdings with CoinGecko, and calculates instant exit haircuts, 30D correlations, Historical VaR/CVaR, and crash stress tests.
2. **Wallet Connect (`src/lib/solanaWallet.ts`):** Native browser provider detection for Phantom / Solflare (`window.phantom?.solana`, `window.solflare`, `window.solana`) for 1-click wallet inspection and Devnet transaction signing.
3. **Live Jupiter Mainnet Route Verification (`/api/jupiter/quote`):** Cross-checks TailGuard's conservative single-pool constant-product tail bound against live Solana aggregated DEX routing (`lite-api.jup.ag/swap/v1/quote`) across Meteora DLMM, Raydium, Orca, and more.
4. **Solana Devnet Memo Risk Attestation (`/api/solana/devnet-attest`):** Constructs and broadcasts a verifiable JSON risk-plan payload to the Solana Memo program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) on `https://api.devnet.solana.com` (via connected wallet or ephemeral Devnet signer, gracefully surfacing the exact memo payload if the public Devnet faucet is rate-limited).

---

## Quant Methodology & Verification

All quantitative math lives in framework-free, unit-tested TypeScript modules under `src/lib/quant/`:

- **Constant-Product Slippage & Exact Inverse Size Cap (`src/lib/quant/risk.ts`):**
  - Modeled price impact: `impact(S) = S / (TVL / 2 + S)`
  - Exact inverse size cap: `S_max = (TVL / 2) * (maxImpact / (1 - maxImpact))`
- **3-Constraint Position Sizer (`computePositionSizing`):**
  - `Recommended Size = min(Risk Budget Cap, Volatility-Scaled Cap, Pool Liquidity Cap)` with live 14-period hourly ATR stop-loss suggestion.
- **5-Factor TailRisk Score (`0–100`):** Reserve Depth (`0–25`), `$5K` Slippage Resilience (`0–25`), Orderflow Balance & Unique Traders (`0–20`), Pool Age & FDV/TVL Overhang (`0–15`), and Volatility Stability (`0–15`).
- **Concentrated Liquidity (CLMM) Backtester (`src/lib/quant/clmm.ts`):** Chronologically sorts & deduplicates OHLCV candles, solves exact Uniswap v3 liquidity `L` on `[Pa, Pb]` around entry `P₀`, enforces `IL <= 0` off-entry and `$0` out-of-range fees, and compares `LP + Fees` vs `50/50 HODL` vs `LP Ex-Fees`.
- **Portfolio Risk & Stress Engine (`src/lib/quant/portfolio.ts`):** Historical `95% / 99%` VaR & CVaR, SOL beta, HHI concentration, honest 30D Pearson correlation matrix (returns `null` → `—` if an asset lacks return history instead of fabricating `0.00`), and joint SOL drawdown + TVL withdrawal stress shocks.

Run the deterministic unit test suite:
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
