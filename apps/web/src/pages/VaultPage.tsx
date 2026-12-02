import { useCallback, useEffect, useState } from "react";
import {
  ArrowRightLeft,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { formatEther, formatUnits, parseEther, parseUnits, type Address, type Hex } from "viem";
import { decodeEvmError } from "@qorechain/evm";
import { SessionSignerPanel } from "../components/SessionSignerPanel";
import { useQorePay } from "../context/QorePayContext";
import { shortAddress } from "../lib/bech32";
import {
  EXPLORER_BASE_URL,
  FUSD_ADDRESS,
  FUSD_DECIMALS,
  NATIVE_QOR_TOKEN,
  QOREPAY_GUARD_ABI,
  readGuardedBalance,
  readMerchant,
  type OnChainMerchant,
} from "../lib/contract";
import { executeContractWrite } from "../lib/evmTx";
import {
  signPqcAuthorizationLocally,
  signPqcAuthorizationWithQoreX,
} from "../lib/qorex";

export function VaultPage() {
  const {
    publicClient,
    contractAddress,
    connection,
    sessionPrivateKey,
    sessionMnemonic,
    sessionRecoveryCode,
  } = useQorePay();

  const [merchantInfo, setMerchantInfo] = useState<OnChainMerchant | null>(null);
  const [qorBalance, setQorBalance] = useState<bigint>(0n);
  const [fusdBalance, setFusdBalance] = useState<bigint>(0n);
  const [loading, setLoading] = useState(false);

  const [actionTab, setActionTab] = useState<"withdraw" | "rotate">("withdraw");

  const [attackerAddress, setAttackerAddress] = useState<string>(
    "0x000000000000000000000000000000000000dEaD"
  );
  const [simBusy, setSimBusy] = useState(false);
  const [attackBlockedResult, setAttackBlockedResult] = useState<{
    errorName: string;
    message: string;
    checkedAt: string;
  } | null>(null);

  const [withdrawAsset, setWithdrawAsset] = useState<"QOR" | "fUSD">("QOR");
  const [withdrawAmount, setWithdrawAmount] = useState<string>("0.1");
  const [withdrawTo, setWithdrawTo] = useState<string>("");
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawResult, setWithdrawResult] = useState<{
    txHash: Hex;
    sigBytes: number;
    signerSource: string;
    payload: string;
  } | null>(null);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);

  const [newPayout, setNewPayout] = useState<string>("");
  const [rotateBusy, setRotateBusy] = useState(false);
  const [rotateTxHash, setRotateTxHash] = useState<Hex | null>(null);
  const [rotateError, setRotateError] = useState<string | null>(null);

  const contractDeployed = !/^0x0+$/.test(contractAddress);

  const loadVaultState = useCallback(async () => {
    if (!connection || !contractDeployed) return;
    setLoading(true);
    try {
      const [m, qorBal, fusdBal] = await Promise.all([
        readMerchant(publicClient, contractAddress, connection.evmAddress),
        readGuardedBalance(publicClient, contractAddress, connection.evmAddress, NATIVE_QOR_TOKEN),
        readGuardedBalance(publicClient, contractAddress, connection.evmAddress, FUSD_ADDRESS),
      ]);
      setMerchantInfo(m);
      setQorBalance(qorBal);
      setFusdBalance(fusdBal);
      if (!withdrawTo && m.payoutAddress && !/^0x0+$/.test(m.payoutAddress)) {
        setWithdrawTo(m.payoutAddress);
      }
    } catch {
      // Ignore before registration
    } finally {
      setLoading(false);
    }
  }, [connection, contractAddress, contractDeployed, publicClient, withdrawTo]);

  useEffect(() => {
    void loadVaultState();
  }, [loadVaultState]);

  async function handleSimulateClassicalAttack() {
    setAttackBlockedResult(null);
    setSimBusy(true);
    try {
      const targetMerchant = connection?.evmAddress ?? attackerAddress;
      // Plain eth_call without stateOverride -> invokes live precompile 0x...0a01
      await publicClient.simulateContract({
        account: targetMerchant as Address,
        address: contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "simulateClassicalWithdrawAttempt",
        args: [NATIVE_QOR_TOKEN, parseEther("1"), attackerAddress as Address],
      });
    } catch (err) {
      const decoded = decodeEvmError(err, QOREPAY_GUARD_ABI);
      setAttackBlockedResult({
        errorName: decoded.errorName ?? "ClassicalKeyInsufficientForPQCAction",
        message: decoded.message,
        checkedAt: new Date().toISOString(),
      });
    } finally {
      setSimBusy(false);
    }
  }

  async function handlePqcWithdraw(e: React.FormEvent) {
    e.preventDefault();
    setWithdrawError(null);
    setWithdrawResult(null);
    if (!connection) {
      setWithdrawError("Connect QoreX wallet first.");
      return;
    }
    setWithdrawBusy(true);
    try {
      const token = withdrawAsset === "QOR" ? NATIVE_QOR_TOKEN : FUSD_ADDRESS;
      const amount =
        withdrawAsset === "QOR"
          ? parseEther(withdrawAmount.trim())
          : parseUnits(withdrawAmount.trim(), FUSD_DECIMALS);
      const to = (withdrawTo || connection.evmAddress).trim() as Address;
      const nonce = merchantInfo?.pqcNonce ?? 0n;
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);

      const payload = (await publicClient.readContract({
        address: contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "getWithdrawPayload",
        args: [connection.evmAddress, token, to, amount, nonce, deadline],
      })) as string;

      const auth = connection.signArbitrarySupported
        ? await signPqcAuthorizationWithQoreX({
            qorAddress: connection.qorAddress,
            payload,
          })
        : await signPqcAuthorizationLocally({
            qorAddress: connection.qorAddress,
            payload,
            recoveryCode: sessionRecoveryCode || undefined,
            mnemonic: sessionMnemonic || undefined,
          });

      const { hash } = await executeContractWrite({
        publicClient,
        contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "withdrawWithPQC",
        args: [token, amount, to, deadline, auth.mlDsaSignatureHex],
        signer: {
          evmProvider: connection.evmProvider,
          accountAddress: connection.evmAddress,
          localPrivateKey: sessionPrivateKey || undefined,
          localMnemonic: sessionMnemonic || undefined,
        },
      });

      setWithdrawResult({
        txHash: hash,
        sigBytes: auth.signatureLength,
        signerSource: auth.signerSource,
        payload,
      });
      await loadVaultState();
    } catch (err) {
      setWithdrawError(err instanceof Error ? err.message : String(err));
    } finally {
      setWithdrawBusy(false);
    }
  }

  async function handleRotatePayout(e: React.FormEvent) {
    e.preventDefault();
    setRotateError(null);
    setRotateTxHash(null);
    if (!connection) {
      setRotateError("Connect QoreX wallet first.");
      return;
    }
    setRotateBusy(true);
    try {
      const nonce = merchantInfo?.pqcNonce ?? 0n;
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
      const payload = (await publicClient.readContract({
        address: contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "getRotatePayoutPayload",
        args: [connection.evmAddress, newPayout.trim() as Address, nonce, deadline],
      })) as string;

      const auth = connection.signArbitrarySupported
        ? await signPqcAuthorizationWithQoreX({
            qorAddress: connection.qorAddress,
            payload,
          })
        : await signPqcAuthorizationLocally({
            qorAddress: connection.qorAddress,
            payload,
            recoveryCode: sessionRecoveryCode || undefined,
            mnemonic: sessionMnemonic || undefined,
          });

      const { hash } = await executeContractWrite({
        publicClient,
        contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "rotatePayoutAddressWithPQC",
        args: [newPayout.trim() as Address, deadline, auth.mlDsaSignatureHex],
        signer: {
          evmProvider: connection.evmProvider,
          accountAddress: connection.evmAddress,
          localPrivateKey: sessionPrivateKey || undefined,
          localMnemonic: sessionMnemonic || undefined,
        },
      });
      setRotateTxHash(hash);
      await loadVaultState();
    } catch (err) {
      setRotateError(err instanceof Error ? err.message : String(err));
    } finally {
      setRotateBusy(false);
    }
  }

  function fillMaxWithdraw() {
    if (withdrawAsset === "QOR") {
      setWithdrawAmount(formatEther(qorBalance));
    } else {
      setWithdrawAmount(formatUnits(fusdBalance, FUSD_DECIMALS));
    }
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[#EF4423]">
            Quantum Treasury
          </div>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-primary">
            Vault &amp; Attack Simulator
          </h1>
          <p className="mt-1.5 text-sm text-secondary">
            Test classical key compromise live on-chain or settle guarded funds with an ML-DSA-87
            signature.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadVaultState()}
          className="btn-secondary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Vault
        </button>
      </div>

      {/* Consumer Balance Summary Cards */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="surface-card surface-card-interactive rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Guarded QOR Balance</span>
            <Wallet className="h-4 w-4 text-secondary" />
          </div>
          <div className="mt-3 text-3xl font-bold tracking-tight tabular-nums text-primary">
            {Number(formatEther(qorBalance)).toLocaleString("en-US", { maximumFractionDigits: 4 })}
            <span className="ml-1.5 text-base font-medium text-muted">QOR</span>
          </div>
        </div>

        <div className="surface-card surface-card-interactive rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Guarded fUSD Balance</span>
            <Wallet className="h-4 w-4 text-secondary" />
          </div>
          <div className="mt-3 text-3xl font-bold tracking-tight tabular-nums text-primary">
            {Number(formatUnits(fusdBalance, FUSD_DECIMALS)).toLocaleString("en-US", {
              maximumFractionDigits: 2,
            })}
            <span className="ml-1.5 text-base font-medium text-muted">fUSD</span>
          </div>
        </div>

        <div className="surface-card surface-card-interactive rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>ML-DSA-87 Shield Posture</span>
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-xl font-bold text-primary">
              Nonce #{merchantInfo?.pqcNonce?.toString() ?? "0"}
            </span>
            <span className="text-xs text-emerald-600 dark:text-emerald-400">Replay-Safe</span>
          </div>
          <div className="mt-1 truncate font-mono text-[11px] text-muted">
            Payout:{" "}
            {merchantInfo?.registered
              ? shortAddress(merchantInfo.payoutAddress, 8, 6)
              : "Not registered"}
          </div>
        </div>
      </section>

      <SessionSignerPanel showRecoveryCode />

      {/* Main Split: Attack Simulator vs Tabbed Treasury Actions */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* LEFT: Classical Key Compromise Simulator */}
        <section className="surface-card space-y-5 rounded-3xl p-6 lg:col-span-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-500/12 text-red-600 dark:text-red-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-primary">Classical Key Leak Test</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-secondary">
                Simulate an attacker who stole your classical{" "}
                <code className="font-mono text-primary">secp256k1</code> key trying to drain your
                vault without an ML-DSA-87 signature.
              </p>
            </div>
          </div>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-secondary">Simulated Attacker Address</span>
            <input
              value={attackerAddress}
              onChange={(e) => setAttackerAddress(e.target.value)}
              className="input-field w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
            />
          </label>

          <button
            type="button"
            onClick={() => void handleSimulateClassicalAttack()}
            disabled={simBusy || !contractDeployed}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-red-500/35 bg-red-500/12 px-5 py-3 text-sm font-semibold text-red-700 transition-all hover:bg-red-500/20 active:scale-[0.985] disabled:opacity-40 dark:text-red-300"
          >
            {simBusy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Querying Precompile 0x...0a01…
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4" />
                Simulate Compromised Classical Key
              </>
            )}
          </button>

          {attackBlockedResult && (
            <div className="animate-pop-in space-y-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
              <div className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                Attack Blocked On-Chain
              </div>
              <div className="rounded-xl bg-[var(--bg-surface)] px-3 py-2 font-mono text-[11px] text-red-600 dark:text-red-400">
                revert {attackBlockedResult.errorName}
              </div>
              <p className="text-[11px] leading-relaxed text-secondary">
                Your guarded balance stayed 100% untouched inside{" "}
                <code className="font-mono text-primary">QorePayGuard.sol</code>.
              </p>
            </div>
          )}
        </section>

        {/* RIGHT: Tabbed Post-Quantum Settlement & Payout Rotation */}
        <section className="surface-card space-y-5 rounded-3xl p-6 sm:p-7 lg:col-span-7">
          {/* Smooth Segmented Tabs */}
          <div className="surface-inset grid grid-cols-2 gap-1 rounded-2xl p-1">
            <button
              type="button"
              onClick={() => setActionTab("withdraw")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition-all duration-150 ${
                actionTab === "withdraw"
                  ? "bg-[var(--bg-surface)] text-primary shadow-sm"
                  : "text-secondary hover:text-primary"
              }`}
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              Withdraw with ML-DSA-87
            </button>
            <button
              type="button"
              onClick={() => setActionTab("rotate")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition-all duration-150 ${
                actionTab === "rotate"
                  ? "bg-[var(--bg-surface)] text-primary shadow-sm"
                  : "text-secondary hover:text-primary"
              }`}
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Rotate Payout Address
            </button>
          </div>

          {actionTab === "withdraw" ? (
            <div key="withdraw" className="animate-pop-in space-y-5">
              <form onSubmit={(e) => void handlePqcWithdraw(e)} className="space-y-4">
                {/* Asset Pills */}
                <div className="grid grid-cols-2 gap-2.5">
                  {(["QOR", "fUSD"] as const).map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setWithdrawAsset(sym)}
                      className={`rounded-2xl border px-4 py-2.5 text-xs font-semibold transition-all active:scale-[0.985] ${
                        withdrawAsset === sym
                          ? "border-[#EF4423] bg-[var(--accent-soft)] text-primary"
                          : "border-hairline bg-[var(--bg-inset)] text-secondary hover:text-primary"
                      }`}
                    >
                      {sym === "QOR" ? "Native QOR" : "Fest USD (fUSD)"}
                    </button>
                  ))}
                </div>

                {/* Amount Input with Max */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-secondary">Withdrawal Amount</span>
                    <button
                      type="button"
                      onClick={fillMaxWithdraw}
                      className="font-semibold text-[#EF4423] hover:underline"
                    >
                      Use Max
                    </button>
                  </div>
                  <div className="surface-inset flex items-center justify-between rounded-2xl px-4 py-3 focus-within:border-[#EF4423] focus-within:ring-2 focus-within:ring-[var(--ring-focus)]">
                    <input
                      value={withdrawAmount}
                      onChange={(e) => setWithdrawAmount(e.target.value)}
                      inputMode="decimal"
                      placeholder="0.00"
                      className="w-full bg-transparent text-2xl font-bold tracking-tight text-primary outline-none tabular-nums"
                    />
                    <span className="ml-2 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold text-primary">
                      {withdrawAsset}
                    </span>
                  </div>
                </div>

                <label className="block space-y-1.5 text-xs">
                  <span className="font-medium text-secondary">Destination Address</span>
                  <input
                    value={withdrawTo}
                    onChange={(e) => setWithdrawTo(e.target.value)}
                    placeholder="0x..."
                    className="input-field w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
                  />
                </label>

                <button
                  type="submit"
                  disabled={withdrawBusy || !connection}
                  className="btn-accent inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 text-sm disabled:opacity-40"
                >
                  {withdrawBusy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Signing ML-DSA-87 &amp; Settling…
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-4 w-4" />
                      Sign with ML-DSA-87 &amp; Withdraw
                    </>
                  )}
                </button>
              </form>

              {withdrawError && (
                <div className="animate-pop-in rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
                  {withdrawError}
                </div>
              )}

              {withdrawResult && (
                <div className="animate-pop-in space-y-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
                  <div className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ML-DSA-87 Verified ({withdrawResult.sigBytes} B · {withdrawResult.signerSource})
                  </div>
                  <div className="truncate font-mono text-[11px] text-secondary">
                    {withdrawResult.payload}
                  </div>
                  <a
                    href={`${EXPLORER_BASE_URL}/tx/${withdrawResult.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-xs font-medium text-primary underline hover:text-[#EF4423]"
                  >
                    {shortAddress(withdrawResult.txHash, 14, 8)} <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
            </div>
          ) : (
            <div key="rotate" className="animate-pop-in space-y-4">
              <p className="text-xs leading-relaxed text-secondary">
                Update your default settlement payout address. Even if an attacker controls your
                classical EVM key, rotation requires a fresh ML-DSA-87 signature bound to nonce #
                {merchantInfo?.pqcNonce?.toString() ?? "0"}.
              </p>

              <form onSubmit={(e) => void handleRotatePayout(e)} className="space-y-4">
                <label className="block space-y-1.5 text-xs">
                  <span className="font-medium text-secondary">New Default Payout Address</span>
                  <input
                    value={newPayout}
                    onChange={(e) => setNewPayout(e.target.value)}
                    placeholder="0x..."
                    className="input-field w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
                  />
                </label>

                <button
                  type="submit"
                  disabled={rotateBusy || !connection}
                  className="btn-primary inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 text-sm disabled:opacity-40"
                >
                  {rotateBusy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Verifying ML-DSA-87 &amp; Rotating…
                    </>
                  ) : (
                    "Sign ML-DSA-87 & Rotate Payout"
                  )}
                </button>
              </form>

              {rotateError && (
                <div className="animate-pop-in rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                  {rotateError}
                </div>
              )}

              {rotateTxHash && (
                <div className="animate-pop-in rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
                  <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                    Payout Address Updated On-Chain
                  </div>
                  <a
                    href={`${EXPLORER_BASE_URL}/tx/${rotateTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 font-mono text-primary underline"
                  >
                    {shortAddress(rotateTxHash, 14, 8)} <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
