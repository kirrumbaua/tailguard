# TailGuard

Live app: https://tailguard-gamma.vercel.app  
Track: Superteam x CoinGecko Long Tail Hackathon (Trading and Financial Markets)

Solana DEX risk terminal for auditing any token contract address, measuring live Jupiter impact ladders across clip sizes, executing split-tranche mainnet swaps, solving CLMM LP ranges, and stress-testing wallet exits. Market prices, candles, token logos, and Solana DEX data are powered by the [CoinGecko API](https://www.coingecko.com/en/api).

## What It Does

- **Market Risk and Paste Any Solana CA Audit:** Scans trending Solana pools, top 24h volume, new launches, and Solana `xStocks` (`NVDAx`, `TSLAx`, `AAPLx`, `SPYx`, `COINx`, `QQQx`), or paste any Solana token contract address (CA) or pool address to run an instant live liquidity audit. Scores each pool (`0` to `100`) across reserve depth, `$5K` slippage resilience, orderflow balance, pool maturity/FDV ratio, and volatility alongside 96H CoinGecko OHLCV candlesticks.
- **Execution Desk (Live 4-Clip Jupiter Impact Ladder and Split-Tranche Execution):** Caps single-clip size using the tightest of three pre-trade limits (equity risk budget, 7D realized volatility, and pool reserve depth) with optional `1.5x` 14H ATR stop placement. Runs 4 parallel live Jupiter Swap v1 quotes (`$1K`, `$5K`, `$10K`, `$25K` in USDC or SOL) right above a 7D candlestick chart with plotted stop lines. Whenever a target order exceeds the safe single-clip cap, TailGuard automatically builds a **Mainnet Split-Tranche Queue** (`Tranche 1 / N` .. `Tranche N / N`) with real Phantom/Solflare Jupiter v0 execution plus zero-balance mainnet RPC simulation (`Slot`, DEX route, tx bytes, compute units, live impact).
- **CLMM Frontier:** Replays concentrated liquidity fee accrual against impermanent loss on CoinGecko OHLCV across 7 bands (`+-5%` to `Full`) and lets traders apply the optimal range in one click.
- **Wallet Audit:** Reads any Solana mainnet base58 address over RPC (`@solana/web3.js`), prices SPL holdings via CoinGecko, and computes instant exit slippage haircuts, historical `95%`/`99%` VaR and CVaR, a 30-day pairwise return correlation matrix, and joint SOL drawdown + DEX TVL crunch stress scenarios.

## Screenshots

| Market Risk Scanner and Paste Any CA Audit | Execution Desk (4-Clip Impact Ladder and Split-Tranche Queue) |
|---|---|
| ![TailGuard Market Risk](docs/screenshots/01_market_risk.png) | ![TailGuard Execution Desk](docs/screenshots/02_execution_desk.png) |

| 7-Band CLMM Optimal-Range Frontier | Wallet Audit (30D Correlation and Stress Test) |
|---|---|
| ![TailGuard CLMM Frontier](docs/screenshots/03_clmm_frontier.png) | ![TailGuard Wallet Audit](docs/screenshots/04_wallet_audit.png) |

## CoinGecko API Usage

All requests run through server-side Next.js route handlers in [src/lib/coingecko.ts](src/lib/coingecko.ts) with in-memory TTL caching, in-flight deduplication, stale-if-error fallback ([src/lib/cache.ts](src/lib/cache.ts)), and `Vercel-CDN-Cache-Control` edge caching (`s-maxage=30, stale-while-revalidate=60` on live pools and SOL overview, `s-maxage=60` on OHLCV).

| Module | CoinGecko Endpoint | Purpose |
|---|---|---|
| Header and Sizing | `/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true` | Live SOL price and Jupiter input sizing |
| Wallet Correlations and VaR | `/coins/{id}/market_chart?vs_currency=usd&days=30` | 30-day daily returns for beta, correlation matrix, and VaR/CVaR |
| Pool Scanner and Paste Any CA | `/onchain/networks/solana/{trending_pools,pools,new_pools}`, `/onchain/networks/solana/tokens/{ca}/pools`, `/onchain/search/pools` | Live pool feeds, exact Token CA lookup, `xStocks`, reserve depth, and logos |
| Candles, ATR, and CLMM | `/onchain/networks/solana/pools/{address}/ohlcv/{hour,day}` | 96H/7D/30D candles, 14H ATR stops, volatility, and CLMM replay |
| Wallet Pricing | `/onchain/networks/solana/tokens/multi/{mints}`, `/onchain/networks/solana/pools/multi/{pools}` | Batch SPL token pricing, logos, and primary pool TVL |

## Solana and Jupiter Architecture

- **Live 4-Clip Impact Ladder (`/api/jupiter/ladder`):** Runs 4 parallel Jupiter Swap v1 quotes (`$1K`, `$5K`, `$10K`, `$25K`) in USDC or SOL against any audited token mint.
- **Mainnet Split-Tranche Swap Builder and Execution (`/api/jupiter/swap-preview`, `/api/solana/send`, `src/lib/solanaWallet.ts`):** Builds real Solana mainnet `VersionedTransaction (v0)` swaps for each safe tranche clip, signs and broadcasts via Phantom/Solflare with live Solscan confirmation links, and supports zero-balance mainnet RPC simulation (`Slot`, route labels, compute units, live impact) for unfunded or disconnected wallets.
- **Mainnet Wallet Inspection (`/api/solana/wallet`):** Validates base58 addresses via `@solana/web3.js` (`getBalance` and `getParsedTokenAccountsByOwner`) to audit live holdings.

## Stack and Quantitative Modules

- Next.js 16 (App Router, TypeScript, Tailwind CSS v4), `shadcn/ui`, `@tanstack/react-table`, TradingView `lightweight-charts` v5, Recharts, `@solana/web3.js`, Vitest.
- Standalone quantitative modules under `src/lib/quant/`:
  - `risk.ts`: constant-product impact `S / (TVL / 2 + S)`, inverse depth cap `(TVL / 2) * (maxImpact / (1 - maxImpact))`, 3-constraint sizing, and 5-factor `TailRisk` scoring.
  - `clmm.ts`: Uniswap v3 liquidity `L` on `[Pa, Pb]`, out-of-range zero-fee enforcement, impermanent loss calculation, and 7-band frontier sweep.
  - `portfolio.ts`: historical `95%`/`99%` VaR and CVaR, SOL beta, HHI concentration, pairwise Pearson correlation, and joint drawdown/TVL stress testing.

## Local Setup

```powershell
git clone https://github.com/kirrumbaua/tailguard.git
cd tailguard
npm.cmd install
Copy-Item .env.example .env.local   # Optional: add COINGECKO_API_KEY
npm.cmd test                        # Runs 8 Vitest unit tests
npm.cmd run lint
npm.cmd run build
npm.cmd run dev                     # http://localhost:3000
```

## Attribution

Market and Solana DEX data powered by [CoinGecko API](https://www.coingecko.com/en/api). Built by `@0xkakarotsh` (`kakarot.sh`).
