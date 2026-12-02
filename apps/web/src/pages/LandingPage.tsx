import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  ArchitecturalGateSvg,
  DualRpcMonolithSvg,
  Reveal,
} from "../components/ArchitecturalVisuals";
import { useQorePay } from "../context/QorePayContext";
import {
  EXPLORER_BASE_URL,
  FUSD_ADDRESS,
  PQC_KEY_STATUS_ADDRESS,
  PQC_VERIFY_ADDRESS,
} from "../lib/contract";
import { DIANA_DEPLOYMENT } from "../lib/deployment";

const PROTOCOL_STEPS = [
  {
    index: "01",
    tag: "SEAL",
    title: "Client-Side QoreSeal (ML-KEM-1024)",
    summary:
      "Line items, customer references, and fulfillment notes are encrypted locally in the browser using @qorechain/qoreseal (FIPS 203 ML-KEM-1024 + X25519). Plaintext never touches the chain — only the keccak256 integrity hash is anchored.",
    metricLabel: "CIPHER SUITE",
    metricValue: "ML-KEM-1024 + X25519 · AES-GCM",
    detail: "0 bytes of invoice PII exposed on-chain",
  },
  {
    index: "02",
    tag: "PAY",
    title: "Non-Custodial Checkout (QOR & fUSD)",
    summary:
      "Share a deterministic payment link or QR code. Buyers settle in native QOR (18 decimals) or testnet fUSD (6 decimals) directly into QorePayGuard.sol, crediting the merchant's isolated guarded balance.",
    metricLabel: "SETTLEMENT CONTRACT",
    metricValue: "QorePayGuard.sol · EVM 9800",
    detail: "Zero custodial intermediary · instant finality",
  },
  {
    index: "03",
    tag: "GUARD",
    title: "On-Chain ML-DSA-87 Gate (0x...0a01)",
    summary:
      "A compromised classical secp256k1 key cannot withdraw funds or rotate payout addresses. Every sensitive settlement action requires a 4,627-byte FIPS 204 ML-DSA-87 signature verified by QoreChain's native precompile with monotonic nonces and deadlines.",
    metricLabel: "PRECOMPILE PAIR",
    metricValue: "0x...0a01 (pqcVerify) · 0x...0a02 (pqcKeyStatus)",
    detail: "4,627-byte lattice signature · replay-protected",
  },
  {
    index: "04",
    tag: "AUDIT",
    title: "Wallet-Free Dual-RPC Consensus",
    summary:
      "Auditors, merchants, and payers inspect receipt finality and PQCHybridSignature proofs without installing a wallet. The browser queries both public qorechain-diana nodes in parallel and confirms identical state hashes.",
    metricLabel: "CONSENSUS NODES",
    metricValue: "api-testnet.qore.host + api-testnet-2.qore.host",
    detail: "Zero-trust browser verification",
  },
] as const;

export function LandingPage({ navigate }: { navigate: (path: string) => void }) {
  const { publicClient, contractAddress } = useQorePay();
  const [blockNumber, setBlockNumber] = useState<string>("—");
  const [scrollY, setScrollY] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [activeStep, setActiveStep] = useState(0);
  const [simMode, setSimMode] = useState<"classical" | "pqc">("classical");
  const stepRefs = useRef<Array<HTMLDivElement | null>>([]);

  // Fetch live qorechain-diana block height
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

  // Smooth scroll progress & subtle hero parallax
  useEffect(() => {
    if (typeof window === "undefined") return;
    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        const y = window.scrollY || 0;
        const maxScroll = Math.max(
          1,
          document.documentElement.scrollHeight - window.innerHeight
        );
        setScrollY(y);
        setScrollProgress(Math.min(1, Math.max(0, y / maxScroll)));
        rafId = 0;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Scrollytelling step observer
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = Number((entry.target as HTMLElement).dataset.stepIndex);
            if (!Number.isNaN(idx)) setActiveStep(idx);
          }
        }
      },
      { rootMargin: "-35% 0px -45% 0px", threshold: 0.05 }
    );

    stepRefs.current.forEach((node) => {
      if (node) observer.observe(node);
    });
    return () => observer.disconnect();
  }, []);

  const hasLiveDeploy = !/^0x0+$/.test(contractAddress);

  const liveProofs = [
    {
      label: "Contract Deployment",
      detail: "QorePayGuard.sol · Block #11,168,136",
      hash: DIANA_DEPLOYMENT.deployTxHash,
      kind: "explorer" as const,
      badge: "EVM 9800",
    },
    {
      label: "Native Hybrid Proof",
      detail: "PQCHybridSignature · pqc_hybrid_verify",
      hash: DIANA_DEPLOYMENT.nativeHybridProofTxHash,
      kind: "verify" as const,
      badge: "DUAL-RPC",
    },
    {
      label: "Merchant Registration",
      detail: "registerMerchant · PQC vault activated",
      hash: DIANA_DEPLOYMENT.registerMerchantTxHash,
      kind: "explorer" as const,
      badge: "MERCHANT",
    },
    {
      label: "Encrypted Invoice Anchor",
      detail: "createInvoice · keccak256(QoreSeal)",
      hash: DIANA_DEPLOYMENT.createInvoiceTxHash,
      kind: "explorer" as const,
      badge: "SEALED",
    },
    {
      label: "Merchant Payment Settlement",
      detail: "payInvoice · 0.01 QOR guarded escrow",
      hash: DIANA_DEPLOYMENT.payInvoiceTxHash,
      kind: "explorer" as const,
      badge: "PAID",
    },
    {
      label: "ML-DSA-87 Guarded Withdrawal",
      detail: "withdrawWithPQC · 4,627B precompile check",
      hash: DIANA_DEPLOYMENT.withdrawWithPqcTxHash,
      kind: "verify" as const,
      badge: "FIPS 204",
    },
  ].filter((row) => row.hash && !/^0x0+$/.test(row.hash));

  return (
    <div className="relative">
      {/* Subtle 2px Vermilion Scroll Progress Hairline */}
      <div
        className="fixed left-0 top-0 z-50 h-[2px] bg-[#EF4423] transition-[width] duration-75 ease-out"
        style={{ width: `${(scrollProgress * 100).toFixed(2)}%` }}
        aria-hidden="true"
      />

      {/* =====================================================================
          CHAPTER 01 — MONUMENTAL ARCHITECTURAL HERO
      ====================================================================== */}
      <section className="relative border-b border-[#232329]">
        <div className="mx-auto max-w-6xl px-4 pb-16 pt-14 sm:px-6 lg:pb-24 lg:pt-24">
          <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
            {/* Hero Copy */}
            <div className="space-y-8 lg:col-span-7">
              <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-zinc-400">
                POST-QUANTUM PAYMENT GATEWAY · ML-DSA-87 · QORECHAIN
              </div>

              <h1 className="text-5xl font-extrabold leading-[0.98] tracking-[-0.04em] text-[#F4F4F2] sm:text-7xl">
                Q-Gate
                <span
                  className="ml-1.5 inline-block h-3.5 w-3.5 bg-[#EF4423] sm:h-4.5 sm:w-4.5"
                  aria-hidden="true"
                />
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-zinc-400 sm:text-[18px] sm:leading-[1.65]">
                Non-custodial payment links and encrypted invoicing built for the post-quantum era.
                Every withdrawal and payout rotation is enforced on-chain by QoreChain&apos;s{" "}
                <span className="text-[#F4F4F2]">ML-DSA-87</span> precompile — even if a
                merchant&apos;s classical <code className="text-zinc-200">secp256k1</code> key is
                compromised.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <button
                  type="button"
                  onClick={() => navigate("/merchant")}
                  className="btn-primary inline-flex items-center gap-2 rounded-md px-5 py-3 text-sm"
                >
                  Open Merchant Portal
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/vault")}
                  className="btn-secondary rounded-md px-5 py-3 text-sm"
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
                  className="px-2 py-3 text-sm text-zinc-400 underline decoration-zinc-700 underline-offset-4 transition hover:text-[#F4F4F2] hover:decoration-zinc-400"
                >
                  Wallet-free verifier
                </button>
              </div>
            </div>

            {/* Animated Architectural Wireframe Gate */}
            <div className="lg:col-span-5">
              <div className="mx-auto max-w-[440px] lg:max-w-none">
                <ArchitecturalGateSvg scrollOffset={scrollY} />
              </div>
            </div>
          </div>

          {/* Quiet Live Network Specification Bar */}
          <div className="mt-16 grid grid-cols-2 gap-6 border-t border-[#232329] pt-8 sm:grid-cols-4">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                NETWORK HEIGHT
              </div>
              <div className="mt-1.5 flex items-center gap-2 font-mono text-sm text-[#F4F4F2] tabular-nums">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />#{blockNumber}
              </div>
            </div>

            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                LIVE CONTRACT
              </div>
              <div className="mt-1.5 font-mono text-sm text-[#F4F4F2]">
                {hasLiveDeploy ? (
                  <a
                    href={`${EXPLORER_BASE_URL}/address/${contractAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                  >
                    {contractAddress.slice(0, 8)}…{contractAddress.slice(-4)}
                    <ArrowUpRight className="h-3.5 w-3.5 text-zinc-500" />
                  </a>
                ) : (
                  "Unconfigured"
                )}
              </div>
            </div>

            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                SIGNING GUARD
              </div>
              <div className="mt-1.5 font-mono text-sm text-[#F4F4F2]">ML-DSA-87 · 4,627 B</div>
            </div>

            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                INVOICE ENCRYPTION
              </div>
              <div className="mt-1.5 font-mono text-sm text-[#F4F4F2]">ML-KEM-1024 · FIPS 203</div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 02 — THE THESIS / CLASSICAL VS POST-QUANTUM CONTRAST
      ====================================================================== */}
      <section className="border-b border-[#232329] bg-[#0E0E10]">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <Reveal>
            <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">
              01 / THE THREAT MODEL
            </div>
            <h2 className="mt-4 max-w-3xl text-3xl font-semibold leading-[1.15] text-[#F4F4F2] sm:text-5xl">
              A leaked <span className="font-mono font-medium text-zinc-300">secp256k1</span> key
              drains a standard EVM gateway in a single block.
            </h2>
            <p className="mt-6 max-w-2xl text-[15px] leading-relaxed text-zinc-400">
              On classical EVM networks, merchant escrow ownership collapses to a single elliptic
              curve signature. Harvest-now-decrypt-later adversaries also archive plaintext invoice
              metadata forever. Q-Gate separates daily checkout ergonomics from post-quantum vault
              authority.
            </p>
          </Reveal>

          <div className="mt-14 grid gap-px border border-[#232329] bg-[#232329] md:grid-cols-2">
            {/* Classical Column */}
            <Reveal delay={1} className="bg-[#111112] p-8 sm:p-10">
              <div className="flex items-center justify-between border-b border-[#232329] pb-4">
                <span className="font-mono text-xs uppercase tracking-wider text-zinc-500">
                  Classical EVM Gateway
                </span>
                <span className="font-mono text-[11px] text-zinc-500">SINGLE POINT OF FAILURE</span>
              </div>
              <dl className="mt-6 space-y-5 text-sm">
                <div>
                  <dt className="font-mono text-[11px] text-zinc-500">WITHDRAWAL AUTHORITY</dt>
                  <dd className="mt-1 text-zinc-400">
                    Single ECDSA <code className="text-zinc-300">secp256k1</code> transaction —
                    vulnerable to Shor&apos;s algorithm and hot-wallet exfiltration.
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] text-zinc-500">INVOICE METADATA</dt>
                  <dd className="mt-1 text-zinc-400">
                    Stored in plaintext on-chain or on centralized merchant databases.
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] text-zinc-500">RECEIPT AUDIT</dt>
                  <dd className="mt-1 text-zinc-400">
                    Relies on a single RPC endpoint or proprietary block explorer API.
                  </dd>
                </div>
              </dl>
            </Reveal>

            {/* Q-Gate Column */}
            <Reveal delay={2} className="bg-[#151517] p-8 sm:p-10">
              <div className="flex items-center justify-between border-b border-[#2A2A30] pb-4">
                <span className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#F4F4F2]">
                  <span className="h-2 w-2 bg-[#EF4423]" />
                  Q-Gate Post-Quantum Escrow
                </span>
                <span className="font-mono text-[11px] text-emerald-400">FIPS 203 + FIPS 204</span>
              </div>
              <dl className="mt-6 space-y-5 text-sm">
                <div>
                  <dt className="font-mono text-[11px] text-zinc-400">WITHDRAWAL AUTHORITY</dt>
                  <dd className="mt-1 text-zinc-200">
                    Enforced on-chain by <code className="text-white">pqcVerify (0x...0a01)</code>{" "}
                    and <code className="text-white">pqcKeyStatus (0x...0a02)</code> using 4,627-byte
                    ML-DSA-87 lattice signatures.
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] text-zinc-400">INVOICE METADATA</dt>
                  <dd className="mt-1 text-zinc-200">
                    Client-side QoreSeal (ML-KEM-1024 + X25519). Only the{" "}
                    <code className="text-white">keccak256</code> integrity digest touches the chain.
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] text-zinc-400">RECEIPT AUDIT</dt>
                  <dd className="mt-1 text-zinc-200">
                    Wallet-free Dual-RPC browser verification cross-checking both public{" "}
                    <code className="text-white">qorechain-diana</code> nodes in parallel.
                  </dd>
                </div>
              </dl>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 03 — STICKY SCROLLYTELLING: ANATOMY OF A PAYMENT
      ====================================================================== */}
      <section className="border-b border-[#232329]">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <Reveal>
            <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">
              02 / PROTOCOL ARCHITECTURE
            </div>
            <h2 className="mt-4 max-w-2xl text-3xl font-semibold leading-[1.12] text-[#F4F4F2] sm:text-5xl">
              Four cryptographic layers from invoice creation to final settlement.
            </h2>
          </Reveal>

          <div className="mt-16 grid gap-12 lg:grid-cols-12 lg:items-start">
            {/* Sticky Left Architectural Index */}
            <div className="lg:sticky lg:top-28 lg:col-span-5">
              <div className="border border-[#252529] bg-[#141416] p-6 sm:p-8">
                <div className="flex items-center justify-between border-b border-[#232329] pb-4">
                  <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-400">
                    EXECUTION PIPELINE
                  </span>
                  <span className="font-mono text-xs text-[#F4F4F2] tabular-nums">
                    {PROTOCOL_STEPS[activeStep]?.index} / 04
                  </span>
                </div>

                {/* Vertical Stepped Pipeline Visual */}
                <div className="mt-6 space-y-2">
                  {PROTOCOL_STEPS.map((step, idx) => {
                    const isCurrent = idx === activeStep;
                    return (
                      <button
                        key={step.index}
                        type="button"
                        onClick={() => {
                          setActiveStep(idx);
                          stepRefs.current[idx]?.scrollIntoView({
                            behavior: "smooth",
                            block: "center",
                          });
                        }}
                        className={`flex w-full items-center justify-between border px-4 py-3.5 text-left transition-all duration-300 ${
                          isCurrent
                            ? "border-[#3B3B44] bg-[#1A1A1E] text-[#F4F4F2]"
                            : "border-transparent bg-transparent text-zinc-500 hover:border-[#232329] hover:text-zinc-300"
                        }`}
                      >
                        <div className="flex items-center gap-3.5">
                          <span
                            className={`h-2 w-2 transition-colors duration-300 ${
                              isCurrent ? "bg-[#EF4423]" : "bg-zinc-700"
                            }`}
                          />
                          <span className="font-mono text-xs">{step.index}</span>
                          <span className="text-sm font-medium">{step.tag}</span>
                        </div>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {isCurrent ? "ACTIVE" : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Active Layer Telemetry Readout */}
                <div className="mt-6 border-t border-[#232329] pt-5">
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                    {PROTOCOL_STEPS[activeStep]?.metricLabel}
                  </div>
                  <div className="mt-1.5 font-mono text-xs text-[#F4F4F2]">
                    {PROTOCOL_STEPS[activeStep]?.metricValue}
                  </div>
                  <div className="mt-2 text-xs text-zinc-400">
                    {PROTOCOL_STEPS[activeStep]?.detail}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Scrolling Chapters */}
            <div className="space-y-12 lg:col-span-7 lg:space-y-20">
              {PROTOCOL_STEPS.map((step, idx) => (
                <div
                  key={step.index}
                  ref={(el) => {
                    stepRefs.current[idx] = el;
                  }}
                  data-step-index={idx}
                  className={`border-l-2 pl-6 transition-all duration-500 sm:pl-8 ${
                    activeStep === idx
                      ? "border-[#EF4423] opacity-100"
                      : "border-[#252529] opacity-65 hover:opacity-95"
                  }`}
                >
                  <div className="font-mono text-xs text-zinc-500">
                    {step.index} / {step.tag}
                  </div>
                  <h3 className="mt-2.5 text-2xl font-semibold text-[#F4F4F2] sm:text-3xl">
                    {step.title}
                  </h3>
                  <p className="mt-4 text-[15px] leading-relaxed text-zinc-400">{step.summary}</p>
                  <div className="mt-5 inline-flex items-center gap-2 border border-[#252529] bg-[#151518] px-3 py-1.5 font-mono text-[11px] text-zinc-300">
                    <span className="h-1.5 w-1.5 bg-[#EF4423]" />
                    {step.metricValue}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 04 — BESPOKE ARTWORK + INTERACTIVE ATTACK SIMULATION PREVIEW
      ====================================================================== */}
      <section className="border-b border-[#232329] bg-[#141414]">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            {/* Bespoke Architectural QoreSeal Artwork */}
            <Reveal className="lg:col-span-6">
              <div className="overflow-hidden border border-[#26262A] bg-[#141414]">
                <img
                  src="/art-seal.jpg"
                  alt="Architectural isometric diagram of Q-Gate ML-KEM-1024 QoreSeal cryptographic envelope"
                  className="h-auto w-full object-cover transition-transform duration-700 hover:scale-[1.02]"
                  loading="lazy"
                />
              </div>
              <div className="mt-3 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                <span>FIG 01 — QORESEAL ENVELOPE (ML-KEM-1024)</span>
                <span>FIPS 203 + KECCAK256</span>
              </div>
            </Reveal>

            {/* Interactive Classical Key Leak vs ML-DSA-87 Comparison */}
            <Reveal delay={1} className="space-y-6 lg:col-span-6">
              <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">
                03 / LIVE SECURITY PROOF
              </div>
              <h2 className="text-3xl font-semibold leading-[1.14] text-[#F4F4F2] sm:text-4xl">
                Test what happens when a classical key leaks.
              </h2>
              <p className="text-[15px] leading-relaxed text-zinc-400">
                Toggle between a classical attacker holding the merchant&apos;s{" "}
                <code className="text-zinc-200">secp256k1</code> private key and an authorized
                post-quantum withdrawal signed with <span className="text-[#F4F4F2]">ML-DSA-87</span>
                . Both paths are executable live against our deployed{" "}
                <code className="text-zinc-200">qorechain-diana</code> contract.
              </p>

              {/* Clean Segmented Toggle */}
              <div className="inline-flex border border-[#2A2A30] bg-[#101012] p-1">
                <button
                  type="button"
                  onClick={() => setSimMode("classical")}
                  className={`px-3.5 py-2 font-mono text-xs transition ${
                    simMode === "classical"
                      ? "bg-[#232328] text-[#F4F4F2]"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  Classical Key Leak
                </button>
                <button
                  type="button"
                  onClick={() => setSimMode("pqc")}
                  className={`px-3.5 py-2 font-mono text-xs transition ${
                    simMode === "pqc"
                      ? "bg-[#232328] text-[#F4F4F2]"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  ML-DSA-87 Authorized
                </button>
              </div>

              {/* Terminal Spec Output */}
              <div className="border border-[#26262C] bg-[#0D0D0F] p-5 font-mono text-xs">
                {simMode === "classical" ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-[#222227] pb-2.5">
                      <span className="inline-flex items-center gap-2 text-[#EF4423]">
                        <ShieldAlert className="h-4 w-4" />
                        ATTACK REVERTED ON-CHAIN
                      </span>
                      <span className="text-zinc-500">secp256k1 only</span>
                    </div>
                    <div className="space-y-1.5 text-zinc-400">
                      <div>
                        <span className="text-zinc-600">$</span> call{" "}
                        <span className="text-zinc-200">simulateClassicalWithdrawAttempt()</span>
                      </div>
                      <div className="text-[#EF4423]">
                        revert ClassicalKeyInsufficientForPQCAction(merchant)
                      </div>
                      <div className="text-zinc-500">
                        Result: 0 QOR / 0 fUSD moved. Vault balance remains intact.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-[#222227] pb-2.5">
                      <span className="inline-flex items-center gap-2 text-emerald-400">
                        <ShieldCheck className="h-4 w-4" />
                        PRECOMPILE VERIFIED
                      </span>
                      <span className="text-zinc-500">ML-DSA-87 · 4,627 B</span>
                    </div>
                    <div className="space-y-1.5 text-zinc-400">
                      <div>
                        <span className="text-zinc-600">$</span> call{" "}
                        <span className="text-zinc-200">withdrawWithPQC(token, amount, sig)</span>
                      </div>
                      <div className="text-emerald-400">
                        0x...0a01 pqcVerify(pubkey, msg, sig) → true
                      </div>
                      <div className="text-zinc-500">
                        Nonce incremented · funds released to merchant payout address.
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => navigate("/vault")}
                  className="btn-primary inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-sm"
                >
                  Run Live Attack Simulation in Vault
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 05 — VERIFIED ON-CHAIN PROOFS LEDGER (qorechain-diana)
      ====================================================================== */}
      <section className="border-b border-[#232329] bg-[#111112]">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <Reveal className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">
                04 / LIVE TESTNET EVIDENCE
              </div>
              <h2 className="mt-4 text-3xl font-semibold text-[#F4F4F2] sm:text-4xl">
                Every claim is backed by a live transaction on{" "}
                <span className="font-mono text-zinc-300">qorechain-diana</span>.
              </h2>
            </div>
            <div className="font-mono text-xs text-zinc-500">
              Precompiles: {PQC_VERIFY_ADDRESS.slice(0, 8)}…0a01 ·{" "}
              {PQC_KEY_STATUS_ADDRESS.slice(0, 8)}…0a02
            </div>
          </Reveal>

          <Reveal delay={1} className="mt-12 overflow-hidden border border-[#232329]">
            <div className="divide-y divide-[#232329]">
              {liveProofs.map((proof) => {
                const isVerify = proof.kind === "verify";
                return (
                  <div
                    key={proof.label}
                    className="group flex flex-wrap items-center justify-between gap-4 bg-[#141416] px-5 py-4 transition hover:bg-[#19191D] sm:px-6"
                  >
                    <div className="min-w-[220px]">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-[10px] tracking-wider text-zinc-400 border border-[#2A2A32] bg-[#111113] px-1.5 py-0.5">
                          {proof.badge}
                        </span>
                        <span className="text-sm font-medium text-[#F4F4F2]">{proof.label}</span>
                      </div>
                      <div className="mt-1 font-mono text-xs text-zinc-500">{proof.detail}</div>
                    </div>

                    <div className="flex items-center gap-4">
                      <code className="font-mono text-xs text-zinc-300">
                        {proof.hash.slice(0, 12)}…{proof.hash.slice(-8)}
                      </code>
                      {isVerify ? (
                        <button
                          type="button"
                          onClick={() => navigate(`/verify/${proof.hash}`)}
                          className="inline-flex items-center gap-1 font-mono text-xs text-[#F4F4F2] underline decoration-zinc-600 underline-offset-4 transition hover:decoration-[#EF4423]"
                        >
                          Verify Dual-RPC
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <a
                          href={`${EXPLORER_BASE_URL}/tx/${proof.hash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs text-zinc-300 underline decoration-zinc-700 underline-offset-4 transition hover:text-[#F4F4F2]"
                        >
                          Explorer
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Reveal>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 font-mono text-xs text-zinc-500">
            <span>
              Settlement assets: Native QOR (18) ·{" "}
              <a
                href={`${EXPLORER_BASE_URL}/address/${FUSD_ADDRESS}`}
                target="_blank"
                rel="noreferrer"
                className="text-zinc-300 underline decoration-zinc-700 underline-offset-2 hover:text-white"
              >
                Fest USD / fUSD (6)
              </a>
            </span>
            <span>Deployer: {DIANA_DEPLOYMENT.deployerQor}</span>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 06 — DUAL-RPC ZERO-TRUST CONSENSUS
      ====================================================================== */}
      <section className="border-b border-[#232329] bg-[#0E0E10]">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <Reveal className="space-y-6 lg:col-span-6">
              <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">
                05 / WALLET-FREE VERIFICATION
              </div>
              <h2 className="text-3xl font-semibold leading-[1.14] text-[#F4F4F2] sm:text-4xl">
                Verify post-quantum receipts across two independent nodes.
              </h2>
              <p className="text-[15px] leading-relaxed text-zinc-400">
                Auditors and customers shouldn&apos;t have to install a browser wallet or trust a
                single API to confirm a payment. Paste any transaction hash or invoice ID and Q-Gate
                queries <code className="text-zinc-200">api-testnet.qore.host</code> and{" "}
                <code className="text-zinc-200">api-testnet-2.qore.host</code> simultaneously,
                confirming matching block heights, execution status, and{" "}
                <code className="text-zinc-200">PQCHybridSignature</code> posture.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      DIANA_DEPLOYMENT.nativeHybridProofTxHash
                        ? `/verify/${DIANA_DEPLOYMENT.nativeHybridProofTxHash}`
                        : "/verify"
                    )
                  }
                  className="btn-secondary inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-sm"
                >
                  Open Dual-RPC Verifier
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </Reveal>

            <Reveal delay={1} className="lg:col-span-6">
              <div className="relative overflow-hidden border border-[#252529] bg-[#141414] p-6 sm:p-8">
                <div className="relative">
                  <DualRpcMonolithSvg />
                  {/* Subtle animated verification pulse bar */}
                  <div className="mt-4 h-[1px] w-full overflow-hidden bg-[#252529]">
                    <div className="signal-beam h-full w-1/3 bg-[#EF4423]" />
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 07 — CLOSING ARCHITECTURAL CTA BAND
      ====================================================================== */}
      <section className="bg-[#111112]">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-28">
          <Reveal>
            <div className="grid items-center gap-10 border border-[#252529] bg-[#141414] p-8 sm:p-12 lg:grid-cols-12">
              <div className="space-y-5 lg:col-span-7">
                <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-500">
                  READY ON QORECHAIN-DIANA
                </div>
                <h2 className="text-3xl font-bold tracking-tight text-[#F4F4F2] sm:text-4xl">
                  Accept QOR &amp; fUSD behind a post-quantum gate
                  <span
                    className="ml-1 inline-block h-2.5 w-2.5 bg-[#EF4423]"
                    aria-hidden="true"
                  />
                </h2>
                <p className="max-w-lg text-sm leading-relaxed text-zinc-400">
                  Register your merchant vault, generate ML-KEM-1024 encrypted payment links, and
                  enforce ML-DSA-87 withdrawals on-chain today.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => navigate("/merchant")}
                    className="btn-primary inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-sm"
                  >
                    Launch Merchant Portal
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate("/vault")}
                    className="btn-secondary rounded-md px-5 py-2.5 text-sm"
                  >
                    Inspect PQC Vault
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5">
                <div className="overflow-hidden border border-[#26262A]">
                  <img
                    src="/cover.jpg"
                    alt="Q-Gate — Post-Quantum Payment Gateway on QoreChain"
                    className="h-auto w-full object-cover"
                    loading="lazy"
                  />
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </div>
  );
}
