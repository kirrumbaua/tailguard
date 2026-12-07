'use client';

import { useCallback, useEffect, useState } from 'react';
import { VersionedTransaction } from '@solana/web3.js';

interface SolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toBase58: () => string };
  connect: () => Promise<{ publicKey: { toBase58: () => string } }>;
  disconnect?: () => Promise<void>;
  signAndSendTransaction?: (
    tx: VersionedTransaction
  ) => Promise<{ signature: string } | string>;
  signTransaction?: (tx: VersionedTransaction) => Promise<VersionedTransaction>;
}

function getInjectedProvider(): SolanaProvider | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    phantom?: { solana?: SolanaProvider };
    solflare?: SolanaProvider;
    solana?: SolanaProvider;
  };
  return w.phantom?.solana || w.solflare || w.solana || null;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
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
      return { ok: false as const, reason: 'No Phantom or Solflare extension detected' };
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

  const executeSwapTransaction = useCallback(
    async (
      swapTransactionBase64: string
    ): Promise<{ signature: string; explorerUrl: string }> => {
      const provider = getInjectedProvider();
      if (!provider || !address) {
        throw new Error('Connect Phantom or Solflare to execute on Solana mainnet.');
      }

      const txBytes = base64ToUint8Array(swapTransactionBase64);
      const tx = VersionedTransaction.deserialize(txBytes);

      if (provider.signAndSendTransaction) {
        const res = await provider.signAndSendTransaction(tx);
        const signature = typeof res === 'string' ? res : res.signature;
        if (!signature) throw new Error('Wallet returned empty signature.');
        return {
          signature,
          explorerUrl: `https://solscan.io/tx/${signature}`,
        };
      }

      if (provider.signTransaction) {
        const signed = await provider.signTransaction(tx);
        const signedBase64 = uint8ArrayToBase64(signed.serialize());
        const sendRes = await fetch('/api/solana/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ signedTransaction: signedBase64 }),
        });
        const sendJson = (await sendRes.json()) as {
          signature?: string;
          explorerUrl?: string;
          error?: string;
        };
        if (!sendRes.ok || !sendJson.signature) {
          throw new Error(sendJson.error || 'Mainnet transaction broadcast failed.');
        }
        return {
          signature: sendJson.signature,
          explorerUrl: sendJson.explorerUrl || `https://solscan.io/tx/${sendJson.signature}`,
        };
      }

      throw new Error('Connected wallet does not support VersionedTransaction signing.');
    },
    [address]
  );

  return { address, hasProvider, connecting, connect, disconnect, executeSwapTransaction };
}
