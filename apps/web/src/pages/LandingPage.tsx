import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { useQorePay } from "../context/QorePayContext";
import {
  EXPLORER_BASE_URL,
  FUSD_ADDRESS,
  PQC_KEY_STATUS_ADDRESS,
  PQC_VERIFY_ADDRESS,
} from "../lib/contract";
import { DIANA_DEPLOYMENT } from "../lib/deployment";

export function LandingPage({ navigate }: { navigate: (path: string) => void }) {
  const { publicClient, contractAddress } = useQorePay();
  const [blockNumber, setBlockNumber] = useState<string>("—");

  useEffect(() => {
    let active = true;
    publicClient
      .getBlockNumber()
      .then((bn) => {
        if (active) setBlockNumber(bn.toLocaleString("en-US"));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [publicClient]);

  const hasLiveDeploy = !/^0x0+$/.test(contractAddress);

  return (
    <div className="space-y-16">
      {/* Asymmetric Editorial Hero + Live On-Chain Spec Card */}
      <section className="grid gap-10 pt-4 lg:grid-cols-12 lg:items-start">
        <div className="space-y-6 lg:col-span-7">
          <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-[50px] sm:leading-[1.08]">
            Post-quantum payment settlement for QoreChain merchants.
          </h1>

          <p className="max-w-xl text-[15px] leading-relaxed text-zinc-400">
            Standard EVM gateways release funds to anyone holding a merchant&apos;s classical{" "}
            <code className="text-zinc-200">secp256k1</code> key.{" "}
            <span className="text-zinc-100 font-medium">Q-Gate</span> locks every withdrawal and
            payout change behind on-chain <span className="text-zinc-100">ML-DSA-87</span>{" "}
            precompile verification and seals invoice metadata client-side with{" "}
            <span className="text-zinc-100">ML-KEM-1024</span>.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate("/merchant")}
              className="btn-primary inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-sm"
            >
              Open Merchant Portal
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate("/vault")}
              className="btn-secondary rounded-md px-4 py-2.5 text-sm"
            >
              Simulate Classical Key Leak
            </button>
            <button
              type="button"
              onClick={() =>
                navigate(
                  DIANA_DEPLOYMENT.nativeHybridProofTxHash
                    ? `/verify/${DIANA_DEPLOYMENT.nativeHybridProofTxHash}`
                    : "/verify"
                )
              }
              className="px-2 py-2.5 text-sm text-zinc-400 underline decoration-zinc-700 underline-offset-4 transition hover:text-white hover:decoration-zinc-400"
            >
              Wallet-free verifier
            </button>
          </div>
        </div>

        {/* Live Contract & Network Ledger Card */}
        <aside className="surface-card rounded-xl p-5 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-[#1E1E24] pb-3.5">
            <span className="text-xs font-medium text-zinc-300">Live Deployment · qorechain-diana</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-zinc-300 tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />#{blockNumber}
            </span>
          </div>

          <dl className="divide-y divide-[#1A1A20] text-xs">
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-zinc-500">Contract (QorePayGuard)</dt>
              <dd className="font-mono text-zinc-200">
                {hasLiveDeploy ? (
                  <a
                    href={`${EXPLORER_BASE_URL}/address/${contractAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:text-white hover:underline"
                  >
                    {contractAddress.slice(0, 10)}…{contractAddress.slice(-6)}
                    <ArrowUpRight className="h-3 w-3 text-zinc-500" />
                  </a>
                ) : (
                  "Unconfigured"
                )}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-zinc-500">pqcVerify Precompile</dt>
              <dd className="font-mono text-zinc-300">
                {PQC_VERIFY_ADDRESS.slice(0, 10)}…{PQC_VERIFY_ADDRESS.slice(-6)}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-zinc-500">pqcKeyStatus Precompile</dt>
              <dd className="font-mono text-zinc-300">
                {PQC_KEY_STATUS_ADDRESS.slice(0, 10)}…{PQC_KEY_STATUS_ADDRESS.slice(-6)}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-zinc-500">Settlement Assets</dt>
              <dd className="font-mono text-zinc-200">
                QOR (18) ·{" "}
                <a
                  href={`${EXPLORER_BASE_URL}/address/${FUSD_ADDRESS}`}
                  target="_blank"
                  rel="noreferrer"
                  className="underline decoration-zinc-700 underline-offset-2 hover:text-white"
                >
                  fUSD (6)
                </a>
              </dd>
            </div>

            {DIANA_DEPLOYMENT.withdrawWithPqcTxHash &&
              !/^0x0+$/.test(DIANA_DEPLOYMENT.withdrawWithPqcTxHash) && (
                <div className="flex items-center justify-between gap-4 pt-3">
                  <dt className="text-zinc-500">Verified ML-DSA-87 Withdraw</dt>
                  <dd className="font-mono">
                    <button
                      type="button"
                      onClick={() => navigate(`/verify/${DIANA_DEPLOYMENT.withdrawWithPqcTxHash}`)}
                      className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                    >
                      {DIANA_DEPLOYMENT.withdrawWithPqcTxHash.slice(0, 10)}…
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </dd>
                </div>
              )}
          </dl>
        </aside>
      </section>

      {/* Hairline Architectural Specification (Zero Bento / Icon Clutter) */}
      <section className="grid gap-8 border-t border-[#1E1E24] pt-10 md:grid-cols-3">
        <div className="space-y-2.5">
          <div className="font-mono text-xs text-zinc-500">01 / ENCRYPTED INVOICING</div>
          <h2 className="text-base font-semibold text-white">Client-side QoreSeal (FIPS 203)</h2>
          <p className="text-sm leading-relaxed text-zinc-400">
            Line items, order references, and delivery notes are sealed locally using{" "}
            <code className="text-zinc-300">@qorechain/qoreseal</code> (ML-KEM-1024 + X25519). Only
            the <code className="text-zinc-300">keccak256</code> integrity digest is stored on-chain.
          </p>
        </div>

        <div className="space-y-2.5">
          <div className="font-mono text-xs text-zinc-500">02 / QUANTUM-LOCKED ESCROW</div>
          <h2 className="text-base font-semibold text-white">On-chain ML-DSA-87 (FIPS 204)</h2>
          <p className="text-sm leading-relaxed text-zinc-400">
            Customer payments credit per-merchant guarded balances. Withdrawals and payout rotations
            require a 4,627-byte ML-DSA-87 signature verified by{" "}
            <code className="text-zinc-300">0x...0a01</code> with monotonic nonces and deadlines.
          </p>
        </div>

        <div className="space-y-2.5">
          <div className="font-mono text-xs text-zinc-500">03 / ZERO-TRUST AUDIT</div>
          <h2 className="text-base font-semibold text-white">Dual-RPC Browser Consensus</h2>
          <p className="text-sm leading-relaxed text-zinc-400">
            Auditors and buyers verify settlement finality and{" "}
            <code className="text-zinc-300">PQCHybridSignature</code> receipts without a wallet by
            cross-checking both public <code className="text-zinc-300">qorechain-diana</code> nodes
            in parallel.
          </p>
        </div>
      </section>
    </div>
  );
}
