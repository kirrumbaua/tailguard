import { NextRequest, NextResponse } from 'next/server';
import { getPoolOhlcv } from '@/lib/coingecko';
import { computeRealizedAtrPct } from '@/lib/quant/risk';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ address: string }> }
) {
  try {
    const { address } = await context.params;
    const { searchParams } = new URL(req.url);
    const timeframe = searchParams.get('timeframe') === 'day' ? 'day' : 'hour';
    const limit = Number(searchParams.get('limit') || (timeframe === 'day' ? 30 : 168));

    const { candles, cached } = await getPoolOhlcv(address, timeframe, limit);
    const periodsPerYear = timeframe === 'day' ? 365 : 24 * 365;
    const stats = computeRealizedAtrPct(candles, 14, periodsPerYear);

    return NextResponse.json(
      {
        address,
        timeframe,
        count: candles.length,
        cached,
        atrPct: Math.round(stats.atrPct * 10_000) / 100, // percentage e.g. 8.42
        annualizedVolPct: Math.round(stats.annualizedVolPct * 10_000) / 100, // percentage e.g. 112.5
        candles,
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120',
          'Vercel-CDN-Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120',
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load pool OHLCV' },
      { status: 502 }
    );
  }
}
