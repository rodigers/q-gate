import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  FilePlus2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Terminal,
  XCircle,
} from "lucide-react";
import { keccak256, parseEther, parseUnits, toBytes, type Address, type Hex } from "viem";
import { QrCodeBox } from "../components/QrCodeBox";
import { SessionSignerPanel } from "../components/SessionSignerPanel";
import { useQorePay } from "../context/QorePayContext";
import {
  EXPLORER_BASE_URL,
  FUSD_ADDRESS,
  FUSD_DECIMALS,
  INVOICE_STATUS_LABELS,
  NATIVE_QOR_TOKEN,
  QOREPAY_GUARD_ABI,
  formatAssetAmount,
  readInvoice,
  readMerchant,
  type OnChainInvoice,
  type OnChainMerchant,
} from "../lib/contract";
import { executeContractWrite } from "../lib/evmTx";
import { getQorexMobileDeepLink } from "../lib/qorex";
import {
  checkRecipientKemRegistration,
  sealInvoiceMemo,
  type PrivateInvoiceMemo,
  type SealedInvoicePackage,
} from "../lib/qoreseal";

export function MerchantPage({ navigate }: { navigate: (path: string) => void }) {
  const {
    publicClient,
    contractAddress,
    connection,
    sessionPrivateKey,
    sessionMnemonic,
    saveEnvelopeBundle,
  } = useQorePay();

  const [merchantInfo, setMerchantInfo] = useState<OnChainMerchant | null>(null);
  const [invoices, setInvoices] = useState<OnChainInvoice[]>([]);
  const [loading, setLoading] = useState(false);

  // Registration
  const [payoutInput, setPayoutInput] = useState<string>("");
  const [regBusy, setRegBusy] = useState(false);

  // Create invoice form
  const [asset, setAsset] = useState<"QOR" | "fUSD">("QOR");
  const [amountInput, setAmountInput] = useState("0.25");
  const [expiryHours, setExpiryHours] = useState("24");
  const [enableQoreSeal, setEnableQoreSeal] = useState(true);
  const [recipientQor, setRecipientQor] = useState("");
  const [recipientKemStatus, setRecipientKemStatus] = useState<string>("");
  const [memoTitle, setMemoTitle] = useState("Quantum Audit Retainer — Milestone 1");
  const [memoRef, setMemoRef] = useState("ORD-2026-QDAY-01");
  const [memoNote, setMemoNote] = useState("Deliver ML-DSA-87 settlement report via encrypted channel.");
  const [creating, setCreating] = useState(false);

  // Output card
  const [createdInvoiceId, setCreatedInvoiceId] = useState<Hex | null>(null);
  const [createdTxHash, setCreatedTxHash] = useState<Hex | null>(null);
  const [sealedPkg, setSealedPkg] = useState<SealedInvoicePackage | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const activeAddress = connection?.evmAddress;
  const activeQorAddress = connection?.qorAddress ?? "";
  const contractDeployed = !/^0x0+$/.test(contractAddress);

  useEffect(() => {
    if (activeAddress && !payoutInput) setPayoutInput(activeAddress);
    if (activeQorAddress && !recipientQor) setRecipientQor(activeQorAddress);
  }, [activeAddress, activeQorAddress, payoutInput, recipientQor]);

  const loadMerchantData = useCallback(async () => {
    if (!activeAddress || !contractDeployed) return;
    setLoading(true);
    try {
      const m = await readMerchant(publicClient, contractAddress, activeAddress);
      setMerchantInfo(m);
      const ids = (await publicClient.readContract({
        address: contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "getMerchantInvoices",
        args: [activeAddress],
      })) as Hex[];
      const loaded = await Promise.all(
        [...ids]
          .reverse()
          .slice(0, 20)
          .map((id) => readInvoice(publicClient, contractAddress, id))
      );
      setInvoices(loaded);
    } catch {
      // Contract may not be deployed yet on custom RPC
    } finally {
      setLoading(false);
    }
  }, [activeAddress, contractAddress, contractDeployed, publicClient]);

  useEffect(() => {
    void loadMerchantData();
  }, [loadMerchantData]);

  async function handleCheckKem() {
    setRecipientKemStatus("Querying /qorechain/pqc/v1/kem/...");
    try {
      const res = await checkRecipientKemRegistration(recipientQor.trim());
      setRecipientKemStatus(
        res.registered
          ? `ML-KEM-1024 Registered (${res.keyBytes} bytes at block #${res.registeredHeight})`
          : "No on-chain ML-KEM-1024 key registered — will seal with ephemeral hybrid keypair for demo"
      );
    } catch (err) {
      setRecipientKemStatus(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRegisterMerchant() {
    setError(null);
    setStatusMsg(null);
    if (!connection) {
      setError("Connect QoreX first.");
      return;
    }
    if (!connection.hasPqcKey) {
      setError("Your account must have an active ML-DSA-87 key registered on qorechain-diana.");
      return;
    }
    setRegBusy(true);
    try {
      const { hash } = await executeContractWrite({
        publicClient,
        contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "registerMerchant",
        args: [payoutInput.trim() as Address],
        signer: {
          evmProvider: connection.evmProvider,
          accountAddress: connection.evmAddress,
          localPrivateKey: sessionPrivateKey || undefined,
          localMnemonic: sessionMnemonic || undefined,
        },
      });
      setStatusMsg(`Merchant registered on-chain! Tx: ${hash}`);
      await loadMerchantData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRegBusy(false);
    }
  }

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    if (!connection) {
      setError("Connect QoreX wallet first.");
      return;
    }
    if (!contractDeployed) {
      setError("QorePayGuard contract address is not configured.");
      return;
    }

    setCreating(true);
    try {
      const token = asset === "QOR" ? NATIVE_QOR_TOKEN : FUSD_ADDRESS;
      const amount =
        asset === "QOR"
          ? parseEther(amountInput.trim())
          : parseUnits(amountInput.trim(), FUSD_DECIMALS);
      const expiresAt = BigInt(Math.floor(Date.now() / 1000) + Number(expiryHours) * 3600);
      const invoiceId = keccak256(
        toBytes(`qorepay:${connection.evmAddress}:${Date.now()}:${Math.random()}`)
      );

      let envelopeHash: Hex = "0x0000000000000000000000000000000000000000000000000000000000000000";
      let envelopeRef = "";
      let pkg: SealedInvoicePackage | null = null;

      if (enableQoreSeal) {
        const memo: PrivateInvoiceMemo = {
          title: memoTitle.trim() || "Q-Gate Private Invoice",
          orderRef: memoRef.trim() || "REF-001",
          buyerNote: memoNote.trim(),
          lineItems: [
            {
              description: memoTitle.trim() || "Service",
              qty: 1,
              unitPrice: `${amountInput} ${asset}`,
            },
          ],
          createdIso: new Date().toISOString(),
        };
        pkg = await sealInvoiceMemo({
          memo,
          recipientAddress: (recipientQor || connection.qorAddress).trim(),
          allowEphemeralFallback: true,
        });
        envelopeHash = pkg.envelopeHash;
        envelopeRef = `qoreseal:${pkg.mode}:${pkg.envelopeBytes}B`;
      }

      const { hash } = await executeContractWrite({
        publicClient,
        contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "createInvoice",
        args: [invoiceId, token, amount, expiresAt, envelopeHash, envelopeRef],
        signer: {
          evmProvider: connection.evmProvider,
          accountAddress: connection.evmAddress,
          localPrivateKey: sessionPrivateKey || undefined,
          localMnemonic: sessionMnemonic || undefined,
        },
      });

      if (pkg) {
        saveEnvelopeBundle({
          invoiceId,
          envelopeText: pkg.envelopeText,
          envelopeHash: pkg.envelopeHash,
          ephemeralSeedHex: pkg.ephemeralSeedHex,
        });
      }

      setCreatedInvoiceId(invoiceId);
      setCreatedTxHash(hash);
      setSealedPkg(pkg);
      setStatusMsg(`Payment link created and anchored on-chain (${hash})`);
      await loadMerchantData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleCancelInvoice(invoiceId: Hex) {
    if (!connection) return;
    setError(null);
    try {
      await executeContractWrite({
        publicClient,
        contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "cancelInvoice",
        args: [invoiceId],
        signer: {
          evmProvider: connection.evmProvider,
          accountAddress: connection.evmAddress,
          localPrivateKey: sessionPrivateKey || undefined,
          localMnemonic: sessionMnemonic || undefined,
        },
      });
      await loadMerchantData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const checkoutUrl =
    createdInvoiceId && typeof window !== "undefined"
      ? `${window.location.origin}/pay/${createdInvoiceId}`
      : "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Q-Gate Merchant Portal</h1>
          <p className="text-sm text-slate-400">
            Create quantum-guarded payment links with client-side QoreSeal (ML-KEM-1024) invoice
            encryption.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadMerchantData()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh State
        </button>
      </div>

      <SessionSignerPanel />

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}

      {/* Merchant Registration Card */}
      <section className="glass-panel rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Step 1 · Merchant Quantum Guard Registration
            </h2>
            <p className="text-xs text-slate-400">
              Checks <code className="text-emerald-300">pqcKeyStatus (0x...0a02)</code> on-chain
              and locks your default settlement address against classical key hijack.
            </p>
          </div>
          {merchantInfo?.registered ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
              <Check className="h-3.5 w-3.5" />
              Registered · Nonce #{merchantInfo.pqcNonce.toString()} · Payout:{" "}
              {merchantInfo.payoutAddress.slice(0, 8)}...{merchantInfo.payoutAddress.slice(-4)}
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={payoutInput}
                onChange={(e) => setPayoutInput(e.target.value)}
                placeholder="Payout 0x..."
                className="w-72 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleRegisterMerchant()}
                disabled={regBusy || !connection}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {regBusy ? "Registering..." : "Register Merchant"}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Create Payment Link + Shareable Output */}
      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={(e) => void handleCreateInvoice(e)}
          className="glass-panel rounded-2xl p-6 space-y-4 lg:col-span-7"
        >
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <FilePlus2 className="h-4 w-4 text-cyan-400" />
            Step 2 · Create Payment Link &amp; QoreSeal Invoice
          </h2>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Asset</span>
              <select
                value={asset}
                onChange={(e) => setAsset(e.target.value as "QOR" | "fUSD")}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                <option value="QOR">Native QOR (18 dec)</option>
                <option value="fUSD">Testnet fUSD (6 dec)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Amount ({asset})</span>
              <input
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Expiry</span>
              <select
                value={expiryHours}
                onChange={(e) => setExpiryHours(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                <option value="1">1 Hour</option>
                <option value="24">24 Hours</option>
                <option value="168">7 Days</option>
              </select>
            </label>
          </div>

          <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4 space-y-3">
            <label className="flex items-center justify-between text-xs font-semibold text-cyan-200">
              <span className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5" />
                Attach ML-KEM-1024 Encrypted Invoice Memo (QoreSeal)
              </span>
              <input
                type="checkbox"
                checked={enableQoreSeal}
                onChange={(e) => setEnableQoreSeal(e.target.checked)}
                className="h-4 w-4 accent-cyan-400"
              />
            </label>

            {enableQoreSeal && (
              <div className="space-y-3 pt-1 text-xs">
                <div className="flex flex-wrap gap-2">
                  <input
                    value={recipientQor}
                    onChange={(e) => setRecipientQor(e.target.value)}
                    placeholder="Buyer qor1... address"
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCheckKem()}
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-cyan-300 hover:border-cyan-500"
                  >
                    Lookup KEM Key
                  </button>
                </div>
                {recipientKemStatus && (
                  <p className="text-[11px] text-cyan-200">{recipientKemStatus}</p>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    value={memoTitle}
                    onChange={(e) => setMemoTitle(e.target.value)}
                    placeholder="Invoice title"
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  />
                  <input
                    value={memoRef}
                    onChange={(e) => setMemoRef(e.target.value)}
                    placeholder="Order / PO Reference"
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
                  />
                </div>
                <textarea
                  rows={2}
                  value={memoNote}
                  onChange={(e) => setMemoNote(e.target.value)}
                  placeholder="Private buyer delivery instructions (encrypted client-side, never plain on-chain)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
                <div className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-[11px] text-slate-400">
                  <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                  <span>
                    QoreX refuses key-management txs from web pages by design. To publish a
                    permanent ML-KEM-1024 key on-chain, run{" "}
                    <code className="text-slate-200">node seal.mjs register &lt;name&gt;</code>{" "}
                    via CLI/SDK.
                  </span>
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={creating || !connection || !merchantInfo?.registered}
            className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/15 transition hover:brightness-110 disabled:opacity-50"
          >
            {creating
              ? "Sealing & Anchoring Invoice On-Chain..."
              : !merchantInfo?.registered
                ? "Register Merchant Above First"
                : "Seal & Create On-Chain Payment Link"}
          </button>
        </form>

        {/* Output Card */}
        <div className="glass-panel rounded-2xl p-6 space-y-4 lg:col-span-5">
          <h2 className="text-base font-semibold text-white">Shareable Checkout &amp; Proof</h2>
          {createdInvoiceId ? (
            <div className="space-y-4 text-xs">
              <div className="flex justify-center">
                <QrCodeBox value={checkoutUrl} size={172} />
              </div>

              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-slate-400">Checkout URL</div>
                <div className="flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-cyan-300">{checkoutUrl}</code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(checkoutUrl).catch(() => undefined);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 1500);
                    }}
                    className="shrink-0 rounded-lg border border-slate-700 p-1.5 text-slate-200 hover:border-cyan-500"
                  >
                    {copiedLink ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => navigate(`/pay/${createdInvoiceId}`)}
                  className="flex-1 rounded-xl bg-cyan-500/20 px-3 py-2 font-semibold text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-500/30"
                >
                  Open Checkout Page
                </button>
                <a
                  href={getQorexMobileDeepLink(checkoutUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-semibold text-slate-200 hover:border-cyan-500"
                >
                  <Smartphone className="h-3.5 w-3.5 text-cyan-400" />
                  QoreX Mobile
                </a>
              </div>

              {createdTxHash && (
                <a
                  href={`${EXPLORER_BASE_URL}/tx/${createdTxHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-300 underline"
                >
                  View Anchor Tx on Explorer <ExternalLink className="h-3 w-3" />
                </a>
              )}

              {sealedPkg && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">
                      QoreSeal ({sealedPkg.mode} · {sealedPkg.envelopeBytes} B)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([JSON.stringify(sealedPkg, null, 2)], {
                          type: "application/json",
                        });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `qoreseal-${createdInvoiceId.slice(0, 10)}.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="text-cyan-300 underline"
                    >
                      Download Envelope JSON
                    </button>
                  </div>
                  <div className="truncate font-mono text-[11px] text-emerald-300">
                    keccak256: {sealedPkg.envelopeHash}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 text-center text-xs text-slate-500 px-4">
              Create an invoice to generate a shareable payment link, QR code, QoreX Mobile
              deep-link, and encrypted QoreSeal envelope.
            </div>
          )}
        </div>
      </div>

      {/* Invoices Table */}
      <section className="glass-panel rounded-2xl p-6">
        <h2 className="mb-4 text-base font-semibold text-white">
          Merchant Invoices ({invoices.length})
        </h2>
        {invoices.length === 0 ? (
          <p className="text-xs text-slate-400">
            No invoices loaded yet. Connect QoreX and create your first invoice above.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-4">Invoice ID</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">QoreSeal Hash</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {invoices.map((inv) => {
                  const statusLabel = INVOICE_STATUS_LABELS[inv.status];
                  return (
                    <tr key={inv.id} className="hover:bg-slate-900/50">
                      <td className="py-3 pr-4 font-mono text-slate-200">
                        {inv.id.slice(0, 10)}...{inv.id.slice(-6)}
                      </td>
                      <td className="py-3 pr-4 font-semibold text-white">
                        {formatAssetAmount(inv.token, inv.amount)}
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            inv.status === 2
                              ? "bg-emerald-500/15 text-emerald-300"
                              : inv.status === 1
                                ? "bg-cyan-500/15 text-cyan-300"
                                : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-slate-400">
                        {/^0x0+$/.test(inv.encryptedEnvelopeHash)
                          ? "none"
                          : `${inv.encryptedEnvelopeHash.slice(0, 12)}...`}
                      </td>
                      <td className="py-3 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => navigate(`/pay/${inv.id}`)}
                          className="text-cyan-300 underline hover:text-cyan-200"
                        >
                          Checkout
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/verify/${inv.id}`)}
                          className="text-emerald-300 underline hover:text-emerald-200"
                        >
                          Verify
                        </button>
                        {inv.status === 1 && (
                          <button
                            type="button"
                            onClick={() => void handleCancelInvoice(inv.id)}
                            className="inline-flex items-center gap-0.5 text-rose-300 underline hover:text-rose-200"
                          >
                            <XCircle className="h-3 w-3" /> Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
