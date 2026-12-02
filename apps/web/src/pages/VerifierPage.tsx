import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Search,
  Server,
  ShieldCheck,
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
  const [query, setQuery] = useState<string>(initialQuery);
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
      setBusy(true);
      setError(null);
      try {
        if (/^0x[0-9a-fA-F]{64}$/.test(clean)) {
          const invReport = await verifyByInvoiceIdDualRpc(clean as Hex, contractAddress);
          if (invReport.invoicePrimary && invReport.invoicePrimary.status !== 0) {
            setReport(invReport);
            return;
          }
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
    const blob = new Blob(
      [
        JSON.stringify(
          report,
          (_k, v) => (typeof v === "bigint" ? v.toString() : v),
          2
        ),
      ],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `q-gate-dual-rpc-proof-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[#EF4423]">
          Wallet-Free Audit
        </div>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-primary">
          Q-Gate Public Dual-RPC Proof Verifier
        </h1>
        <p className="mt-1.5 text-sm text-secondary">
          Cross-check any transaction hash or invoice ID across both independent{" "}
          <code className="font-mono text-xs text-primary">qorechain-diana</code> nodes in parallel
          — no wallet needed.
        </p>
      </div>

      {/* Consumer Search & Quick Presets */}
      <section className="surface-card space-y-4 rounded-3xl p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runVerify(query);
          }}
          className="flex flex-wrap gap-2.5"
        >
          <div className="surface-inset flex min-w-[260px] flex-1 items-center gap-2.5 rounded-full px-4 py-2.5 focus-within:border-[#EF4423] focus-within:ring-2 focus-within:ring-[var(--ring-focus)]">
            <Search className="h-4 w-4 shrink-0 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Paste invoice ID (0x...) or native/EVM transaction hash"
              className="w-full bg-transparent font-mono text-xs text-primary outline-none placeholder:font-sans placeholder:text-muted"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="btn-accent inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-sm disabled:opacity-50"
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verifying…
              </>
            ) : (
              "Verify Dual-RPC"
            )}
          </button>
        </form>

        {(DIANA_DEPLOYMENT.nativeHybridProofTxHash ||
          !/^0x0+$/.test(DIANA_DEPLOYMENT.withdrawWithPqcTxHash)) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted">Try a live proof:</span>
            {DIANA_DEPLOYMENT.nativeHybridProofTxHash && (
              <button
                type="button"
                onClick={() => {
                  setQuery(DIANA_DEPLOYMENT.nativeHybridProofTxHash);
                  void runVerify(DIANA_DEPLOYMENT.nativeHybridProofTxHash);
                }}
                className="btn-secondary rounded-full px-3 py-1 text-xs"
              >
                Native Hybrid Proof
              </button>
            )}
            {!/^0x0+$/.test(DIANA_DEPLOYMENT.withdrawWithPqcTxHash) && (
              <button
                type="button"
                onClick={() => {
                  setQuery(DIANA_DEPLOYMENT.withdrawWithPqcTxHash);
                  void runVerify(DIANA_DEPLOYMENT.withdrawWithPqcTxHash);
                }}
                className="btn-secondary rounded-full px-3 py-1 text-xs"
              >
                ML-DSA-87 Withdrawal
              </button>
            )}
            {!/^0x0+$/.test(DIANA_DEPLOYMENT.sampleInvoiceId) && (
              <button
                type="button"
                onClick={() => {
                  setQuery(DIANA_DEPLOYMENT.sampleInvoiceId);
                  void runVerify(DIANA_DEPLOYMENT.sampleInvoiceId);
                }}
                className="btn-secondary rounded-full px-3 py-1 text-xs"
              >
                Settled Invoice
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="animate-pop-in rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
      </section>

      {report && (
        <div className="animate-pop-in space-y-6">
          {/* Verdict Banner */}
          <div
            className={`surface-card flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6 ${
              report.consensusMatched
                ? "border-emerald-500/35"
                : "border-red-500/35"
            }`}
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                  report.consensusMatched
                    ? "bg-emerald-500/12 text-emerald-500"
                    : "bg-red-500/12 text-red-500"
                }`}
              >
                {report.consensusMatched ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  <AlertTriangle className="h-5 w-5" />
                )}
              </div>
              <div>
                <div className="text-base font-bold text-primary">
                  {report.consensusMatched
                    ? "Consensus Verified Across Both Diana Nodes"
                    : "Verification Discrepancy / Not Found"}
                </div>
                <div className="mt-0.5 text-xs text-secondary">
                  {report.mismatchReasons.length > 0
                    ? report.mismatchReasons.join(" · ")
                    : `${report.queryType} · checked ${new Date(report.checkedAtIso).toLocaleTimeString()}`}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={downloadJsonProof}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON Proof
            </button>
          </div>

          {/* Side-by-Side Independent Nodes */}
          <div className="grid gap-4 md:grid-cols-2">
            {[report.primaryNode, report.secondaryNode].map((node, i) => (
              <div key={i} className="surface-card space-y-3 rounded-2xl p-5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-primary">
                    <Server className="h-4 w-4 text-secondary" />
                    {node.nodeLabel}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      node.reachable
                        ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                        : "bg-red-500/12 text-red-600 dark:text-red-400"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        node.reachable ? "bg-emerald-500" : "bg-red-500"
                      }`}
                    />
                    {node.reachable ? "Online" : node.error ?? "Offline"}
                  </span>
                </div>
                <div className="space-y-1 font-mono text-[11px] text-muted">
                  <div>REST · {node.restUrl}</div>
                  <div>EVM · {node.evmRpcUrl}</div>
                </div>
                <div className="border-t border-hairline pt-2.5 font-mono text-xs font-semibold tabular-nums text-primary">
                  Cosmos #{node.height?.toLocaleString() ?? "—"} · EVM #
                  {node.evmBlockNumber?.toLocaleString() ?? "—"}
                </div>
              </div>
            ))}
          </div>

          {/* Transaction Inspection */}
          {report.txPrimary && (
            <div className="surface-card space-y-4 rounded-3xl p-6 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-500" />
                  <h2 className="text-sm font-bold text-primary">
                    Transaction Inspection ({report.txPrimary.kind})
                  </h2>
                </div>
                <a
                  href={`${EXPLORER_BASE_URL}/tx/${report.txPrimary.hash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-secondary underline decoration-[var(--border-strong)] underline-offset-4 hover:text-primary"
                >
                  Open in Explorer <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <dl className="grid gap-4 sm:grid-cols-3">
                <div className="surface-inset rounded-2xl p-3.5">
                  <dt className="text-muted">Execution Status</dt>
                  <dd className="mt-1 font-semibold text-primary">
                    {report.txPrimary.success ? "Success" : "Failed"} · Block #
                    {report.txPrimary.height}
                  </dd>
                </div>
                <div className="surface-inset rounded-2xl p-3.5">
                  <dt className="text-muted">PQCHybridSignature</dt>
                  <dd className="mt-1 font-mono font-medium text-primary">
                    {report.txPrimary.pqcHybridPresent
                      ? `${report.txPrimary.pqcSignatureBytes} / ${MLDSA87_SIG_BYTES} B`
                      : "EVM Lane Tx"}
                  </dd>
                </div>
                <div className="surface-inset rounded-2xl p-3.5">
                  <dt className="text-muted">PQC Verification</dt>
                  <dd className="mt-1 font-medium text-emerald-600 dark:text-emerald-400">
                    {report.txPrimary.pqcHybridVerifiedEvent
                      ? "Verified on-chain"
                      : report.txPrimary.kind === "evm-tx"
                        ? "Protected by Precompile"
                        : "Not emitted"}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {/* Invoice Consensus Snapshot */}
          {report.invoicePrimary && (
            <div className="surface-card space-y-4 rounded-3xl p-6 text-xs">
              <h2 className="border-b border-hairline pb-3 text-sm font-bold text-primary">
                On-Chain Invoice Snapshot
              </h2>
              <dl className="grid gap-4 sm:grid-cols-2">
                <div className="surface-inset rounded-2xl p-3.5">
                  <dt className="text-muted">Status</dt>
                  <dd className="mt-1 font-semibold text-emerald-600 dark:text-emerald-400">
                    {INVOICE_STATUS_LABELS[report.invoicePrimary.status]}
                  </dd>
                </div>
                <div className="surface-inset rounded-2xl p-3.5">
                  <dt className="text-muted">Amount</dt>
                  <dd className="mt-1 font-bold tabular-nums text-primary">
                    {formatAssetAmount(report.invoicePrimary.token, report.invoicePrimary.amount)}
                  </dd>
                </div>
                <div className="surface-inset rounded-2xl p-3.5">
                  <dt className="text-muted">Merchant</dt>
                  <dd className="mt-1 break-all font-mono text-primary">
                    {report.invoicePrimary.merchant}
                  </dd>
                </div>
                <div className="surface-inset rounded-2xl p-3.5">
                  <dt className="text-muted">QoreSeal Hash</dt>
                  <dd className="mt-1 break-all font-mono text-secondary">
                    {report.invoicePrimary.encryptedEnvelopeHash}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
