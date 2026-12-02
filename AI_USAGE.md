# AI_USAGE.md — Q-Gate AI-Native Engineering Log & Verification Report

**Project:** Q-Gate — *Post-Quantum Payment Gateway on QoreChain* (powered by [`QorePayGuard.sol`](contracts/QorePayGuard.sol))  
**Target Track:** Quantum Pass + Best AI-Native Build  
**Network:** QoreChain Testnet (`qorechain-diana`, EVM Chain ID `9800`)

---

## 1. AI-Native Engineering Workflow Architecture

Rather than prompting an LLM to generate isolated boilerplate, **Q-Gate** (powered by `QorePayGuard.sol`) was engineered using a **strict 6-phase spec-driven workflow** grounded in live on-chain verification and official TypeScript declarations:

1. **Phase 0 — Grounded Discovery (`build-before-qday` + `.d.ts` + `@qorechain/mcp`):**
   - Inspected `workshop-1` (`03-hybrid-inspector`), `workshop-2` (`01-qday-vault/src/QDayVault.sol`, `test/QDayVault.t.sol`, `audit/README.md`), and `workshop-3` (`01-qoreseal/seal.mjs`).
   - Read installed `.d.ts` declarations across `@qorechain/sdk`, `@qorechain/evm`, `@qorechain/qoresign`, `@qorechain/qoreseal`, `@qorechain/qorex-types`, `@qorechain/pqc`, and `@qorechain/qorex-wallet-mock` before writing any integration code.
   - Queried live `qorechain-diana` via `@qorechain/qore-cli` (the terminal twin of `@qorechain/mcp`) and direct `eth_call` (with zero `stateOverride`) to verify precompiles, `fUSD` decimals, and dual-node reachability.
2. **Phase 1 — Smart Contract & Adversarial Test Suite:**
   - Implemented `contracts/interfaces/IPQCVerify.sol`, `contracts/interfaces/IPQCKeyStatus.sol`, and `contracts/QorePayGuard.sol` (`solc 0.8.28`, `evmVersion: "paris"`, `viaIR: true`, optimizer `200`).
   - Verified with 15 Solidity unit/fuzz/adversarial tests (256 fuzz runs) + 2 TypeScript `viem` + real `@qorechain/pqc` ML-DSA-87 byte-parity tests.
3. **Phase 2 — Client Cryptography & Dual-RPC Libraries:**
   - Implemented `bech32.ts`, `contract.ts`, `qorex.ts`, `qoreseal.ts`, and `dualRpcVerifier.ts` strictly matching verified `.d.ts` contracts.
4. **Phase 3 — 5-Screen Production Frontend & Wallet-Mock E2E Tests:**
   - Built all 5 screens (`LandingPage`, `MerchantPage`, `CheckoutPage`, `VaultPage`, `VerifierPage`) and tested with `@qorechain/qorex-wallet-mock` + Vitest + React Testing Library.
5. **Phase 4 — Live Testnet Deployment & On-Chain Verification Scripts:**
   - Authored reproducible `scripts/deploy-diana.ts` and `scripts/verify-testnet.ts` enforcing unscoped-window-before-deploy and dual-node verification.
6. **Phase 5 — Formal Threat Model & Documentation (`README.md`, `THREAT_MODEL.md`, `AI_USAGE.md`).**

---

## 2. Tools, Models & `@qorechain/mcp` Read-Only Chain Evidence

- **AI Coding Assistant:** Antigravity (Google DeepMind agentic coding environment) executing phased discovery, code synthesis, compiler-driven iteration, and automated test verification.
- **On-Chain Read-Only Inspection (`@qorechain/mcp` / `@qorechain/qore-cli` v0.1.1):**
  Executed prior to writing Solidity and deployment scripts to verify live testnet parameters without ever holding keys or signing:

```sh
npx -y @qorechain/qore-cli chain --json
npx -y @qorechain/qore-cli features --json
```

Verified live `qorechain-diana` output excerpt:
```json
{
  "evm": {
    "chain_id": 9800,
    "active_precompiles": [
      "0x0000000000000000000000000000000000000901",
      "0x0000000000000000000000000000000000000C01",
      "0x0000000000000000000000000000000000000a01",
      "0x0000000000000000000000000000000000000a02"
    ],
    "pqc_precompiles_active": true
  },
  "endpoints": {
    "rest": "https://api-testnet.qore.host",
    "rpc": "https://rpc-testnet.qore.host",
    "evm": "https://evm-testnet.qore.host",
    "explorer": "https://explore.qore.network"
  }
}
```

- **Live Precompile & Token Probing (`eth_call` without `stateOverride`):**
  - `0x0000000000000000000000000000000000000a02` (`pqcKeyStatus`) returned `[ false, 0, '0x', false ]` (confirming the **4-tuple** return signature from `workshop-2/QDayVault.sol`).
  - `0x0000000000000000000000000000000000000a01` (`pqcVerify`) verified a real 2,592-byte ML-DSA-87 pubkey + 4,627-byte signature from `@qorechain/pqc` returning `true`, and `false` for invalid bytes (`0xdeadbeef`).
  - `0x97143B771D34ddb9130b807b135Ae675A5a963CA` (`fUSD`) returned `{ name: 'Fest USD', sym: 'fUSD', dec: 6 }` (**6 decimals**, not 18!).

---

## 3. Human vs. AI Responsibility Matrix

| Module | AI-Assisted Drafting | Human Security & Architecture Direction | Bugs / Invariants Verified |
|---|---|---|---|
| `contracts/QorePayGuard.sol` | Contract structure, payload string formatting, safe ERC-20 helpers | Non-custodial escrow invariants, CEI ordering, re-registration block, `qorechain-msg-v1\|` prefix exactness | Zero `solc` warnings; lowercase precompiles (`0x...0a01`, `0x...0a02`); `nonReentrant` + nonce-before-call |
| `contracts/test/QorePayGuard.t.sol` & `test/QorePayGuard.ts` | Solidity unit/fuzz test harness (`MockPqcPrecompile`, `ReentrancyAttacker`) and `viem` parity suite | Adversarial scenario specification (nonce replay, expired deadline, reentrancy, unproven PQC key, QoreSign prefix) | 15 Solidity tests (256 fuzz runs) + 2 TS `@qorechain/pqc` parity tests passing |
| `apps/web/src/lib/qorex.ts` | Wallet connection, `MsgSend` protobuf encoder, `signArbitrary` + fallback wrappers | Capability checking (`hasCapability`), strict non-persistence of session keys, `qorechain-` prefix guard | Caught & fixed EVM vs Cosmos coin-type address resolution and `pqcKeyFromRecoveryCode` 2-arg signature |
| `apps/web/src/lib/qoreseal.ts` | `sealInvoiceMemo`, `openInvoiceMemo`, `keccak256` envelope binding | Client-side-only plaintext invariant, recipient AAD binding, tampering verification | Caught & fixed cross-realm `Uint8Array` check in `jsdom` via `Uint8Array.from(...)` |
| `apps/web/src/lib/dualRpcVerifier.ts` | Parallel browser fetcher across primary & secondary `diana` nodes | Zero-wallet verification design, consensus mismatch rules, strict zero-`stateOverride` rule | Verified `PQCHybridSignature` (4,627 B) and `pqc_hybrid_verify` parsing |
| `apps/web/src/pages/*` | 5-screen React + Tailwind dark fintech UI | UX flow for Q-Day attack demo, QoreX Mobile deep-linking, QoreX 0.3.x capability transparency | Vitest + `@qorechain/qorex-wallet-mock` E2E suite passing |
| `scripts/deploy-diana.ts` & `verify-testnet.ts` | Deployment & proof orchestration scripts | Key hygiene (never commit `.env` or `QRC1`), unscoped window before deployment | Strict `tsc --noEmit` passing |

---

## 4. Concrete Real Bugs Caught & Fixed During Development

1. **`pqcKeyStatus` ABI 3-Tuple vs. 4-Tuple Discrepancy:**  
   `@qorechain/evm`'s `IQORE_PQC_ABI` lists 3 outputs `(registered, algorithmId, pubkey)`, whereas `workshop-2/QDayVault.sol` lists 4 outputs including `bool possessionProven`. Probing live `0x...0a02` on `qorechain-diana` confirmed the chain returns 4 values (`[false, 0, '0x', false]`), preventing an ABI decoding bug and ensuring `QorePayGuard.sol` enforces proof-of-possession (`PQCKeyNotProven`).
2. **`fUSD` Decimal Precision (6 Decimals vs. 18):**  
   Live RPC probing of `0x97143B771D34ddb9130b807b135Ae675A5a963CA` revealed `decimals() == 6` (`Fest USD`), preventing a `10^12` unit mismatch in `MerchantPage`, `CheckoutPage`, and `VaultPage`.
3. **QoreX Dual-Lane Address Mismatch Caught by `@qorechain/qorex-wallet-mock`:**  
   Initial `connectQoreX()` derived `evmAddress` from `native.getKey()` (`qor1...`) and skipped overwriting it with `evm.request({ method: "eth_requestAccounts" })`. When tested with `@qorechain/qorex-wallet-mock` (where native uses coin type `118` and EVM uses coin type `60`), the test caught the mismatch (`0x28ff...` vs `0x9858...`). Fixed `connectQoreX()` to preserve the authoritative EVM address from `window.qorex.evm`.
4. **Cross-Realm `Uint8Array` Failure in QoreSeal (`jsdom`):**  
   Vitest `jsdom` tests threw `QoreSealError: plaintext must be a Uint8Array` because Node's `TextEncoder` returned a `Uint8Array` from a different realm than `jsdom`'s `globalThis.Uint8Array`. Fixed in `qoreseal.ts` by normalizing `plaintext` and `aad` with `Uint8Array.from(...)`.
5. **QoreX 0.3.x `signArbitrary` & `pqcKeyFromRecoveryCode` Signatures:**  
   Inspecting `@qorechain/qorex-types` and `@qorechain/sdk` `.d.ts` files revealed that current QoreX 0.3.x builds reject `signArbitrary` (staged for `planned` builds) and `pqcKeyFromRecoveryCode(code, address)` requires the `qor1...` address as its second argument. Added capability gating (`hasCapability(native, "signArbitrary")`) plus an ephemeral in-memory recovery/mnemonic signer fallback.
6. **`simulateClassicalWithdrawAttempt` Mutability & `viem` Typing:**  
   Marking `simulateClassicalWithdrawAttempt` as `external view` triggered a `solc` mutability alignment issue and caused `viem`'s `simulateContract` to reject the function name. Emitting `ClassicalAttackBlocked(msg.sender, attackerAddress)` on an `external` (nonpayable) entrypoint eliminated all compiler warnings and enabled both `simulateContract` and live reverting transactions.
7. **Live Deployment Gas Optimization & EVM Target (`paris` + `viaIR`):**  
   First live deploy attempt (`0x64c91769...`) reverted out-of-gas at `3,200,000` gas because Hardhat 3's `default` profile had optimizer disabled and `cancun` target. Enabling `optimizer: { enabled: true, runs: 200 }`, `viaIR: true`, and `evmVersion: "paris"` in `hardhat.config.ts` deployed `QorePayGuard.sol` cleanly at `0xd1a8e0b314f827d151a1244670f4109544332623` (`0x710d5335...`).
8. **`MsgRegisterKEMKey` Protobuf Encoding Mismatch (`EthNativeSigner` vs `signHybrid`):**  
   Passing `@qorechain/qoreseal`'s `buildRegisterKemKeyMessage` (pre-encoded `Uint8Array`) into `@qorechain/sdk`'s `EthNativeSigner` threw `"empty address string is not allowed"` because `EthNativeSigner` expects an unencoded object for its own registry. Switching to `pqcMsg.registerKemKey({ sender, algorithmId: 2, publicKey })` from `@qorechain/sdk` succeeded on-chain (`C108082F3D5B6B2BAC46C4CB10555349140195CA93649A157A0656793DE0F711`).

---

## 5. Live Testnet `@qorechain/mcp` Verification & Test Logs

- **Live `@qorechain/qore-cli` (`@qorechain/mcp`) Post-Deploy Verification:**
  - `npx -y @qorechain/qore-cli pq status 82C9F3F9FD3B68443D0864A8D8B76F4A5405A6BF15D5D23354BEB7A56DC06E2B --json` → `tier: "pqc"`, `has_exactly_one_pqc_layer: true`, `verification.verified: true`, `sign_bytes_version: "v2"`.
  - `npx -y @qorechain/qore-cli pq status 0xed538ec3ffdd93be3c32481637fae85d586bacd677071bcbbfd98797aeb72a90 --json` → `tier: "classical"`, `reason: "evm_lane"` (confirming EVM settlement tx `withdrawWithPQC` internally verified the 4,627-byte ML-DSA-87 signature via `0x...0a01`).
  - `npx -y @qorechain/qore-cli pq status qor1ca6usl4v0vsgddrk3pey9es9u8vxp8h2nza4zx --json` → `registered: true`, `algorithm: "ML-DSA-87"`, `possession_proven: true`, `evm_window.live: true`.
- **Smart Contracts (`pnpm build && pnpm test && pnpm typecheck`):**
  - `solc 0.8.28 (evm target: paris, optimizer: 200, viaIR: true)` — 0 errors, 0 warnings.
  - `17 passing (15 solidity, 2 nodejs)` including `testFuzz_AmountAndDeadline(uint96,uint32) (runs: 256)`.
- **Frontend (`apps/web`: `pnpm build && pnpm test`):**
  - `tsc --noEmit && vite build` — 0 errors (pre-wired to deployed contract `0xd1a8e0b314f827d151a1244670f4109544332623`).
  - Vitest + `@qorechain/qorex-wallet-mock` — `6 passed (6)`.
