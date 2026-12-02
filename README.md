# Q-Gate — Post-Quantum Payment Gateway on QoreChain

**Built for [Build Before Q-Day: The QoreChain Developer Fest](https://build.qorechain.io/)**  
**Live Demo:** [https://q-gate-gamma.vercel.app](https://q-gate-gamma.vercel.app) · **Network:** QoreChain Testnet (`qorechain-diana` · EVM Chain ID `9800`) · **License:** [MIT](LICENSE)

**Q-Gate** (powered by [`QorePayGuard.sol`](contracts/QorePayGuard.sol)) is a non-custodial post-quantum payment gateway, encrypted invoicing platform, and merchant settlement vault on QoreChain. It prevents the **"Q-Day Merchant Hijack"**: even if an attacker compromises a merchant's classical `secp256k1` EVM key, `QorePayGuard.sol` blocks every withdrawal and payout-address rotation unless verified on-chain by QoreChain's **ML-DSA-87 (`pqcVerify` at `0x...0a01`)** and **`pqcKeyStatus` (`0x...0a02`)** precompiles. Commercial invoice metadata is encrypted client-side with **QoreSeal (`ML-KEM-1024 + X25519`)**, and receipts can be verified without a wallet via **Dual-RPC Cross-Checking** across both public `qorechain-diana` nodes.

---

## Judge Quick-Verification Table (Live `qorechain-diana` Proofs)

| Item | Verified On-Chain Value / Clickable Link |
|---|---|
| **Live Production Frontend (Vercel)** | [https://q-gate-gamma.vercel.app](https://q-gate-gamma.vercel.app) (Wallet-Free Verifier: [/verify](https://q-gate-gamma.vercel.app/verify)) |
| **`create-qorechain-dapp` Scaffolds** | Root contracts/scripts: `npx create-qorechain-dapp qorepay-guard --template hardhat` (`./`)<br>Frontend workspace: `npx create-qorechain-dapp qorepay-guard/apps/web --template fullstack-web` (`apps/web/`) |
| **Deployed Contract (`QorePayGuard.sol`)** | [`0xd1a8e0b314f827d151a1244670f4109544332623`](https://explore.qore.network/address/0xd1a8e0b314f827d151a1244670f4109544332623) (Block `#11168136`) |
| **Compiler Settings** | `solc 0.8.28` · Optimizer: `enabled: true`, `runs: 200` · `viaIR: true` · EVM Target: `paris` |
| **Testnet Account (`qor1` / `0x`)** | `qor1ca6usl4v0vsgddrk3pey9es9u8vxp8h2nza4zx` · [`0xC775c87Eac7B2086b476887242e605E1d8609eEA`](https://explore.qore.network/address/0xC775c87Eac7B2086b476887242e605E1d8609eEA) |
| **Deploy Tx Hash** | [`0x710d5335f5ef9771dcb2d239a519dde3e9ef492d5096e2980c624d1c04d348df`](https://explore.qore.network/tx/0x710d5335f5ef9771dcb2d239a519dde3e9ef492d5096e2980c624d1c04d348df) |
| **Native Hybrid Proof Tx (`PQCHybridSignature` + `pqc_hybrid_verify`)** | [`82C9F3F9FD3B68443D0864A8D8B76F4A5405A6BF15D5D23354BEB7A56DC06E2B`](https://explore.qore.network/tx/82C9F3F9FD3B68443D0864A8D8B76F4A5405A6BF15D5D23354BEB7A56DC06E2B) ([Verify in Browser](https://q-gate-gamma.vercel.app/verify/82C9F3F9FD3B68443D0864A8D8B76F4A5405A6BF15D5D23354BEB7A56DC06E2B)) |
| **`MsgRegisterKEMKey` (QoreSeal ML-KEM-1024)** | [`C108082F3D5B6B2BAC46C4CB10555349140195CA93649A157A0656793DE0F711`](https://explore.qore.network/tx/C108082F3D5B6B2BAC46C4CB10555349140195CA93649A157A0656793DE0F711) |
| **`registerMerchant` Tx** | [`0x4fea49f379ea5b5e838953ee953de4c98a42a61cdb95ee5380266854eaf7f225`](https://explore.qore.network/tx/0x4fea49f379ea5b5e838953ee953de4c98a42a61cdb95ee5380266854eaf7f225) |
| **`createInvoice` Tx (QoreSeal Hash Anchored)** | [`0xe2cc720fd508623c62554c87dbc9e2073b60a386cbf2fefc5ba65b77f36ab448`](https://explore.qore.network/tx/0xe2cc720fd508623c62554c87dbc9e2073b60a386cbf2fefc5ba65b77f36ab448) (`invoiceId`: `0x9edfa654ed9f2ae9b49024a83eef46daf05b5a81e65d20b859c0be67a4215543`) |
| **`payInvoice` Tx (`0.01 QOR`)** | [`0x1fbb7ac0e21b29bb986ab571e69b8922447f38721fcf1573505702d008469694`](https://explore.qore.network/tx/0x1fbb7ac0e21b29bb986ab571e69b8922447f38721fcf1573505702d008469694) |
| **`withdrawWithPQC` Tx (4,627 B ML-DSA-87 verified via `0x...0a01`)** | [`0xed538ec3ffdd93be3c32481637fae85d586bacd677071bcbbfd98797aeb72a90`](https://explore.qore.network/tx/0xed538ec3ffdd93be3c32481637fae85d586bacd677071bcbbfd98797aeb72a90) (Cosmos hash [`4A5BE6C67322D70533EB4B98AE98EFAA11E9FDB74C29EC85E2A190F95FD734A2`](https://explore.qore.network/tx/4A5BE6C67322D70533EB4B98AE98EFAA11E9FDB74C29EC85E2A190F95FD734A2)) |
| **PQC Precompiles (Lowercase)** | `pqcVerify`: `0x0000000000000000000000000000000000000a01`<br>`pqcKeyStatus`: `0x0000000000000000000000000000000000000a02` |
| **Testnet fUSD (ERC-20)** | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` (`Fest USD`, `6` decimals) |
| **Security & AI Docs** | [`THREAT_MODEL.md`](THREAT_MODEL.md) · [`AI_USAGE.md`](AI_USAGE.md) · [`deployments/qorechain-diana.json`](deployments/qorechain-diana.json) |
| **Automated Test Suites** | Contracts: `17 passing` (`15` Solidity incl. 256-run fuzz + `2` TS `@qorechain/pqc` parity)<br>Frontend: `6 passing` (Vitest + `@qorechain/qorex-wallet-mock`) |

---

## Architecture

```mermaid
flowchart LR
    M["Merchant (QoreX Native + EVM)"] -->|"1. Seal Invoice (ML-KEM-1024)"| QS["@qorechain/qoreseal"]
    QS -->|"keccak256(envelope)"| C["QorePayGuard.sol (0xd1a8...2623)"]
    B["Customer (/pay/:id)"] -->|"2. Decrypt & Pay QOR / fUSD"| C
    B -->|"Optional Hybrid Receipt Tx"| N["QoreChain Native Lane (PQCHybridSignature)"]
    M -->|"3. Sign qorechain-msg-v1|... (ML-DSA-87)"| C
    C -->|"eth_call / internal call"| P1["pqcVerify (0x...0a01)"]
    C -->|"Key + PoP Check"| P2["pqcKeyStatus (0x...0a02)"]
    V["Q-Gate Public Verifier (/verify/:id, No Wallet)"] -->|"Parallel Check"| R1["api-testnet.qore.host"]
    V -->|"Parallel Check"| R2["api-testnet-2.qore.host"]
```

---

## 5 Frontend Screens (`apps/web/`)

1. **Header & Live Quantum Posture Bar** (`/` & global): Connects `window.qorex.native` + `window.qorex.evm`, displays `qor1...` + `0x...` copy chips (`@scure/base`), QOR/fUSD balances, live ML-DSA-87 registration status, live EVM window bounds, QoreX Mobile deep-link (`https://link.qore.network/browse?url=...`), and 1-click **Send Hybrid-Signed Proof Tx**.
2. **Q-Gate Merchant Portal (`/merchant`)**: On-chain `registerMerchant`, QOR/fUSD payment link generator with optional **QoreSeal ML-KEM-1024** private invoice encryption, shareable checkout URL, QR code, QoreX Mobile deep-link, and live invoice management table.
3. **Q-Gate Customer Checkout (`/pay/:invoiceId`)**: Loads live on-chain invoice & merchant ML-DSA-87 shield verification, verifies `keccak256(envelope)` integrity, decrypts QoreSeal memos client-side, executes QOR or `fUSD` (`approve` + `payInvoice`) settlement, and anchors native hybrid receipts.
4. **Q-Gate Quantum Vault & Q-Day Attack Simulator (`/vault`)**: Displays guarded QOR/fUSD balances and PQC nonce alongside an interactive side-by-side proof: **Simulate Compromised Classical Key** (live on-chain rejection `ClassicalKeyInsufficientForPQCAction` via `pqcVerify`) vs. **Sign with QoreX ML-DSA-87 & Withdraw**, plus ML-DSA-87 protected `rotatePayoutAddressWithPQC`.
5. **Q-Gate Wallet-Free Dual-RPC Public Verifier (`/verify/:id`)**: Zero-wallet verifier cross-checking `api-testnet.qore.host` / `evm-testnet.qore.host` and `api-testnet-2.qore.host` / `evm-testnet-2.qore.host` concurrently (strictly without `stateOverride`), with downloadable JSON proof export and quick-load buttons for our live `qorechain-diana` proof transactions.

---

## Local Development, Build & Test

### Prerequisites
- Node.js `>= 22` (tested on `v22.23.5`)
- `pnpm` (`>= 10` / `12.x`)

### 1. Contracts & Hardhat / Solidity Test Suite
```sh
cd qorepay-guard
pnpm install --allow-build=esbuild
pnpm build       # Compiles Solidity 0.8.28 (paris, optimizer 200, viaIR: true)
pnpm test        # Runs 15 Solidity tests (incl. 256-run fuzz) + 2 viem/@qorechain/pqc parity tests
pnpm typecheck   # Runs tsc --noEmit across scripts & tests
```

### 2. Frontend & Wallet-Mock Tests (`apps/web/`)
```sh
cd apps/web
pnpm install --allow-build=esbuild --allow-build=@tailwindcss/oxide
pnpm build       # Runs tsc --noEmit && vite build (preconfigured with 0xd1a8e0b314f827d151a1244670f4109544332623)
pnpm test        # Runs Vitest + @qorechain/qorex-wallet-mock E2E suite
pnpm dev         # Starts local dev server at http://localhost:5173
```

### 3. Re-Deploying or Running Live Verification Scripts
```sh
cp .env.example .env   # Add your own throwaway testnet QORE_MNEMONIC (never commit .env!)
pnpm build
pnpm deploy:diana
pnpm verify:testnet
```

---

## Open-Source Credits & QoreChain Kits Used

- [`create-qorechain-dapp`](https://build.qorechain.io/kits) (`hardhat` & `fullstack-web` scaffolds)
- `@qorechain/sdk`, `@qorechain/evm`, `@qorechain/react`
- `@qorechain/pqc`, `@qorechain/qoresign`, `@qorechain/qoreseal`
- `@qorechain/qorex-types`, `@qorechain/qorex-wallet-mock`
- `@qorechain/mcp` / `@qorechain/qore-cli`
- `viem`, `@scure/base`, `lucide-react`, `qrcode`, Tailwind CSS
