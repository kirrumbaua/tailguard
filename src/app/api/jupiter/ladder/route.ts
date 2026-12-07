import { NextRequest, NextResponse } from 'next/server';
import { getCachedOrFetch } from '@/lib/cache';

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const LADDER_CLIPS_USD = [1_000, 5_000, 10_000, 25_000];

interface JupiterQuoteRaw {
  inAmount?: string;
  outAmount?: string;
  priceImpactPct?: string;
  routePlan?: Array<{
    swapInfo?: { label?: string };
  }>;
}

export interface ImpactLadderRow {
  clipUsd: number;
  priceImpactPct: number | null;
  outAmount: string | null;
  routeLabels: string[];
  error: string | null;
}

async function fetchSingleClipQuote(
  inputMint: string,
  outputMint: string,
  rawAmount: number,
  slippageBps: number,
  clipUsd: number
): Promise<ImpactLadderRow> {
  try {
    const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(
      inputMint
    )}&outputMint=${encodeURIComponent(outputMint)}&amount=${Math.max(
      1_000,
      Math.round(rawAmount)
    )}&slippageBps=${slippageBps}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'TailGuard/2.0' },
      cache: 'no-store',
    });
    if (!res.ok) {
      return {
        clipUsd,
        priceImpactPct: null,
        outAmount: null,
        routeLabels: [],
        error: `No route (HTTP ${res.status})`,
      };
    }
    const data = (await res.json()) as JupiterQuoteRaw;
    const routeLabels = Array.from(
      new Set((data.routePlan || []).map((r) => r.swapInfo?.label).filter(Boolean))
    ) as string[];
    const impact = Math.abs(Number(data.priceImpactPct || 0) * 100);
    return {
      clipUsd,
      priceImpactPct: Number.isFinite(impact) ? impact : null,
      outAmount: data.outAmount || null,
      routeLabels,
      error: null,
    };
  } catch (err) {
    return {
      clipUsd,
      priceImpactPct: null,
      outAmount: null,
      routeLabels: [],
      error: err instanceof Error ? err.message : 'Quote unavailable',
    };
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const outputMint = (searchParams.get('outputMint') || '').trim();
    const payAsset = searchParams.get('payAsset') === 'SOL' ? 'SOL' : 'USDC';
    const solPriceUsd = Number(searchParams.get('solPriceUsd') || 100);
    const slippageBps = Math.min(5000, Math.max(50, Number(searchParams.get('slippageBps') || 250)));

    if (!outputMint) {
      return NextResponse.json({ error: 'outputMint is required' }, { status: 400 });
    }

    const inputMint =
      payAsset === 'SOL' && outputMint !== SOL_MINT
        ? SOL_MINT
        : outputMint === USDC_MINT
        ? SOL_MINT
        : USDC_MINT;
    const effectivePay = inputMint === SOL_MINT ? 'SOL' : 'USDC';
    const safeSol = Number.isFinite(solPriceUsd) && solPriceUsd > 1 ? solPriceUsd : 100;

    const cacheKey = `ladder:${inputMint}:${outputMint}:${slippageBps}`;
    const { data, cached } = await getCachedOrFetch(cacheKey, 20_000, async () => {
      const rows = await Promise.all(
        LADDER_CLIPS_USD.map((clipUsd) => {
          const rawAmount =
            effectivePay === 'SOL' ? (clipUsd / safeSol) * 1e9 : clipUsd * 1e6;
          return fetchSingleClipQuote(inputMint, outputMint, rawAmount, slippageBps, clipUsd);
        })
      );
      return rows;
    });

    return NextResponse.json(
      {
        inputMint,
        outputMint,
        payAsset: effectivePay,
        cached,
        rows: data,
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=15, stale-while-revalidate=30',
          'Vercel-CDN-Cache-Control': 'public, s-maxage=15, stale-while-revalidate=30',
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Impact ladder unavailable' },
      { status: 502 }
    );
  }
}
