# TailGuard

Live app: https://tailguard-gamma.vercel.app  
60s demo: https://x.com/0xkakarotsh/status/2128697463615947163  
Track: Superteam x CoinGecko Long Tail Hackathon (Trading & Financial Markets)

Pre-trade slippage gate, position sizer, CLMM range solver, and wallet stress tool for long-tail Solana pools and tokenized equities (`xStocks`). Market prices, candles, logos, and Solana DEX data come from the [CoinGecko API](https://www.coingecko.com/en/api).

## What it does

- **Market Risk:** Scans trending Solana pools, top 24h volume, new launches, and Solana `xStocks` (`NVDAx`, `TSLAx`, `AAPLx`, `SPYx`, `COINx`, `QQQx`). Scores each pool (`0` to `100`) on reserve depth, `$5K` slippage, orderflow balance, pool age/FDV ratio, and volatility, alongside 96H candlesticks.
- **Execution & Gate:** Caps order size using the tightest of three limits (equity risk budget, 7D realized volatility, and pool reserve depth) with optional `1.5x` 14H ATR stops. Blocks oversized clips, plots entry and stop lines on the chart, simulates a real Jupiter mainnet swap (`VersionedTransaction v0`) via `/api/jupiter/swap-preview`, logs paper trades locally, and writes risk-plan receipts to Solana Devnet Memo.
- **CLMM Frontier:** Replays concentrated liquidity fee accrual against impermanent loss on CoinGecko OHLCV across 7 bands (`±5%` to `Full`) and lets you apply the top-performing band in one click.
- **Wallet Audit:** Reads any Solana mainnet base58 address over RPC (`@solana/web3.js`), prices SPL balances via CoinGecko, and computes instant exit slippage haircuts, historical `95%`/`99%` VaR and CVaR, a 30-day pairwise return correlation matrix, and joint SOL drawdown + TVL crunch stress scenarios.

## Screenshots

| Market Risk (`xStocks` + 96H Candles) | Execution Gate + Jupiter Swap Sim |
|---|---|
| ![Market Risk](docs/screenshots/01_scanner.png) | ![Execution and Risk Gate](docs/screenshots/02_position_sizer.png) |

| 7-Band CLMM Frontier | Wallet Audit (30D Correlation + Crash Stress) |
|---|---|
| ![CLMM Frontier](docs/screenshots/03_clmm_backtester.png) | ![Wallet Audit](docs/screenshots/04_wallet_risk.png) |

Light and dark themes toggle from the top bar ([dark theme screenshot](docs/screenshots/05_dark_mode.png)).

## CoinGecko API usage

All requests go through server-side routes in [src/lib/coingecko.ts](src/lib/coingecko.ts) with TTL caching, in-flight deduplication, and stale-if-error fallback in [src/lib/cache.ts](src/lib/cache.ts).

Supported auth modes via `.env.local`:
- `COINGECKO_API_KEY`: uses `https://pro-api.coingecko.com/api/v3` (`x-cg-pro-api-key`) with automatic public fallback.
- `COINGECKO_DEMO_API_KEY`: uses `x-cg-demo-api-key` for spot/market-chart endpoints alongside onchain pool endpoints.
- No key set: falls back to public endpoints out of the box.

| Module | CoinGecko Endpoint | Purpose |
|---|---|---|
| Header & Sizing | `/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true` | Live SOL price and Jupiter lamport conversion |
| Wallet Correlations & VaR | `/coins/{id}/market_chart?vs_currency=usd&days=30` | 30-day daily returns for beta, correlation matrix, and VaR/CVaR |
| Pool Scanner & `xStocks` | `/onchain/networks/solana/{trending_pools,pools,new_pools}`, `/onchain/search/pools?network=solana` | Pool list, `xStocks` filtering, reserve depth, and token logos |
| Candles, ATR & CLMM | `/onchain/networks/solana/pools/{address}/ohlcv/{hour,day}` | 96H/7D/30D candles, 14H ATR stops, volatility, and CLMM replay |
| Wallet Pricing | `/onchain/networks/solana/tokens/multi/{mints}`, `/onchain/networks/solana/pools/multi/{pools}` | Batch SPL token pricing, logos, and primary pool TVL |

## Solana integration

- **Jupiter mainnet swap preview (`/api/jupiter/swap-preview`):** Calls `https://lite-api.jup.ag/swap/v1/swap` to build and simulate a `v0` transaction for the capped order size, returning tx byte length, compute unit limit, simulation slot, and live route impact.
- **Mainnet wallet inspection (`/api/solana/wallet`):** Validates base58 addresses via `@solana/web3.js` (`getBalance` and `getParsedTokenAccountsByOwner`) to audit real holdings.
- **Browser wallet connect (`src/lib/solanaWallet.ts`):** Connects Phantom or Solflare for one-click inspection and Devnet signing.
- **Devnet Memo receipts (`/api/solana/devnet-attest`):** Writes a compact JSON risk plan to Solana's Memo program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) on Devnet.

## Stack & math

- Next.js 16 (App Router, TypeScript, Tailwind CSS v4), `shadcn/ui`, `@tanstack/react-table`, TradingView `lightweight-charts` v5, Recharts, `@solana/web3.js`, Vitest.
- Quantitative logic lives in standalone TypeScript files under `src/lib/quant/`:
  - `risk.ts`: constant-product impact `S / (TVL / 2 + S)`, inverse depth cap `(TVL / 2) * (maxImpact / (1 - maxImpact))`, 3-constraint sizing, and 5-factor `TailRisk` scoring.
  - `clmm.ts`: Uniswap v3 liquidity `L` on `[Pa, Pb]`, out-of-range zero-fee enforcement, IL calculation, and 7-band sweep.
  - `portfolio.ts`: historical `95%`/`99%` VaR and CVaR, SOL beta, HHI concentration, pairwise Pearson correlation (returns `null` instead of `0.00` when history is missing), and joint drawdown/TVL stress testing.

## Local setup

```bash
git clone https://github.com/kirrumbaua/tailguard.git
cd tailguard
npm install
cp .env.example .env.local   # Optional: add COINGECKO_API_KEY
npm test                     # Runs 8 Vitest unit tests
npm run dev                  # http://localhost:3000
```

Build checks:

```bash
npm run lint
npm run build
```

## Notes

- Paper execution, swap simulation, and Solana Devnet Memo receipts only. No mainnet transactions are signed or broadcast.
- Market and DEX data powered by [CoinGecko API](https://www.coingecko.com/en/api).
