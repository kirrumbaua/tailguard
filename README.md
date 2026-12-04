# TailGuard — Solana Liquidity, Sizing & CLMM Risk Ledger

> **Live Production App:** https://tailguard-gamma.vercel.app  
> **Demo Video (60s Walkthrough):** https://x.com/0xkakarotsh/status/2128697463615947163  
> **Track:** Superteam × CoinGecko Long Tail Hackathon (*Trading & Financial Markets*)  
> Live market, historical candle, token metadata, tokenized equities (`xStocks`), and Solana DEX pool data powered by **CoinGecko API**.

TailGuard is a Swiss-editorial quantitative risk ledger for Solana's long-tail DEX markets, answering four critical pre-trade and LP questions:
1. **Can I exit this pool (or tokenized stock) without taking a severe slippage haircut?** (*Market Risk* — `@tanstack/react-table` + live TradingView 96H candlesticks + `xStocks` tokenized equities radar + 5-factor `TailRisk` breakdown)
2. **What is the safe order size once risk budget, realized volatility, and pool depth all bind — and is the Solana transaction executable?** (*Execution & Gate* — interactive Pre-Trade Risk Gate + TradingView plotted Stop-Loss + live **Jupiter Mainnet VersionedTransaction (`v0`) builder & Solana VM simulation** + Paper Execution Ledger + Solana Devnet Memo attestation)
3. **Which concentrated liquidity band actually beats 50/50 HODL after impermanent loss?** (*CLMM Frontier* — exact Uniswap v3 replay on CoinGecko OHLCV + **7-Band Optimal-Range Frontier Solver** sweeping `±5%` through `Full` with 1-click optimal band selection)
4. **What is my wallet's true liquidation haircut, hidden SOL correlation, 95%/99% VaR/CVaR, and crash drawdown?** (*Wallet Audit* — Solana Mainnet RPC wallet inspection + 30D CoinGecko correlation matrix + joint SOL shock & TVL crunch stress simulator)

---

## Screenshots

| Market Risk (`xStocks` + TradingView 96H Candles) | Execution & Pre-Trade Risk Gate + Jupiter VM Sim |
|---|---|
| ![Market Risk](docs/screenshots/01_scanner.png) | ![Execution and Risk Gate](docs/screenshots/02_position_sizer.png) |

| 7-Band CLMM Optimal Frontier Solver | Wallet Audit (30D Correlation + Crash Stress) |
|---|---|
| ![CLMM Optimal Frontier](docs/screenshots/03_clmm_backtester.png) | ![Wallet Audit](docs/screenshots/04_wallet_risk.png) |

*(Includes instant 1-click **Archival Paper / Warm Ink Dark Mode** toggle in the top bar: [Dark Mode preview](docs/screenshots/05_dark_mode.png).)*

---

## Design Direction & Tech Stack
- **Visual System:** Swiss Editorial Quant (*Archival Paper `#F4F1EA` + Deep Ink `#141311` + Signal Vermilion `#D9381E` + Forest Ink `#0B6E47`*) with a 1-click Warm Obsidian Ink dark mode toggle.
- **Typography:** `Instrument Serif` (editorial display metrics & masthead), `Plus Jakarta Sans` (UI chrome), `IBM Plex Mono` (`tabular-nums` on every financial figure & formula).
- **Framework & Primitives:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4), `shadcn/ui` (Radix Nova: `Command` `⌘K` palette, `Tooltip` formula definitions, `Select`, `Slider`, `ToggleGroup`, `Avatar`, `Table`, `Skeleton`, `Alert`), `@tanstack/react-table`.
- **Financial Charting:** TradingView `lightweight-charts` v5 (theme-synced OHLCV candlesticks, volume histogram, plotted `Spot`, `Stop-Loss`, and CLMM `[Pa, Pb]` range lines) + Recharts (CLMM equity curves & 7-band frontier chart).
- **Solana & Testing:** `@solana/web3.js`, Jupiter Swap & Quote APIs, `vitest`.

---

## How CoinGecko API is Used

All market prices, token logos, historical candles, tokenized equity pools, and Solana DEX metrics route server-side through [src/lib/coingecko.ts](src/lib/coingecko.ts) backed by an in-memory TTL + request-dedup + stale-if-error cache ([src/lib/cache.ts](src/lib/cache.ts)).

Three automatic authentication tiers are supported via `.env.local`:
- **CoinGecko Analyst / Pro (`COINGECKO_API_KEY`):** Uses `https://pro-api.coingecko.com/api/v3` and `/onchain/networks/solana/...` (`x-cg-pro-api-key`) with automatic public fallback.
- **CoinGecko Demo (`COINGECKO_DEMO_API_KEY`):** Uses `x-cg-demo-api-key` for core spot/market-chart endpoints paired with onchain pool endpoints.
- **Public Zero-Key Fallback:** Works immediately out of the box with zero API keys.

| Feature | CoinGecko Endpoint Used | Role in TailGuard |
|---|---|---|
| Live SOL Benchmark | `/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true` | Header market feed & Jupiter lamport sizing |
| 30D Historical Return Series | `/coins/{id}/market_chart?vs_currency=usd&days=30` | Daily portfolio beta, 30D Pearson correlation matrix & VaR/CVaR |
| Pool Discovery, `xStocks` & Logos | `/onchain/networks/solana/{trending_pools,pools,new_pools}` & `/search/pools?network=solana` | Feeds the 5-factor `TailRisk` scanner, `xStocks` (`NVDAx`, `TSLAx`, `AAPLx`, `SPYx`, `COINx`), and real token `image_url` avatars |
| Realized Volatility & CLMM Frontier | `/onchain/networks/solana/pools/{address}/ohlcv/{hour,day}` | Powers TradingView candlesticks, 14H ATR stop sizing, annualized vol & 7-band CLMM frontier optimization |
| Multi-Mint Wallet Pricing | `/onchain/networks/solana/tokens/multi/{mints}` & `/pools/multi/{pools}` | Batch-prices SPL wallet holdings, fetches real logos & maps primary pool TVL for exit haircuts |

---

## How Solana is Used

1. **Solana Mainnet Swap Transaction Builder & VM Simulation (`/api/jupiter/swap-preview`):** Behind TailGuard's pre-trade risk gate, builds a real Solana Mainnet Jupiter VersionedTransaction (`v0`) via `POST https://lite-api.jup.ag/swap/v1/swap` and surfaces serialized transaction size (`bytes`), simulated `computeUnitLimit`, `simulationSlot`, priority fee estimate, and live DEX route impact (`Meteora DLMM`, `Raydium`, `Orca`).
2. **Solana Mainnet Wallet Audit (`/api/solana/wallet`):** Validates any base58 `PublicKey` via `@solana/web3.js` (`Connection.getBalance` + `getParsedTokenAccountsByOwner` for `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`), batch-prices all SPL holdings with CoinGecko, and calculates instant exit haircuts, 30D correlations, Historical VaR/CVaR, and crash stress tests.
3. **Wallet Connect (`src/lib/solanaWallet.ts`):** Native browser provider detection for Phantom / Solflare (`window.phantom?.solana`, `window.solflare`, `window.solana`) for 1-click wallet inspection and Devnet transaction signing.
4. **Solana Devnet Memo Risk Attestation (`/api/solana/devnet-attest`):** Constructs and broadcasts a verifiable JSON risk-plan payload to the Solana Memo program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) on `https://api.devnet.solana.com`.

---

## Quant Methodology & Verification

All quantitative math lives in framework-free, unit-tested TypeScript modules under `src/lib/quant/`:

- **Constant-Product Slippage & Exact Inverse Size Cap (`src/lib/quant/risk.ts`):**
  - Modeled price impact: `impact(S) = S / (TVL / 2 + S)`
  - Exact inverse size cap: `S_max = (TVL / 2) * (maxImpact / (1 - maxImpact))`
- **3-Constraint Position Sizer & Pre-Trade Risk Gate (`computePositionSizing`):**
  - `Recommended Size = min(Risk Budget Cap, Volatility-Scaled Cap, Pool Liquidity Cap)` with live 14-period hourly ATR stop-loss calibration and oversized-order blocking.
- **5-Factor TailRisk Score (`0–100`):** Reserve Depth (`0–25`), `$5K` Slippage Resilience (`0–25`), Orderflow Balance & Unique Traders (`0–20`), Pool Age & FDV/TVL Overhang (`0–15`), and Volatility Stability (`0–15`).
- **CLMM Backtester & 7-Band Frontier Solver (`src/lib/quant/clmm.ts`):** Chronologically sorts & deduplicates OHLCV candles, solves exact Uniswap v3 liquidity `L` on `[Pa, Pb]`, enforces `IL <= 0` off-entry and `$0` out-of-range fees, and sweeps `±5%`..`Full` to identify the optimal fee-vs-IL band.
- **Portfolio Risk & Stress Engine (`src/lib/quant/portfolio.ts`):** Historical `95% / 99%` VaR & CVaR, SOL beta, HHI concentration, honest 30D Pearson correlation matrix (returns `null` → `—` if an asset lacks history instead of fabricating `0.00`), and joint SOL drawdown + TVL withdrawal stress shocks.

Run the deterministic unit test suite (`8/8` tests):
```bash
npm test
```

---

## Local Setup

```bash
git clone https://github.com/kirrumbaua/tailguard.git
cd tailguard
npm install
cp .env.example .env.local   # Optional: add COINGECKO_API_KEY
npm test                     # Verify 8/8 quant unit tests pass
npm run dev                  # Start at http://localhost:3000
```

Production checks:
```bash
npm run lint
npm run build
```

---

## Disclaimer & Attribution
- Paper trading desk, swap dry-run simulation & Solana Devnet Memo attestations only; no mainnet funds are moved automatically by TailGuard.
- Market & DEX data powered by [CoinGecko API](https://www.coingecko.com/en/api).
