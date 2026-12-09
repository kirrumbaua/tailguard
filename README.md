# Bipr

Solana basis, liquidity risk, and split-tranche execution terminal.

Live app: https://tailguard-gamma.vercel.app  
Track: Superteam x CoinGecko Long Tail Hackathon (Trading and Financial Markets)

Bipr unifies CoinGecko Pro perpetual derivatives across Hyperliquid, Binance Futures, and Bybit with CoinGecko Onchain Solana pool liquidity, live 4-clip Jupiter Swap v1 routing, concentrated liquidity (CLMM) range backtesting, and mainnet portfolio stress testing. Data provided by [CoinGecko](https://www.coingecko.com/en/api).

## Built from 1 Dec 2026

All quant modules, API route handlers, cross-venue perp-vs-DEX executable basis (`bps`) calculations, Jupiter split-tranche `v0` execution, CLMM frontier replay, and wallet correlation stress tests were designed and built during the Superteam x CoinGecko Long Tail Hackathon (1 Dec 2026 onwards). Rebranded from `TailGuard` to `Bipr` for basis-point execution precision.

## What It Does

- **Market Risk and Perp Basis Scanner:** Scans trending Solana pools, top 24h volume, new launches, Solana `xStocks` (`NVDAx`, `TSLAx`, `AAPLx`, `SPYx`, `COINx`, `QQQx`), and **Perp basis** (matching canonical Solana perp tokens across Hyperliquid, Binance Futures, and Bybit with a 15% price-sanity guard to block ticker collisions), or paste any Solana token contract address (CA) or pool address. Scores every pool (`Bipr Score` `0` to `100`) alongside 96H CoinGecko OHLCV candlesticks.
- **Execution Desk (Executable Basis, Live 4-Clip Jupiter Ladder & Split-Tranche Execution):** Expresses every Jupiter quote rung in `bps`, compares live DEX slippage + pool fee against perp basis & annualized funding carry (`Net executable edge`), and automatically breaks oversized orders into a **Mainnet Split-Tranche Queue** (`Tranche 1 / N` .. `Tranche N / N`) with Phantom/Solflare signing and mainnet RPC simulation.
- **CLMM Frontier:** Replays concentrated liquidity fee accrual against impermanent loss on CoinGecko OHLCV across 7 bands (`+-5%` to `Full`) with 1-click optimal band selection.
- **Wallet Audit:** Reads any Solana mainnet base58 address over RPC (`@solana/web3.js`), fetches 30D return histories across top holdings in parallel (`market_chart` + pool OHLCV fallback), and computes instant exit haircuts, historical `95%`/`99%` VaR and CVaR, pairwise return correlation, and joint SOL drawdown + DEX TVL crunch stress scenarios.

## Screenshots

| Market Risk & Perp Basis Scanner | Execution Desk (Basis vs Drag & Split-Tranche Queue) |
|---|---|
| ![Bipr Market Risk](docs/screenshots/01_market_risk.png) | ![Bipr Execution Desk](docs/screenshots/02_execution_desk.png) |

| 7-Band CLMM Optimal-Range Frontier | Wallet Audit (30D Correlation & Stress Test) |
|---|---|
| ![Bipr CLMM Frontier](docs/screenshots/03_clmm_frontier.png) | ![Bipr Wallet Audit](docs/screenshots/04_wallet_audit.png) |

## How Coingecko API is used

All CoinGecko requests run through server-side Next.js route handlers in [src/lib/coingecko.ts](src/lib/coingecko.ts) with in-memory TTL caching, in-flight deduplication, stale-if-error fallback ([src/lib/cache.ts](src/lib/cache.ts)), and edge cache headers.

| Module | CoinGecko Endpoint | Purpose |
|---|---|---|
| Perp Basis & Carry | `/derivatives/exchanges/{hyperliquid,binance_futures,bybit}?include_tickers=unexpired` | Live perp mark prices, funding rates (1h Hyperliquid / 8h Binance & Bybit cadence), and open interest matched against Solana DEX spot |
| Header & SOL Benchmark | `/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true` | Live SOL price, 24h change, and Jupiter SOL leg sizing |
| Pool Scanner, xStocks & Paste Any CA | `/onchain/networks/solana/{trending_pools,pools,new_pools}`, `/onchain/networks/solana/tokens/{ca}/pools`, `/onchain/search/pools` | Live pool feeds, exact Token CA lookup, `xStocks`, reserve depth, and token logos |
| Candles, ATR & CLMM | `/onchain/networks/solana/pools/{address}/ohlcv/{hour,day}` | 96H/7D/30D candles, 14H ATR stops, realized volatility, and CLMM fee-vs-IL replay |
| Wallet History & Pricing | `/onchain/networks/solana/tokens/multi/{mints}`, `/onchain/networks/solana/pools/multi/{pools}`, `/coins/{id}/market_chart` | Parallel batch token pricing, reserve depth, VaR/CVaR, SOL beta, and 30D correlation matrix |

## How Solana is used

- **Solana Mainnet RPC Wallet & State Inspection (`/api/solana/wallet`):** Uses `@solana/web3.js` (`getBalance`, `getParsedTokenAccountsByOwner`) to audit any base58 mainnet address across native SOL and SPL holdings.
- **Live 4-Clip Jupiter Swap v1 Impact Ladder (`/api/jupiter/ladder`):** Executes 4 parallel Jupiter Swap v1 mainnet quotes (`$1K`, `$5K`, `$10K`, `$25K` in USDC or SOL) and expresses live multi-pool execution cost in `bps`.
- **Mainnet Split-Tranche `VersionedTransaction (v0)` Execution (`/api/jupiter/swap-preview`, `/api/solana/send`, `src/lib/solanaWallet.ts`):** Builds `v0` swap transactions for safe clip tranches, connects Phantom or Solflare via Wallet Standard for mainnet signing and Solscan verification, and supports dry-run mainnet simulation (`Slot`, route labels, tx bytes, compute units).

## Local Setup

```powershell
git clone https://github.com/kirrumbaua/tailguard.git
cd tailguard
npm.cmd install
Copy-Item .env.example .env.local   # Optional: add COINGECKO_API_KEY
npm.cmd test                        # Runs 11 Vitest quant unit tests
npm.cmd run lint
npm.cmd run build
npm.cmd run dev                     # http://localhost:3000
```

## Attribution

Data provided by [CoinGecko](https://www.coingecko.com/en/api). Built by `@0xkakarotsh` (`kakarot.sh`).
