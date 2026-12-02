import { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import { sealKeysFromSeed } from "@qorechain/qoreseal";
import type { Hex } from "viem";
import { SessionSignerPanel } from "../components/SessionSignerPanel";
import { useQorePay } from "../context/QorePayContext";
import { evmToQor, shortAddress } from "../lib/bech32";
import {
  ERC20_ABI,
  EXPLORER_BASE_URL,
  FUSD_ADDRESS,
  INVOICE_STATUS_LABELS,
  NATIVE_QOR_TOKEN,
  QOREPAY_GUARD_ABI,
  formatAssetAmount,
  readFusdAllowance,
  readInvoice,
  readPqcKeyStatusPrecompile,
  type OnChainInvoice,
} from "../lib/contract";
import { executeContractWrite } from "../lib/evmTx";
import {
  openInvoiceMemo,
  verifyEnvelopeHash,
  type PrivateInvoiceMemo,
} from "../lib/qoreseal";

export function CheckoutPage({
  invoiceId,
  navigate,
}: {
  invoiceId: string;
  navigate: (path: string) => void;
}) {
  const {
    publicClient,
    contractAddress,
    connection,
    sessionPrivateKey,
    sessionMnemonic,
    getEnvelopeBundle,
    dispatchHybridProof,
    sendingProof,
  } = useQorePay();

  const [invoice, setInvoice] = useState<OnChainInvoice | null>(null);
  const [merchantPqcValid, setMerchantPqcValid] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [envelopeText, setEnvelopeText] = useState<string>("");
  const [ephemeralSeedHex, setEphemeralSeedHex] = useState<string>("");
  const [decryptMnemonic, setDecryptMnemonic] = useState<string>("");
  const [decryptedMemo, setDecryptedMemo] = useState<PrivateInvoiceMemo | null>(null);
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [hashMatched, setHashMatched] = useState<boolean | null>(null);

  const [paying, setPaying] = useState(false);
  const [payTxHash, setPayTxHash] = useState<Hex | null>(null);
  const [hybridReceiptHash, setHybridReceiptHash] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const normalizedId = invoiceId.startsWith("0x") ? (invoiceId as Hex) : (`0x${invoiceId}` as Hex);
  const contractDeployed = !/^0x0+$/.test(contractAddress);

  const loadInvoice = useCallback(async () => {
    if (!contractDeployed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const inv = await readInvoice(publicClient, contractAddress, normalizedId);
      setInvoice(inv);
      if (inv.status !== 0) {
        const keyStatus = await readPqcKeyStatusPrecompile(publicClient, inv.merchant);
        setMerchantPqcValid(keyStatus.registered && keyStatus.possessionProven);
      }
      const saved = getEnvelopeBundle(normalizedId);
      if (saved) {
        setEnvelopeText(saved.envelopeText);
        if (saved.ephemeralSeedHex) setEphemeralSeedHex(saved.ephemeralSeedHex);
        setHashMatched(verifyEnvelopeHash(saved.envelopeText, inv.encryptedEnvelopeHash));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [contractAddress, contractDeployed, getEnvelopeBundle, normalizedId, publicClient]);

  useEffect(() => {
    void loadInvoice();
  }, [loadInvoice]);

  function handleDecrypt() {
    setDecryptError(null);
    if (!invoice) return;
    const trimmed = envelopeText.trim();
    if (!trimmed) {
      setDecryptError("Paste the qoreseal:... envelope text first.");
      return;
    }
    const matched = verifyEnvelopeHash(trimmed, invoice.encryptedEnvelopeHash);
    setHashMatched(matched);
    if (!matched) {
      setDecryptError("Envelope keccak256 does not match the on-chain hash.");
      return;
    }

    try {
      if (ephemeralSeedHex) {
        const cleanHex = ephemeralSeedHex.replace(/^0x/i, "");
        const seed = new Uint8Array(cleanHex.length / 2);
        for (let i = 0; i < seed.length; i++) {
          seed[i] = parseInt(cleanHex.slice(i * 2, i * 2 + 2), 16);
        }
        const keys = sealKeysFromSeed(seed);
        const opened = openInvoiceMemo({
          envelopeText: trimmed,
          keys,
        });
        setDecryptedMemo(opened.memo);
        return;
      }

      const activeMnemonic = decryptMnemonic.trim() || sessionMnemonic.trim();
      if (!activeMnemonic) {
        setDecryptError("Enter the recipient mnemonic to decrypt in memory.");
        return;
      }
      const opened = openInvoiceMemo({
        envelopeText: trimmed,
        mnemonic: activeMnemonic,
      });
      setDecryptedMemo(opened.memo);
    } catch (err) {
      setDecryptError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handlePayInvoice() {
    if (!invoice || !connection) return;
    setPaying(true);
    setError(null);
    try {
      const signer = {
        evmProvider: connection.evmProvider,
        accountAddress: connection.evmAddress,
        localPrivateKey: sessionPrivateKey || undefined,
        localMnemonic: sessionMnemonic || undefined,
      };
      const isNative = invoice.token.toLowerCase() === NATIVE_QOR_TOKEN.toLowerCase();

      if (!isNative) {
        const allowance = await readFusdAllowance(
          publicClient,
          connection.evmAddress,
          contractAddress
        );
        if (allowance < invoice.amount) {
          await executeContractWrite({
            publicClient,
            contractAddress: FUSD_ADDRESS,
            abi: ERC20_ABI,
            functionName: "approve",
            args: [contractAddress, invoice.amount],
            signer,
          });
        }
      }

      const { hash } = await executeContractWrite({
        publicClient,
        contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "payInvoice",
        args: [invoice.id],
        value: isNative ? invoice.amount : 0n,
        signer,
      });
      setPayTxHash(hash);
      await loadInvoice();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPaying(false);
    }
  }

  async function handleAnchorHybridReceipt() {
    if (!invoice) return;
    const res = await dispatchHybridProof(
      `Q-Gate Receipt:${invoice.id}:paid:${invoice.amount.toString()}`
    );
    if (res) setHybridReceiptHash(res.txHash);
  }

  if (loading) {
    return (
      <div className="surface-card mx-auto flex max-w-xl flex-col items-center justify-center gap-3 rounded-3xl p-12 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#EF4423]" />
        <div className="text-sm font-medium text-primary">Loading checkout from QoreChain…</div>
      </div>
    );
  }

  if (!invoice || invoice.status === 0) {
    return (
      <div className="surface-card mx-auto max-w-xl space-y-4 rounded-3xl p-10 text-center">
        <h1 className="text-xl font-bold text-primary">Invoice Not Found</h1>
        <p className="break-all font-mono text-xs text-muted">{normalizedId}</p>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        <button
          type="button"
          onClick={() => navigate("/merchant")}
          className="btn-primary rounded-full px-5 py-2.5 text-xs"
        >
          Back to Merchant Studio
        </button>
      </div>
    );
  }

  const merchantQor = evmToQor(invoice.merchant);
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const secondsLeft = invoice.expiresAt > nowSec ? Number(invoice.expiresAt - nowSec) : 0;
  const hasSeal = !/^0x0+$/.test(invoice.encryptedEnvelopeHash);
  const isPaid = invoice.status === 2;
  const isOpen = invoice.status === 1;

  return (
    <div className="mx-auto max-w-xl space-y-6">
      {/* Main Consumer Checkout Card */}
      <div className="surface-card overflow-hidden rounded-3xl">
        {/* Status Accent Top Bar */}
        <div
          className={`h-1.5 w-full ${
            isPaid ? "bg-emerald-500" : isOpen ? "bg-[#EF4423]" : "bg-[var(--border-strong)]"
          }`}
        />

        <div className="space-y-6 p-6 sm:p-8">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <img src="/logo.svg" alt="Q-Gate" width={24} height={24} className="h-6 w-6 rounded-md" />
              <span className="text-sm font-semibold text-primary">Q-Gate Checkout</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  isPaid
                    ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                    : isOpen
                      ? "bg-[#EF4423]/12 text-[#EF4423]"
                      : "bg-[var(--bg-elevated)] text-muted"
                }`}
              >
                {INVOICE_STATUS_LABELS[invoice.status]}
              </span>
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              {merchantPqcValid ? "ML-DSA-87 Verified" : "Unverified Key"}
            </div>
          </div>

          {/* Monumental Amount Display */}
          <div className="space-y-2 border-b border-hairline pb-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-4xl font-bold tracking-tight tabular-nums text-primary sm:text-5xl">
                {formatAssetAmount(invoice.token, invoice.amount)}
              </div>
              {isOpen && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-secondary">
                  <Clock className="h-3.5 w-3.5" />
                  {Math.floor(secondsLeft / 3600)}h {Math.floor((secondsLeft % 3600) / 60)}m left
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <span className="text-xs text-muted">Invoice</span>
              <code className="truncate font-mono text-xs text-secondary">
                {shortAddress(invoice.id, 12, 8)}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(invoice.id).catch(() => undefined);
                  setCopiedId(true);
                  setTimeout(() => setCopiedId(false), 1400);
                }}
                className="text-muted transition hover:text-primary"
                title="Copy full invoice ID"
              >
                {copiedId ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500 animate-pop-in" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Merchant Counterparty Strip */}
          <dl className="surface-inset grid gap-3 rounded-2xl p-4 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-muted">Merchant (EVM)</dt>
              <dd className="mt-1 font-mono font-medium text-primary">
                {shortAddress(invoice.merchant, 8, 6)}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Merchant (QoreChain)</dt>
              <dd className="mt-1 font-mono font-medium text-primary">
                {shortAddress(merchantQor, 8, 6)}
              </dd>
            </div>
          </dl>

          {/* QoreSeal Encrypted Invoice Card */}
          {hasSeal && (
            <div className="surface-inset space-y-3.5 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {decryptedMemo ? (
                    <Unlock className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <Lock className="h-4 w-4 text-[#EF4423]" />
                  )}
                  <h2 className="text-xs font-semibold text-primary">
                    Private Invoice (QoreSeal · ML-KEM-1024)
                  </h2>
                </div>
                {hashMatched !== null && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      hashMatched
                        ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                        : "bg-red-500/12 text-red-600 dark:text-red-400"
                    }`}
                  >
                    {hashMatched ? "Hash verified" : "Hash mismatch"}
                  </span>
                )}
              </div>

              {!decryptedMemo ? (
                <div className="space-y-2.5 text-xs">
                  <textarea
                    rows={2}
                    value={envelopeText}
                    onChange={(e) => setEnvelopeText(e.target.value)}
                    placeholder="Paste qoreseal:... envelope"
                    className="input-field w-full rounded-xl px-3 py-2 font-mono text-[11px]"
                  />
                  {!ephemeralSeedHex && (
                    <input
                      type="password"
                      value={decryptMnemonic}
                      onChange={(e) => setDecryptMnemonic(e.target.value)}
                      placeholder="Recipient mnemonic (decapsulated locally in memory)"
                      className="input-field w-full rounded-xl px-3 py-2 text-xs"
                    />
                  )}
                  <button
                    type="button"
                    onClick={handleDecrypt}
                    className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    Decrypt Private Invoice
                  </button>
                  {decryptError && (
                    <p className="animate-pop-in text-xs text-red-600 dark:text-red-400">
                      {decryptError}
                    </p>
                  )}
                </div>
              ) : (
                <div className="animate-pop-in space-y-2.5 rounded-xl border border-hairline bg-[var(--bg-surface)] p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-primary">{decryptedMemo.title}</span>
                    <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] text-secondary">
                      {decryptedMemo.orderRef}
                    </span>
                  </div>
                  {decryptedMemo.buyerNote && (
                    <p className="text-secondary">{decryptedMemo.buyerNote}</p>
                  )}
                  <div className="space-y-1 border-t border-hairline pt-2.5">
                    {decryptedMemo.lineItems.map((li, i) => (
                      <div key={i} className="flex justify-between text-xs">
                        <span className="text-secondary">
                          {li.description} × {li.qty}
                        </span>
                        <span className="font-semibold tabular-nums text-primary">
                          {li.unitPrice}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <SessionSignerPanel />

          {error && (
            <div className="animate-pop-in rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Primary Pay CTA or Settled Receipt */}
          {isOpen ? (
            <button
              type="button"
              onClick={() => void handlePayInvoice()}
              disabled={paying || !connection}
              className="btn-accent inline-flex w-full items-center justify-center gap-2 rounded-full px-6 py-4 text-sm disabled:opacity-40"
            >
              {paying ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Confirming Payment on QoreChain…
                </>
              ) : connection ? (
                `Pay ${formatAssetAmount(invoice.token, invoice.amount)} Now`
              ) : (
                "Connect QoreX to Pay"
              )}
            </button>
          ) : isPaid ? (
            <div className="animate-pop-in space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-primary">
                  <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                  Payment Confirmed
                </div>
                <img src="/logo.svg" alt="Q-Gate" width={20} height={20} className="h-5 w-5 rounded" />
              </div>

              <dl className="grid gap-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-muted">Paid By</dt>
                  <dd className="mt-0.5 font-mono font-medium text-primary">
                    {shortAddress(invoice.payer, 8, 6)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Settled At</dt>
                  <dd className="mt-0.5 font-medium text-primary">
                    {new Date(Number(invoice.paidAt) * 1000).toLocaleString()}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleAnchorHybridReceipt()}
                  disabled={sendingProof || !connection}
                  className="btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs disabled:opacity-40"
                >
                  {sendingProof && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {sendingProof ? "Signing Hybrid Receipt…" : "Anchor Hybrid Receipt"}
                </button>

                <button
                  type="button"
                  onClick={() => navigate(`/verify/${invoice.id}`)}
                  className="btn-secondary rounded-full px-4 py-2 text-xs"
                >
                  Verify on Dual-RPC
                </button>
              </div>

              {(payTxHash || hybridReceiptHash) && (
                <div className="space-y-1.5 border-t border-emerald-500/20 pt-3 font-mono text-[11px] text-secondary">
                  {payTxHash && (
                    <div>
                      Payment Tx:{" "}
                      <a
                        href={`${EXPLORER_BASE_URL}/tx/${payTxHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 underline hover:text-primary"
                      >
                        {shortAddress(payTxHash, 12, 8)} <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                  {hybridReceiptHash && (
                    <div>
                      Hybrid Receipt:{" "}
                      <button
                        type="button"
                        onClick={() => navigate(`/verify/${hybridReceiptHash}`)}
                        className="underline hover:text-primary"
                      >
                        {shortAddress(hybridReceiptHash, 12, 8)}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
