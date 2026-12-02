import { useState } from "react";
import { formatEther, formatUnits } from "viem";
import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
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
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <button
      type="button"
      onClick={onCopy}
      title={`Copy ${value}`}
      className="inline-flex items-center gap-1.5 rounded-md border border-[#232329] bg-[#111114] px-2.5 py-1 text-xs font-mono text-zinc-200 transition hover:border-zinc-600 hover:text-white"
    >
      <span className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</span>
      <span>{shortAddress(value, 6, 4)}</span>
      {copied ? (
        <Check className="h-3 w-3 text-emerald-400" />
      ) : (
        <Copy className="h-3 w-3 text-zinc-500" />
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
    { path: "/merchant", label: "Merchant" },
    { path: "/vault", label: "Vault" },
    { path: "/verify", label: "Dual-RPC Verifier" },
  ];

  const isActive = (p: string) =>
    p === "/" ? currentPath === "/" : currentPath.startsWith(p);

  const mobileDeepLink =
    typeof window !== "undefined" ? getQorexMobileDeepLink(window.location.href) : "";

  return (
    <header className="sticky top-0 z-40 border-b border-[#232329] bg-[#111112]/90 backdrop-blur-md">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {/* Primary Nav Row */}
        <div className="flex h-15 items-center justify-between gap-4">
          <div className="flex items-center gap-7">
            <button
              type="button"
              onClick={() => navigate("/")}
              className="group flex items-center gap-2.5 text-left"
            >
              <img
                src="/logo.svg"
                alt="Q-Gate"
                width={28}
                height={28}
                className="h-7 w-7 transition-transform duration-200 group-hover:scale-[1.04]"
              />
              <span className="inline-flex items-baseline text-[16px] font-bold tracking-tight text-[#F4F4F2]">
                Q-Gate
                <span className="ml-0.5 inline-block h-1.5 w-1.5 bg-[#EF4423]" aria-hidden="true" />
              </span>
              <span className="hidden rounded border border-[#27272C] bg-[#17171A] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 sm:inline">
                diana · 9800
              </span>
            </button>

            <nav className="flex items-center gap-1">
              {navItems.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className={`rounded-md px-3 py-1.5 text-[13px] transition ${
                    isActive(item.path)
                      ? "bg-[#18181C] font-medium text-white"
                      : "text-zinc-400 hover:bg-[#131317] hover:text-zinc-200"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {!connection ? (
              <button
                type="button"
                onClick={connect}
                disabled={connecting}
                className="btn-primary rounded-md px-3.5 py-1.5 text-[13px] disabled:opacity-50"
              >
                {connecting ? "Connecting..." : "Connect QoreX"}
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <CopyChip label="QOR" value={connection.qorAddress} />
                <CopyChip label="EVM" value={connection.evmAddress} />
                <button
                  type="button"
                  onClick={() => void refreshPosture()}
                  title="Refresh account posture"
                  className="rounded-md border border-[#232329] bg-[#111114] p-1.5 text-zinc-400 transition hover:border-zinc-600 hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Posture & Wallet Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1B1B20] py-2 text-xs">
          {connection ? (
            <>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      connection.hasPqcKey ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  ML-DSA-87:{" "}
                  <span className="font-mono text-zinc-200">
                    {connection.hasPqcKey
                      ? `Active (${connection.pqcPubkeyBytes.toLocaleString()}B)`
                      : "Unregistered"}
                  </span>
                </span>

                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      connection.evmWindow?.live ? "bg-emerald-500" : "bg-zinc-500"
                    }`}
                  />
                  EVM Window:{" "}
                  <span className="font-mono text-zinc-200">
                    {connection.evmWindow?.live
                      ? `${connection.evmWindow.remainingTxs.toString()} txs / ${connection.evmWindow.remainingBlocks.toString()} blks`
                      : connection.evmWindow?.found
                        ? "Exhausted"
                        : "Closed"}
                  </span>
                </span>

                <span className="font-mono tabular-nums text-zinc-200">
                  {Number(formatEther(qorWei)).toLocaleString("en-US", {
                    maximumFractionDigits: 4,
                  })}{" "}
                  <span className="text-zinc-500">QOR</span>
                  <span className="mx-2 text-zinc-700">/</span>
                  {Number(formatUnits(fusdUnits, FUSD_DECIMALS)).toLocaleString("en-US", {
                    maximumFractionDigits: 2,
                  })}{" "}
                  <span className="text-zinc-500">fUSD</span>
                </span>
              </div>

              <button
                type="button"
                onClick={() => void dispatchHybridProof("Q-Gate: Hybrid ML-DSA-87 Live Proof")}
                disabled={sendingProof}
                className="btn-secondary rounded-md px-2.5 py-1 text-xs disabled:opacity-50"
              >
                {sendingProof ? "Signing Hybrid Tx..." : "Send Hybrid-Signed Proof Tx"}
              </button>
            </>
          ) : (
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-zinc-400">
              <div className="flex items-center gap-2">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    qorexDetected ? "bg-emerald-500" : "bg-zinc-500"
                  }`}
                />
                {qorexDetected ? (
                  <span>QoreX ready. Connect to inspect live ML-DSA-87 key &amp; EVM window.</span>
                ) : (
                  <span>
                    QoreX not detected.{" "}
                    <a
                      href={QOREX_DOWNLOAD_URLS.chrome}
                      target="_blank"
                      rel="noreferrer"
                      className="text-zinc-200 underline underline-offset-2 hover:text-white"
                    >
                      Install extension
                    </a>{" "}
                    or inspect proofs wallet-free in{" "}
                    <button
                      type="button"
                      onClick={() => navigate("/verify")}
                      className="text-zinc-200 underline underline-offset-2 hover:text-white"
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
                  className="font-mono text-[11px] text-zinc-400 underline underline-offset-2 hover:text-zinc-200"
                >
                  Open in QoreX Mobile ↗
                </a>
              )}
            </div>
          )}
        </div>

        {/* Inline Alerts */}
        {connectError && (
          <div className="mb-2 rounded-md border border-red-900/60 bg-red-950/40 px-3 py-1.5 text-xs text-red-200">
            {connectError}
          </div>
        )}
        {proofError && (
          <div className="mb-2 rounded-md border border-red-900/60 bg-red-950/40 px-3 py-1.5 text-xs text-red-200">
            Hybrid Proof Error: {proofError}
          </div>
        )}
        {lastHybridProof && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-900/60 bg-emerald-950/35 px-3 py-1.5 text-xs text-emerald-200">
            <span>
              Hybrid Proof Confirmed (shield: <b>{lastHybridProof.shield}</b>) ·{" "}
              <code className="font-mono">{lastHybridProof.txHash}</code>
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigate(`/verify/${lastHybridProof.txHash}`)}
                className="underline underline-offset-2 hover:text-white"
              >
                Verify Dual-RPC
              </button>
              <a
                href={`${EXPLORER_BASE_URL}/tx/${lastHybridProof.txHash}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-white"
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
