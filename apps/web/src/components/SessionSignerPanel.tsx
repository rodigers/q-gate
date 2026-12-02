import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { Hex } from "viem";
import { useQorePay } from "../context/QorePayContext";

export function SessionSignerPanel({
  showRecoveryCode = false,
}: {
  showRecoveryCode?: boolean;
}) {
  const {
    connection,
    sessionPrivateKey,
    setSessionPrivateKey,
    sessionMnemonic,
    setSessionMnemonic,
    sessionRecoveryCode,
    setSessionRecoveryCode,
  } = useQorePay();

  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("qgate:open-session-signer", onOpen);
    return () => window.removeEventListener("qgate:open-session-signer", onOpen);
  }, []);

  const hasLocalSigner = Boolean(sessionPrivateKey || sessionMnemonic || sessionRecoveryCode);

  return (
    <div className="surface-inset overflow-hidden rounded-2xl">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left text-xs text-secondary transition hover:text-primary"
      >
        <span className="flex flex-wrap items-center gap-2.5">
          <span className="font-semibold text-primary">Session EVM / ML-DSA-87 Signer</span>
          <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-medium text-muted">
            {hasLocalSigner
              ? "In-memory key active"
              : connection?.signArbitrarySupported
                ? "QoreX native ready"
                : "Optional testnet fallback"}
          </span>
        </span>
        {open ? (
          <ChevronUp className="h-4 w-4 text-muted" />
        ) : (
          <ChevronDown className="h-4 w-4 text-muted" />
        )}
      </button>

      {open && (
        <div className="animate-pop-in space-y-3 border-t border-hairline px-4 py-4 text-xs">
          <p className="text-[11px] leading-relaxed text-secondary">
            QoreX 0.3.x supports native <code>signAndBroadcast</code> while EVM{" "}
            <code>eth_sendTransaction</code> and <code>signArbitrary</code> are staged for{" "}
            <code>planned</code> releases. You may load a throwaway testnet key in React memory
            only (never persisted or transmitted).
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-[11px] text-muted">EVM Private Key (0x..., optional)</span>
              <input
                type="password"
                value={sessionPrivateKey}
                onChange={(e) => setSessionPrivateKey(e.target.value.trim() as Hex | "")}
                placeholder="0x..."
                className="input-field w-full rounded-md px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-muted">Testnet Mnemonic (unified EVM + ML-DSA-87)</span>
              <input
                type="password"
                value={sessionMnemonic}
                onChange={(e) => setSessionMnemonic(e.target.value)}
                placeholder="12 or 24 words (in-memory only)"
                className="input-field w-full rounded-md px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
          </div>

          {showRecoveryCode && (
            <label className="block space-y-1">
              <span className="text-[11px] text-muted">
                Or QRC1 PQC Recovery Code (for ML-DSA-87 settlement signing)
              </span>
              <input
                type="password"
                value={sessionRecoveryCode}
                onChange={(e) => setSessionRecoveryCode(e.target.value)}
                placeholder="QRC1-..."
                className="input-field w-full rounded-md px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
          )}

          {hasLocalSigner && (
            <button
              type="button"
              onClick={() => {
                setSessionPrivateKey("");
                setSessionMnemonic("");
                setSessionRecoveryCode("");
              }}
              className="text-[11px] text-secondary underline underline-offset-2 hover:text-primary"
            >
              Clear in-memory session keys
            </button>
          )}
        </div>
      )}
    </div>
  );
}
