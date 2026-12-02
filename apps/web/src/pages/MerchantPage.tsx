import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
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

const QUICK_AMOUNTS = ["0.05", "0.25", "1", "5"] as const;
const EXPIRY_OPTIONS = [
  { value: "1", label: "1 Hour" },
  { value: "24", label: "24 Hours" },
  { value: "168", label: "7 Days" },
] as const;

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
  const [checkingKem, setCheckingKem] = useState(false);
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
    setCheckingKem(true);
    setRecipientKemStatus("Looking up on-chain ML-KEM-1024 key…");
    try {
      const res = await checkRecipientKemRegistration(recipientQor.trim());
      setRecipientKemStatus(
        res.registered
          ? `ML-KEM-1024 active (${res.keyBytes} B · block #${res.registeredHeight})`
          : "No on-chain KEM key — will seal with ephemeral hybrid keypair"
      );
    } catch (err) {
      setRecipientKemStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingKem(false);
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
      setStatusMsg(`Payment link created and anchored on-chain.`);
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

  const expiryLabel =
    EXPIRY_OPTIONS.find((o) => o.value === expiryHours)?.label ?? `${expiryHours}h`;

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[#EF4423]">
            Merchant Studio
          </div>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-primary">
            Create a Payment Link
          </h1>
          <p className="mt-1.5 text-sm text-secondary">
            Collect QOR or fUSD with encrypted QoreSeal invoices and quantum-locked settlement.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadMerchantData()}
          className="btn-secondary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Sync On-Chain
        </button>
      </div>

      {/* Merchant Status Banner */}
      <section className="surface-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                merchantInfo?.registered
                  ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                  : "bg-[var(--bg-elevated)] text-secondary"
              }`}
            >
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-primary">
                {merchantInfo?.registered ? "Merchant Vault Active" : "Activate Merchant Vault"}
                {merchantInfo?.registered && (
                  <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                    ML-DSA-87 Bound
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-secondary">
                {merchantInfo?.registered
                  ? `Nonce #${merchantInfo.pqcNonce.toString()} · Default settlement to ${merchantInfo.payoutAddress.slice(0, 8)}…${merchantInfo.payoutAddress.slice(-6)}`
                  : "Bind your ML-DSA-87 key and default settlement address on QorePayGuard.sol."}
              </p>
            </div>
          </div>

          {!merchantInfo?.registered && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={payoutInput}
                onChange={(e) => setPayoutInput(e.target.value)}
                placeholder="Payout address 0x..."
                className="input-field w-64 rounded-xl px-3.5 py-2 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => void handleRegisterMerchant()}
                disabled={regBusy || !connection}
                className="btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs disabled:opacity-40"
              >
                {regBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {regBusy ? "Registering…" : "Register Merchant"}
              </button>
            </div>
          )}
        </div>
      </section>

      <SessionSignerPanel />

      {error && (
        <div className="animate-pop-in rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="animate-pop-in flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Main Split: Consumer Payment Composer + Live Checkout Preview */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <form
          onSubmit={(e) => void handleCreateInvoice(e)}
          className="surface-card space-y-6 rounded-3xl p-6 sm:p-7 lg:col-span-7"
        >
          {/* Step 1: Asset Selector Cards */}
          <div className="space-y-2.5">
            <span className="text-xs font-semibold text-secondary">Settlement Asset</span>
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  { id: "QOR", title: "Native QOR", sub: "QoreChain native · 18 dec" },
                  { id: "fUSD", title: "Fest USD (fUSD)", sub: "Testnet stablecoin · 6 dec" },
                ] as const
              ).map((item) => {
                const selected = asset === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAsset(item.id)}
                    className={`rounded-2xl border p-3.5 text-left transition-all duration-150 active:scale-[0.985] ${
                      selected
                        ? "border-[#EF4423] bg-[var(--accent-soft)] shadow-xs"
                        : "border-hairline bg-[var(--bg-inset)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-primary">{item.title}</span>
                      <span
                        className={`h-2.5 w-2.5 rounded-full transition-transform ${
                          selected ? "scale-100 bg-[#EF4423]" : "scale-75 bg-[var(--border-strong)]"
                        }`}
                      />
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted">{item.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Large Consumer Amount Input + Quick Presets */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label htmlFor="merchant-amount" className="text-xs font-semibold text-secondary">
                Amount to Request
              </label>
              <div className="flex items-center gap-1.5">
                {QUICK_AMOUNTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountInput(preset)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition active:scale-95 ${
                      amountInput === preset
                        ? "bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                        : "bg-[var(--bg-elevated)] text-secondary hover:text-primary"
                    }`}
                  >
                    {preset} {asset}
                  </button>
                ))}
              </div>
            </div>

            <div className="surface-inset flex items-center justify-between rounded-2xl px-4 py-3.5 focus-within:border-[#EF4423] focus-within:ring-2 focus-within:ring-[var(--ring-focus)]">
              <input
                id="merchant-amount"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                inputMode="decimal"
                placeholder="0.00"
                className="w-full bg-transparent text-3xl font-bold tracking-tight text-primary outline-none tabular-nums placeholder:text-muted"
              />
              <span className="ml-3 shrink-0 rounded-xl bg-[var(--bg-elevated)] px-3 py-1.5 text-sm font-semibold text-primary">
                {asset}
              </span>
            </div>
          </div>

          {/* Step 3: Expiry Segmented Pills */}
          <div className="space-y-2.5">
            <span className="text-xs font-semibold text-secondary">Link Expiration</span>
            <div className="surface-inset grid grid-cols-3 gap-1 rounded-2xl p-1">
              {EXPIRY_OPTIONS.map((opt) => {
                const active = expiryHours === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setExpiryHours(opt.value)}
                    className={`rounded-xl py-2 text-xs font-semibold transition-all duration-150 ${
                      active
                        ? "bg-[var(--bg-surface)] text-primary shadow-sm"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 4: QoreSeal Toggle Switch & Private Metadata */}
          <div className="surface-inset space-y-4 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-primary shadow-xs">
                  <Lock className="h-4 w-4 text-[#EF4423]" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-primary">
                    Encrypt Invoice Details (QoreSeal)
                  </div>
                  <div className="text-[11px] text-muted">
                    Client-side ML-KEM-1024 · zero plaintext stored on-chain
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={enableQoreSeal}
                onClick={() => setEnableQoreSeal((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 ${
                  enableQoreSeal ? "bg-[#EF4423]" : "bg-[var(--border-strong)]"
                }`}
              >
                <span
                  className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                    enableQoreSeal ? "translate-x-5.5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>

            {enableQoreSeal && (
              <div className="animate-pop-in space-y-3 border-t border-hairline pt-3.5 text-xs">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-secondary">Invoice Title</span>
                    <input
                      value={memoTitle}
                      onChange={(e) => setMemoTitle(e.target.value)}
                      placeholder="e.g. Design Retainer"
                      className="input-field w-full rounded-xl px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-secondary">Reference / Order ID</span>
                    <input
                      value={memoRef}
                      onChange={(e) => setMemoRef(e.target.value)}
                      placeholder="ORD-2026-001"
                      className="input-field w-full rounded-xl px-3 py-2 font-mono text-xs"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-secondary">Private Note</span>
                  <textarea
                    rows={2}
                    value={memoNote}
                    onChange={(e) => setMemoNote(e.target.value)}
                    placeholder="Private delivery notes (only decryptable by recipient)"
                    className="input-field w-full rounded-xl px-3 py-2 text-xs"
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-secondary">
                    Recipient QoreChain Address (for ML-KEM-1024 Lookup)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={recipientQor}
                      onChange={(e) => setRecipientQor(e.target.value)}
                      placeholder="qor1..."
                      className="input-field flex-1 rounded-xl px-3 py-2 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCheckKem()}
                      disabled={checkingKem}
                      className="btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs"
                    >
                      {checkingKem && <Loader2 className="h-3 w-3 animate-spin" />}
                      Lookup KEM
                    </button>
                  </div>
                  {recipientKemStatus && (
                    <p className="animate-pop-in text-[11px] text-secondary">{recipientKemStatus}</p>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={creating || !connection || !merchantInfo?.registered}
            className="btn-accent inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 text-sm disabled:opacity-40"
          >
            {creating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Sealing &amp; Anchoring Payment Link…
              </>
            ) : !merchantInfo?.registered ? (
              "Activate Merchant Vault Above First"
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Create Payment Link · {amountInput || "0"} {asset}
              </>
            )}
          </button>
        </form>

        {/* Right Column: Live Interactive Preview -> Generated Shareable Card */}
        <div className="lg:sticky lg:top-28 lg:col-span-5">
          {createdInvoiceId ? (
            <div className="surface-card animate-pop-in space-y-5 rounded-3xl p-6">
              <div className="flex items-center justify-between border-b border-hairline pb-4">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                  <h2 className="text-sm font-bold text-primary">Payment Link Ready</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setCreatedInvoiceId(null)}
                  className="text-xs font-medium text-secondary hover:text-primary"
                >
                  New Preview
                </button>
              </div>

              <div className="flex justify-center rounded-2xl bg-white p-4 shadow-xs">
                <QrCodeBox value={checkoutUrl} size={168} />
              </div>

              <div className="surface-inset space-y-1.5 rounded-2xl p-3.5">
                <div className="text-[11px] font-medium text-muted">Shareable Checkout URL</div>
                <div className="flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-xs text-primary">{checkoutUrl}</code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(checkoutUrl).catch(() => undefined);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 1600);
                    }}
                    className="btn-secondary inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-500 animate-pop-in" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate(`/pay/${createdInvoiceId}`)}
                  className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-xs"
                >
                  Open Checkout
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
                <a
                  href={getQorexMobileDeepLink(checkoutUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-xs"
                >
                  QoreX Mobile ↗
                </a>
              </div>

              {sealedPkg && (
                <div className="surface-inset space-y-2 rounded-2xl p-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-primary">
                      QoreSeal Envelope ({sealedPkg.envelopeBytes} B)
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
                      className="inline-flex items-center gap-1 font-medium text-[#EF4423] hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export JSON
                    </button>
                  </div>
                  <div className="truncate font-mono text-[11px] text-muted">
                    keccak256: {sealedPkg.envelopeHash}
                  </div>
                </div>
              )}

              {createdTxHash && (
                <a
                  href={`${EXPLORER_BASE_URL}/tx/${createdTxHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-secondary underline underline-offset-2 hover:text-primary"
                >
                  View anchor tx {createdTxHash.slice(0, 12)}… <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          ) : (
            /* Live Interactive Customer Checkout Preview */
            <div className="surface-card overflow-hidden rounded-3xl">
              <div className="h-1.5 w-full bg-[#EF4423]" />
              <div className="space-y-5 p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <img src="/logo.svg" alt="" width={22} height={22} className="h-5.5 w-5.5 rounded" />
                    <span className="text-xs font-semibold text-primary">Live Checkout Preview</span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] font-medium text-secondary">
                    <Clock className="h-3 w-3" />
                    {expiryLabel}
                  </span>
                </div>

                <div className="space-y-1 border-b border-hairline pb-5">
                  <div className="text-xs font-medium text-muted">
                    {enableQoreSeal ? memoTitle || "Private Invoice" : "Direct Q-Gate Payment"}
                  </div>
                  <div className="text-4xl font-bold tracking-tight text-primary tabular-nums">
                    {amountInput || "0.00"}{" "}
                    <span className="text-xl font-semibold text-secondary">{asset}</span>
                  </div>
                  {enableQoreSeal && memoRef && (
                    <div className="font-mono text-[11px] text-muted">Ref: {memoRef}</div>
                  )}
                </div>

                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted">Settlement Security</span>
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      ML-DSA-87 Escrow
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted">Invoice Privacy</span>
                    <span className="font-medium text-primary">
                      {enableQoreSeal ? "QoreSeal ML-KEM-1024" : "Public Amount Only"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted">Network</span>
                    <span className="font-medium text-secondary">QoreChain Diana (9800)</span>
                  </div>
                </div>

                <div className="surface-inset rounded-2xl p-3 text-center text-xs text-muted">
                  Your customer sees this checkout card with one-click payment &amp; QR code.
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Recent Invoices Ledger */}
      <section className="surface-card rounded-3xl p-6">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-primary">Recent Payment Links</h2>
            <p className="text-xs text-muted">
              {invoices.length} invoice{invoices.length === 1 ? "" : "s"} anchored for your account
            </p>
          </div>
        </div>

        {invoices.length === 0 ? (
          <div className="surface-inset rounded-2xl py-10 text-center text-xs text-muted">
            No payment links created yet. Use the composer above to issue your first one.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-hairline text-[11px] font-semibold text-muted">
                  <th className="py-3 pr-4">Invoice ID</th>
                  <th className="py-3 pr-4">Amount</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">QoreSeal</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {invoices.map((inv) => {
                  const statusLabel = INVOICE_STATUS_LABELS[inv.status];
                  const isPaid = inv.status === 2;
                  const isOpen = inv.status === 1;
                  return (
                    <tr
                      key={inv.id}
                      className="transition-colors hover:bg-[var(--bg-elevated)]/60"
                    >
                      <td className="py-3.5 pr-4 font-mono text-primary">
                        {inv.id.slice(0, 10)}…{inv.id.slice(-6)}
                      </td>
                      <td className="py-3.5 pr-4 font-semibold tabular-nums text-primary">
                        {formatAssetAmount(inv.token, inv.amount)}
                      </td>
                      <td className="py-3.5 pr-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            isPaid
                              ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                              : isOpen
                                ? "bg-amber-500/12 text-amber-600 dark:text-amber-400"
                                : "bg-[var(--bg-elevated)] text-muted"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isPaid
                                ? "bg-emerald-500"
                                : isOpen
                                  ? "bg-amber-500"
                                  : "bg-zinc-400"
                            }`}
                          />
                          {statusLabel}
                        </span>
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-[11px] text-muted">
                        {/^0x0+$/.test(inv.encryptedEnvelopeHash)
                          ? "None"
                          : `${inv.encryptedEnvelopeHash.slice(0, 10)}…`}
                      </td>
                      <td className="space-x-2 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => navigate(`/pay/${inv.id}`)}
                          className="btn-secondary rounded-full px-3 py-1 text-[11px]"
                        >
                          Checkout
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/verify/${inv.id}`)}
                          className="btn-secondary rounded-full px-3 py-1 text-[11px]"
                        >
                          Verify
                        </button>
                        {isOpen && (
                          <button
                            type="button"
                            onClick={() => void handleCancelInvoice(inv.id)}
                            className="rounded-full px-2.5 py-1 text-[11px] font-medium text-red-600 transition hover:bg-red-500/10 dark:text-red-400"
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
