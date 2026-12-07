import { NextResponse } from 'next/server';
import { getSolMarketSummary } from '@/lib/coingecko';

export async function GET() {
  try {
    const summary = await getSolMarketSummary();
    return NextResponse.json(
      {
        tier: summary.tier,
        solPriceUsd: summary.solPriceUsd,
        solChange24hPct: summary.solChange24hPct,
        updatedAt: new Date().toISOString(),
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
          'Vercel-CDN-Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Failed to load market overview',
        tier: 'PUBLIC',
        solPriceUsd: 0,
        solChange24hPct: 0,
      },
      { status: 502 }
    );
  }
}
