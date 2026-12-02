import { useCallback, useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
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

  const normalizedId = invoiceId.startsWith("0x") ? (invoiceId as Hex) : (`0x${invoiceId}` as Hex);

  const loadInvoice = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const inv = await readInvoice(publicClient, contractAddress, normalizedId);
      setInvoice(inv);
      if (inv.status !== 0) {
        const pqc = await readPqcKeyStatusPrecompile(publicClient, inv.merchant);
        setMerchantPqcValid(pqc.registered && pqc.possessionProven);
      }
      const bundle = getEnvelopeBundle(normalizedId);
      if (bundle) {
        setEnvelopeText(bundle.envelopeText);
        if (bundle.ephemeralSeedHex) setEphemeralSeedHex(bundle.ephemeralSeedHex);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [contractAddress, getEnvelopeBundle, normalizedId, publicClient]);

  useEffect(() => {
    void loadInvoice();
  }, [loadInvoice]);

  useEffect(() => {
    if (!invoice || !envelopeText.trim() || /^0x0+$/.test(invoice.encryptedEnvelopeHash)) {
      setHashMatched(null);
      return;
    }
    try {
      setHashMatched(verifyEnvelopeHash(envelopeText, invoice.encryptedEnvelopeHash));
    } catch {
      setHashMatched(false);
    }
  }, [envelopeText, invoice]);

  function handleDecrypt() {
    setDecryptError(null);
    if (!envelopeText.trim()) {
      setDecryptError("Paste or load a qoreseal:... envelope first.");
      return;
    }
    try {
      const aadAddr = invoice ? evmToQor(invoice.merchant) : undefined;
      if (ephemeralSeedHex && !decryptMnemonic.trim()) {
        const seed = Uint8Array.from(
          ephemeralSeedHex.match(/.{1,2}/g)!.map((b) => Number.parseInt(b, 16))
        );
        const keys = sealKeysFromSeed(seed);
        const res = openInvoiceMemo({
          envelopeText,
          recipientAddressAad: aadAddr,
          keys,
        });
        setDecryptedMemo(res.memo);
        return;
      }
      const res = openInvoiceMemo({
        envelopeText,
        recipientAddressAad: aadAddr,
        mnemonic: decryptMnemonic,
      });
      setDecryptedMemo(res.memo);
    } catch (err) {
      setDecryptError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handlePayInvoice() {
    if (!invoice || !connection) {
      setError("Connect QoreX wallet first.");
      return;
    }
    setError(null);
    setPaying(true);
    try {
      const isQor = invoice.token.toLowerCase() === NATIVE_QOR_TOKEN;
      if (!isQor) {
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
            signer: {
              evmProvider: connection.evmProvider,
              accountAddress: connection.evmAddress,
              localPrivateKey: sessionPrivateKey || undefined,
              localMnemonic: sessionMnemonic || undefined,
            },
          });
        }
      }

      const { hash } = await executeContractWrite({
        publicClient,
        contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "payInvoice",
        args: [invoice.id],
        value: isQor ? invoice.amount : 0n,
        signer: {
          evmProvider: connection.evmProvider,
          accountAddress: connection.evmAddress,
          localPrivateKey: sessionPrivateKey || undefined,
          localMnemonic: sessionMnemonic || undefined,
        },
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
    const res = await dispatchHybridProof(`Q-Gate Receipt:${invoice.id.slice(0, 18)}`);
    if (res) {
      setHybridReceiptHash(res.txHash);
    }
  }

  if (loading) {
    return (
      <div className="surface-card mx-auto max-w-xl rounded-xl p-8 text-center text-sm text-secondary">
        Loading invoice from qorechain-diana…
      </div>
    );
  }

  if (!invoice || invoice.status === 0) {
    return (
      <div className="surface-card mx-auto max-w-xl space-y-4 rounded-xl p-8 text-center">
        <h1 className="text-lg font-semibold text-primary">Invoice Not Found</h1>
        <p className="break-all font-mono text-xs text-muted">{normalizedId}</p>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        <button
          type="button"
          onClick={() => navigate("/merchant")}
          className="btn-primary rounded-full px-4 py-2 text-xs"
        >
          Back to Merchant Portal
        </button>
      </div>
    );
  }

  const merchantQor = evmToQor(invoice.merchant);
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const secondsLeft = invoice.expiresAt > nowSec ? Number(invoice.expiresAt - nowSec) : 0;
  const hasSeal = !/^0x0+$/.test(invoice.encryptedEnvelopeHash);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="surface-card space-y-6 rounded-xl p-6 sm:p-8">
        {/* Stripe-Grade Checkout Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <img src="/logo.svg" alt="Q-Gate" width={20} height={20} className="h-5 w-5" />
              <span className="text-xs font-medium text-secondary">Q-Gate Checkout</span>
              <span className="text-zinc-700">·</span>
              <span className="font-mono text-xs text-secondary">
                {INVOICE_STATUS_LABELS[invoice.status]}
              </span>
            </div>
            <div className="text-3xl font-semibold tracking-tight tabular-nums text-primary">
              {formatAssetAmount(invoice.token, invoice.amount)}
            </div>
            <div className="break-all font-mono text-[11px] text-muted">
              {invoice.id}
            </div>
          </div>

          <div className="space-y-1.5 text-right text-xs">
            <div className="inline-flex items-center gap-1.5 text-primary">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  merchantPqcValid ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {merchantPqcValid ? "Merchant ML-DSA-87 Verified" : "Unverified PQC Key"}
            </div>
            <div className="font-mono text-[11px] text-muted">
              {invoice.status === 1
                ? `${Math.floor(secondsLeft / 3600)}h ${Math.floor((secondsLeft % 3600) / 60)}m left`
                : `Status: ${INVOICE_STATUS_LABELS[invoice.status]}`}
            </div>
          </div>
        </div>

        {/* Merchant Metadata */}
        <dl className="grid gap-3 rounded-lg border border-hairline bg-[var(--bg-inset)] p-4 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-muted">Merchant EVM</dt>
            <dd className="mt-0.5 font-mono text-primary">{shortAddress(invoice.merchant, 10, 8)}</dd>
          </div>
          <div>
            <dt className="text-muted">Merchant QoreChain</dt>
            <dd className="mt-0.5 font-mono text-primary">{shortAddress(merchantQor, 10, 8)}</dd>
          </div>
        </dl>

        {/* QoreSeal Encrypted Memo */}
        {hasSeal && (
          <div className="surface-inset space-y-3 rounded-lg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-primary">
                Private Invoice Envelope (QoreSeal · ML-KEM-1024)
              </h2>
              {hashMatched !== null && (
                <span
                  className={`font-mono text-[11px] ${
                    hashMatched ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {hashMatched ? "keccak256 verified" : "hash mismatch"}
                </span>
              )}
            </div>

            <div className="break-all font-mono text-[11px] text-muted">
              Hash: {invoice.encryptedEnvelopeHash}
            </div>

            {!decryptedMemo ? (
              <div className="space-y-2 text-xs">
                <textarea
                  rows={2}
                  value={envelopeText}
                  onChange={(e) => setEnvelopeText(e.target.value)}
                  placeholder="qoreseal:..."
                  className="input-field w-full rounded-md px-2.5 py-1.5 font-mono text-[11px]"
                />
                {!ephemeralSeedHex && (
                  <input
                    type="password"
                    value={decryptMnemonic}
                    onChange={(e) => setDecryptMnemonic(e.target.value)}
                    placeholder="Recipient mnemonic (in-memory decapsulation only)"
                    className="input-field w-full rounded-md px-2.5 py-1.5 font-mono text-xs"
                  />
                )}
                <button
                  type="button"
                  onClick={handleDecrypt}
                  className="btn-secondary rounded-full px-3.5 py-1.5 text-xs"
                >
                  Decrypt Private Invoice
                </button>
                {decryptError && <p className="text-red-600 dark:text-red-400">{decryptError}</p>}
              </div>
            ) : (
              <div className="space-y-2 rounded-md border border-hairline bg-[var(--bg-elevated)] p-3.5 text-xs">
                <div className="flex items-center justify-between font-medium text-primary">
                  <span>{decryptedMemo.title}</span>
                  <span className="font-mono text-secondary">{decryptedMemo.orderRef}</span>
                </div>
                <p className="text-secondary">{decryptedMemo.buyerNote}</p>
                <div className="border-t border-hairline pt-2 text-[11px] text-secondary">
                  {decryptedMemo.lineItems.map((li, i) => (
                    <div key={i} className="flex justify-between">
                      <span>
                        {li.description} × {li.qty}
                      </span>
                      <span className="font-mono text-primary">{li.unitPrice}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <SessionSignerPanel />

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 animate-pop-in">
            {error}
          </div>
        )}

        {/* Pay Button or Verifiable Receipt Card */}
        {invoice.status === 1 ? (
          <button
            type="button"
            onClick={() => void handlePayInvoice()}
            disabled={paying || !connection}
            className="btn-primary w-full rounded-full px-5 py-3 text-sm disabled:opacity-40"
          >
            {paying
              ? "Submitting Payment..."
              : connection
                ? `Pay ${formatAssetAmount(invoice.token, invoice.amount)}`
                : "Connect QoreX to Pay"}
          </button>
        ) : invoice.status === 2 ? (
          <div className="space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 animate-pop-in">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-primary">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Q-Gate Verifiable Receipt
              </div>
              <img src="/logo.svg" alt="Q-Gate" width={20} height={20} className="h-5 w-5" />
            </div>

            <dl className="grid gap-2 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-muted">Payer</dt>
                <dd className="font-mono text-primary">{shortAddress(invoice.payer, 8, 6)}</dd>
              </div>
              <div>
                <dt className="text-muted">Settled At</dt>
                <dd className="text-primary">
                  {new Date(Number(invoice.paidAt) * 1000).toUTCString()}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleAnchorHybridReceipt()}
                disabled={sendingProof || !connection}
                className="btn-primary rounded-full px-3.5 py-2 text-xs disabled:opacity-40"
              >
                {sendingProof ? "Signing Hybrid Receipt..." : "Anchor Native Hybrid Receipt"}
              </button>

              <button
                type="button"
                onClick={() => navigate(`/verify/${invoice.id}`)}
                className="btn-secondary rounded-full px-3.5 py-2 text-xs"
              >
                Verify on Dual-RPC
              </button>
            </div>

            {(payTxHash || hybridReceiptHash) && (
              <div className="space-y-1 border-t border-emerald-900/40 pt-3 font-mono text-[11px] text-secondary">
                {payTxHash && (
                  <div>
                    EVM Pay Tx:{" "}
                    <a
                      href={`${EXPLORER_BASE_URL}/tx/${payTxHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 underline hover:text-primary"
                    >
                      {payTxHash} <ExternalLink className="h-3 w-3" />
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
                      {hybridReceiptHash}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
