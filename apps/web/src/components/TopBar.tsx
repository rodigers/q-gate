import { useState } from "react";
import { formatEther, formatUnits } from "viem";
import {
  Check,
  Copy,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wallet,
} from "lucide-react";
import { useQorePay } from "../context/QorePayContext";
import { shortAddress } from "../lib/bech32";
import { EXPLORER_BASE_URL, FUSD_DECIMALS } from "../lib/contract";
import { getQorexMobileDeepLink, QOREX_DOWNLOAD_URLS } from "../lib/qorex";

export interface TopBarProps {
  currentPath: string;
  navigate: (path: string) => void;
}

function CopyChip({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  const onCopy = () => {
    navigator.clipboard?.writeText(value).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <button
      type="button"
      onClick={onCopy}
      title={`Copy ${value}`}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-xs font-mono text-slate-200 transition hover:border-cyan-500/60 hover:text-cyan-200"
    >
      <span className="text-[10px] uppercase tracking-wider text-slate-400">{label}</span>
      <span>{shortAddress(value, 7, 5)}</span>
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-400" />
      ) : (
        <Copy className="h-3.5 w-3.5 text-slate-400" />
      )}
    </button>
  );
}

export function TopBar({ currentPath, navigate }: TopBarProps) {
  const {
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
  } = useQorePay();

  const navItems = [
    { path: "/", label: "Overview" },
    { path: "/merchant", label: "Merchant Portal" },
    { path: "/vault", label: "Quantum Vault & Q-Day Sim" },
    { path: "/verify", label: "Dual-RPC Verifier" },
  ];

  const isActive = (p: string) =>
    p === "/" ? currentPath === "/" : currentPath.startsWith(p);

  const mobileDeepLink =
    typeof window !== "undefined" ? getQorexMobileDeepLink(window.location.href) : "";

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#060911]/90 backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Brand + Nav */}
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => navigate("/")}
              className="flex items-center gap-2.5 text-left"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-cyan-400 shadow-inner">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold tracking-tight text-white">
                    QorePay Guard
                  </span>
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    qorechain-diana · 9800
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  ML-DSA-87 Guarded Settlement · ML-KEM-1024 Invoicing
                </p>
              </div>
            </button>

            <nav className="flex flex-wrap items-center gap-1">
              {navItems.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    isActive(item.path)
                      ? "bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40"
                      : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          {/* Wallet Connect */}
          <div className="flex flex-wrap items-center gap-2">
            {!connection ? (
              <button
                type="button"
                onClick={connect}
                disabled={connecting}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:opacity-60"
              >
                <Wallet className="h-4 w-4" />
                {connecting ? "Connecting QoreX..." : "Connect QoreX"}
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <CopyChip label="QOR" value={connection.qorAddress} />
                <CopyChip label="EVM" value={connection.evmAddress} />
                <button
                  type="button"
                  onClick={() => void refreshPosture()}
                  title="Refresh balances & quantum posture"
                  className="rounded-lg border border-slate-700/80 bg-slate-900 p-1.5 text-slate-300 transition hover:border-cyan-500/60 hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Live Quantum Posture Bar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-slate-900/60 px-3 py-2 text-xs">
          {connection ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                {/* ML-DSA-87 Status */}
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${
                    connection.hasPqcKey
                      ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : "border border-amber-500/40 bg-amber-500/10 text-amber-300"
                  }`}
                >
                  {connection.hasPqcKey ? (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" />
                  )}
                  ML-DSA-87:{" "}
                  {connection.hasPqcKey
                    ? `Registered (${connection.pqcPubkeyBytes.toLocaleString()} B${
                        connection.pqcPossessionProven ? ", Proven" : ""
                      })`
                    : "Not Registered"}
                </span>

                {/* EVM Window Status */}
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${
                    connection.evmWindow?.live
                      ? "border border-cyan-500/40 bg-cyan-500/10 text-cyan-300"
                      : "border border-slate-600/60 bg-slate-800/80 text-slate-300"
                  }`}
                >
                  <Lock className="h-3.5 w-3.5" />
                  EVM Window:{" "}
                  {connection.evmWindow?.live
                    ? `Open · ${connection.evmWindow.remainingTxs.toString()} txs / ${connection.evmWindow.remainingBlocks.toString()} blks`
                    : connection.evmWindow?.found
                      ? "Expired / Exhausted"
                      : "Closed"}
                </span>

                {/* Balances */}
                <span className="font-mono text-slate-300">
                  <b className="text-white">
                    {Number(formatEther(qorWei)).toLocaleString("en-US", {
                      maximumFractionDigits: 4,
                    })}
                  </b>{" "}
                  QOR ·{" "}
                  <b className="text-emerald-300">
                    {Number(formatUnits(fusdUnits, FUSD_DECIMALS)).toLocaleString("en-US", {
                      maximumFractionDigits: 2,
                    })}
                  </b>{" "}
                  fUSD
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void dispatchHybridProof()}
                  disabled={sendingProof}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-3 py-1 font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {sendingProof ? "Signing Hybrid Tx..." : "Send Hybrid-Signed Proof Tx"}
                </button>
              </div>
            </>
          ) : (
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-slate-300">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    qorexDetected ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                {qorexDetected ? (
                  <span>QoreX detected. Connect to view live ML-DSA-87 posture & EVM window.</span>
                ) : (
                  <span>
                    QoreX not detected in this browser.{" "}
                    <a
                      href={QOREX_DOWNLOAD_URLS.chrome}
                      target="_blank"
                      rel="noreferrer"
                      className="text-cyan-400 underline hover:text-cyan-300"
                    >
                      Install QoreX Extension
                    </a>{" "}
                    or verify proofs wallet-free on{" "}
                    <button
                      type="button"
                      onClick={() => navigate("/verify")}
                      className="text-emerald-400 underline hover:text-emerald-300"
                    >
                      Dual-RPC Verifier
                    </button>
                    .
                  </span>
                )}
              </div>
              {mobileDeepLink && (
                <a
                  href={mobileDeepLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200"
                >
                  <Smartphone className="h-3.5 w-3.5 text-cyan-400" />
                  Open in QoreX Mobile
                </a>
              )}
            </div>
          )}
        </div>

        {/* Notifications */}
        {connectError && (
          <div className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
            {connectError}
          </div>
        )}
        {proofError && (
          <div className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
            Hybrid Proof Tx Error: {proofError}
          </div>
        )}
        {lastHybridProof && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200">
            <span>
              Native Hybrid Proof Confirmed (secp256k1 + ML-DSA-87 · shield:{" "}
              <b>{lastHybridProof.shield}</b>):{" "}
              <code className="font-mono">{lastHybridProof.txHash}</code>
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigate(`/verify/${lastHybridProof.txHash}`)}
                className="font-semibold text-cyan-300 underline"
              >
                Inspect in Dual-RPC Verifier
              </button>
              <a
                href={`${EXPLORER_BASE_URL}/tx/${lastHybridProof.txHash}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-emerald-300 underline"
              >
                Explorer <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
