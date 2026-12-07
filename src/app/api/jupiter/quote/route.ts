import { NextRequest, NextResponse } from 'next/server';
import { getCachedOrFetch } from '@/lib/cache';

interface JupiterQuoteRaw {
  inAmount?: string;
  outAmount?: string;
  priceImpactPct?: string;
  slippageBps?: number;
  routePlan?: Array<{
    percent?: number;
    swapInfo?: { label?: string; ammKey?: string };
  }>;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const inputMint = searchParams.get('inputMint') || 'So11111111111111111111111111111111111111112';
    const outputMint = searchParams.get('outputMint') || '';
    const amount = searchParams.get('amount') || '';
    const slippageBps = Number(searchParams.get('slippageBps') || 50);

    if (!outputMint || !amount || Number(amount) <= 0) {
      return NextResponse.json(
        { error: 'outputMint and positive integer amount (lamports) are required' },
        { status: 400 }
      );
    }

    const key = `jup:${inputMint}:${outputMint}:${amount}:${slippageBps}`;
    const { data, cached } = await getCachedOrFetch(key, 15_000, async () => {
      const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(
        inputMint
      )}&outputMint=${encodeURIComponent(outputMint)}&amount=${encodeURIComponent(
        amount
      )}&slippageBps=${Math.min(5000, Math.max(10, slippageBps))}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'TailGuard/1.0' },
        cache: 'no-store',
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Jupiter quote HTTP ${res.status}: ${text.slice(0, 120)}`);
      }
      return (await res.json()) as JupiterQuoteRaw;
    });

    const routeLabels = Array.from(
      new Set((data.routePlan || []).map((r) => r.swapInfo?.label).filter(Boolean))
    );

    return NextResponse.json(
      {
        cached,
        inAmount: data.inAmount,
        outAmount: data.outAmount,
        priceImpactPct: Number(data.priceImpactPct || 0) * 100, // convert fraction to %
        slippageBps: data.slippageBps ?? slippageBps,
        routeLabels,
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
      { error: err instanceof Error ? err.message : 'Jupiter quote unavailable for this route' },
      { status: 502 }
    );
  }
}
