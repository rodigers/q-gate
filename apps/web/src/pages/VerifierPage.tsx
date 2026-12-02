import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Globe2,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { Hex } from "viem";
import { useQorePay } from "../context/QorePayContext";
import {
  EXPLORER_BASE_URL,
  INVOICE_STATUS_LABELS,
  formatAssetAmount,
} from "../lib/contract";
import { DIANA_DEPLOYMENT } from "../lib/deployment";
import {
  MLDSA87_SIG_BYTES,
  verifyByInvoiceIdDualRpc,
  verifyByTxHashDualRpc,
  type DualRpcVerificationReport,
} from "../lib/dualRpcVerifier";

export function VerifierPage({ initialQuery = "" }: { initialQuery?: string }) {
  const { contractAddress } = useQorePay();
  const [query, setQuery] = useState(initialQuery);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<DualRpcVerificationReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runVerify = useCallback(
    async (rawInput: string) => {
      const clean = rawInput.trim();
      if (!clean) {
        setError("Enter a 64-hex transaction hash or 32-byte invoice ID.");
        return;
      }
      setError(null);
      setBusy(true);
      try {
        // Distinguish between an invoiceId vs txHash:
        // If prefixed with invoice: or we try invoice lookup when contract is deployed and 0x-prefixed
        if (/^0x[0-9a-fA-F]{64}$/.test(clean)) {
          const invReport = await verifyByInvoiceIdDualRpc(clean as Hex, contractAddress);
          if (invReport.invoicePrimary && invReport.invoicePrimary.status !== 0) {
            setReport(invReport);
            return;
          }
          // Otherwise check as EVM/native tx hash
          setReport(await verifyByTxHashDualRpc(clean));
        } else if (/^[0-9a-fA-F]{64}$/.test(clean)) {
          setReport(await verifyByTxHashDualRpc(clean));
        } else {
          setError("Expected 64 hex characters (with or without 0x prefix).");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [contractAddress]
  );

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      void runVerify(initialQuery);
    }
  }, [initialQuery, runVerify]);

  function downloadJsonProof() {
    if (!report) return;
    const json = JSON.stringify(
      report,
      (_k, v) => (typeof v === "bigint" ? v.toString() : v),
      2
    );
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `q-gate-dual-rpc-proof-${report.query.slice(0, 12)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
              <Globe2 className="h-3.5 w-3.5" />
              Zero Wallet Required · Independent Dual-Node Consensus
            </div>
            <h1 className="mt-2 text-2xl font-bold text-white">
              Q-Gate Public Dual-RPC Proof Verifier
            </h1>
            <p className="text-sm text-slate-400">
              Cross-checks <code className="text-cyan-300">api-testnet.qore.host</code> and{" "}
              <code className="text-cyan-300">api-testnet-2.qore.host</code> directly from your
              browser for <code className="text-slate-200">PQCHybridSignature</code>,{" "}
              <code className="text-slate-200">pqc_hybrid_verify</code>, and invoice finality.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runVerify(query);
          }}
          className="flex flex-wrap gap-3"
        >
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Paste invoiceId (0x...) or native/EVM txHash (64 hex chars)"
            className="min-w-[260px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            {busy ? "Verifying Across Both Nodes..." : "Verify Dual-RPC"}
          </button>
        </form>

        {/* Live Deployed Presets */}
        {(DIANA_DEPLOYMENT.nativeHybridProofTxHash ||
          !/^0x0+$/.test(DIANA_DEPLOYMENT.withdrawWithPqcTxHash)) && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-slate-400">Quick-Load Live Testnet Proofs:</span>
            {DIANA_DEPLOYMENT.nativeHybridProofTxHash && (
              <button
                type="button"
                onClick={() => {
                  setQuery(DIANA_DEPLOYMENT.nativeHybridProofTxHash);
                  void runVerify(DIANA_DEPLOYMENT.nativeHybridProofTxHash);
                }}
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-200 hover:bg-emerald-500/20"
              >
                Native Hybrid Tx
              </button>
            )}
            {!/^0x0+$/.test(DIANA_DEPLOYMENT.withdrawWithPqcTxHash) && (
              <button
                type="button"
                onClick={() => {
                  setQuery(DIANA_DEPLOYMENT.withdrawWithPqcTxHash);
                  void runVerify(DIANA_DEPLOYMENT.withdrawWithPqcTxHash);
                }}
                className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-cyan-200 hover:bg-cyan-500/20"
              >
                PQC Withdraw Tx
              </button>
            )}
            {!/^0x0+$/.test(DIANA_DEPLOYMENT.sampleInvoiceId) && (
              <button
                type="button"
                onClick={() => {
                  setQuery(DIANA_DEPLOYMENT.sampleInvoiceId);
                  void runVerify(DIANA_DEPLOYMENT.sampleInvoiceId);
                }}
                className="rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-indigo-200 hover:bg-indigo-500/20"
              >
                Sample Settled Invoice
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}
      </div>

      {report && (
        <div className="space-y-6">
          {/* Verdict Banner */}
          <div
            className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 ${
              report.consensusMatched
                ? "border-emerald-500/50 bg-emerald-500/10"
                : "border-rose-500/50 bg-rose-500/10"
            }`}
          >
            <div className="flex items-center gap-3">
              {report.consensusMatched ? (
                <ShieldCheck className="h-7 w-7 text-emerald-400" />
              ) : (
                <ShieldAlert className="h-7 w-7 text-rose-400" />
              )}
              <div>
                <div className="text-base font-bold text-white">
                  {report.consensusMatched
                    ? "Dual-RPC Consensus Verified Across Both Independent Diana Nodes"
                    : "Verification Discrepancy / Not Found"}
                </div>
                <div className="text-xs text-slate-300">
                  {report.mismatchReasons.length > 0
                    ? report.mismatchReasons.join(" · ")
                    : `Checked ${report.queryType} at ${report.checkedAtIso}`}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={downloadJsonProof}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-100 hover:border-cyan-500"
            >
              <Download className="h-3.5 w-3.5" />
              Download JSON Proof
            </button>
          </div>

          {/* Side-by-Side Nodes */}
          <div className="grid gap-4 md:grid-cols-2">
            {[report.primaryNode, report.secondaryNode].map((node, i) => (
              <div key={i} className="glass-panel rounded-2xl p-5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">{node.nodeLabel}</span>
                  {node.reachable ? (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Reachable
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-300">
                      <XCircle className="h-3.5 w-3.5" /> {node.error ?? "Offline"}
                    </span>
                  )}
                </div>
                <div className="font-mono text-slate-400">REST: {node.restUrl}</div>
                <div className="font-mono text-slate-400">EVM: {node.evmRpcUrl}</div>
                <div className="font-mono text-slate-200">
                  Height: #{node.height?.toLocaleString() ?? "?"} · EVM Block: #
                  {node.evmBlockNumber?.toLocaleString() ?? "?"}
                </div>
              </div>
            ))}
          </div>

          {/* Transaction Details */}
          {report.txPrimary && (
            <div className="glass-panel rounded-2xl p-6 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-white">
                  Transaction Cryptographic Inspection ({report.txPrimary.kind})
                </h2>
                <a
                  href={`${EXPLORER_BASE_URL}/tx/${report.txPrimary.hash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-cyan-300 underline"
                >
                  Open in explore.qore.network <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="text-slate-400">Execution Status</div>
                  <div className="mt-1 font-semibold text-emerald-300">
                    {report.txPrimary.success ? "SUCCESS (code 0)" : "FAILED"} · Block #
                    {report.txPrimary.height}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="text-slate-400">PQCHybridSignature Extension</div>
                  <div className="mt-1 font-mono text-slate-100">
                    {report.txPrimary.pqcHybridPresent
                      ? `Present (${report.txPrimary.pqcSignatureBytes} / ${MLDSA87_SIG_BYTES} B)`
                      : "Not Applicable (EVM Lane Tx)"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="text-slate-400">pqc_hybrid_verify Event</div>
                  <div className="mt-1 font-semibold text-emerald-300">
                    {report.txPrimary.pqcHybridVerifiedEvent
                      ? `verified (${report.txPrimary.pqcVerifiedAddress ?? ""})`
                      : report.txPrimary.kind === "evm-tx"
                        ? "Protected by EVM Window / Contract Precompile"
                        : "Not emitted"}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Invoice Details */}
          {report.invoicePrimary && (
            <div className="glass-panel rounded-2xl p-6 space-y-3 text-xs">
              <h2 className="text-base font-semibold text-white">
                On-Chain Invoice Consensus Snapshot
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <span className="text-slate-400">Status: </span>
                  <b className="text-emerald-300">
                    {INVOICE_STATUS_LABELS[report.invoicePrimary.status]}
                  </b>
                </div>
                <div>
                  <span className="text-slate-400">Amount: </span>
                  <b className="text-white">
                    {formatAssetAmount(report.invoicePrimary.token, report.invoicePrimary.amount)}
                  </b>
                </div>
                <div className="font-mono">
                  <span className="text-slate-400">Merchant: </span>
                  {report.invoicePrimary.merchant}
                </div>
                <div className="font-mono">
                  <span className="text-slate-400">QoreSeal Hash: </span>
                  {report.invoicePrimary.encryptedEnvelopeHash}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
