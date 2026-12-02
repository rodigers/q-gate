import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getAddress, type Address, type Hex, type PublicClient } from "viem";
import { qorToEvm } from "../lib/bech32";
import {
  createQorePublicClient,
  readTokenBalances,
} from "../lib/contract";
import { resolveActiveContractAddress } from "../lib/deployment";
import {
  connectQoreX,
  detectQoreXProviders,
  refreshQoreXAccountPosture,
  sendHybridProofTx,
  type HybridProofResult,
  type QoreXConnectionState,
} from "../lib/qorex";

export interface StoredEnvelopeBundle {
  invoiceId: string;
  envelopeText: string;
  envelopeHash: string;
  ephemeralSeedHex?: string;
}

interface QorePayContextValue {
  publicClient: PublicClient;
  contractAddress: Address;
  setContractAddress: (addr: Address) => void;
  connection: QoreXConnectionState | null;
  qorexDetected: boolean;
  connecting: boolean;
  connectError: string | null;
  qorWei: bigint;
  fusdUnits: bigint;
  sendingProof: boolean;
  lastHybridProof: HybridProofResult | null;
  proofError: string | null;
  connect: () => Promise<void>;
  refreshPosture: () => Promise<void>;
  dispatchHybridProof: (memo?: string) => Promise<HybridProofResult | null>;
  // Strictly in-memory session signer (never written to disk/storage)
  sessionPrivateKey: Hex | "";
  setSessionPrivateKey: (k: Hex | "") => void;
  sessionMnemonic: string;
  setSessionMnemonic: (m: string) => void;
  sessionRecoveryCode: string;
  setSessionRecoveryCode: (c: string) => void;
  saveEnvelopeBundle: (bundle: StoredEnvelopeBundle) => void;
  getEnvelopeBundle: (invoiceId: string) => StoredEnvelopeBundle | null;
}

const QorePayContext = createContext<QorePayContextValue | null>(null);

const ENVELOPE_STORAGE_KEY = "qorepay_guard_sealed_envelopes_v1";

export function QorePayProvider({ children }: { children: React.ReactNode }) {
  const publicClient = useMemo(() => createQorePublicClient(), []);
  const [contractAddress, setContractAddress] = useState<Address>(() =>
    resolveActiveContractAddress()
  );
  const [connection, setConnection] = useState<QoreXConnectionState | null>(null);
  const [qorexDetected, setQorexDetected] = useState<boolean>(() => detectQoreXProviders().installed);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [qorWei, setQorWei] = useState<bigint>(0n);
  const [fusdUnits, setFusdUnits] = useState<bigint>(0n);
  const [sendingProof, setSendingProof] = useState(false);
  const [lastHybridProof, setLastHybridProof] = useState<HybridProofResult | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);

  const [sessionPrivateKey, setSessionPrivateKey] = useState<Hex | "">("");
  const [sessionMnemonic, setSessionMnemonic] = useState<string>("");
  const [sessionRecoveryCode, setSessionRecoveryCode] = useState<string>("");

  useEffect(() => {
    const check = () => setQorexDetected(detectQoreXProviders().installed);
    check();
    const t = setTimeout(check, 600);
    return () => clearTimeout(t);
  }, []);

  const refreshPosture = useCallback(async () => {
    if (!connection) return;
    let nextQor = connection.qorAddress;
    let nextEvm = connection.evmAddress;
    let laneMismatch = connection.laneMismatch;

    try {
      let nativeDerived: Address | null = null;
      if (connection.nativeProvider) {
        const key = await connection.nativeProvider.getKey(connection.chainId);
        if (key?.bech32Address) {
          nextQor = key.bech32Address;
          nativeDerived = qorToEvm(nextQor);
          nextEvm = nativeDerived;
        }
      }
      if (connection.evmProvider) {
        const accounts = (await connection.evmProvider.request({
          method: "eth_accounts",
        })) as string[];
        if (accounts?.[0]) {
          nextEvm = getAddress(accounts[0]);
        }
      }
      laneMismatch = Boolean(nativeDerived && nativeDerived.toLowerCase() !== nextEvm.toLowerCase());
    } catch {
      // Keep existing addresses if provider does not answer silently
    }

    const [posture, balances] = await Promise.all([
      refreshQoreXAccountPosture(nextQor),
      readTokenBalances(publicClient, nextEvm).catch(() => ({
        qorWei: 0n,
        fusdUnits: 0n,
      })),
    ]);
    setConnection((prev) =>
      prev
        ? {
            ...prev,
            qorAddress: nextQor,
            evmAddress: nextEvm,
            laneMismatch,
            ...posture,
          }
        : prev
    );
    setQorWei(balances.qorWei);
    setFusdUnits(balances.fusdUnits);
  }, [connection, publicClient]);

  useEffect(() => {
    if (!connection || connection.isMockWallet) return;
    const onFocus = () => {
      void refreshPosture();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [connection, refreshPosture]);

  const connect = useCallback(async () => {
    setConnectError(null);
    setConnecting(true);
    try {
      const state = await connectQoreX();
      setConnection(state);
      const balances = await readTokenBalances(publicClient, state.evmAddress).catch(() => ({
        qorWei: 0n,
        fusdUnits: 0n,
      }));
      setQorWei(balances.qorWei);
      setFusdUnits(balances.fusdUnits);
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }, [publicClient]);

  const dispatchHybridProof = useCallback(
    async (memo = "QorePay Guard: Hybrid ML-DSA-87 Live Proof") => {
      if (!connection) {
        setProofError("Connect QoreX wallet first to sign a native hybrid transaction.");
        return null;
      }
      setProofError(null);
      setSendingProof(true);
      try {
        const res = await sendHybridProofTx({
          fromQorAddress: connection.qorAddress,
          memo,
        });
        setLastHybridProof(res);
        await refreshPosture();
        return res;
      } catch (err) {
        setProofError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setSendingProof(false);
      }
    },
    [connection, refreshPosture]
  );

  const saveEnvelopeBundle = useCallback((bundle: StoredEnvelopeBundle) => {
    try {
      const raw = localStorage.getItem(ENVELOPE_STORAGE_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, StoredEnvelopeBundle>) : {};
      map[bundle.invoiceId.toLowerCase()] = bundle;
      localStorage.setItem(ENVELOPE_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const getEnvelopeBundle = useCallback((invoiceId: string): StoredEnvelopeBundle | null => {
    try {
      const raw = localStorage.getItem(ENVELOPE_STORAGE_KEY);
      if (!raw) return null;
      const map = JSON.parse(raw) as Record<string, StoredEnvelopeBundle>;
      return map[invoiceId.toLowerCase()] ?? null;
    } catch {
      return null;
    }
  }, []);

  return (
    <QorePayContext.Provider
      value={{
        publicClient,
        contractAddress,
        setContractAddress,
        connection,
        qorexDetected,
        connecting,
        connectError,
        qorWei,
        fusdUnits,
        sendingProof,
        lastHybridProof,
        proofError,
        connect,
        refreshPosture,
        dispatchHybridProof,
        sessionPrivateKey,
        setSessionPrivateKey,
        sessionMnemonic,
        setSessionMnemonic,
        sessionRecoveryCode,
        setSessionRecoveryCode,
        saveEnvelopeBundle,
        getEnvelopeBundle,
      }}
    >
      {children}
    </QorePayContext.Provider>
  );
}

export function useQorePay(): QorePayContextValue {
  const ctx = useContext(QorePayContext);
  if (!ctx) throw new Error("useQorePay must be used inside QorePayProvider");
  return ctx;
}
