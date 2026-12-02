import { useEffect, useState } from "react";
import {
  ArrowRight,
  Cpu,
  FileKey2,
  Globe2,
  LockKeyhole,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useQorePay } from "../context/QorePayContext";
import {
  EXPLORER_BASE_URL,
  FUSD_ADDRESS,
  PQC_KEY_STATUS_ADDRESS,
  PQC_VERIFY_ADDRESS,
  PRIMARY_EVM_RPC,
  SECONDARY_EVM_RPC,
} from "../lib/contract";
import { DIANA_DEPLOYMENT } from "../lib/deployment";

export function LandingPage({ navigate }: { navigate: (path: string) => void }) {
  const { publicClient, contractAddress } = useQorePay();
  const [blockNumber, setBlockNumber] = useState<string>("...");
  const [fusdSymbol, setFusdSymbol] = useState<string>("fUSD");

  useEffect(() => {
    let active = true;
    publicClient
      .getBlockNumber()
      .then((bn) => {
        if (active) setBlockNumber(bn.toLocaleString("en-US"));
      })
      .catch(() => undefined);
    setFusdSymbol("fUSD");
    return () => {
      active = false;
    };
  }, [publicClient]);

  const hasLiveDeploy = !/^0x0+$/.test(contractAddress);

  return (
    <div className="space-y-10">
      {/* Hero */}
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6 sm:p-10">
        <div className="max-w-3xl space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-200">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            Built for QoreChain Testnet (qorechain-diana · EVM 9800)
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl">
            Stop the <span className="text-rose-400">Q-Day</span> Merchant Hijack Before It Happens.
          </h1>

          <p className="text-base leading-relaxed text-slate-300 sm:text-lg">
            In standard EVM payment gateways, stealing or breaking a merchant&apos;s classical{" "}
            <code className="text-cyan-300">secp256k1</code> key lets an attacker drain escrow
            balances or hijack payout routing in one transaction.{" "}
            <b className="text-white">QorePay Guard</b> locks every settlement and payout rotation
            behind on-chain <b className="text-emerald-300">ML-DSA-87 (FIPS 204)</b> verification
            and encrypts commercial invoice metadata client-side with{" "}
            <b className="text-cyan-300">QoreSeal (ML-KEM-1024 + X25519)</b>.
          </p>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate("/merchant")}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110"
            >
              Launch Merchant Portal
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate("/vault")}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-5 py-3 text-sm font-semibold text-rose-200 transition hover:bg-rose-500/20"
            >
              <ShieldAlert className="h-4 w-4" />
              Try Live Q-Day Attack Simulator
            </button>
            <button
              type="button"
              onClick={() =>
                navigate(
                  DIANA_DEPLOYMENT.nativeHybridProofTxHash
                    ? `/verify/${DIANA_DEPLOYMENT.nativeHybridProofTxHash}`
                    : "/verify"
                )
              }
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-5 py-3 text-sm font-semibold text-slate-200 transition hover:border-cyan-500/60"
            >
              <Globe2 className="h-4 w-4 text-cyan-400" />
              Wallet-Free Dual-RPC Verifier
            </button>
          </div>
        </div>
      </section>

      {/* 3 Pillars */}
      <section className="grid gap-5 md:grid-cols-3">
        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300">
            <FileKey2 className="h-5 w-5" />
          </div>
          <h2 className="text-lg font-semibold text-white">1. QoreSeal Private Invoicing</h2>
          <p className="text-sm leading-relaxed text-slate-400">
            Encrypt line items, buyer notes, and order IDs client-side with{" "}
            <code className="text-slate-200">@qorechain/qoreseal</code> (ML-KEM-1024 + X25519).
            Only the <code className="text-slate-200">keccak256</code> integrity hash touches
            the chain.
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
            <LockKeyhole className="h-5 w-5" />
          </div>
          <h2 className="text-lg font-semibold text-white">2. Precompile-Locked Settlement</h2>
          <p className="text-sm leading-relaxed text-slate-400">
            Payments in QOR or <code className="text-slate-200">{fusdSymbol}</code> settle into
            per-merchant guarded balances. Withdrawals and payout rotations require{" "}
            <code className="text-emerald-300">pqcVerify (0x...0a01)</code> over exact{" "}
            <code className="text-slate-200">qorechain-msg-v1|</code> bytes.
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
            <Cpu className="h-5 w-5" />
          </div>
          <h2 className="text-lg font-semibold text-white">3. Dual-RPC Browser Consensus</h2>
          <p className="text-sm leading-relaxed text-slate-400">
            Anyone can verify invoices and hybrid receipts with zero wallet connection by
            cross-checking <code className="text-slate-200">api-testnet.qore.host</code> and{" "}
            <code className="text-slate-200">api-testnet-2.qore.host</code> in parallel.
          </p>
        </div>
      </section>

      {/* Live Network Telemetry */}
      <section className="glass-panel rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              Verified On-Chain Configuration (qorechain-diana)
            </h2>
          </div>
          <span className="font-mono text-xs text-emerald-300">
            Live EVM Block: #{blockNumber}
          </span>
        </div>

        <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-slate-400">QorePayGuard.sol</div>
            <div className="mt-1 truncate font-mono text-slate-100">
              {hasLiveDeploy ? (
                <a
                  href={`${EXPLORER_BASE_URL}/address/${contractAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-cyan-300 underline"
                >
                  {contractAddress}
                </a>
              ) : (
                "Set VITE_QOREPAY_GUARD_ADDRESS or run Phase 4 deploy"
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-slate-400">Precompiles (Lowercase Canonical)</div>
            <div className="mt-1 truncate font-mono text-emerald-300">
              Verify: {PQC_VERIFY_ADDRESS}
            </div>
            <div className="truncate font-mono text-emerald-300">
              Keys: {PQC_KEY_STATUS_ADDRESS}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-slate-400">Testnet fUSD (6 Decimals) & Dual RPC</div>
            <div className="mt-1 truncate font-mono text-slate-100">fUSD: {FUSD_ADDRESS}</div>
            <div className="truncate font-mono text-slate-400">
              {PRIMARY_EVM_RPC} | {SECONDARY_EVM_RPC}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
