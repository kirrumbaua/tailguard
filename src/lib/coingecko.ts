import { getCachedOrFetch } from './cache';
import {
  CANONICAL_SOLANA_PERP_MINTS,
  CANONICAL_SYMBOL_BY_MINT,
  computeExecutableBasis,
  computeFundingAprPct,
  normalizePerpContractBase,
} from './quant/basis';
import { computeBiprScore } from './quant/risk';
import {
  BiprBreakdown,
  OhlcvCandle,
  PerpBasisSnapshot,
  PerpVenueQuote,
  PoolMetrics,
} from './quant/types';

export type CoinGeckoTier = 'PRO' | 'DEMO' | 'PUBLIC';

export interface ScoredPool extends PoolMetrics {
  risk: BiprBreakdown;
  perpBasis?: PerpBasisSnapshot | null;
}

export interface TokenMultiInfo {
  mint: string;
  symbol: string;
  name: string;
  imageUrl?: string;
  priceUsd: number;
  volume24hUsd: number;
  topPoolAddress: string | null;
}

export const MAJOR_SOLANA_COINGECKO_IDS: Record<string, string> = {
  So11111111111111111111111111111111111111112: 'solana',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'jupiter-exchange-solana',
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': 'raydium',
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: 'dogwifcoin',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'bonk',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'usd-coin',
};

interface RawIncludedItem {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
}

interface RawPoolItem {
  id: string;
  type: string;
  attributes: Record<string, unknown>;
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

export function getActiveCoinGeckoTier(): CoinGeckoTier {
  if (process.env.COINGECKO_API_KEY?.trim()) return 'PRO';
  if (process.env.COINGECKO_DEMO_API_KEY?.trim()) return 'DEMO';
  return 'PUBLIC';
}

function getCoreBaseAndHeaders(): { baseUrl: string; headers: Record<string, string> } {
  const proKey = process.env.COINGECKO_API_KEY?.trim();
  const demoKey = process.env.COINGECKO_DEMO_API_KEY?.trim();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'Bipr/1.0 (https://github.com/kirrumbaua/tailguard)',
  };

  if (proKey) {
    headers['x-cg-pro-api-key'] = proKey;
    return { baseUrl: 'https://pro-api.coingecko.com/api/v3', headers };
  }
  if (demoKey) {
    headers['x-cg-demo-api-key'] = demoKey;
    return { baseUrl: 'https://api.coingecko.com/api/v3', headers };
  }
  return { baseUrl: 'https://api.coingecko.com/api/v3', headers };
}

function getOnchainBaseAndHeaders(usePublicFallback = false): {
  baseUrl: string;
  headers: Record<string, string>;
} {
  const proKey = !usePublicFallback ? process.env.COINGECKO_API_KEY?.trim() : undefined;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'Bipr/1.0 (https://github.com/kirrumbaua/tailguard)',
  };

  if (proKey) {
    headers['x-cg-pro-api-key'] = proKey;
    return { baseUrl: 'https://pro-api.coingecko.com/api/v3/onchain', headers };
  }
  return { baseUrl: 'https://api.geckoterminal.com/api/v2', headers };
}

async function fetchJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  const res = await fetch(url, { headers, cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  }
  return (await res.json()) as T;
}

async function fetchOnchainJson<T>(pathAndQuery: string): Promise<T> {
  const primary = getOnchainBaseAndHeaders(false);
  try {
    return await fetchJson<T>(`${primary.baseUrl}${pathAndQuery}`, primary.headers);
  } catch (err) {
    if (primary.baseUrl.includes('pro-api.coingecko.com')) {
      const fallback = getOnchainBaseAndHeaders(true);
      return await fetchJson<T>(`${fallback.baseUrl}${pathAndQuery}`, fallback.headers);
    }
    throw err;
  }
}

function toNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function stripNetworkPrefix(id?: string): string {
  if (!id) return '';
  return id.startsWith('solana_') ? id.slice('solana_'.length) : id;
}

function cleanImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'missing.png' || !trimmed.startsWith('http')) {
    return undefined;
  }
  return trimmed;
}

function parseIncludedMap(included: RawIncludedItem[] = []) {
  const tokens = new Map<
    string,
    { symbol: string; name: string; address: string; imageUrl?: string }
  >();
  const dexes = new Map<string, string>();
  for (const item of included) {
    if (item.type === 'token') {
      const a = item.attributes || {};
      tokens.set(item.id, {
        symbol: String(a.symbol || '').trim() || stripNetworkPrefix(item.id).slice(0, 6),
        name: String(a.name || '').trim(),
        address: String(a.address || stripNetworkPrefix(item.id)),
        imageUrl: cleanImageUrl(a.image_url),
      });
    } else if (item.type === 'dex') {
      const a = item.attributes || {};
      dexes.set(item.id, String(a.name || item.id));
    }
  }
  return { tokens, dexes };
}

function normalizePool(
  raw: RawPoolItem,
  tokens: Map<
    string,
    { symbol: string; name: string; address: string; imageUrl?: string }
  >,
  dexes: Map<string, string>
): ScoredPool {
  const a = raw.attributes || {};
  const baseId = raw.relationships?.base_token?.data?.id || '';
  const quoteId = raw.relationships?.quote_token?.data?.id || '';
  const dexId = raw.relationships?.dex?.data?.id || '';

  const baseInfo = tokens.get(baseId);
  const quoteInfo = tokens.get(quoteId);
  const name = String(a.name || 'UNKNOWN / SOL');
  const [nameBase, nameQuote] = name.split('/').map((s) => s.trim());

  const pct = (a.price_change_percentage as Record<string, unknown>) || {};
  const vol = (a.volume_usd as Record<string, unknown>) || {};
  const tx = (a.transactions as Record<string, Record<string, unknown>>) || {};
  const tx24 = tx.h24 || {};

  const metrics: PoolMetrics = {
    address: String(a.address || stripNetworkPrefix(raw.id)),
    name,
    dex: dexes.get(dexId) || dexId || 'Solana DEX',
    baseSymbol: baseInfo?.symbol || nameBase || 'TOKEN',
    quoteSymbol: quoteInfo?.symbol || nameQuote || 'SOL',
    baseMint: baseInfo?.address || stripNetworkPrefix(baseId),
    quoteMint: quoteInfo?.address || stripNetworkPrefix(quoteId),
    baseImageUrl: baseInfo?.imageUrl,
    quoteImageUrl: quoteInfo?.imageUrl,
    priceUsd: toNum(a.base_token_price_usd),
    priceChangeH1Pct: toNum(pct.h1),
    priceChangeH6Pct: toNum(pct.h6),
    priceChangeH24Pct: toNum(pct.h24),
    reserveUsd: toNum(a.reserve_in_usd),
    fdvUsd: toNum(a.fdv_usd || a.market_cap_usd),
    volumeH1Usd: toNum(vol.h1),
    volumeH24Usd: toNum(vol.h24),
    buysH24: toNum(tx24.buys),
    sellsH24: toNum(tx24.sells),
    uniqueTradersH24: toNum(tx24.unique_traders),
    poolCreatedAt: String(a.pool_created_at || ''),
  };

  return {
    ...metrics,
    risk: computeBiprScore(metrics),
  };
}

interface RawDerivativeTicker {
  base?: string;
  target?: string;
  contract_type?: string;
  funding_rate?: string | number;
  open_interest_usd?: string | number;
  converted_last?: { usd?: string | number };
  converted_volume?: { usd?: string | number };
}

const PERP_VENUES: ReadonlyArray<{
  id: 'hyperliquid' | 'binance_futures' | 'bybit';
  venue: PerpVenueQuote['venue'];
}> = [
  { id: 'hyperliquid', venue: 'Hyperliquid' },
  { id: 'binance_futures', venue: 'Binance' },
  { id: 'bybit', venue: 'Bybit' },
];

/**
 * Fetches live perpetual tickers from Hyperliquid, Binance Futures, and Bybit via CoinGecko Derivatives API.
 * Indexed by normalized base asset symbol (e.g. 1000BONK -> BONK at unit USD price).
 */
export async function getPerpVenuesIndex(): Promise<Map<string, PerpVenueQuote[]>> {
  const { data } = await getCachedOrFetch(
    'cg:perp_venues_index_v1',
    90_000,
    async () => {
      const { baseUrl, headers } = getCoreBaseAndHeaders();
      const mapObj: Record<string, PerpVenueQuote[]> = {};

      await Promise.all(
        PERP_VENUES.map(async ({ id, venue }) => {
          try {
            const payload = await fetchJson<{ tickers?: RawDerivativeTicker[] }>(
              `${baseUrl}/derivatives/exchanges/${id}?include_tickers=unexpired`,
              headers
            );
            for (const t of payload.tickers || []) {
              if (t.contract_type !== 'perpetual') continue;
              const target = (t.target || '').toUpperCase();
              if (target !== 'USD' && target !== 'USDC' && target !== 'USDT') continue;

              const rawBase = String(t.base || '').trim();
              if (!rawBase) continue;
              const { symbol, scale } = normalizePerpContractBase(rawBase);
              const px = toNum(t.converted_last?.usd, 0);
              const unitPriceUsd = scale > 1 ? px / scale : px;
              const openInterestUsd = toNum(t.open_interest_usd, 0);
              if (unitPriceUsd <= 0 || openInterestUsd <= 0) continue;

              const fundingRatePct = toNum(t.funding_rate, 0);
              const fundingAprPct = computeFundingAprPct(fundingRatePct, venue);
              const volume24hUsd = toNum(t.converted_volume?.usd, 0);

              if (!mapObj[symbol]) mapObj[symbol] = [];
              mapObj[symbol].push({
                venue,
                contractSymbol: `${rawBase}/${target}`,
                unitPriceUsd,
                fundingRatePct,
                fundingAprPct,
                openInterestUsd,
                volume24hUsd,
              });
            }
          } catch {
            // Retain surviving venues if one exchange endpoint fails or throttles
          }
        })
      );

      return mapObj;
    }
  );

  return new Map(Object.entries(data));
}

function attachPerpBasis(
  pools: ScoredPool[],
  perpIndex: Map<string, PerpVenueQuote[]>
): ScoredPool[] {
  return pools.map((pool) => {
    const canonicalSym = CANONICAL_SYMBOL_BY_MINT.get(pool.baseMint);
    const lookupSym = canonicalSym || pool.baseSymbol.trim().toUpperCase();
    const venues = perpIndex.get(lookupSym);
    if (!venues || venues.length === 0) {
      return { ...pool, perpBasis: null };
    }

    // For non-canonical SPL mints, require strict price sanity and avoid duplicate wrapped assets
    const perpBasis = computeExecutableBasis({
      symbol: lookupSym,
      dexPriceUsd: pool.priceUsd,
      dexImpactPct: pool.risk.impact5kPct,
      dexFeePct: 0.25,
      venues,
      maxSanityDivergencePct: canonicalSym ? 25 : 8,
    });

    return { ...pool, perpBasis };
  });
}

export async function getSolanaPools(
  mode: 'trending' | 'top' | 'new' | 'xstocks' | 'basis' = 'trending',
  query?: string
): Promise<{ pools: ScoredPool[]; cached: boolean; stale: boolean }> {
  const cleanQ = (query || '').trim();
  const key = `pools:${mode}:${cleanQ.toLowerCase()}`;

  const { data, cached, stale } = await getCachedOrFetch(
    key,
    mode === 'xstocks' ? 120_000 : 60_000,
    async () => {
      const perpPromise = getPerpVenuesIndex().catch(
        () => new Map<string, PerpVenueQuote[]>()
      );

      if (mode === 'basis' && !cleanQ) {
        const mints = CANONICAL_SOLANA_PERP_MINTS.map((m) => m.mint);
        const [tokenInfoMap, perpIndex] = await Promise.all([
          getSolanaTokensMulti(mints),
          perpPromise,
        ]);

        const topPoolAddrs = Array.from(
          new Set(
            mints
              .map((m) => tokenInfoMap.get(m)?.topPoolAddress)
              .filter((addr): addr is string => Boolean(addr))
          )
        );

        const basisPools: ScoredPool[] = [];
        for (let i = 0; i < topPoolAddrs.length; i += 30) {
          const chunk = topPoolAddrs.slice(i, i + 30);
          const payload = await fetchOnchainJson<{
            data?: RawPoolItem[];
            included?: RawIncludedItem[];
          }>(
            `/networks/solana/pools/multi/${chunk.join(',')}?include=base_token,quote_token,dex`
          );
          const { tokens, dexes } = parseIncludedMap(payload.included || []);
          for (const raw of payload.data || []) {
            basisPools.push(normalizePool(raw, tokens, dexes));
          }
        }

        const withBasis = attachPerpBasis(basisPools, perpIndex).filter(
          (p) => Boolean(p.perpBasis)
        );
        return withBasis.sort(
          (a, b) =>
            Math.abs(b.perpBasis?.rawBasisBps ?? 0) -
            Math.abs(a.perpBasis?.rawBasisBps ?? 0)
        );
      }

      if (mode === 'xstocks' && !cleanQ) {
        const tickers = ['NVDAx', 'TSLAx', 'AAPLx', 'SPYx', 'COINx', 'QQQx'];
        const byAddr = new Map<string, ScoredPool>();
        for (const ticker of tickers) {
          try {
            const payload = await fetchOnchainJson<{
              data?: RawPoolItem[];
              included?: RawIncludedItem[];
            }>(
              `/search/pools?query=${encodeURIComponent(ticker)}&network=solana&include=base_token,quote_token,dex&page=1`
            );
            const { tokens, dexes } = parseIncludedMap(payload.included || []);
            for (const raw of (payload.data || []).slice(0, 3)) {
              const p = normalizePool(raw, tokens, dexes);
              if (
                p.baseSymbol.toLowerCase().endsWith('x') ||
                p.name.toLowerCase().includes(ticker.toLowerCase())
              ) {
                if (!byAddr.has(p.address)) {
                  byAddr.set(p.address, p);
                }
              }
            }
          } catch {
            // continue across remaining xStock symbols
          }
        }
        const perpIndex = await perpPromise;
        return attachPerpBasis(
          Array.from(byAddr.values()).sort((a, b) => b.volumeH24Usd - a.volumeH24Usd),
          perpIndex
        );
      }

      const isSolanaAddress = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(cleanQ);
      if (isSolanaAddress) {
        try {
          const tokenPools = await fetchOnchainJson<{
            data?: RawPoolItem[];
            included?: RawIncludedItem[];
          }>(
            `/networks/solana/tokens/${encodeURIComponent(
              cleanQ
            )}/pools?include=base_token,quote_token,dex&page=1`
          );
          if ((tokenPools.data || []).length > 0) {
            const { tokens, dexes } = parseIncludedMap(tokenPools.included || []);
            const perpIndex = await perpPromise;
            return attachPerpBasis(
              (tokenPools.data || []).map((item) => normalizePool(item, tokens, dexes)),
              perpIndex
            );
          }
        } catch {
          // fall through to pool lookup / search if address is a pool address
        }
        try {
          const singlePool = await fetchOnchainJson<{
            data?: RawPoolItem;
            included?: RawIncludedItem[];
          }>(
            `/networks/solana/pools/${encodeURIComponent(
              cleanQ
            )}?include=base_token,quote_token,dex`
          );
          if (singlePool.data) {
            const { tokens, dexes } = parseIncludedMap(singlePool.included || []);
            const perpIndex = await perpPromise;
            return attachPerpBasis(
              [normalizePool(singlePool.data, tokens, dexes)],
              perpIndex
            );
          }
        } catch {
          // fall through to search endpoint
        }
      }

      const path = cleanQ
        ? `/search/pools?query=${encodeURIComponent(cleanQ)}&network=solana&include=base_token,quote_token,dex&page=1`
        : mode === 'top'
        ? `/networks/solana/pools?include=base_token,quote_token,dex&sort=h24_volume_usd_desc&page=1`
        : mode === 'new'
        ? `/networks/solana/new_pools?include=base_token,quote_token,dex&page=1`
        : `/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1`;

      const [payload, perpIndex] = await Promise.all([
        fetchOnchainJson<{
          data?: RawPoolItem[];
          included?: RawIncludedItem[];
        }>(path),
        perpPromise,
      ]);

      const { tokens, dexes } = parseIncludedMap(payload.included || []);
      return attachPerpBasis(
        (payload.data || []).map((item) => normalizePool(item, tokens, dexes)),
        perpIndex
      );
    }
  );

  return { pools: data, cached, stale };
}

export async function getPoolOhlcv(
  poolAddress: string,
  timeframe: 'hour' | 'day' = 'hour',
  limit = 168
): Promise<{ candles: OhlcvCandle[]; cached: boolean }> {
  const safeLimit = Math.min(360, Math.max(24, limit));
  const key = `ohlcv:${poolAddress}:${timeframe}:${safeLimit}`;

  const { data, cached } = await getCachedOrFetch(key, 120_000, async () => {
    const payload = await fetchOnchainJson<{
      data?: { attributes?: { ohlcv_list?: number[][] } };
    }>(
      `/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/${timeframe}?aggregate=1&limit=${safeLimit}`
    );

    const rows = payload.data?.attributes?.ohlcv_list || [];
    const mapped: OhlcvCandle[] = rows
      .filter((r) => Array.isArray(r) && r.length >= 6)
      .map((r) => ({
        timestamp: Number(r[0]),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volumeUsd: Number(r[5]),
      }))
      .filter((c) => Number.isFinite(c.timestamp) && Number.isFinite(c.close) && c.close > 0)
      .sort((a, b) => a.timestamp - b.timestamp);

    return mapped;
  });

  return { candles: data, cached };
}

export async function getSolanaTokensMulti(
  mints: string[]
): Promise<Map<string, TokenMultiInfo>> {
  const unique = Array.from(new Set(mints.map((m) => m.trim()).filter(Boolean)));
  const result = new Map<string, TokenMultiInfo>();
  if (unique.length === 0) return result;

  for (let i = 0; i < unique.length; i += 30) {
    const chunk = unique.slice(i, i + 30);
    const key = `tokens_multi:${chunk.join(',')}`;
    const { data } = await getCachedOrFetch(key, 60_000, async () => {
      const payload = await fetchOnchainJson<{
        data?: Array<{
          attributes?: Record<string, unknown>;
          relationships?: { top_pools?: { data?: Array<{ id?: string }> } };
        }>;
      }>(`/networks/solana/tokens/multi/${chunk.join(',')}`);

      const list: TokenMultiInfo[] = [];
      for (const item of payload.data || []) {
        const a = item.attributes || {};
        const addr = String(a.address || '');
        if (!addr) continue;
        const vol = (a.volume_usd as Record<string, unknown>) || {};
        const topPoolId = item.relationships?.top_pools?.data?.[0]?.id;
        list.push({
          mint: addr,
          symbol: String(a.symbol || addr.slice(0, 6)),
          name: String(a.name || a.symbol || addr.slice(0, 6)),
          imageUrl: cleanImageUrl(a.image_url),
          priceUsd: toNum(a.price_usd),
          volume24hUsd: toNum(vol.h24),
          topPoolAddress: topPoolId ? stripNetworkPrefix(topPoolId) : null,
        });
      }
      return list;
    });

    for (const info of data) {
      result.set(info.mint, info);
    }
  }

  return result;
}

export async function getPoolsMultiReserves(
  poolAddresses: string[]
): Promise<Map<string, number>> {
  const unique = Array.from(new Set(poolAddresses.filter(Boolean)));
  const map = new Map<string, number>();
  if (unique.length === 0) return map;

  for (let i = 0; i < unique.length; i += 30) {
    const chunk = unique.slice(i, i + 30);
    const key = `pools_multi:${chunk.join(',')}`;
    const { data } = await getCachedOrFetch(key, 60_000, async () => {
      const payload = await fetchOnchainJson<{
        data?: Array<{ attributes?: { address?: string; reserve_in_usd?: string | number } }>;
      }>(`/networks/solana/pools/multi/${chunk.join(',')}`);
      return (payload.data || []).map((p) => ({
        address: String(p.attributes?.address || ''),
        reserveUsd: toNum(p.attributes?.reserve_in_usd),
      }));
    });

    for (const row of data) {
      if (row.address) map.set(row.address, row.reserveUsd);
    }
  }

  return map;
}

export async function getCoinMarketChart30d(coinId: string): Promise<number[]> {
  const { baseUrl, headers } = getCoreBaseAndHeaders();
  const { data } = await getCachedOrFetch(`cg:chart30d:${coinId}`, 600_000, async () => {
    return fetchJson<{ prices?: Array<[number, number]> }>(
      `${baseUrl}/coins/${encodeURIComponent(coinId)}/market_chart?vs_currency=usd&days=30`,
      headers
    );
  });

  const raw = (data.prices || [])
    .map((pair) => Number(pair[1]))
    .filter((p) => Number.isFinite(p) && p > 0);
  if (raw.length <= 35) return raw;
  const step = Math.max(1, Math.floor(raw.length / 30));
  const daily: number[] = [];
  for (let i = 0; i < raw.length; i += step) {
    daily.push(raw[i]);
  }
  const last = raw[raw.length - 1];
  if (daily[daily.length - 1] !== last) daily.push(last);
  return daily.slice(-31);
}

export async function getSolMarketSummary(): Promise<{
  tier: CoinGeckoTier;
  solPriceUsd: number;
  solChange24hPct: number;
  solHistory30d: number[];
}> {
  const tier = getActiveCoinGeckoTier();
  const { baseUrl, headers } = getCoreBaseAndHeaders();

  const [simpleRes, chartRes] = await Promise.all([
    getCachedOrFetch('cg:sol_simple', 45_000, async () => {
      return fetchJson<{ solana?: { usd?: number; usd_24h_change?: number } }>(
        `${baseUrl}/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true`,
        headers
      );
    }),
    getCachedOrFetch('cg:sol_chart_30d', 300_000, async () => {
      return fetchJson<{ prices?: Array<[number, number]> }>(
        `${baseUrl}/coins/solana/market_chart?vs_currency=usd&days=30`,
        headers
      );
    }),
  ]);

  const solPriceUsd = toNum(simpleRes.data.solana?.usd, 0);
  const solChange24hPct = toNum(simpleRes.data.solana?.usd_24h_change, 0);
  const solHistory30d = (chartRes.data.prices || [])
    .map((pair) => Number(pair[1]))
    .filter((p) => Number.isFinite(p) && p > 0);

  return {
    tier,
    solPriceUsd,
    solChange24hPct,
    solHistory30d,
  };
}
