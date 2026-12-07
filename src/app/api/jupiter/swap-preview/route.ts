import { NextRequest, NextResponse } from 'next/server';

const FALLBACK_SIM_WALLET = 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg';
const SOL_MINT = 'So11111111111111111111111111111111111111112';

interface JupiterQuotePayload {
  inAmount?: string;
  outAmount?: string;
  priceImpactPct?: string;
  slippageBps?: number;
  routePlan?: Array<{
    swapInfo?: { label?: string };
  }>;
}

interface JupiterSwapPayload {
  swapTransaction?: string;
  lastValidBlockHeight?: number;
  prioritizationFeeLamports?: number;
  computeUnitLimit?: number;
  simulationSlot?: number;
  transactionVersion?: string | number;
  simulationError?: unknown;
}

/**
 * Builds & dry-run simulates a real Solana Mainnet Jupiter VersionedTransaction
 * so traders can inspect exact VM compute units, priority fees, and route legs
 * behind TailGuard's pre-trade risk gate before signing with a connected wallet.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      inputMint?: string;
      outputMint?: string;
      amountLamports?: number | string;
      slippageBps?: number;
      userPublicKey?: string;
    };

    const inputMint = (body.inputMint || SOL_MINT).trim();
    const outputMint = (body.outputMint || '').trim();
    const minAmount = inputMint === SOL_MINT ? 1_000_000 : 100_000;
    const amount = String(Math.max(minAmount, Math.round(Number(body.amountLamports || 0))));
    const slippageBps = Math.min(5000, Math.max(10, Math.round(Number(body.slippageBps || 100))));
    const userPublicKey = (body.userPublicKey || '').trim() || FALLBACK_SIM_WALLET;

    if (!outputMint || outputMint === inputMint) {
      return NextResponse.json(
        { error: 'Valid target outputMint different from inputMint is required' },
        { status: 400 }
      );
    }

    const quoteUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(
      inputMint
    )}&outputMint=${encodeURIComponent(outputMint)}&amount=${encodeURIComponent(
      amount
    )}&slippageBps=${slippageBps}`;

    const qRes = await fetch(quoteUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'TailGuard/3.0' },
      cache: 'no-store',
    });
    if (!qRes.ok) {
      const txt = await qRes.text();
      throw new Error(`Jupiter quote HTTP ${qRes.status}: ${txt.slice(0, 120)}`);
    }
    const quote = (await qRes.json()) as JupiterQuotePayload;

    const swapRes = await fetch('https://lite-api.jup.ag/swap/v1/swap', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'TailGuard/3.0',
      },
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
      }),
      cache: 'no-store',
    });

    const routeLabels = Array.from(
      new Set((quote.routePlan || []).map((r) => r.swapInfo?.label).filter(Boolean))
    );

    if (!swapRes.ok) {
      return NextResponse.json({
        quoted: true,
        txBuilt: false,
        inAmount: quote.inAmount,
        outAmount: quote.outAmount,
        priceImpactPct: Number(quote.priceImpactPct || 0) * 100,
        slippageBps: quote.slippageBps ?? slippageBps,
        routeLabels,
        simulationNote: `Quote succeeded; swap builder returned HTTP ${swapRes.status}`,
      });
    }

    const swapData = (await swapRes.json()) as JupiterSwapPayload;
    const rawTx = swapData.swapTransaction || '';
    const txBytes = rawTx ? Buffer.from(rawTx, 'base64').length : 0;

    return NextResponse.json({
      quoted: true,
      txBuilt: Boolean(rawTx),
      simulatedFor: userPublicKey,
      inAmount: quote.inAmount,
      outAmount: quote.outAmount,
      priceImpactPct: Number(quote.priceImpactPct || 0) * 100,
      slippageBps: quote.slippageBps ?? slippageBps,
      routeLabels,
      txBytes,
      computeUnitLimit: swapData.computeUnitLimit ?? null,
      prioritizationFeeLamports: swapData.prioritizationFeeLamports ?? null,
      lastValidBlockHeight: swapData.lastValidBlockHeight ?? null,
      simulationSlot: swapData.simulationSlot ?? null,
      transactionVersion: swapData.transactionVersion ?? 'v0',
      simulationError: swapData.simulationError ?? null,
      swapTransaction: rawTx,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Jupiter swap simulation failed' },
      { status: 502 }
    );
  }
}
