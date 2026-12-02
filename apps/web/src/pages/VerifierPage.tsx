import { useCallback, useEffect, useState } from "react";
import { Download, ExternalLink } from "lucide-react";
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
    <div className="space-y-8">
      <div className="border-b border-hairline pb-5">
        <h1 className="text-2xl font-semibold text-primary">Q-Gate Public Dual-RPC Proof Verifier</h1>
        <p className="mt-1 text-sm text-secondary">
          Zero wallet required. Queries <code className="text-primary">api-testnet.qore.host</code>{" "}
          and <code className="text-primary">api-testnet-2.qore.host</code> concurrently to verify
          block height, <code className="text-primary">PQCHybridSignature</code>,{" "}
          <code className="text-primary">pqc_hybrid_verify</code>, and invoice finality.
        </p>
      </div>

      {/* Search Bar & Live Proof Presets */}
      <section className="surface-card space-y-4 rounded-xl p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runVerify(query);
          }}
          className="flex flex-wrap gap-2.5"
        >
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Paste invoiceId (0x...) or native/EVM txHash (64 hex chars)"
            className="input-field min-w-[260px] flex-1 rounded-md px-3.5 py-2.5 font-mono text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="btn-primary rounded-full px-5 py-2.5 text-sm disabled:opacity-50"
          >
            {busy ? "Verifying..." : "Verify Dual-RPC"}
          </button>
        </form>

        {(DIANA_DEPLOYMENT.nativeHybridProofTxHash ||
          !/^0x0+$/.test(DIANA_DEPLOYMENT.withdrawWithPqcTxHash)) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted">Live testnet proofs:</span>
            {DIANA_DEPLOYMENT.nativeHybridProofTxHash && (
              <button
                type="button"
                onClick={() => {
                  setQuery(DIANA_DEPLOYMENT.nativeHybridProofTxHash);
                  void runVerify(DIANA_DEPLOYMENT.nativeHybridProofTxHash);
                }}
                className="btn-secondary rounded-full px-2.5 py-1 text-xs"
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
                className="btn-secondary rounded-full px-2.5 py-1 text-xs"
              >
                ML-DSA-87 Withdraw Tx
              </button>
            )}
            {!/^0x0+$/.test(DIANA_DEPLOYMENT.sampleInvoiceId) && (
              <button
                type="button"
                onClick={() => {
                  setQuery(DIANA_DEPLOYMENT.sampleInvoiceId);
                  void runVerify(DIANA_DEPLOYMENT.sampleInvoiceId);
                }}
                className="btn-secondary rounded-full px-2.5 py-1 text-xs"
              >
                Settled Invoice
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 animate-pop-in">
            {error}
          </div>
        )}
      </section>

      {report && (
        <div className="space-y-6">
          {/* Verdict Row */}
          <div className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-xl p-5">
            <div className="flex items-start gap-3">
              <span
                className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                  report.consensusMatched ? "bg-emerald-500" : "bg-red-500"
                }`}
              />
              <div>
                <div className="text-sm font-semibold text-primary">
                  {report.consensusMatched
                    ? "Dual-RPC Consensus Verified Across Both Independent Diana Nodes"
                    : "Verification Discrepancy / Not Found"}
                </div>
                <div className="mt-0.5 font-mono text-xs text-secondary">
                  {report.mismatchReasons.length > 0
                    ? report.mismatchReasons.join(" · ")
                    : `${report.queryType} · checked ${report.checkedAtIso}`}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={downloadJsonProof}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON Proof
            </button>
          </div>

          {/* Side-by-Side Node Telemetry */}
          <div className="surface-card grid divide-y divide-[var(--border-hairline)] rounded-xl md:grid-cols-2 md:divide-x md:divide-y-0">
            {[report.primaryNode, report.secondaryNode].map((node, i) => (
              <div key={i} className="space-y-2 p-5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-primary">{node.nodeLabel}</span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-secondary">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        node.reachable ? "bg-emerald-500" : "bg-red-500"
                      }`}
                    />
                    {node.reachable ? "Online" : node.error ?? "Offline"}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-muted">REST · {node.restUrl}</div>
                <div className="font-mono text-[11px] text-muted">EVM · {node.evmRpcUrl}</div>
                <div className="pt-1 font-mono tabular-nums text-primary">
                  Cosmos #{node.height?.toLocaleString() ?? "—"} · EVM #
                  {node.evmBlockNumber?.toLocaleString() ?? "—"}
                </div>
              </div>
            ))}
          </div>

          {/* Transaction Inspection */}
          {report.txPrimary && (
            <div className="surface-card space-y-4 rounded-xl p-6 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
                <h2 className="text-sm font-semibold text-primary">
                  Transaction Inspection ({report.txPrimary.kind})
                </h2>
                <a
                  href={`${EXPLORER_BASE_URL}/tx/${report.txPrimary.hash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-xs text-secondary underline hover:text-primary"
                >
                  explore.qore.network <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <dl className="grid gap-4 sm:grid-cols-3">
                <div>
                  <dt className="text-muted">Execution Status</dt>
                  <dd className="mt-1 font-mono text-primary">
                    {report.txPrimary.success ? "SUCCESS (code 0)" : "FAILED"} · #
                    {report.txPrimary.height}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">PQCHybridSignature Extension</dt>
                  <dd className="mt-1 font-mono text-primary">
                    {report.txPrimary.pqcHybridPresent
                      ? `Present (${report.txPrimary.pqcSignatureBytes} / ${MLDSA87_SIG_BYTES} B)`
                      : "N/A (EVM Lane Tx)"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">pqc_hybrid_verify Event</dt>
                  <dd className="mt-1 font-mono text-emerald-600 dark:text-emerald-400">
                    {report.txPrimary.pqcHybridVerifiedEvent
                      ? `verified (${report.txPrimary.pqcVerifiedAddress ?? ""})`
                      : report.txPrimary.kind === "evm-tx"
                        ? "Protected by EVM Window / Precompile"
                        : "Not emitted"}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {/* Invoice Consensus Snapshot */}
          {report.invoicePrimary && (
            <div className="surface-card space-y-4 rounded-xl p-6 text-xs">
              <h2 className="border-b border-hairline pb-3 text-sm font-semibold text-primary">
                On-Chain Invoice Consensus Snapshot
              </h2>
              <dl className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-muted">Status</dt>
                  <dd className="mt-1 font-medium text-emerald-600 dark:text-emerald-400">
                    {INVOICE_STATUS_LABELS[report.invoicePrimary.status]}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Amount</dt>
                  <dd className="mt-1 font-mono font-medium tabular-nums text-primary">
                    {formatAssetAmount(report.invoicePrimary.token, report.invoicePrimary.amount)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Merchant</dt>
                  <dd className="mt-1 break-all font-mono text-primary">
                    {report.invoicePrimary.merchant}
                  </dd>
                </div>
                <div>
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
