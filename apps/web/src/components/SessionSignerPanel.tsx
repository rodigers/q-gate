import { useState } from "react";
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
  const hasLocalSigner = Boolean(sessionPrivateKey || sessionMnemonic || sessionRecoveryCode);

  return (
    <div className="rounded-lg border border-[#232329] bg-[#0F0F12]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs text-zinc-300 transition hover:text-white"
      >
        <span className="flex items-center gap-2.5">
          <span className="font-medium">Session EVM / ML-DSA-87 Signer</span>
          <span className="font-mono text-[11px] text-zinc-500">
            {hasLocalSigner
              ? "In-memory key active"
              : connection?.signArbitrarySupported
                ? "QoreX native ready"
                : "Optional testnet fallback for QoreX 0.3.x"}
          </span>
        </span>
        {open ? (
          <ChevronUp className="h-3.5 w-3.5 text-zinc-500" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
        )}
      </button>

      {open && (
        <div className="space-y-3 border-t border-[#1E1E24] px-4 py-3.5 text-xs">
          <p className="text-[11px] leading-relaxed text-zinc-400">
            QoreX 0.3.x supports native <code>signAndBroadcast</code> while EVM{" "}
            <code>eth_sendTransaction</code> and <code>signArbitrary</code> are staged for{" "}
            <code>planned</code> releases. You may load a throwaway testnet key in React memory
            only (never persisted or transmitted).
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-[11px] text-zinc-500">EVM Private Key (0x..., optional)</span>
              <input
                type="password"
                value={sessionPrivateKey}
                onChange={(e) => setSessionPrivateKey(e.target.value.trim() as Hex | "")}
                placeholder="0x..."
                className="input-field w-full rounded-md px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-zinc-500">Testnet Mnemonic (unified EVM + ML-DSA-87)</span>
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
              <span className="text-[11px] text-zinc-500">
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
              className="text-[11px] text-zinc-400 underline underline-offset-2 hover:text-white"
            >
              Clear in-memory session keys
            </button>
          )}
        </div>
      )}
    </div>
  );
}
