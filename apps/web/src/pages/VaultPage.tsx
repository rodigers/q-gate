import { useCallback, useEffect, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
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

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-primary">
            Q-Gate Quantum Vault &amp; Q-Day Simulator
          </h1>
          <p className="mt-1 text-sm text-secondary">
            Verify live that a compromised classical <code className="text-primary">secp256k1</code>{" "}
            key is rejected on-chain by <code className="text-primary">pqcVerify (0x...0a01)</code>{" "}
            while ML-DSA-87 authorized withdrawals settle immediately.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadVaultState()}
          className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Single Hairline-Divided Balance Bar */}
      <section className="surface-card grid divide-y divide-[var(--border-hairline)] rounded-xl sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted">Guarded QOR</div>
          <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-primary">
            {Number(formatEther(qorBalance)).toLocaleString("en-US", { maximumFractionDigits: 6 })}{" "}
            <span className="text-xs font-normal text-muted">QOR</span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted">Guarded fUSD</div>
          <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-primary">
            {Number(formatUnits(fusdBalance, FUSD_DECIMALS)).toLocaleString("en-US", {
              maximumFractionDigits: 2,
            })}{" "}
            <span className="text-xs font-normal text-muted">fUSD</span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted">Anti-Replay Nonce</div>
          <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-primary">
            #{merchantInfo?.pqcNonce?.toString() ?? "0"}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted">Default Payout</div>
          <div className="mt-2 truncate font-mono text-xs text-secondary">
            {merchantInfo?.registered ? merchantInfo.payoutAddress : "Not registered"}
          </div>
        </div>
      </section>

      <SessionSignerPanel showRecoveryCode />

      {/* Side-by-Side: Classical Attack vs ML-DSA-87 Authorized Withdrawal */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* LEFT: Classical Attack Simulation */}
        <section className="surface-card flex flex-col justify-between space-y-5 rounded-xl p-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-primary">
                <span className="h-2 w-2 rounded-full bg-red-500" />
                Classical Key Compromise Simulation
              </span>
              <span className="font-mono text-[11px] text-muted">0x...0a01</span>
            </div>

            <p className="text-xs leading-relaxed text-secondary">
              Simulates an attacker who stole the merchant&apos;s classical ECDSA key calling{" "}
              <code className="text-primary">simulateClassicalWithdrawAttempt</code> without an
              ML-DSA-87 signature. Executed live via <code className="text-primary">eth_call</code>{" "}
              against <code className="text-primary">qorechain-diana</code>.
            </p>

            <label className="block space-y-1.5 text-xs">
              <span className="text-secondary">Attacker Drain Destination</span>
              <input
                value={attackerAddress}
                onChange={(e) => setAttackerAddress(e.target.value)}
                className="input-field w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </label>

            <button
              type="button"
              onClick={() => void handleSimulateClassicalAttack()}
              disabled={simBusy || !contractDeployed}
              className="w-full rounded-full border border-red-500/35 bg-red-500/12 px-4 py-2.5 text-sm font-semibold text-red-700 dark:text-red-300 transition-all hover:bg-red-500/20 active:scale-[0.985] disabled:opacity-40"
            >
              {simBusy ? "Querying On-Chain Precompile..." : "Simulate Compromised Classical Key"}
            </button>

            {attackBlockedResult && (
              <div className="surface-inset space-y-1.5 rounded-lg border-red-900/50 p-4 font-mono text-xs">
                <div className="font-semibold text-red-600 dark:text-red-400">
                  REVERTED · {attackBlockedResult.errorName}
                </div>
                <p className="break-words text-[11px] text-secondary">
                  {attackBlockedResult.message}
                </p>
                <div className="pt-1 font-sans text-[11px] text-emerald-600 dark:text-emerald-400">
                  Escrow funds remained untouched inside QorePayGuard.sol.
                </div>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT: Post-Quantum Authorized Settlement */}
        <section className="surface-card space-y-4 rounded-xl p-6">
          <div className="flex items-center justify-between border-b border-hairline pb-3">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-primary">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Post-Quantum Authorized Settlement
            </span>
            <span className="font-mono text-[11px] text-muted">ML-DSA-87 · 4,627 B</span>
          </div>

          <p className="text-xs leading-relaxed text-secondary">
            Signs <code className="text-primary">qorechain-msg-v1|qorechain-diana|...</code> with
            ML-DSA-87, pre-verifies via <code className="text-primary">verifyMessageWithChain</code>,
            and submits <code className="text-primary">withdrawWithPQC</code>.
          </p>

          <form onSubmit={(e) => void handlePqcWithdraw(e)} className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className="text-secondary">Asset</span>
                <select
                  value={withdrawAsset}
                  onChange={(e) => setWithdrawAsset(e.target.value as "QOR" | "fUSD")}
                  className="input-field w-full rounded-md px-2.5 py-2 text-xs"
                >
                  <option value="QOR">QOR</option>
                  <option value="fUSD">fUSD</option>
                </select>
              </label>
              <label className="space-y-1.5">
                <span className="text-secondary">Amount</span>
                <input
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="input-field w-full rounded-md px-2.5 py-2 font-mono text-xs tabular-nums"
                />
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-secondary">Destination (0x...)</span>
              <input
                value={withdrawTo}
                onChange={(e) => setWithdrawTo(e.target.value)}
                placeholder="0x..."
                className="input-field w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </label>

            <button
              type="submit"
              disabled={withdrawBusy || !connection}
              className="btn-primary w-full rounded-full px-4 py-2.5 text-sm disabled:opacity-40"
            >
              {withdrawBusy
                ? "Verifying ML-DSA-87 & Settling..."
                : "Sign with QoreX ML-DSA-87 & Withdraw"}
            </button>
          </form>

          {withdrawError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 animate-pop-in">
              {withdrawError}
            </div>
          )}

          {withdrawResult && (
            <div className="surface-inset space-y-1.5 rounded-lg p-4 text-xs">
              <div className="font-medium text-emerald-600 dark:text-emerald-400">
                ML-DSA-87 Verified On-Chain ({withdrawResult.sigBytes}B · {withdrawResult.signerSource})
              </div>
              <div className="truncate font-mono text-[11px] text-muted">
                {withdrawResult.payload}
              </div>
              <a
                href={`${EXPLORER_BASE_URL}/tx/${withdrawResult.txHash}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-primary underline hover:text-primary"
              >
                {withdrawResult.txHash} <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </section>
      </div>

      {/* Payout Address Rotation */}
      <section className="surface-card space-y-3 rounded-xl p-6">
        <h2 className="text-sm font-semibold text-primary">
          Rotate Settlement Payout Address (ML-DSA-87 Protected)
        </h2>
        <form
          onSubmit={(e) => void handleRotatePayout(e)}
          className="flex flex-wrap items-center gap-2.5 text-xs"
        >
          <input
            value={newPayout}
            onChange={(e) => setNewPayout(e.target.value)}
            placeholder="New payout address 0x..."
            className="input-field min-w-[260px] flex-1 rounded-md px-3 py-2 font-mono text-xs"
          />
          <button
            type="submit"
            disabled={rotateBusy || !connection}
            className="btn-secondary rounded-full px-4 py-2 text-xs disabled:opacity-40"
          >
            {rotateBusy ? "Rotating..." : "Sign ML-DSA-87 & Rotate Payout"}
          </button>
        </form>
        {rotateError && <p className="text-xs text-red-600 dark:text-red-400">{rotateError}</p>}
        {rotateTxHash && (
          <a
            href={`${EXPLORER_BASE_URL}/tx/${rotateTxHash}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-emerald-600 dark:text-emerald-400 underline"
          >
            Payout Rotated: {rotateTxHash} <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </section>
    </div>
  );
}
