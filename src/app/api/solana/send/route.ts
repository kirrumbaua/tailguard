import { NextRequest, NextResponse } from 'next/server';

const RPC_ENDPOINTS = [
  process.env.SOLANA_RPC_URL?.trim(),
  'https://api.mainnet-beta.solana.com',
  'https://solana-rpc.publicnode.com',
].filter((v): v is string => Boolean(v));

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      signedTransaction?: string;
    };
    const signedTransaction = (body.signedTransaction || '').trim();
    if (!signedTransaction) {
      return NextResponse.json(
        { error: 'signedTransaction (base64) is required' },
        { status: 400 }
      );
    }

    let lastError = 'Solana RPC broadcast failed';
    for (const rpcUrl of RPC_ENDPOINTS) {
      try {
        const res = await fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'sendTransaction',
            params: [
              signedTransaction,
              {
                encoding: 'base64',
                skipPreflight: false,
                preflightCommitment: 'confirmed',
                maxRetries: 3,
              },
            ],
          }),
          cache: 'no-store',
        });
        const json = (await res.json()) as {
          result?: string;
          error?: { message?: string };
        };
        if (json.result) {
          return NextResponse.json(
            {
              signature: json.result,
              explorerUrl: `https://solscan.io/tx/${json.result}`,
            },
            { headers: { 'Cache-Control': 'no-store' } }
          );
        }
        if (json.error?.message) {
          lastError = json.error.message;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : lastError;
      }
    }

    return NextResponse.json({ error: lastError }, { status: 502 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to send Solana transaction' },
      { status: 500 }
    );
  }
}
