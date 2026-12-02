import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { StargateClient } from "@cosmjs/stargate";
import { evmWindowCost, evmWindowStatus } from "@qorechain/evm";
import { mldsa87 } from "@qorechain/pqc";
import { generateSealKeys, deriveSealKeys, envelopeToText, recipientOf, seal } from "@qorechain/qoreseal";
import {
  EthNativeSigner,
  bank,
  openEvmWindowMsg,
  pqcMsg,
  type UnifiedAccount,
} from "@qorechain/sdk";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  parseEther,
  toBytes,
  toHex,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import {
  FUSD_DIANA,
  PRIMARY_EVM_RPC,
  PRIMARY_REST,
  PRIMARY_RPC,
  dianaChain,
  resolveDeployerAccount,
} from "./deploy-diana.js";

const SECONDARY_REST = "https://api-testnet-2.qore.host";
const ZERO_ADDR: Address = "0x0000000000000000000000000000000000000000";

async function fetchAccountSeq(rest: string, address: string) {
  const res = await fetch(`${rest}/cosmos/auth/v1beta1/accounts/${address}`);
  if (!res.ok) throw new Error(`Account query failed (${res.status})`);
  const body = (await res.json()) as { account?: Record<string, unknown> };
  const base = (body.account?.base_account ?? body.account ?? {}) as Record<string, string>;
  return {
    accountNumber: BigInt(base.account_number ?? "0"),
    sequence: BigInt(base.sequence ?? "0"),
  };
}

async function broadcastHybrid(
  unified: UnifiedAccount,
  messages: Parameters<EthNativeSigner["sign"]>[0]["messages"],
  memo: string
): Promise<string> {
  const { accountNumber, sequence } = await fetchAccountSeq(PRIMARY_REST, unified.cosmos);
  const signer = new EthNativeSigner(unified, { signMode: "hybrid", rest: PRIMARY_REST });
  const client = await StargateClient.connect(PRIMARY_RPC);
  try {
    const res = await signer.signAndBroadcast(client, {
      chainId: "qorechain-diana",
      accountNumber,
      sequence,
      fee: { amount: [{ denom: "uqor", amount: "120000" }], gas: "900000" },
      messages,
      memo,
    });
    if (res.code !== 0) {
      throw new Error(`Hybrid tx failed (${res.code}): ${res.rawLog ?? ""}`);
    }
    for (let i = 0; i < 30; i++) {
      const txRes = await fetch(`${PRIMARY_REST}/cosmos/tx/v1beta1/txs/${res.transactionHash}`);
      if (txRes.ok) {
        const txBody = (await txRes.json()) as { tx_response?: { code?: number; raw_log?: string } };
        if (txBody.tx_response) {
          if (txBody.tx_response.code !== 0) {
            throw new Error(`Hybrid tx reverted in block: ${txBody.tx_response.raw_log ?? ""}`);
          }
          return res.transactionHash;
        }
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    return res.transactionHash;
  } finally {
    client.disconnect();
  }
}

async function verifyTxOnBothNodes(txHash: string) {
  for (let i = 0; i < 20; i++) {
    const [r1, r2] = await Promise.all([
      fetch(`${PRIMARY_REST}/cosmos/tx/v1beta1/txs/${txHash}`),
      fetch(`${SECONDARY_REST}/cosmos/tx/v1beta1/txs/${txHash}`),
    ]);
    if (r1.ok && r2.ok) {
      const [j1, j2] = (await Promise.all([r1.json(), r2.json()])) as [any, any];
      const ext = [
        ...(j1.tx?.body?.extension_options ?? []),
        ...(j1.tx?.body?.non_critical_extension_options ?? []),
      ];
      const hyb = ext.find((x: any) => String(x?.["@type"] ?? "").includes("PQCHybridSignature"));
      const verified = (j1.tx_response?.events ?? []).some(
        (e: any) =>
          e.type === "pqc_hybrid_verify" &&
          e.attributes?.some((a: any) => a.key === "status" && a.value === "verified")
      );
      if (j1.tx_response?.code === 0 && j2.tx_response?.code === 0 && hyb && verified) {
        return { height: j1.tx_response.height, verified: true };
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Timed out waiting for dual-RPC hybrid verification of ${txHash}`);
}

async function main() {
  const deployPath = path.resolve("deployments/qorechain-diana.json");
  if (!existsSync(deployPath)) {
    throw new Error("Missing deployments/qorechain-diana.json — run deploy-diana.ts first.");
  }
  const deployment = JSON.parse(readFileSync(deployPath, "utf8")) as Record<string, unknown>;
  const contractAddress = deployment.contractAddress as Address;
  const artifact = JSON.parse(
    readFileSync(path.resolve("artifacts/contracts/QorePayGuard.sol/QorePayGuard.json"), "utf8")
  ) as { abi: Abi };

  const { unified, evmAccount } = await resolveDeployerAccount();
  const pub = createPublicClient({ chain: dianaChain, transport: http(PRIMARY_EVM_RPC) });
  const wallet = createWalletClient({
    account: evmAccount,
    chain: dianaChain,
    transport: http(PRIMARY_EVM_RPC),
  });

  // 1. Ensure live EVM window (sufficient txs for register + create + pay + withdraw)
  const win = await evmWindowStatus({ rest: PRIMARY_REST, address: unified.cosmos });
  if (!win.live || win.remainingTxs < 5n) {
    console.log("Opening EVM window for end-to-end verification...");
    const maxTxs = 8n;
    const perTx = evmWindowCost({ gas: 1_200_000n, maxFeePerGas: 250_000_000_000n, value: parseEther("0.05") });
    const wTx = await broadcastHybrid(
      unified,
      [openEvmWindowMsg({ sender: unified.cosmos, blocks: 800n, maxTxs, maxValue: perTx * maxTxs })],
      "QorePayGuard Verify Window"
    );
    console.log(`Window tx: ${wTx}`);
    await new Promise((r) => setTimeout(r, 5000));
  }

  // 2. Execute & Dual-RPC verify a Native Hybrid-Signed Proof Transaction
  console.log("Sending native hybrid-signed proof transaction...");
  const msgSend = bank.send({
    fromAddress: unified.cosmos,
    toAddress: unified.cosmos,
    amount: [{ denom: "uqor", amount: "1" }],
  });
  const nativeHybridProofTxHash = await broadcastHybrid(
    unified,
    [msgSend],
    "QorePayGuard: Live Hybrid ML-DSA-87 Proof"
  );
  const hybridCheck = await verifyTxOnBothNodes(nativeHybridProofTxHash);
  console.log(`Hybrid proof verified on BOTH nodes at height ${hybridCheck.height}: ${nativeHybridProofTxHash}`);

  // 3. Register KEM key on chain (for QoreSeal)
  console.log("Registering ML-KEM-1024 key on chain for QoreSeal...");
  const mnemonic = process.env.QORE_MNEMONIC?.trim();
  const sealKeys = mnemonic ? deriveSealKeys({ mnemonic, index: 0 }) : generateSealKeys();
  const registerKemTxHash = await broadcastHybrid(
    unified,
    [
      pqcMsg.registerKemKey({
        sender: unified.cosmos,
        algorithmId: 2,
        publicKey: sealKeys.mlkemPublicKey,
      }),
    ],
    "QorePayGuard: QoreSeal ML-KEM-1024 Key"
  );
  console.log(`MsgRegisterKEMKey tx: ${registerKemTxHash}`);

  // 4. Register merchant on QorePayGuard.sol (if not already registered)
  const existingMerchant = (await pub.readContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "getMerchant",
    args: [evmAccount.address],
  })) as { registered: boolean; pqcNonce: bigint };

  let registerMerchantTxHash = (deployment.registerMerchantTxHash as Hex | undefined) ?? "0x";
  if (!existingMerchant.registered) {
    console.log("Calling registerMerchant...");
    registerMerchantTxHash = await wallet.writeContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: "registerMerchant",
      args: [evmAccount.address],
      gas: 500_000n,
    });
    await pub.waitForTransactionReceipt({ hash: registerMerchantTxHash });
    console.log(`registerMerchant confirmed: ${registerMerchantTxHash}`);
  } else {
    console.log("Merchant already registered.");
  }

  // 5. Create Invoice with QoreSeal ML-KEM-1024 encrypted memo
  const memoPayload = JSON.stringify({
    title: "QorePay Guard Live Testnet Proof Invoice",
    orderRef: `QDAY-${Date.now()}`,
    buyerNote: "Verified live on qorechain-diana",
    createdIso: new Date().toISOString(),
  });
  const sealedEnvelope = seal({
    chainId: "qorechain-diana",
    purpose: "qorepay-invoice-v1",
    recipients: [recipientOf(sealKeys)],
    plaintext: new TextEncoder().encode(memoPayload),
    mode: "hybrid",
    aad: toBytes(unified.cosmos.toLowerCase()),
  });
  const envelopeText = envelopeToText(sealedEnvelope);
  const envelopeHash = keccak256(sealedEnvelope);
  const sampleInvoiceId = keccak256(toBytes(`qorepay-live-proof-${Date.now()}`));
  const amountWei = parseEther("0.01");
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 86400);

  console.log("Calling createInvoice...");
  const createInvoiceTxHash = await wallet.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "createInvoice",
    args: [
      sampleInvoiceId,
      ZERO_ADDR,
      amountWei,
      expiresAt,
      envelopeHash,
      `qoreseal:hybrid:${sealedEnvelope.length}B`,
    ],
    gas: 500_000n,
  });
  await pub.waitForTransactionReceipt({ hash: createInvoiceTxHash });
  console.log(`createInvoice confirmed: ${createInvoiceTxHash}`);

  // 6. Pay Invoice
  console.log("Calling payInvoice (0.01 QOR)...");
  const payInvoiceTxHash = await wallet.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "payInvoice",
    args: [sampleInvoiceId],
    value: amountWei,
    gas: 500_000n,
  });
  await pub.waitForTransactionReceipt({ hash: payInvoiceTxHash });
  console.log(`payInvoice confirmed: ${payInvoiceTxHash}`);

  // 7. Verify classical attack simulation reverts on-chain (NO stateOverride)
  console.log("Verifying simulateClassicalWithdrawAttempt rejects on-chain...");
  let classicalAttackError = "";
  try {
    await pub.simulateContract({
      account: evmAccount.address,
      address: contractAddress,
      abi: artifact.abi,
      functionName: "simulateClassicalWithdrawAttempt",
      args: [ZERO_ADDR, amountWei, "0x000000000000000000000000000000000000dEaD"],
    });
    throw new Error("Expected simulateClassicalWithdrawAttempt to revert!");
  } catch (err) {
    if (err instanceof BaseError) {
      const rev = err.walk((x) => x instanceof ContractFunctionRevertedError);
      if (rev instanceof ContractFunctionRevertedError) {
        classicalAttackError = rev.data?.errorName ?? rev.shortMessage;
      }
    }
    if (!classicalAttackError) throw err;
    console.log(`Classical attack blocked on-chain: ${classicalAttackError}`);
  }

  // 8. Withdraw with live ML-DSA-87 signature verified by precompile 0x...0a01
  const merchantAfter = (await pub.readContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "getMerchant",
    args: [evmAccount.address],
  })) as { pqcNonce: bigint };
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
  const msgToSign = (await pub.readContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "getWithdrawMessageToSign",
    args: [evmAccount.address, ZERO_ADDR, evmAccount.address, amountWei, merchantAfter.pqcNonce, deadline],
  })) as Hex;
  const mlDsaSig = mldsa87.sign(unified.pqc.secretKey, toBytes(msgToSign));

  console.log(`Calling withdrawWithPQC (${mlDsaSig.length}-byte ML-DSA-87 signature)...`);
  const withdrawWithPqcTxHash = await wallet.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "withdrawWithPQC",
    args: [ZERO_ADDR, amountWei, evmAccount.address, deadline, toHex(mlDsaSig)],
    gas: 1_200_000n,
  });
  const wReceipt = await pub.waitForTransactionReceipt({ hash: withdrawWithPqcTxHash });
  if (wReceipt.status !== "success") {
    throw new Error(`withdrawWithPQC reverted: ${withdrawWithPqcTxHash}`);
  }
  console.log(`withdrawWithPQC confirmed: ${withdrawWithPqcTxHash}`);

  // 9. Update deployments/qorechain-diana.json & apps/web/src/lib/deployment.ts
  const updated = {
    ...deployment,
    fusdToken: FUSD_DIANA,
    nativeHybridProofTxHash,
    registerKemTxHash,
    registerMerchantTxHash,
    createInvoiceTxHash,
    payInvoiceTxHash,
    withdrawWithPqcTxHash,
    sampleInvoiceId,
    sampleEnvelopeHash: envelopeHash,
    sampleEnvelopePreview: envelopeText.slice(0, 64) + "...",
    classicalAttackBlockedError: classicalAttackError,
    verifiedAtIso: new Date().toISOString(),
  };
  writeFileSync(deployPath, JSON.stringify(updated, null, 2));

  const webDeployPath = path.resolve("apps/web/src/lib/deployment.ts");
  const webContent = `import type { Address, Hex } from "viem";

export interface DeploymentProofRecord {
  network: string;
  evmChainId: number;
  contractAddress: Address;
  fusdToken: Address;
  deployerEvm: Address;
  deployerQor: string;
  deployTxHash: Hex;
  nativeHybridProofTxHash: string;
  registerMerchantTxHash: Hex;
  createInvoiceTxHash: Hex;
  payInvoiceTxHash: Hex;
  withdrawWithPqcTxHash: Hex;
  sampleInvoiceId: Hex;
  compiler: {
    solc: string;
    optimizerEnabled: boolean;
    optimizerRuns: number;
    evmVersion: string;
  };
}

export const DIANA_DEPLOYMENT: DeploymentProofRecord = {
  network: "qorechain-diana",
  evmChainId: 9800,
  contractAddress: "${contractAddress}",
  fusdToken: "${FUSD_DIANA}",
  deployerEvm: "${evmAccount.address}",
  deployerQor: "${unified.cosmos}",
  deployTxHash: "${String(deployment.deployTxHash)}",
  nativeHybridProofTxHash: "${nativeHybridProofTxHash}",
  registerMerchantTxHash: "${registerMerchantTxHash}",
  createInvoiceTxHash: "${createInvoiceTxHash}",
  payInvoiceTxHash: "${payInvoiceTxHash}",
  withdrawWithPqcTxHash: "${withdrawWithPqcTxHash}",
  sampleInvoiceId: "${sampleInvoiceId}",
  compiler: {
    solc: "0.8.28",
    optimizerEnabled: true,
    optimizerRuns: 200,
    evmVersion: "cancun",
  },
};

export function resolveActiveContractAddress(): Address {
  const fromEnv = import.meta.env.VITE_QOREPAY_GUARD_ADDRESS as string | undefined;
  if (fromEnv && /^0x[0-9a-fA-F]{40}$/.test(fromEnv) && !/^0x0+$/.test(fromEnv)) {
    return fromEnv as Address;
  }
  return DIANA_DEPLOYMENT.contractAddress;
}
`;
  writeFileSync(webDeployPath, webContent);
  console.log("Updated deployments/qorechain-diana.json and apps/web/src/lib/deployment.ts!");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
