import { useState } from "react";
import { ChevronDown, ChevronUp, KeyRound, ShieldAlert } from "lucide-react";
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
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/60">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-slate-300 hover:text-white"
      >
        <span className="flex items-center gap-2">
          <KeyRound className="h-3.5 w-3.5 text-cyan-400" />
          Session EVM / ML-DSA-87 Signer Options
          {hasLocalSigner ? (
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
              In-Memory Active
            </span>
          ) : (
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
              {connection?.signArbitrarySupported ? "QoreX Native Ready" : "Optional Fallback for QoreX 0.3.x"}
            </span>
          )}
        </span>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>

      {open && (
        <div className="space-y-3 border-t border-slate-800 px-4 py-3 text-xs">
          <p className="flex items-start gap-2 text-[11px] text-amber-200/90">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              QoreX 0.3.x supports native <code>signAndBroadcast</code> while EVM{" "}
              <code>eth_sendTransaction</code> and <code>signArbitrary</code> are staged for QoreX{" "}
              <code>planned</code> builds. For end-to-end testnet testing, you may enter a{" "}
              <b>throwaway testnet</b> key/mnemonic in React memory only (never persisted or transmitted).
            </span>
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">EVM Private Key (0x..., optional)</span>
              <input
                type="password"
                value={sessionPrivateKey}
                onChange={(e) => setSessionPrivateKey(e.target.value.trim() as Hex | "")}
                placeholder="0x..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">Testnet Mnemonic (unified EVM + ML-DSA-87)</span>
              <input
                type="password"
                value={sessionMnemonic}
                onChange={(e) => setSessionMnemonic(e.target.value)}
                placeholder="12 or 24 words (in-memory only)"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </label>
          </div>

          {showRecoveryCode && (
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">
                Or QRC1 PQC Recovery Code (for ML-DSA-87 settlement signing)
              </span>
              <input
                type="password"
                value={sessionRecoveryCode}
                onChange={(e) => setSessionRecoveryCode(e.target.value)}
                placeholder="QRC1-..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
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
              className="text-[11px] text-rose-300 underline hover:text-rose-200"
            >
              Clear in-memory session keys
            </button>
          )}
        </div>
      )}
    </div>
  );
}
