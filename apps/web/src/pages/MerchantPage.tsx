import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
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

  const [payoutInput, setPayoutInput] = useState<string>("");
  const [regBusy, setRegBusy] = useState(false);

  const [asset, setAsset] = useState<"QOR" | "fUSD">("QOR");
  const [amountInput, setAmountInput] = useState("0.25");
  const [expiryHours, setExpiryHours] = useState("24");
  const [enableQoreSeal, setEnableQoreSeal] = useState(true);
  const [recipientQor, setRecipientQor] = useState("");
  const [recipientKemStatus, setRecipientKemStatus] = useState<string>("");
  const [memoTitle, setMemoTitle] = useState("Security Audit Retainer — Milestone 1");
  const [memoRef, setMemoRef] = useState("ORD-2026-001");
  const [memoNote, setMemoNote] = useState("Deliver signed settlement report via encrypted channel.");
  const [creating, setCreating] = useState(false);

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
      // Ignore read errors before registration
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
          ? `ML-KEM-1024 active (${res.keyBytes}B · block #${res.registeredHeight})`
          : "No on-chain KEM key — will seal with ephemeral hybrid keypair"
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
      setError("Active ML-DSA-87 key required on qorechain-diana before registering.");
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
      setStatusMsg(`Merchant registered on-chain · ${hash}`);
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
      setError("Contract address is not configured.");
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
        toBytes(`qgate:${connection.evmAddress}:${Date.now()}:${Math.random()}`)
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
      setStatusMsg(`Payment link created · ${hash}`);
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
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-primary">Q-Gate Merchant Portal</h1>
          <p className="mt-1 text-sm text-secondary">
            Issue payment links in QOR or fUSD with client-side QoreSeal (ML-KEM-1024) invoice
            encryption.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadMerchantData()}
          className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <SessionSignerPanel />

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300 animate-pop-in">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 font-mono text-xs text-emerald-800 dark:text-emerald-200 animate-pop-in">
          {statusMsg}
        </div>
      )}

      {/* Merchant Registration Bar */}
      <section className="surface-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-primary">Merchant Settlement Registration</div>
            <p className="text-xs text-secondary">
              Verifies <code className="text-primary">pqcKeyStatus (0x...0a02)</code> on-chain and
              binds your default settlement address.
            </p>
          </div>
          {merchantInfo?.registered ? (
            <div className="flex items-center gap-2 font-mono text-xs text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Registered · Nonce #{merchantInfo.pqcNonce.toString()} · Payout{" "}
              {merchantInfo.payoutAddress.slice(0, 8)}…{merchantInfo.payoutAddress.slice(-4)}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={payoutInput}
                onChange={(e) => setPayoutInput(e.target.value)}
                placeholder="Payout 0x..."
                className="input-field w-72 rounded-md px-3 py-1.5 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => void handleRegisterMerchant()}
                disabled={regBusy || !connection}
                className="btn-primary rounded-full px-3.5 py-1.5 text-xs disabled:opacity-40"
              >
                {regBusy ? "Registering..." : "Register Merchant"}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Builder + Output Split */}
      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={(e) => void handleCreateInvoice(e)}
          className="surface-card space-y-5 rounded-xl p-6 lg:col-span-7"
        >
          <div className="border-b border-hairline pb-3">
            <h2 className="text-sm font-semibold text-primary">Create Payment Link</h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1.5 text-xs">
              <span className="text-secondary">Asset</span>
              <select
                value={asset}
                onChange={(e) => setAsset(e.target.value as "QOR" | "fUSD")}
                className="input-field w-full rounded-md px-2.5 py-2 text-xs"
              >
                <option value="QOR">Native QOR (18 dec)</option>
                <option value="fUSD">Testnet fUSD (6 dec)</option>
              </select>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="text-secondary">Amount ({asset})</span>
              <input
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="input-field w-full rounded-md px-2.5 py-2 font-mono text-xs tabular-nums"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="text-secondary">Expiry</span>
              <select
                value={expiryHours}
                onChange={(e) => setExpiryHours(e.target.value)}
                className="input-field w-full rounded-md px-2.5 py-2 text-xs"
              >
                <option value="1">1 Hour</option>
                <option value="24">24 Hours</option>
                <option value="168">7 Days</option>
              </select>
            </label>
          </div>

          <div className="surface-inset space-y-3 rounded-lg p-4">
            <label className="flex cursor-pointer items-center justify-between text-xs font-medium text-primary">
              <span>Encrypt private invoice metadata (QoreSeal · ML-KEM-1024)</span>
              <input
                type="checkbox"
                checked={enableQoreSeal}
                onChange={(e) => setEnableQoreSeal(e.target.checked)}
                className="h-4 w-4 accent-white"
              />
            </label>

            {enableQoreSeal && (
              <div className="space-y-3 pt-1 text-xs">
                <div className="flex flex-wrap gap-2">
                  <input
                    value={recipientQor}
                    onChange={(e) => setRecipientQor(e.target.value)}
                    placeholder="Buyer qor1... address"
                    className="input-field flex-1 rounded-md px-2.5 py-1.5 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCheckKem()}
                    className="btn-secondary rounded-full px-3 py-1.5 text-xs"
                  >
                    Lookup KEM Key
                  </button>
                </div>
                {recipientKemStatus && (
                  <p className="font-mono text-[11px] text-secondary">{recipientKemStatus}</p>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    value={memoTitle}
                    onChange={(e) => setMemoTitle(e.target.value)}
                    placeholder="Invoice title"
                    className="input-field rounded-md px-2.5 py-1.5 text-xs"
                  />
                  <input
                    value={memoRef}
                    onChange={(e) => setMemoRef(e.target.value)}
                    placeholder="Order / PO Reference"
                    className="input-field rounded-md px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <textarea
                  rows={2}
                  value={memoNote}
                  onChange={(e) => setMemoNote(e.target.value)}
                  placeholder="Private delivery instructions (never stored plaintext on-chain)"
                  className="input-field w-full rounded-md px-2.5 py-1.5 text-xs"
                />
                <p className="text-[11px] text-muted">
                  To publish a permanent on-chain ML-KEM-1024 key, run{" "}
                  <code className="text-secondary">node seal.mjs register &lt;name&gt;</code> via
                  CLI/SDK (QoreX blocks web-originated key-management txs).
                </p>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={creating || !connection || !merchantInfo?.registered}
            className="btn-primary w-full rounded-full px-4 py-2.5 text-sm disabled:opacity-40"
          >
            {creating
              ? "Sealing & Anchoring On-Chain..."
              : !merchantInfo?.registered
                ? "Register Merchant Above First"
                : "Create Payment Link"}
          </button>
        </form>

        {/* Shareable Link & QR Output */}
        <div className="surface-card space-y-4 rounded-xl p-6 lg:col-span-5">
          <div className="border-b border-hairline pb-3">
            <h2 className="text-sm font-semibold text-primary">Checkout Link &amp; Proof</h2>
          </div>

          {createdInvoiceId ? (
            <div className="space-y-4 text-xs">
              <div className="flex justify-center py-1">
                <QrCodeBox value={checkoutUrl} size={160} />
              </div>

              <div className="surface-inset space-y-1.5 rounded-lg p-3">
                <div className="text-[11px] text-muted">Checkout URL</div>
                <div className="flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-primary">{checkoutUrl}</code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(checkoutUrl).catch(() => undefined);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 1400);
                    }}
                    className="btn-secondary shrink-0 rounded p-1.5"
                  >
                    {copiedLink ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => navigate(`/pay/${createdInvoiceId}`)}
                  className="btn-primary flex-1 rounded-full px-3 py-2 text-xs"
                >
                  Open Checkout
                </button>
                <a
                  href={getQorexMobileDeepLink(checkoutUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary inline-flex items-center justify-center rounded-full px-3 py-2 text-xs"
                >
                  QoreX Mobile ↗
                </a>
              </div>

              {createdTxHash && (
                <a
                  href={`${EXPLORER_BASE_URL}/tx/${createdTxHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-secondary underline underline-offset-2 hover:text-primary"
                >
                  Anchor tx {createdTxHash.slice(0, 12)}… <ExternalLink className="h-3 w-3" />
                </a>
              )}

              {sealedPkg && (
                <div className="surface-inset space-y-1 rounded-lg p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-secondary">
                      QoreSeal ({sealedPkg.mode} · {sealedPkg.envelopeBytes}B)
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
                        a.download = `q-gate-seal-${createdInvoiceId.slice(0, 10)}.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="text-primary underline underline-offset-2 hover:text-primary"
                    >
                      Export JSON
                    </button>
                  </div>
                  <div className="truncate font-mono text-[11px] text-muted">
                    keccak256: {sealedPkg.envelopeHash}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-hairline px-6 text-center text-xs text-muted">
              Generated checkout link, QR code, QoreX Mobile deep-link, and QoreSeal envelope hash
              will appear here.
            </div>
          )}
        </div>
      </div>

      {/* Invoices Ledger Table */}
      <section className="surface-card rounded-2xl p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-primary">Invoice Ledger ({invoices.length})</h2>
        </div>

        {invoices.length === 0 ? (
          <p className="text-xs text-muted">
            No invoices found for the connected account yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-hairline text-[11px] uppercase tracking-wider text-muted">
                  <th className="py-2.5 pr-4 font-medium">Invoice ID</th>
                  <th className="py-2.5 pr-4 font-medium">Amount</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">QoreSeal Hash</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {invoices.map((inv) => {
                  const statusLabel = INVOICE_STATUS_LABELS[inv.status];
                  return (
                    <tr key={inv.id} className="hover:bg-[var(--bg-elevated)]">
                      <td className="py-3 pr-4 font-mono text-primary">
                        {inv.id.slice(0, 10)}…{inv.id.slice(-6)}
                      </td>
                      <td className="py-3 pr-4 font-mono font-medium tabular-nums text-primary">
                        {formatAssetAmount(inv.token, inv.amount)}
                      </td>
                      <td className="py-3 pr-4">
                        <span className="inline-flex items-center gap-1.5 text-secondary">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              inv.status === 2
                                ? "bg-emerald-500"
                                : inv.status === 1
                                  ? "bg-zinc-200"
                                  : "bg-zinc-600"
                            }`}
                          />
                          {statusLabel}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-muted">
                        {/^0x0+$/.test(inv.encryptedEnvelopeHash)
                          ? "—"
                          : `${inv.encryptedEnvelopeHash.slice(0, 12)}…`}
                      </td>
                      <td className="space-x-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => navigate(`/pay/${inv.id}`)}
                          className="text-primary underline decoration-zinc-700 underline-offset-2 hover:text-primary"
                        >
                          Checkout
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/verify/${inv.id}`)}
                          className="text-secondary underline decoration-zinc-700 underline-offset-2 hover:text-primary"
                        >
                          Verify
                        </button>
                        {inv.status === 1 && (
                          <button
                            type="button"
                            onClick={() => void handleCancelInvoice(inv.id)}
                            className="text-red-600 dark:text-red-400 hover:underline"
                          >
                            Cancel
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
