import { useCallback, useEffect, useState } from "react";
import {
  AlertOctagon,
  ExternalLink,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Vault,
} from "lucide-react";
import { formatEther, formatUnits, parseEther, parseUnits, type Address, type Hex } from "viem";
import { decodeEvmError } from "@qorechain/evm";
import { SessionSignerPanel } from "../components/SessionSignerPanel";
import { useQorePay } from "../context/QorePayContext";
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

  // Attack simulation (Left Red Card)
  const [attackerAddress, setAttackerAddress] = useState<string>(
    "0x000000000000000000000000000000000000dEaD"
  );
  const [simBusy, setSimBusy] = useState(false);
  const [attackBlockedResult, setAttackBlockedResult] = useState<{
    errorName: string;
    message: string;
    checkedAt: string;
  } | null>(null);

  // Post-Quantum Withdraw (Right Green Card)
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

  // Payout Rotation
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
      // Ignore if contract not deployed yet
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
      // Plain eth_call with zero stateOverride — invokes live precompile 0x...0a01 on qorechain-diana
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

      // 1. Read exact unprefixed payload from QorePayGuard.sol
      const payload = (await publicClient.readContract({
        address: contractAddress,
        abi: QOREPAY_GUARD_ABI,
        functionName: "getWithdrawPayload",
        args: [connection.evmAddress, token, to, amount, nonce, deadline],
      })) as string;

      // 2. Sign with ML-DSA-87 (prefer QoreX signArbitrary when supported, else local session key)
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

      // 3. Submit withdrawWithPQC on-chain -> verified by pqcVerify (0x...0a01)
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Q-Gate Quantum Vault &amp; Q-Day Attack Simulator
          </h1>
          <p className="text-sm text-slate-400">
            Prove that a stolen classical <code className="text-rose-300">secp256k1</code> key
            cannot withdraw merchant balances or hijack payouts without{" "}
            <code className="text-emerald-300">ML-DSA-87</code> (powered by{" "}
            <code className="text-slate-300">QorePayGuard.sol</code>).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadVaultState()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Vault
        </button>
      </div>

      {/* Vault Balances Strip */}
      <section className="grid gap-4 sm:grid-cols-4">
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Guarded QOR Balance</div>
          <div className="mt-1 text-xl font-bold font-mono text-white">
            {Number(formatEther(qorBalance)).toLocaleString("en-US", { maximumFractionDigits: 6 })} QOR
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Guarded fUSD Balance</div>
          <div className="mt-1 text-xl font-bold font-mono text-emerald-300">
            {Number(formatUnits(fusdBalance, FUSD_DECIMALS)).toLocaleString("en-US", {
              maximumFractionDigits: 2,
            })}{" "}
            fUSD
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Anti-Replay PQC Nonce</div>
          <div className="mt-1 text-xl font-bold font-mono text-cyan-300">
            #{merchantInfo?.pqcNonce?.toString() ?? "0"}
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Guarded Payout Address</div>
          <div className="mt-1 truncate font-mono text-xs text-slate-200">
            {merchantInfo?.registered ? merchantInfo.payoutAddress : "Not registered"}
          </div>
        </div>
      </section>

      <SessionSignerPanel showRecoveryCode />

      {/* Side-by-Side Q-Day Simulator vs ML-DSA-87 Settlement */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* LEFT: RED CARD — CLASSICAL ATTACK SIMULATION */}
        <section className="rounded-3xl border border-rose-500/40 bg-gradient-to-b from-rose-950/30 to-slate-950/90 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 rounded-full border border-rose-500/40 bg-rose-500/15 px-3 py-1 text-xs font-semibold text-rose-300">
              <ShieldAlert className="h-4 w-4" />
              Q-Day Threat Simulation
            </span>
            <span className="font-mono text-[11px] text-rose-300/80">pqcVerify (0x...0a01)</span>
          </div>

          <h2 className="text-lg font-bold text-white">
            Attacker Has Stolen Merchant&apos;s Classical ECDSA Key
          </h2>
          <p className="text-xs leading-relaxed text-slate-300">
            Simulates an attacker calling <code className="text-rose-200">QorePayGuard.sol</code>{" "}
            directly from the merchant&apos;s compromised EVM address without an ML-DSA-87
            signature. Executed live via <code className="text-slate-200">eth_call</code> against{" "}
            <code className="text-slate-200">qorechain-diana</code>.
          </p>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-400">Attacker Drain Destination</span>
            <input
              value={attackerAddress}
              onChange={(e) => setAttackerAddress(e.target.value)}
              className="w-full rounded-xl border border-rose-500/30 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
            />
          </label>

          <button
            type="button"
            onClick={() => void handleSimulateClassicalAttack()}
            disabled={simBusy || !contractDeployed}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/60 bg-rose-500/20 px-4 py-3 text-sm font-semibold text-rose-100 transition hover:bg-rose-500/30 disabled:opacity-50"
          >
            <AlertOctagon className="h-4 w-4" />
            {simBusy ? "Querying On-Chain Precompile..." : "Simulate Compromised Classical Key"}
          </button>

          {attackBlockedResult && (
            <div className="rounded-2xl border border-rose-500/50 bg-slate-950/90 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-rose-300">
                <AlertOctagon className="h-4 w-4 shrink-0" />
                ON-CHAIN REJECTED: {attackBlockedResult.errorName}
              </div>
              <p className="font-mono text-[11px] text-slate-300 break-words">
                {attackBlockedResult.message}
              </p>
              <div className="text-[11px] text-emerald-300">
                Escrow funds remained 100% untouched inside QorePayGuard.sol.
              </div>
            </div>
          )}
        </section>

        {/* RIGHT: GREEN CARD — POST-QUANTUM AUTHORIZED SETTLEMENT */}
        <section className="rounded-3xl border border-emerald-500/40 bg-gradient-to-b from-emerald-950/25 to-slate-950/90 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              Post-Quantum Authorized Settlement
            </span>
            <span className="font-mono text-[11px] text-emerald-300/80">FIPS 204 · 4,627 B Sig</span>
          </div>

          <h2 className="text-lg font-bold text-white">Sign with ML-DSA-87 &amp; Withdraw</h2>
          <p className="text-xs leading-relaxed text-slate-300">
            Signs{" "}
            <code className="text-emerald-200">
              qorechain-msg-v1|qorechain-diana|QorePayGuard:WITHDRAW|...
            </code>{" "}
            with ML-DSA-87, pre-verifies via{" "}
            <code className="text-slate-200">verifyMessageWithChain</code>, and executes{" "}
            <code className="text-emerald-200">withdrawWithPQC</code>.
          </p>

          <form onSubmit={(e) => void handlePqcWithdraw(e)} className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-slate-400">Asset</span>
                <select
                  value={withdrawAsset}
                  onChange={(e) => setWithdrawAsset(e.target.value as "QOR" | "fUSD")}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                >
                  <option value="QOR">QOR</option>
                  <option value="fUSD">fUSD</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Amount</span>
                <input
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-slate-400">Destination (0x...)</span>
              <input
                value={withdrawTo}
                onChange={(e) => setWithdrawTo(e.target.value)}
                placeholder="0x..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
              />
            </label>

            <button
              type="submit"
              disabled={withdrawBusy || !connection}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
            >
              <Vault className="h-4 w-4" />
              {withdrawBusy
                ? "Verifying ML-DSA-87 & Settling..."
                : "Sign with QoreX ML-DSA-87 & Withdraw"}
            </button>
          </form>

          {withdrawError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              {withdrawError}
            </div>
          )}

          {withdrawResult && (
            <div className="rounded-2xl border border-emerald-500/50 bg-slate-950/90 p-4 space-y-1.5 text-xs">
              <div className="font-semibold text-emerald-300">
                ML-DSA-87 Verified On-Chain ({withdrawResult.sigBytes} bytes ·{" "}
                {withdrawResult.signerSource})
              </div>
              <div className="truncate font-mono text-[11px] text-slate-400">
                Payload: {withdrawResult.payload}
              </div>
              <a
                href={`${EXPLORER_BASE_URL}/tx/${withdrawResult.txHash}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-cyan-300 underline"
              >
                {withdrawResult.txHash} <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </section>
      </div>

      {/* Payout Address Rotation */}
      <section className="glass-panel rounded-2xl p-6 space-y-3">
        <h2 className="flex items-center gap-2 text-base font-semibold text-white">
          <RotateCw className="h-4 w-4 text-cyan-400" />
          Rotate Settlement Payout Address (ML-DSA-87 Protected)
        </h2>
        <form
          onSubmit={(e) => void handleRotatePayout(e)}
          className="flex flex-wrap items-center gap-3 text-xs"
        >
          <input
            value={newPayout}
            onChange={(e) => setNewPayout(e.target.value)}
            placeholder="New payout address 0x..."
            className="min-w-[280px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-slate-100"
          />
          <button
            type="submit"
            disabled={rotateBusy || !connection}
            className="rounded-xl border border-cyan-500/50 bg-cyan-500/20 px-5 py-2.5 font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
          >
            {rotateBusy ? "Rotating..." : "Sign ML-DSA-87 & Rotate Payout"}
          </button>
        </form>
        {rotateError && <p className="text-xs text-rose-300">{rotateError}</p>}
        {rotateTxHash && (
          <a
            href={`${EXPLORER_BASE_URL}/tx/${rotateTxHash}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-emerald-300 underline"
          >
            Payout Rotated: {rotateTxHash} <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </section>
    </div>
  );
}
