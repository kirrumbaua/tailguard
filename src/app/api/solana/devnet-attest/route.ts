import { NextRequest, NextResponse } from 'next/server';
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  sendAndConfirmTransaction,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';

const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      poolName?: string;
      poolAddress?: string;
      recommendedUsd?: number;
      maxImpactPct?: number;
      tailRiskScore?: number;
      bindingConstraint?: string;
    };

    const memoObj = {
      app: 'TailGuard',
      pool: body.poolName || 'SOL / USDC',
      addr: (body.poolAddress || '').slice(0, 12),
      score: body.tailRiskScore ?? 0,
      sizeUsd: body.recommendedUsd ?? 0,
      maxImpactPct: body.maxImpactPct ?? 1.5,
      cap: body.bindingConstraint || 'RISK_BUDGET',
      ts: new Date().toISOString(),
    };
    const memoText = JSON.stringify(memoObj);

    const devnetUrl =
      process.env.SOLANA_DEVNET_RPC_URL?.trim() || 'https://api.devnet.solana.com';
    const connection = new Connection(devnetUrl, 'confirmed');
    const ephemeralPayer = await Keypair.generate();

    try {
      const airdropSig = await connection.requestAirdrop(
        ephemeralPayer.publicKey,
        Math.floor(0.01 * LAMPORTS_PER_SOL)
      );
      const latestBlock = await connection.getLatestBlockhash('confirmed');
      await connection.confirmTransaction(
        {
          signature: airdropSig,
          blockhash: latestBlock.blockhash,
          lastValidBlockHeight: latestBlock.lastValidBlockHeight,
        },
        'confirmed'
      );

      const ix = new TransactionInstruction({
        keys: [{ pubkey: ephemeralPayer.publicKey, isSigner: true, isWritable: false }],
        programId: MEMO_PROGRAM_ID,
        data: new TextEncoder().encode(memoText),
      });
      const tx = new Transaction().add(ix);
      const signature = await sendAndConfirmTransaction(connection, tx, [ephemeralPayer]);

      return NextResponse.json({
        attestedOnChain: true,
        network: 'devnet',
        signer: ephemeralPayer.publicKey.toBase58(),
        signature,
        explorerUrl: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
        memoPayload: memoText,
      });
    } catch (rpcErr) {
      const rawMsg = rpcErr instanceof Error ? rpcErr.message : '';
      const cleanReason =
        rawMsg.includes('8100002') || rawMsg.includes('429') || rawMsg.toLowerCase().includes('airdrop')
          ? 'Public Devnet faucet rate-limited (429)'
          : rawMsg.slice(0, 120) || 'Devnet RPC unavailable';
      return NextResponse.json({
        attestedOnChain: false,
        network: 'devnet',
        faucetRateLimited: true,
        reason: cleanReason,
        memoProgramId: MEMO_PROGRAM_ID.toBase58(),
        memoPayload: memoText,
      });
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Devnet attestation error' },
      { status: 500 }
    );
  }
}
