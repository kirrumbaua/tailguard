import { NextRequest, NextResponse } from 'next/server';
import { Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import {
  getCoinMarketChart30d,
  getPoolOhlcv,
  getPoolsMultiReserves,
  getSolanaTokensMulti,
  getSolMarketSummary,
  MAJOR_SOLANA_COINGECKO_IDS,
} from '@/lib/coingecko';
import { computePortfolioRisk } from '@/lib/quant/portfolio';
import { HoldingInput } from '@/lib/quant/types';

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const BENCHMARK_BALANCES: Array<{ mint: string; balance: number; fallbackPoolTvl: number }> = [
  { mint: SOL_MINT, balance: 28, fallbackPoolTvl: 12_000_000 },
  {
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    balance: 6_500,
    fallbackPoolTvl: 3_500_000,
  },
  {
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    balance: 140_000_000,
    fallbackPoolTvl: 2_800_000,
  },
  {
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    balance: 2_400,
    fallbackPoolTvl: 2_200_000,
  },
  {
    mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
    balance: 950,
    fallbackPoolTvl: 1_800_000,
  },
  { mint: USDC_MINT, balance: 1_800, fallbackPoolTvl: 25_000_000 },
];

function sampleDailyFromHourly(prices: number[]): number[] {
  if (prices.length <= 35) return prices;
  const step = Math.max(1, Math.floor(prices.length / 30));
  const out: number[] = [];
  for (let i = 0; i < prices.length; i += step) {
    out.push(prices[i]);
  }
  const last = prices[prices.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out.slice(-31);
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      mode?: 'address' | 'benchmark';
      address?: string;
    };

    const mode = body.mode === 'benchmark' ? 'benchmark' : 'address';
    const rawAddress = (body.address || '').trim();

    const solSummary = await getSolMarketSummary();
    const solDailyPrices = sampleDailyFromHourly(solSummary.solHistory30d);

    let rawHoldings: Array<{ mint: string; balance: number; fallbackPoolTvl?: number }> = [];

    if (mode === 'benchmark') {
      rawHoldings = BENCHMARK_BALANCES;
    } else {
      if (!rawAddress) {
        return NextResponse.json({ error: 'Solana wallet address is required' }, { status: 400 });
      }
      let pubkey: PublicKey;
      try {
        pubkey = new PublicKey(rawAddress);
      } catch {
        return NextResponse.json({ error: 'Invalid base58 Solana wallet address' }, { status: 400 });
      }

      const rpcUrl =
        process.env.SOLANA_MAINNET_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com';
      const connection = new Connection(rpcUrl, 'confirmed');

      const [lamports, tokenAccounts] = await Promise.all([
        connection.getBalance(pubkey),
        connection.getParsedTokenAccountsByOwner(pubkey, { programId: TOKEN_PROGRAM_ID }),
      ]);

      const solBal = Number(lamports) / LAMPORTS_PER_SOL;
      if (solBal > 0.0001) {
        rawHoldings.push({ mint: SOL_MINT, balance: solBal, fallbackPoolTvl: 12_000_000 });
      }

      // Aggregate balances per mint in case a wallet has multiple token accounts
      const mintTotals = new Map<string, number>();
      for (const acct of tokenAccounts.value) {
        const info = (acct.account.data as { parsed?: { info?: Record<string, unknown> } }).parsed
          ?.info;
        const mint = String(info?.mint || '');
        const uiAmount = Number(
          (info?.tokenAmount as { uiAmount?: number | null })?.uiAmount || 0
        );
        if (mint && uiAmount > 0) {
          mintTotals.set(mint, (mintTotals.get(mint) || 0) + uiAmount);
        }
      }

      for (const [mint, balance] of mintTotals.entries()) {
        rawHoldings.push({ mint, balance });
      }
    }

    if (rawHoldings.length === 0) {
      return NextResponse.json({
        mode,
        address: rawAddress || null,
        tier: solSummary.tier,
        empty: true,
        metrics: computePortfolioRisk([], solDailyPrices, 365),
      });
    }

    const tokenInfoMap = await getSolanaTokensMulti(rawHoldings.map((h) => h.mint));

    // Enrich valueUsd and sort descending so we fetch OHLCV & reserves for top priced assets
    const enriched = rawHoldings
      .map((h) => {
        const info = tokenInfoMap.get(h.mint);
        const isSol = h.mint === SOL_MINT;
        const priceUsd =
          info && info.priceUsd > 0 ? info.priceUsd : isSol ? solSummary.solPriceUsd : 0;
        const valueUsd = h.balance * priceUsd;
        return {
          mint: h.mint,
          symbol: info?.symbol || (isSol ? 'SOL' : h.mint.slice(0, 6)),
          imageUrl: info?.imageUrl,
          balance: h.balance,
          priceUsd,
          valueUsd,
          topPoolAddress: info?.topPoolAddress || null,
          fallbackPoolTvl: h.fallbackPoolTvl || 50_000,
        };
      })
      .filter((x) => x.valueUsd > 0.01)
      .sort((a, b) => b.valueUsd - a.valueUsd)
      .slice(0, 8);

    const poolAddresses = enriched
      .map((e) => e.topPoolAddress)
      .filter((addr): addr is string => Boolean(addr));

    const reserveMap = await getPoolsMultiReserves(poolAddresses);

    // Fetch 30d daily history across all top holdings in parallel so every volatile SPL position
    // gets real SOL beta and correlation without missing trailing rows.
    const priceSeriesMap = new Map<string, number[]>();
    await Promise.all(
      enriched.map(async (item) => {
        if (item.mint === SOL_MINT && solDailyPrices.length >= 10) {
          priceSeriesMap.set(item.mint, solDailyPrices);
          return;
        }
        if (item.mint === USDC_MINT) {
          priceSeriesMap.set(
            item.mint,
            Array.from({ length: Math.max(15, solDailyPrices.length) }, () => 1)
          );
          return;
        }

        const cgId = MAJOR_SOLANA_COINGECKO_IDS[item.mint];
        let series: number[] = [];

        if (cgId) {
          try {
            series = await getCoinMarketChart30d(cgId);
          } catch {
            series = [];
          }
        }

        if (series.length < 5 && item.topPoolAddress) {
          try {
            const { candles } = await getPoolOhlcv(item.topPoolAddress, 'day', 30);
            if (candles.length >= 5) {
              series = candles.map((c) => c.close);
            } else {
              const hourly = await getPoolOhlcv(item.topPoolAddress, 'hour', 168);
              series = sampleDailyFromHourly(hourly.candles.map((c) => c.close));
            }
          } catch {
            series = [];
          }
        }

        if (series.length >= 5) {
          priceSeriesMap.set(item.mint, series);
        }
      })
    );

    const holdingInputs: HoldingInput[] = enriched.map((e) => ({
      symbol: e.symbol,
      mint: e.mint,
      imageUrl: e.imageUrl,
      balance: e.balance,
      priceUsd: e.priceUsd,
      valueUsd: e.valueUsd,
      poolTvlUsd:
        (e.topPoolAddress ? reserveMap.get(e.topPoolAddress) : undefined) || e.fallbackPoolTvl,
      poolAddress: e.topPoolAddress || undefined,
      prices: priceSeriesMap.get(e.mint) || [],
    }));

    const metrics = computePortfolioRisk(holdingInputs, solDailyPrices, 365);

    return NextResponse.json({
      mode,
      address: mode === 'benchmark' ? '6-Asset Solana Benchmark' : rawAddress,
      tier: solSummary.tier,
      empty: false,
      metrics,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to inspect Solana portfolio' },
      { status: 502 }
    );
  }
}
