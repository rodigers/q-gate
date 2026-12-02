import { useState } from "react";
import { formatEther, formatUnits } from "viem";
import { Check, Copy, ExternalLink, Loader2, Moon, RefreshCw, ShieldCheck, Sun } from "lucide-react";
import { useQorePay } from "../context/QorePayContext";
import { useTheme } from "../context/ThemeContext";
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
      className="surface-inset inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-all duration-150 hover:border-[var(--border-strong)] active:scale-95"
    >
      <span className="text-[11px] font-medium text-muted">{label}</span>
      <span className="font-mono text-[11px] text-primary">{shortAddress(value, 5, 4)}</span>
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-500 animate-pop-in" />
      ) : (
        <Copy className="h-3 w-3 text-muted" />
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

  const { theme, toggleTheme } = useTheme();
  const [refreshing, setRefreshing] = useState(false);

  const navItems = [
    { path: "/", label: "Overview" },
    { path: "/merchant", label: "Merchant" },
    { path: "/vault", label: "Vault" },
    { path: "/verify", label: "Verifier" },
  ];

  const isActive = (p: string) =>
    p === "/" ? currentPath === "/" : currentPath.startsWith(p);

  const mobileDeepLink =
    typeof window !== "undefined" ? getQorexMobileDeepLink(window.location.href) : "";

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshPosture();
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  return (
    <header
      className="sticky top-0 z-40 border-b border-hairline backdrop-blur-xl transition-colors duration-200"
      style={{ backgroundColor: "var(--bg-header)" }}
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {/* Primary Consumer Navigation Row */}
        <div className="flex h-16 items-center justify-between gap-4">
          <div className="flex items-center gap-7">
            <button
              type="button"
              onClick={() => navigate("/")}
              className="group flex items-center gap-2.5 text-left transition-transform active:scale-95"
            >
              <img
                src="/logo.svg"
                alt="Q-Gate"
                width={30}
                height={30}
                className="h-7.5 w-7.5 rounded-lg shadow-sm transition-transform duration-200 group-hover:scale-105"
              />
              <span className="font-display inline-flex items-baseline text-[17px] font-bold tracking-tight text-primary">
                Q-Gate
                <span className="ml-0.5 inline-block h-1.5 w-1.5 bg-[#EF4423]" aria-hidden="true" />
              </span>
              <span className="hidden rounded-full border border-hairline bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] font-medium text-secondary sm:inline">
                Testnet
              </span>
            </button>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
              {navItems.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className={`rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-all duration-150 ${
                    isActive(item.path)
                      ? "bg-[var(--bg-elevated)] text-primary shadow-xs"
                      : "text-secondary hover:bg-[var(--bg-elevated)]/60 hover:text-primary"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Light / Dark Mode Switch */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              className="btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-full"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4 text-amber-400 transition-transform duration-300 hover:rotate-45" />
              ) : (
                <Moon className="h-4 w-4 text-zinc-700 transition-transform duration-300 hover:-rotate-12" />
              )}
            </button>

            {!connection ? (
              <button
                type="button"
                onClick={connect}
                disabled={connecting}
                className="btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13.5px] disabled:opacity-50"
              >
                {connecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {connecting ? "Connecting…" : "Connect QoreX"}
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <div className="hidden items-center gap-2 sm:flex">
                  <CopyChip label="QOR" value={connection.qorAddress} />
                  <CopyChip label="EVM" value={connection.evmAddress} />
                </div>
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  title="Refresh account posture"
                  className="btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-full"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Nav Row */}
        <nav className="flex items-center gap-1 overflow-x-auto pb-2.5 md:hidden" aria-label="Mobile navigation">
          {navItems.map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => navigate(item.path)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                isActive(item.path)
                  ? "bg-[var(--bg-elevated)] text-primary"
                  : "text-secondary hover:text-primary"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Quiet Wallet & Quantum Posture Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline py-2 text-xs">
          {connection ? (
            <>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      connection.hasPqcKey ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  <span>Quantum Key:</span>
                  <span className="font-medium text-primary">
                    {connection.hasPqcKey
                      ? `ML-DSA-87 Active (${connection.pqcPubkeyBytes.toLocaleString()} B)`
                      : "Not Registered"}
                  </span>
                </span>

                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      connection.evmWindow?.live ? "bg-emerald-500" : "bg-zinc-400"
                    }`}
                  />
                  <span>EVM Window:</span>
                  <span className="font-medium text-primary">
                    {connection.evmWindow?.live
                      ? `${connection.evmWindow.remainingTxs.toString()} txs left`
                      : connection.evmWindow?.found
                        ? "Exhausted"
                        : "Closed"}
                  </span>
                </span>

                <span className="font-medium tabular-nums text-primary">
                  {Number(formatEther(qorWei)).toLocaleString("en-US", {
                    maximumFractionDigits: 4,
                  })}{" "}
                  <span className="text-muted">QOR</span>
                  <span className="mx-2 text-muted">·</span>
                  {Number(formatUnits(fusdUnits, FUSD_DECIMALS)).toLocaleString("en-US", {
                    maximumFractionDigits: 2,
                  })}{" "}
                  <span className="text-muted">fUSD</span>
                </span>
              </div>

              <button
                type="button"
                onClick={() => void dispatchHybridProof("Q-Gate: Hybrid ML-DSA-87 Live Proof")}
                disabled={sendingProof}
                className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs disabled:opacity-50"
              >
                {sendingProof ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                )}
                {sendingProof ? "Signing Hybrid Proof…" : "Send Hybrid Proof"}
              </button>
            </>
          ) : (
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-secondary">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    qorexDetected ? "bg-emerald-500" : "bg-zinc-400"
                  }`}
                />
                {qorexDetected ? (
                  <span>QoreX wallet detected. Connect to manage invoices and withdrawals.</span>
                ) : (
                  <span>
                    QoreX not detected.{" "}
                    <a
                      href={QOREX_DOWNLOAD_URLS.chrome}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-primary underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[#EF4423]"
                    >
                      Get QoreX
                    </a>{" "}
                    or inspect proofs wallet-free in{" "}
                    <button
                      type="button"
                      onClick={() => navigate("/verify")}
                      className="font-medium text-primary underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[#EF4423]"
                    >
                      Verifier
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
                  className="text-xs font-medium text-secondary underline decoration-[var(--border-strong)] underline-offset-2 hover:text-primary"
                >
                  Open in QoreX Mobile ↗
                </a>
              )}
            </div>
          )}
        </div>

        {/* Inline Alerts */}
        {connection?.laneMismatch && !connection.isMockWallet && (
          <div className="animate-pop-in mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
            <span>
              QoreX active account is Cosmos (coin 118) while EVM requires an Ethereum (coin 60)
              account. Switch to your coin-60 account in QoreX (e.g.{" "}
              <code className="font-mono">qor1ca6u…a4zx</code>) or use Session Signer.
            </span>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              className="font-semibold underline underline-offset-2"
            >
              Re-sync QoreX
            </button>
          </div>
        )}
        {connectError && (
          <div className="animate-pop-in mb-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-600 dark:text-red-300">
            {connectError}
          </div>
        )}
        {proofError && (
          <div className="animate-pop-in mb-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-600 dark:text-red-300">
            Hybrid Proof Error: {proofError}
          </div>
        )}
        {lastHybridProof && (
          <div className="animate-pop-in mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-700 dark:text-emerald-200">
            <span>
              Hybrid Proof Confirmed (shield: <b>{lastHybridProof.shield}</b>) ·{" "}
              <code className="font-mono">{shortAddress(lastHybridProof.txHash, 10, 6)}</code>
            </span>
            <div className="flex items-center gap-3 font-medium">
              <button
                type="button"
                onClick={() => navigate(`/verify/${lastHybridProof.txHash}`)}
                className="underline underline-offset-2"
              >
                Verify Dual-RPC
              </button>
              <a
                href={`${EXPLORER_BASE_URL}/tx/${lastHybridProof.txHash}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 underline underline-offset-2"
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
