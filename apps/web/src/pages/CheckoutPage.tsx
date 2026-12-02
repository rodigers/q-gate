import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  Lock,
  ShieldCheck,
  Sparkles,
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

  // QoreSeal decryption
  const [envelopeText, setEnvelopeText] = useState<string>("");
  const [ephemeralSeedHex, setEphemeralSeedHex] = useState<string>("");
  const [decryptMnemonic, setDecryptMnemonic] = useState<string>("");
  const [decryptedMemo, setDecryptedMemo] = useState<PrivateInvoiceMemo | null>(null);
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [hashMatched, setHashMatched] = useState<boolean | null>(null);

  // Payment execution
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
      <div className="glass-panel mx-auto max-w-2xl rounded-2xl p-8 text-center text-sm text-slate-400">
        Loading invoice from qorechain-diana...
      </div>
    );
  }

  if (!invoice || invoice.status === 0) {
    return (
      <div className="glass-panel mx-auto max-w-2xl rounded-2xl p-8 text-center space-y-4">
        <h1 className="text-xl font-bold text-white">Invoice Not Found</h1>
        <p className="font-mono text-xs text-slate-400 break-all">{normalizedId}</p>
        {error && <p className="text-xs text-rose-300">{error}</p>}
        <button
          type="button"
          onClick={() => navigate("/merchant")}
          className="rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950"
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
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-6">
        {/* Stripe-grade Q-Gate Checkout Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <img src="/logo.svg" alt="Q-Gate" width={24} height={24} className="h-6 w-6 rounded-md" />
              <span className="text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
                Q-Gate Checkout
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  invoice.status === 2
                    ? "bg-emerald-500/15 text-emerald-300"
                    : invoice.status === 1
                      ? "bg-[#22D3EE]/15 text-[#22D3EE]"
                      : "bg-rose-500/15 text-rose-300"
                }`}
              >
                {INVOICE_STATUS_LABELS[invoice.status]}
              </span>
            </div>
            <div className="text-3xl font-bold text-white">
              {formatAssetAmount(invoice.token, invoice.amount)}
            </div>
            <div className="font-mono text-xs text-slate-400 break-all">
              Invoice ID: {invoice.id}
            </div>
          </div>

          <div className="space-y-2 text-right">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                merchantPqcValid
                  ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border border-amber-500/40 bg-amber-500/10 text-amber-300"
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {merchantPqcValid ? "Merchant ML-DSA-87 Verified" : "Unverified PQC Key"}
            </span>
            <div className="flex items-center justify-end gap-1.5 text-xs text-slate-400">
              <Clock className="h-3.5 w-3.5" />
              {invoice.status === 1
                ? `${Math.floor(secondsLeft / 3600)}h ${Math.floor((secondsLeft % 3600) / 60)}m remaining`
                : `Status: ${INVOICE_STATUS_LABELS[invoice.status]}`}
            </div>
          </div>
        </div>

        {/* Merchant Details */}
        <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-xs sm:grid-cols-2">
          <div>
            <div className="text-slate-400">Merchant EVM</div>
            <div className="font-mono text-slate-200">{shortAddress(invoice.merchant, 10, 8)}</div>
          </div>
          <div>
            <div className="text-slate-400">Merchant QoreChain</div>
            <div className="font-mono text-slate-200">{shortAddress(merchantQor, 10, 8)}</div>
          </div>
        </div>

        {/* QoreSeal Encrypted Invoice Panel */}
        {hasSeal && (
          <div className="rounded-2xl border border-cyan-500/35 bg-cyan-500/5 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-cyan-200">
                <Lock className="h-4 w-4" />
                Decrypt Private Invoice (QoreSeal · ML-KEM-1024)
              </h2>
              {hashMatched !== null && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                    hashMatched
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {hashMatched ? "keccak256 On-Chain Hash Verified" : "Envelope Hash Mismatch!"}
                </span>
              )}
            </div>

            <div className="font-mono text-[11px] text-slate-400 break-all">
              Anchored Hash: {invoice.encryptedEnvelopeHash}
            </div>

            {!decryptedMemo ? (
              <div className="space-y-2 text-xs">
                <textarea
                  rows={2}
                  value={envelopeText}
                  onChange={(e) => setEnvelopeText(e.target.value)}
                  placeholder="qoreseal:..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-[11px] text-slate-200"
                />
                {!ephemeralSeedHex && (
                  <input
                    type="password"
                    value={decryptMnemonic}
                    onChange={(e) => setDecryptMnemonic(e.target.value)}
                    placeholder="Recipient mnemonic (for ML-KEM-1024 decapsulation, in-memory only)"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200"
                  />
                )}
                <button
                  type="button"
                  onClick={handleDecrypt}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/20 px-4 py-2 font-semibold text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-500/30"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  Decrypt Private Invoice (ML-KEM-1024)
                </button>
                {decryptError && <p className="text-rose-300">{decryptError}</p>}
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-500/40 bg-slate-950/80 p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between text-emerald-300 font-semibold">
                  <span>{decryptedMemo.title}</span>
                  <span className="font-mono">{decryptedMemo.orderRef}</span>
                </div>
                <p className="text-slate-300">{decryptedMemo.buyerNote}</p>
                <div className="border-t border-slate-800 pt-2 text-[11px] text-slate-400">
                  {decryptedMemo.lineItems.map((li, i) => (
                    <div key={i} className="flex justify-between">
                      <span>
                        {li.description} × {li.qty}
                      </span>
                      <span className="font-mono text-slate-200">{li.unitPrice}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <SessionSignerPanel />

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Payment Action or Receipt */}
        {invoice.status === 1 ? (
          <button
            type="button"
            onClick={() => void handlePayInvoice()}
            disabled={paying || !connection}
            className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-6 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:opacity-50"
          >
            {paying
              ? "Submitting Payment..."
              : connection
                ? `Pay ${formatAssetAmount(invoice.token, invoice.amount)} to Guarded Vault`
                : "Connect QoreX Above to Pay"}
          </button>
        ) : invoice.status === 2 ? (
          <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                <CheckCircle2 className="h-5 w-5" />
                Q-Gate Verifiable Receipt · Settled into Guarded Vault
              </div>
              <img src="/logo.svg" alt="Q-Gate Verified" width={22} height={22} className="h-5.5 w-5.5" />
            </div>
            <div className="grid gap-2 text-xs sm:grid-cols-2">
              <div>
                <span className="text-slate-400">Payer: </span>
                <code className="font-mono text-slate-200">{shortAddress(invoice.payer, 8, 6)}</code>
              </div>
              <div>
                <span className="text-slate-400">Paid At: </span>
                <span className="text-slate-200">
                  {new Date(Number(invoice.paidAt) * 1000).toUTCString()}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={() => void handleAnchorHybridReceipt()}
                disabled={sendingProof || !connection}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-500/20 px-4 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {sendingProof ? "Signing Hybrid Receipt..." : "Anchor Native Hybrid Receipt"}
              </button>

              <button
                type="button"
                onClick={() => navigate(`/verify/${invoice.id}`)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                Verify Invoice on Dual-RPC
              </button>
            </div>

            {(payTxHash || hybridReceiptHash) && (
              <div className="space-y-1 pt-2 text-xs font-mono">
                {payTxHash && (
                  <div>
                    EVM Pay Tx:{" "}
                    <a
                      href={`${EXPLORER_BASE_URL}/tx/${payTxHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-cyan-300 underline"
                    >
                      {payTxHash} <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
                {hybridReceiptHash && (
                  <div>
                    Hybrid Receipt Tx:{" "}
                    <button
                      type="button"
                      onClick={() => navigate(`/verify/${hybridReceiptHash}`)}
                      className="text-emerald-300 underline"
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
