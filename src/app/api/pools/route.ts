import { NextRequest, NextResponse } from 'next/server';
import { getSolanaPools } from '@/lib/coingecko';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawMode = searchParams.get('mode') || 'trending';
    const mode =
      rawMode === 'top' ||
      rawMode === 'new' ||
      rawMode === 'xstocks' ||
      rawMode === 'basis' ||
      rawMode === 'trending'
        ? rawMode
        : 'trending';
    const q = searchParams.get('q') || '';

    const { pools, cached, stale } = await getSolanaPools(mode, q);
    return NextResponse.json(
      {
        mode,
        query: q,
        count: pools.length,
        cached,
        stale,
        pools,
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
      { error: err instanceof Error ? err.message : 'Failed to fetch Solana pools' },
      { status: 502 }
    );
  }
}
