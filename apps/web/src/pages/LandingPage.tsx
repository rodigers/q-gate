import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  ArchitecturalGateSvg,
  DualRpcMonolithSvg,
  Reveal,
} from "../components/ArchitecturalVisuals";
import { ShaderBackdrop } from "../components/ShaderBackdrop";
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
    tag: "Encrypt",
    title: "Private invoicing with QoreSeal",
    summary:
      "Line items, customer references, and fulfillment notes are encrypted right inside your browser using ML-KEM-1024 + X25519. Plaintext never touches the blockchain — only a compact integrity hash is anchored.",
    metricLabel: "Encryption Standard",
    metricValue: "FIPS 203 · ML-KEM-1024 + X25519",
    detail: "Zero invoice PII exposed on-chain",
  },
  {
    index: "02",
    tag: "Collect",
    title: "Frictionless checkout for QOR & fUSD",
    summary:
      "Generate a clean payment link and QR code in one click. Customers settle directly into QorePayGuard.sol with instant finality, crediting your isolated merchant escrow balance.",
    metricLabel: "Settlement Contract",
    metricValue: "QorePayGuard.sol · QoreChain EVM 9800",
    detail: "Non-custodial settlement with zero middlemen",
  },
  {
    index: "03",
    tag: "Protect",
    title: "Withdrawals locked by ML-DSA-87",
    summary:
      "Even if your classical secp256k1 key leaks, attackers cannot drain your balance or change your payout address. Every withdrawal requires a 4,627-byte post-quantum signature verified on-chain.",
    metricLabel: "Native Precompiles",
    metricValue: "pqcVerify (0x...0a01) · pqcKeyStatus (0x...0a02)",
    detail: "Replay-protected with monotonic nonces & deadlines",
  },
  {
    index: "04",
    tag: "Verify",
    title: "Wallet-free Dual-RPC receipts",
    summary:
      "Customers and auditors can verify payment finality and post-quantum signatures without installing a wallet. Q-Gate queries both public qorechain-diana nodes in parallel and confirms identical state.",
    metricLabel: "Consensus Nodes",
    metricValue: "api-testnet.qore.host + api-testnet-2.qore.host",
    detail: "Independent dual-node verification in the browser",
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
      detail: "PQCHybridSignature · Dual-node verified",
      hash: DIANA_DEPLOYMENT.nativeHybridProofTxHash,
      kind: "verify" as const,
      badge: "Dual-RPC",
    },
    {
      label: "Merchant Registration",
      detail: "registerMerchant · Quantum vault activated",
      hash: DIANA_DEPLOYMENT.registerMerchantTxHash,
      kind: "explorer" as const,
      badge: "Merchant",
    },
    {
      label: "Encrypted Invoice Anchor",
      detail: "createInvoice · QoreSeal integrity digest",
      hash: DIANA_DEPLOYMENT.createInvoiceTxHash,
      kind: "explorer" as const,
      badge: "Sealed",
    },
    {
      label: "Payment Settlement",
      detail: "payInvoice · 0.01 QOR guarded escrow",
      hash: DIANA_DEPLOYMENT.payInvoiceTxHash,
      kind: "explorer" as const,
      badge: "Paid",
    },
    {
      label: "ML-DSA-87 Withdrawal",
      detail: "withdrawWithPQC · 4,627-byte precompile proof",
      hash: DIANA_DEPLOYMENT.withdrawWithPqcTxHash,
      kind: "verify" as const,
      badge: "FIPS 204",
    },
  ].filter((row) => row.hash && !/^0x0+$/.test(row.hash));

  return (
    <div className="relative">
      {/* Smooth Scroll Progress Hairline */}
      <div
        className="fixed left-0 top-0 z-50 h-[2px] bg-[#EF4423] transition-[width] duration-75 ease-out"
        style={{ width: `${(scrollProgress * 100).toFixed(2)}%` }}
        aria-hidden="true"
      />

      {/* =====================================================================
          CHAPTER 01 — STUDIO WEBGL SHADER HERO
      ====================================================================== */}
      <section className="relative overflow-hidden border-b border-hairline">
        <ShaderBackdrop variant="hero" />

        <div className="relative z-10 mx-auto max-w-6xl px-4 pb-16 pt-16 sm:px-6 lg:pb-24 lg:pt-24">
          <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
            <div className="space-y-7 lg:col-span-7">
              <div className="text-xs font-medium uppercase tracking-[0.18em] text-secondary">
                Post-Quantum Payment Gateway · QoreChain
              </div>

              <h1 className="text-5xl font-bold leading-[1.03] tracking-[-0.035em] text-primary sm:text-[64px]">
                Payment links,{" "}
                <span className="font-serif-display italic font-normal text-primary">
                  quantum-proofed
                </span>
                <span className="ml-1 inline-block h-3 w-3 bg-[#EF4423] sm:h-3.5 sm:w-3.5" />
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-secondary sm:text-[18px] sm:leading-[1.65]">
                Accept QOR and fUSD through clean checkout links with client-side{" "}
                <strong className="font-medium text-primary">ML-KEM-1024</strong> encrypted invoices
                and on-chain <strong className="font-medium text-primary">ML-DSA-87</strong>{" "}
                withdrawal protection — so a leaked classical key can never drain your treasury.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <button
                  type="button"
                  onClick={() => navigate("/merchant")}
                  className="btn-accent inline-flex items-center gap-2 rounded-full px-6 py-3.5 text-sm"
                >
                  Create Payment Link
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/vault")}
                  className="btn-secondary rounded-full px-6 py-3.5 text-sm"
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
                  className="px-2 py-3 text-sm font-medium text-secondary underline decoration-[var(--border-strong)] underline-offset-4 transition hover:text-primary hover:decoration-[#EF4423]"
                >
                  Wallet-free verifier
                </button>
              </div>
            </div>

            {/* Animated Architectural Gate */}
            <div className="lg:col-span-5">
              <div className="mx-auto max-w-[420px] lg:max-w-none">
                <ArchitecturalGateSvg scrollOffset={scrollY} />
              </div>
            </div>
          </div>

          {/* Live Network Telemetry Strip */}
          <div className="surface-card mt-16 grid grid-cols-2 gap-6 rounded-2xl p-6 sm:grid-cols-4">
            <div>
              <div className="text-xs font-medium text-muted">Live Network Height</div>
              <div className="mt-1.5 flex items-center gap-2 font-mono text-sm font-medium text-primary tabular-nums">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />#{blockNumber}
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-muted">Live Settlement Contract</div>
              <div className="mt-1.5 font-mono text-sm text-primary">
                {hasLiveDeploy ? (
                  <a
                    href={`${EXPLORER_BASE_URL}/address/${contractAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:text-[#EF4423] hover:underline"
                  >
                    {contractAddress.slice(0, 8)}…{contractAddress.slice(-4)}
                    <ArrowUpRight className="h-3.5 w-3.5 text-muted" />
                  </a>
                ) : (
                  "Unconfigured"
                )}
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-muted">Withdrawal Signature</div>
              <div className="mt-1.5 text-sm font-semibold text-primary">
                ML-DSA-87 <span className="font-normal text-muted">(4,627 B)</span>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-muted">Invoice Privacy</div>
              <div className="mt-1.5 text-sm font-semibold text-primary">
                ML-KEM-1024 <span className="font-normal text-muted">(FIPS 203)</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 02 — WHY POST-QUANTUM MATTERS
      ====================================================================== */}
      <section className="border-b border-hairline bg-canvas-alt">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <Reveal>
            <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#EF4423]">
              Why Q-Gate
            </div>
            <h2 className="mt-3 max-w-3xl text-3xl font-bold leading-[1.15] text-primary sm:text-5xl">
              A leaked{" "}
              <span className="font-serif-display italic font-normal">secp256k1</span> key drains a
              classical gateway in one block.
            </h2>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-secondary">
              Traditional EVM payment gateways tie your entire merchant balance to a single elliptic
              curve key and store invoice details in plaintext. Q-Gate separates effortless daily
              checkouts from quantum-resistant treasury authority.
            </p>
          </Reveal>

          <div className="mt-12 grid gap-6 md:grid-cols-2">
            <Reveal delay={1} className="surface-card surface-card-interactive rounded-2xl p-8">
              <div className="flex items-center justify-between border-b border-hairline pb-4">
                <span className="text-sm font-semibold text-secondary">Classical EVM Gateway</span>
                <span className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-muted">
                  Single point of failure
                </span>
              </div>
              <dl className="mt-6 space-y-5 text-sm">
                <div>
                  <dt className="font-medium text-primary">Withdrawal Security</dt>
                  <dd className="mt-1 text-secondary">
                    One ECDSA signature moves everything — vulnerable to hot-wallet compromise and
                    future quantum attacks.
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-primary">Invoice Privacy</dt>
                  <dd className="mt-1 text-secondary">
                    Customer memos and order details sit in plaintext on-chain or on centralized
                    databases.
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-primary">Receipt Verification</dt>
                  <dd className="mt-1 text-secondary">
                    Depends on trusting a single RPC provider or proprietary block explorer.
                  </dd>
                </div>
              </dl>
            </Reveal>

            <Reveal delay={2} className="surface-card surface-card-interactive rounded-2xl p-8">
              <div className="flex items-center justify-between border-b border-hairline pb-4">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-primary">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#EF4423]" />
                  Q-Gate Post-Quantum Escrow
                </span>
                <span className="rounded-full bg-emerald-500/12 px-2.5 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  FIPS 203 + FIPS 204
                </span>
              </div>
              <dl className="mt-6 space-y-5 text-sm">
                <div>
                  <dt className="font-medium text-primary">Withdrawal Security</dt>
                  <dd className="mt-1 text-secondary">
                    Enforced on-chain by QoreChain&apos;s{" "}
                    <code className="font-mono text-xs text-primary">pqcVerify</code> and{" "}
                    <code className="font-mono text-xs text-primary">pqcKeyStatus</code> precompiles
                    with 4,627-byte ML-DSA-87 signatures.
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-primary">Invoice Privacy</dt>
                  <dd className="mt-1 text-secondary">
                    Sealed locally in the browser with QoreSeal (ML-KEM-1024 + X25519). Only the{" "}
                    <code className="font-mono text-xs text-primary">keccak256</code> hash is
                    anchored on-chain.
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-primary">Receipt Verification</dt>
                  <dd className="mt-1 text-secondary">
                    Wallet-free Dual-RPC verification cross-checks both public{" "}
                    <code className="font-mono text-xs text-primary">qorechain-diana</code> nodes in
                    parallel.
                  </dd>
                </div>
              </dl>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 03 — STICKY SCROLLYTELLING PIPELINE
      ====================================================================== */}
      <section className="border-b border-hairline bg-canvas">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <Reveal>
            <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#EF4423]">
              How It Works
            </div>
            <h2 className="mt-3 max-w-2xl text-3xl font-bold leading-[1.12] text-primary sm:text-5xl">
              Four effortless steps from invoice to{" "}
              <span className="font-serif-display italic font-normal">final settlement</span>.
            </h2>
          </Reveal>

          <div className="mt-16 grid gap-12 lg:grid-cols-12 lg:items-start">
            {/* Sticky Pipeline Control Card */}
            <div className="lg:sticky lg:top-28 lg:col-span-5">
              <div className="surface-card rounded-2xl p-6 sm:p-7">
                <div className="flex items-center justify-between border-b border-hairline pb-4">
                  <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                    Payment Lifecycle
                  </span>
                  <span className="font-mono text-xs font-medium text-primary tabular-nums">
                    {PROTOCOL_STEPS[activeStep]?.index} / 04
                  </span>
                </div>

                <div className="mt-5 space-y-2">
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
                        className={`flex w-full items-center justify-between rounded-xl px-4 py-3.5 text-left transition-all duration-200 ${
                          isCurrent
                            ? "bg-[var(--bg-elevated)] text-primary shadow-xs"
                            : "text-secondary hover:bg-[var(--bg-elevated)]/50 hover:text-primary"
                        }`}
                      >
                        <div className="flex items-center gap-3.5">
                          <span
                            className={`h-2.5 w-2.5 rounded-full transition-all duration-300 ${
                              isCurrent ? "scale-110 bg-[#EF4423]" : "bg-[var(--border-strong)]"
                            }`}
                          />
                          <span className="font-mono text-xs text-muted">{step.index}</span>
                          <span className="text-sm font-semibold">{step.tag}</span>
                        </div>
                        {isCurrent && (
                          <span className="text-xs font-medium text-[#EF4423]">Active</span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-6 border-t border-hairline pt-5">
                  <div className="text-xs font-medium text-muted">
                    {PROTOCOL_STEPS[activeStep]?.metricLabel}
                  </div>
                  <div className="mt-1 font-mono text-xs font-medium text-primary">
                    {PROTOCOL_STEPS[activeStep]?.metricValue}
                  </div>
                  <div className="mt-1.5 text-xs text-secondary">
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
                      : "border-[var(--border-hairline)] opacity-60 hover:opacity-95"
                  }`}
                >
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                    Step {step.index} · {step.tag}
                  </div>
                  <h3 className="mt-2 text-2xl font-bold text-primary sm:text-3xl">{step.title}</h3>
                  <p className="mt-3.5 text-[15.5px] leading-relaxed text-secondary">
                    {step.summary}
                  </p>
                  <div className="surface-inset mt-5 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-xs text-primary">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#EF4423]" />
                    {step.metricValue}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 04 — QORESEAL ARTWORK + LIVE ATTACK SIMULATION PREVIEW
      ====================================================================== */}
      <section className="border-b border-hairline bg-canvas-alt">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <Reveal className="lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-hairline bg-[#141414] shadow-lg">
                <img
                  src="/art-seal.jpg"
                  alt="Architectural isometric diagram of Q-Gate ML-KEM-1024 QoreSeal cryptographic envelope"
                  className="h-auto w-full object-cover transition-transform duration-700 hover:scale-[1.03]"
                  loading="lazy"
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-muted">
                <span>QoreSeal Encrypted Invoice Envelope</span>
                <span className="font-mono">ML-KEM-1024 · FIPS 203</span>
              </div>
            </Reveal>

            <Reveal delay={1} className="space-y-6 lg:col-span-6">
              <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#EF4423]">
                Live Security Proof
              </div>
              <h2 className="text-3xl font-bold leading-[1.14] text-primary sm:text-4xl">
                See what happens when a classical key{" "}
                <span className="font-serif-display italic font-normal">leaks</span>.
              </h2>
              <p className="text-[15.5px] leading-relaxed text-secondary">
                Compare an attacker holding your classical{" "}
                <code className="font-mono text-xs text-primary">secp256k1</code> key against a real
                post-quantum withdrawal signed with ML-DSA-87. You can run both live in the Vault.
              </p>

              {/* Smooth Consumer Segmented Control */}
              <div className="surface-inset inline-flex rounded-full p-1">
                <button
                  type="button"
                  onClick={() => setSimMode("classical")}
                  className={`rounded-full px-4 py-2 text-xs font-semibold transition-all duration-200 ${
                    simMode === "classical"
                      ? "bg-[var(--bg-surface)] text-primary shadow-sm"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  Classical Key Leak
                </button>
                <button
                  type="button"
                  onClick={() => setSimMode("pqc")}
                  className={`rounded-full px-4 py-2 text-xs font-semibold transition-all duration-200 ${
                    simMode === "pqc"
                      ? "bg-[var(--bg-surface)] text-primary shadow-sm"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  ML-DSA-87 Authorized
                </button>
              </div>

              {/* Animated Simulation Output Card */}
              <div
                key={simMode}
                className="surface-card animate-pop-in rounded-2xl p-5 font-mono text-xs"
              >
                {simMode === "classical" ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-hairline pb-3">
                      <span className="inline-flex items-center gap-2 font-sans text-xs font-semibold text-[#EF4423]">
                        <ShieldAlert className="h-4 w-4" />
                        Attack Blocked On-Chain
                      </span>
                      <span className="text-muted">secp256k1 only</span>
                    </div>
                    <div className="space-y-1.5 text-secondary">
                      <div>
                        <span className="text-muted">$</span>{" "}
                        <span className="text-primary">simulateClassicalWithdrawAttempt()</span>
                      </div>
                      <div className="text-[#EF4423]">
                        revert ClassicalKeyInsufficientForPQCAction(merchant)
                      </div>
                      <div className="font-sans text-secondary">
                        Result: 0 QOR / 0 fUSD moved. Your merchant vault stays untouched.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-hairline pb-3">
                      <span className="inline-flex items-center gap-2 font-sans text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="h-4 w-4" />
                        Precompile Verified
                      </span>
                      <span className="text-muted">ML-DSA-87 · 4,627 B</span>
                    </div>
                    <div className="space-y-1.5 text-secondary">
                      <div>
                        <span className="text-muted">$</span>{" "}
                        <span className="text-primary">withdrawWithPQC(token, amount, sig)</span>
                      </div>
                      <div className="text-emerald-600 dark:text-emerald-400">
                        0x...0a01 pqcVerify(pubkey, msg, sig) → true
                      </div>
                      <div className="font-sans text-secondary">
                        Nonce incremented and funds released to your payout address.
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => navigate("/vault")}
                  className="btn-primary inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
                >
                  Try Live Attack Simulation
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 05 — LIVE ON-CHAIN PROOFS
      ====================================================================== */}
      <section className="border-b border-hairline bg-canvas">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <Reveal className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#EF4423]">
                Verified On-Chain
              </div>
              <h2 className="mt-3 text-3xl font-bold text-primary sm:text-4xl">
                Real live proofs on{" "}
                <span className="font-serif-display italic font-normal">qorechain-diana</span>.
              </h2>
            </div>
            <div className="font-mono text-xs text-muted">
              Precompiles: {PQC_VERIFY_ADDRESS.slice(0, 8)}…0a01 ·{" "}
              {PQC_KEY_STATUS_ADDRESS.slice(0, 8)}…0a02
            </div>
          </Reveal>

          <Reveal delay={1} className="surface-card mt-10 overflow-hidden rounded-2xl">
            <div className="divide-y divide-[var(--border-hairline)]">
              {liveProofs.map((proof) => {
                const isVerify = proof.kind === "verify";
                return (
                  <div
                    key={proof.label}
                    className="group flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition-colors duration-150 hover:bg-[var(--bg-elevated)]/60 sm:px-6"
                  >
                    <div className="min-w-[220px]">
                      <div className="flex items-center gap-2.5">
                        <span className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] font-semibold text-secondary">
                          {proof.badge}
                        </span>
                        <span className="text-sm font-semibold text-primary">{proof.label}</span>
                      </div>
                      <div className="mt-1 text-xs text-secondary">{proof.detail}</div>
                    </div>

                    <div className="flex items-center gap-4">
                      <code className="font-mono text-xs text-muted">
                        {proof.hash.slice(0, 10)}…{proof.hash.slice(-6)}
                      </code>
                      {isVerify ? (
                        <button
                          type="button"
                          onClick={() => navigate(`/verify/${proof.hash}`)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-primary underline decoration-[var(--border-strong)] underline-offset-4 transition hover:text-[#EF4423] hover:decoration-[#EF4423]"
                        >
                          Verify Dual-RPC
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <a
                          href={`${EXPLORER_BASE_URL}/tx/${proof.hash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-secondary underline decoration-[var(--border-strong)] underline-offset-4 transition hover:text-primary"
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

          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-muted">
            <span>
              Supported assets: Native QOR (18) ·{" "}
              <a
                href={`${EXPLORER_BASE_URL}/address/${FUSD_ADDRESS}`}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[#EF4423]"
              >
                Fest USD / fUSD (6)
              </a>
            </span>
            <span className="font-mono">Deployer: {DIANA_DEPLOYMENT.deployerQor}</span>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 06 — DUAL-RPC WALLET-FREE CONSENSUS
      ====================================================================== */}
      <section className="border-b border-hairline bg-canvas-alt">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <Reveal className="space-y-6 lg:col-span-6">
              <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#EF4423]">
                Wallet-Free Audit
              </div>
              <h2 className="text-3xl font-bold leading-[1.14] text-primary sm:text-4xl">
                Verify receipts across two independent nodes{" "}
                <span className="font-serif-display italic font-normal">instantly</span>.
              </h2>
              <p className="text-[15.5px] leading-relaxed text-secondary">
                Anyone can paste a transaction hash or invoice ID and confirm settlement without a
                wallet. Q-Gate queries{" "}
                <code className="font-mono text-xs text-primary">api-testnet.qore.host</code> and{" "}
                <code className="font-mono text-xs text-primary">api-testnet-2.qore.host</code> in
                parallel and verifies matching block heights and post-quantum signatures.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      DIANA_DEPLOYMENT.nativeHybridProofTxHash
                        ? `/verify/${DIANA_DEPLOYMENT.nativeHybridProofTxHash}`
                        : "/verify"
                    )
                  }
                  className="btn-secondary inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
                >
                  Open Dual-RPC Verifier
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </Reveal>

            <Reveal delay={1} className="lg:col-span-6">
              <div className="surface-card relative overflow-hidden rounded-2xl p-6 sm:p-8">
                <DualRpcMonolithSvg />
                <div className="mt-4 h-[2px] w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                  <div className="signal-beam h-full w-1/3 rounded-full bg-[#EF4423]" />
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CHAPTER 07 — CLOSING CTA BAND
      ====================================================================== */}
      <section className="bg-canvas">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-28">
          <Reveal>
            <div className="surface-card grid items-center gap-10 rounded-3xl p-8 sm:p-12 lg:grid-cols-12">
              <div className="space-y-5 lg:col-span-7">
                <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#EF4423]">
                  Ready on QoreChain
                </div>
                <h2 className="text-3xl font-bold tracking-tight text-primary sm:text-4xl">
                  Start accepting quantum-guarded payments today
                  <span className="ml-1 inline-block h-2.5 w-2.5 bg-[#EF4423]" />
                </h2>
                <p className="max-w-lg text-[15px] leading-relaxed text-secondary">
                  Register your merchant vault, generate encrypted QoreSeal payment links, and lock
                  every withdrawal behind ML-DSA-87 on-chain.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => navigate("/merchant")}
                    className="btn-accent inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
                  >
                    Launch Merchant Portal
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate("/vault")}
                    className="btn-secondary rounded-full px-6 py-3 text-sm"
                  >
                    Inspect PQC Vault
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5">
                <div className="overflow-hidden rounded-2xl border border-hairline shadow-md">
                  <img
                    src="/cover.jpg"
                    alt="Q-Gate — Post-Quantum Payment Gateway on QoreChain"
                    className="h-auto w-full object-cover transition-transform duration-500 hover:scale-[1.02]"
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
