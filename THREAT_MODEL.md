# Q-Gate — Formal Post-Quantum Threat Model & Security Architecture

**Project:** Q-Gate — *Post-Quantum Payment Gateway on QoreChain* (powered by [`QorePayGuard.sol`](contracts/QorePayGuard.sol))  
**Target Network:** QoreChain `qorechain-diana` (Native Chain ID: `qorechain-diana`, EVM Chain ID: `9800`)  
**Scope:** [`QorePayGuard.sol`](contracts/QorePayGuard.sol), Client Cryptography (`qorex.ts`, `qoreseal.ts`), Dual-RPC Browser Verifier (`dualRpcVerifier.ts`), Deployment & Key Hygiene.

---

## 1. Executive Summary & Security Objectives

Traditional EVM payment gateways and escrow contracts rely solely on **ECDSA (`secp256k1`)** `msg.sender` authentication. If an attacker compromises a merchant's classical private key — either today through phishing/device compromise or on **Q-Day** via Shor's algorithm running on a cryptanalytically relevant quantum computer (CRQC) — the attacker can immediately drain merchant escrow balances or hijack payout addresses.

**Q-Gate** (powered by `QorePayGuard.sol`) enforces a **post-quantum defense-in-depth architecture**:
1. **Settlement Invariant:** Even with 100% control over a merchant's classical `secp256k1` key, an attacker **cannot** withdraw settled balances or rotate the merchant's payout address without a valid **ML-DSA-87 (NIST FIPS 204)** signature verified on-chain by QoreChain's native precompiles (`0x...0a01`, `0x...0a02`).
2. **Confidentiality Invariant:** Commercial invoice details (line items, PO references, buyer instructions) are encrypted client-side using **QoreSeal (ML-KEM-1024 + X25519)** so plaintext never appears on-chain or in RPC logs, while `keccak256(envelope)` binds ciphertext integrity on-chain.
3. **Verification Invariant:** Public settlement verification requires zero wallet connection and cross-checks two independent QoreChain nodes (`api-testnet.qore.host` and `api-testnet-2.qore.host`) concurrently to detect RPC tampering or stale views.

---

## 2. Trust Boundaries & Actors

| Actor / Component | Trust Level | Assumptions & Constraints |
|---|---|---|
| **QoreChain Consensus & Precompiles** | Trusted Execution | Native `pqcVerify` (`0x...0a01`) and `pqcKeyStatus` (`0x...0a02`) enforce FIPS 204 ML-DSA-87 verification and proof-of-possession registry state. |
| **Merchant Classical Key (`secp256k1`)** | **Untrusted Alone** | Treated as potentially compromised on Q-Day or leaked via host malware; cannot authorize withdrawals, re-registration, or payout rotation alone. |
| **Merchant PQC Key (`ML-DSA-87`)** | High-Value Root | Derived from QoreX wallet or separate `QRC1` recovery code; required for `withdrawWithPQC` and `rotatePayoutAddressWithPQC`. |
| **QoreX Wallet Provider** | Boundary Enforcer | Refuses website-originated key-management messages (`MsgRegisterPQCKeyV2`, `MsgRegisterKEMKey`, `MsgOpenEVMWindow` remains user-approved) and enforces `qorechain-msg-v1\|` prefixing on `signArbitrary`. |
| **Browser Client / Verifier** | Untrusted Host | All QoreSeal encryption/decryption happens locally; verification queries two independent public nodes without `stateOverride`. |

---

## 3. Threat Matrix & Implemented Mitigations

| # | Threat / Attack Vector | Impact | Mitigation in QorePay Guard | Verified By |
|---|---|---|---|---|
| **T1** | **Q-Day Classical Key Compromise** (Attacker steals or derives merchant's `secp256k1` private key via Shor's algorithm) | Critical: Total drain of merchant QOR & fUSD escrow balances or payout hijacking | `withdrawWithPQC` and `rotatePayoutAddressWithPQC` query `PQC_KEY_STATUS` (`0x...0a02`) for `registered && possessionProven` and require `PQC_VERIFY` (`0x...0a01`) to return `true` for the merchant's 2,592-byte ML-DSA-87 public key. `registerMerchant` reverts with `MerchantAlreadyRegistered()` if called a second time, blocking payout overwrite. | `test_Revert_ClassicalOnlyOrInvalidSignatureBlocked`, `test_Revert_ReRegisterBlocked`, live `simulateClassicalWithdrawAttempt` |
| **T2** | **ML-DSA-87 Signature Replay** (Re-submitting a valid withdrawal or rotation signature) | Critical: Repeated unauthorized withdrawals | Every `withdrawWithPQC` and `rotatePayoutAddressWithPQC` binds a strict monotonic `merchants[merchant].pqcNonce` inside the signed message and increments `pqcNonce` **before** external token/QOR transfers (CEI pattern). | `test_Revert_NonceReplayRejected` |
| **T3** | **Cross-Chain / Cross-Contract / Prefix Confusion Replay** | High: Signature generated for another dApp, chain, or native action replayed in `QorePayGuard` | `getWithdrawMessageToSign` and `getRotatePayoutMessageToSign` construct exact bytes: `"qorechain-msg-v1\|qorechain-diana\|QorePayGuard:<ACTION>\|chainId=<block.chainid>\|contract=<address(this)>\|..."`. Frontend checks that unprefixed payloads never begin with `qorechain-` per QoreX rules. | `test_QoreSignPrefixCorrectness`, `test/QorePayGuard.ts` |
| **T4** | **Front-Running / Parameter Substitution** (Attacker intercepts a valid ML-DSA-87 signature and changes recipient `to` or `amount`) | High: Redirecting withdrawal funds to attacker address | `merchant`, `token`, `to`, `amount`, `nonce`, and `deadline` (or `newPayout`) are serialized directly into the signed payload, and `withdrawWithPQC` binds `msg.sender` to `merchant`. Substituting any field invalidates the ML-DSA-87 signature inside `pqcVerify`. | `test_Revert_ClassicalOnlyOrInvalidSignatureBlocked` |
| **T5** | **Stale Authorization / Indefinite Validity** | Medium: Old unused withdrawal signature executed much later | Every PQC authorization carries a `uint64 deadline` bound inside the signed message; contract reverts with `AuthorizationExpired()` if `block.timestamp > deadline`. | `test_Revert_ExpiredAuthorizationDeadline` |
| **T6** | **Reentrancy on Native QOR Settlement** | Critical: Malicious recipient contract re-entering `withdrawWithPQC` during `.call{value: amount}("")` | `nonReentrant` mutex (`_reentrancyLock`) guards `payInvoice`, `withdrawWithPQC`, and `rotatePayoutAddressWithPQC`; `pqcNonce` and `guardedBalances` are updated strictly before external `.call` / `_safeTransfer`. | `test_ReentrancyBlocked` |
| **T7** | **Invoice Tampering & Double Payment** | High: Modifying invoice amount, paying expired/cancelled invoice, or underpaying | Invoices are immutable once created (`InvoiceAlreadyExists`). `payInvoice` checks `status == Open` and `block.timestamp <= expiresAt`, enforces exact `msg.value == amount` (for QOR) or `msg.value == 0` + ERC-20 `transferFrom` (for fUSD), and transitions state to `Paid` atomically. | `test_Revert_WrongPaymentAmount`, `test_Revert_PayCancelledExpiredOrAlreadyPaidInvoice`, `testFuzz_AmountAndDeadline` |
| **T8** | **On-Chain Metadata Leakage & Ciphertext Tampering** | High: Exposing sensitive commercial line items or substituting fake invoice memos | Sensitive memos are sealed client-side via `@qorechain/qoreseal` (`ML-KEM-1024 + X25519`, authenticated AEAD + AAD bound to recipient address). Only `keccak256(envelope)` is stored on-chain. Checkout verifies `keccak256(envelope) == invoice.encryptedEnvelopeHash` before decryption. | `apps/web/src/__tests__/qorepay.test.tsx` (`QoreSeal` suite) |
| **T9** | **EVM Window Scoping & Deployment Failure** | Medium: Deploying under a scoped window fails; overly broad windows increase classical exposure window | `scripts/deploy-diana.ts` deploys under a temporary unscoped window, while operational merchant/user windows can be scoped strictly to `[QorePayGuard, fUSD]` with bounded `maxTxs`, `blocks`, and `maxValue`. Internal precompile calls (`0x...0a01`, `0x...0a02`) do not require `allowedTargets` entries. | Verified in `scripts/deploy-diana.ts` & QoreChain EVM spec |
| **T10** | **Single-RPC Equivocation / `stateOverride` Precompile Bypass** | Medium: Compromised RPC returning falsified state or `0x` precompile output | `dualRpcVerifier.ts` queries both `api-testnet.qore.host` / `evm-testnet.qore.host` and `api-testnet-2.qore.host` / `evm-testnet-2.qore.host` in parallel and compares height, tx inclusion, `PQCHybridSignature`, `pqc_hybrid_verify`, and invoice state. Plain `eth_call` (no 3rd `stateOverride` arg) is enforced everywhere. | `apps/web/src/__tests__/qorepay.test.tsx` (`Dual-RPC` suite) |

---

## 4. Residual Risks & Operational Guidance

1. **Testnet Scope:** `QorePayGuard.sol` is deployed on `qorechain-diana` (testnet). Production mainnet (`qorechain-vladi`) deployment would require an independent human security audit and hardware/HSM-backed ML-DSA-87 custody.
2. **Ephemeral QoreSeal Demo Mode:** When a buyer has not yet published a `MsgRegisterKEMKey` on-chain, the UI allows an explicit ephemeral ML-KEM-1024 fallback for interactive testing; production invoices should require on-chain KEM key registration + verified `RecipientCard` signatures.
3. **Browser QoreX Capability Matrix:** QoreX 0.3.x currently restricts `signArbitrary` and `eth_sendTransaction` until QoreX `planned` capabilities ship; QorePay Guard's in-memory session fallback is strictly ephemeral (never written to `localStorage`) and clearly labeled for testnet verification only.
