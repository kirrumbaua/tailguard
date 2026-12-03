'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';

interface SolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toBase58: () => string };
  connect: () => Promise<{ publicKey: { toBase58: () => string } }>;
  disconnect?: () => Promise<void>;
  signAndSendTransaction?: (tx: Transaction) => Promise<{ signature: string }>;
}

const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

function getInjectedProvider(): SolanaProvider | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    phantom?: { solana?: SolanaProvider };
    solflare?: SolanaProvider;
    solana?: SolanaProvider;
  };
  return w.phantom?.solana || w.solflare || w.solana || null;
}

export function useSolanaWallet() {
  const [address, setAddress] = useState<string | null>(null);
  const [hasProvider, setHasProvider] = useState(false);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      const provider = getInjectedProvider();
      setHasProvider(Boolean(provider));
      if (provider?.publicKey) {
        setAddress(provider.publicKey.toBase58());
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const connect = useCallback(async () => {
    const provider = getInjectedProvider();
    if (!provider) {
      return { ok: false as const, reason: 'No Phantom/Solflare extension detected' };
    }
    setConnecting(true);
    try {
      const resp = await provider.connect();
      const addr = resp.publicKey.toBase58();
      setAddress(addr);
      return { ok: true as const, address: addr };
    } catch (err) {
      return {
        ok: false as const,
        reason: err instanceof Error ? err.message : 'Wallet connection rejected',
      };
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    const provider = getInjectedProvider();
    try {
      await provider?.disconnect?.();
    } catch {
      // ignore disconnect errors
    }
    setAddress(null);
  }, []);

  const signDevnetMemo = useCallback(
    async (memoPayload: string): Promise<{ signature: string; explorerUrl: string } | null> => {
      const provider = getInjectedProvider();
      if (!provider || !address || !provider.signAndSendTransaction) return null;
      const connection = new Connection('https://api.devnet.solana.com', 'confirmed');
      const payer = new PublicKey(address);
      const { blockhash } = await connection.getLatestBlockhash('confirmed');
      const tx = new Transaction({
        recentBlockhash: blockhash,
        feePayer: payer,
      }).add(
        new TransactionInstruction({
          keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
          programId: MEMO_PROGRAM_ID,
          data: new TextEncoder().encode(memoPayload),
        })
      );
      const { signature } = await provider.signAndSendTransaction(tx);
      return {
        signature,
        explorerUrl: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
      };
    },
    [address]
  );

  return { address, hasProvider, connecting, connect, disconnect, signDevnetMemo };
}
